export const INVENTORY_PURCHASE_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_INGRESOS_COMPRAS_F_INV';
// The external sheet stores amounts such as 200,000,000. Reject malformed separators.
export const PURCHASE_AMOUNT_SQL = `SAFE_CAST(NULLIF(CASE
  WHEN REGEXP_CONTAINS(TRIM(COMPRA), r'^[+-]?[0-9]{1,3}(,[0-9]{3})+([.][0-9]+)?$')
  THEN REPLACE(TRIM(COMPRA), ',', '') ELSE TRIM(COMPRA) END, '') AS NUMERIC)`;
