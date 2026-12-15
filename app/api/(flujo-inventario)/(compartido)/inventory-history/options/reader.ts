import { INVENTORY_BRAND_TABLE } from '../../../../../../lib/menus/flujo-inventario/compartido/inventory-brand-catalog';
import { isIncludedInventoryClass } from '../../../../../../lib/menus/flujo-inventario/compartido/inventory-class-filter';

const HISTORY_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
export const EXCLUDED_FILTER_BRANDS = [
  'BROOKS', 'CAPSLAB', 'CEBE', 'CHURCHS', 'JUST SMILE', 'PASQUALINI',
  'SPERRY TOP SIDER', 'STANCE', 'WE LOVE SHOES',
] as const;
export interface CatalogRow {
  brand: string;
  className: string | null;
  year: number | null;
  rowCount: number;
  monthsWithMovements: number;
}

export function inventoryCatalogQuery(scope: string[] | null) {
  const restriction = scope === null ? '' : scope.length ? 'AND UPPER(TRIM(MARCA)) IN UNNEST(@allowedBrands)' : 'AND FALSE';
  return {
    query: `WITH brands AS (
      SELECT DISTINCT UPPER(TRIM(MARCA)) AS brand
      FROM \`${INVENTORY_BRAND_TABLE}\`
      WHERE MARCA IS NOT NULL AND TRIM(MARCA) != @blank
        AND UPPER(TRIM(MARCA)) NOT IN UNNEST(@excludedBrands)
        AND SAFE_CAST(ANO AS INT64) >= @minBrandYear ${restriction}
    ), history AS (
      SELECT UPPER(TRIM(MARCA)) AS brand, UPPER(TRIM(CLASE)) AS className, ANIO AS year,
        COUNT(*) AS rowCount,
        COUNT(DISTINCT IF(CTO_ACUM_INGRESO != 0 OR COSTO != 0, MES, NULL)) AS monthsWithMovements
      FROM \`${HISTORY_TABLE}\`
      WHERE MARCA IS NOT NULL AND CLASE IS NOT NULL AND ANIO IS NOT NULL
        AND TRIM(MARCA) != @blank AND TRIM(CLASE) != @blank
        AND UPPER(TRIM(CLASE)) NOT IN ('SERVICIOS', 'UNIFORMES')
        AND UPPER(TRIM(MARCA)) IN (SELECT brand FROM brands)
      GROUP BY brand, className, year
    )
    SELECT brands.brand, history.className, history.year,
      COALESCE(history.rowCount, 0) AS rowCount,
      COALESCE(history.monthsWithMovements, 0) AS monthsWithMovements
    FROM brands INNER JOIN history ON history.brand = brands.brand
    ORDER BY brand, className, year`,
    params: { blank: '', minBrandYear: 2024, excludedBrands: [...EXCLUDED_FILTER_BRANDS], ...(scope?.length ? { allowedBrands: scope } : {}) },
  };
}

export function inventoryCatalogResponse(rows: CatalogRow[]) {
  const combinations = rows.filter(row => row.className !== null && row.className.trim() !== '' && isIncludedInventoryClass(row.className) && row.year !== null).map(row => ({
    brand: row.brand, className: row.className!, year: Number(row.year),
    rowCount: Number(row.rowCount), monthsWithMovements: Number(row.monthsWithMovements),
  }));
  return {
    source: 'bigquery',
    brands: [...new Set(combinations.map(row => row.brand))],
    combinations,
  };
}
