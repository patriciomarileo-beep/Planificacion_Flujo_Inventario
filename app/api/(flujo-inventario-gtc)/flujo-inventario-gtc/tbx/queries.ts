import type { TbxRead } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
export const TBX_QUERIES:Readonly<Record<TbxRead,string>>=Object.freeze({
  "stock": "-- F.10.2 proposal for F.10.3. NOT EXECUTED OR DRY-RUN.\r\n-- Safety-first stock reader: preserve all published dimensions until closing/addivity is approved.\r\n-- No stock SUM, no deduplication, no currency conversion.\r\nSELECT ANO, MES, TIENDA_NAME, TIENDA_NAME_NO_ESTANDAR, CENTRO_COSTO_HOST,\r\n       CANAL_NAME, CADENA_NAME, MARCA_ID, MARCA_NAME, CLASE_ID, CLASE_NAME,\r\n       GENERO_ID, GENERO_NAME, TIPO_NAME, TEMPORADA_COLECCION_NAME, COLECCION_NAME,\r\n       STOCK_COST, STOCK_UNIT\r\nFROM `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TOTAL_STOCK_TBX`\r\nWHERE MARCA_NAME = @marca AND CLASE_NAME = @clase\r\n  AND (ANO = @anio OR (ANO = @anio_anterior AND MES = 12))\r\n  AND MES BETWEEN 1 AND 12\r\n-- Preserve every published dimension: one row is not assumed to be one monthly closing.\nORDER BY ANO, MES, GENERO_ID, GENERO_NAME, TIPO_NAME, COLECCION_NAME, CANAL_NAME, CENTRO_COSTO_HOST;\r\n",
  "receipts": "-- F.10.2 proposal for F.10.3. NOT EXECUTED OR DRY-RUN.\r\n-- @primer_anio = @anio for a simple annual read; widen only for an explicitly requested historical dependency.\r\n-- Every null/unnamed group is retained. NULL sums remain NULL.\r\nSELECT ANO, MES, GENERO_ID, GENERO_NAME, TIPO_NAME, COLECCION_NAME,\r\n       COUNT(*) AS source_rows,\r\n       COUNT(RECEPCION_COST) AS known_cost_rows,\r\n       COUNT(RECEPCION_UNIT) AS known_unit_rows,\r\n       COUNTIF(RECEPCION_COST IS NULL) AS null_cost_rows,\r\n       COUNTIF(RECEPCION_UNIT IS NULL) AS null_unit_rows,\r\n       COUNTIF(RECEPCION_COST = 0) AS zero_cost_rows,\r\n       COUNTIF(RECEPCION_COST < 0) AS negative_cost_rows,\n       COUNTIF(RECEPCION_UNIT = 0) AS zero_unit_rows,\n       COUNTIF(RECEPCION_UNIT < 0) AS negative_unit_rows,\n       COUNTIF(RECEPCION_COST * RECEPCION_UNIT < 0) AS opposite_sign_rows,\r\n       SUM(RECEPCION_COST) AS receipts_original_unit,\r\n       SUM(RECEPCION_UNIT) AS units_original\r\nFROM `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_RECEPCION_TBX`\r\nWHERE MARCA_NAME = @marca AND CLASE_NAME = @clase\r\n  AND ANO BETWEEN @primer_anio AND @anio AND MES BETWEEN 1 AND 12\r\nGROUP BY ANO, MES, GENERO_ID, GENERO_NAME, TIPO_NAME, COLECCION_NAME\r\nORDER BY ANO, MES, GENERO_ID, GENERO_NAME, TIPO_NAME, COLECCION_NAME;\r\n",
  "commercial": "-- F.10.2 proposal for F.10.3. NOT EXECUTED OR DRY-RUN.\r\r\n-- @primer_anio may include the previous year for same-source sales comparisons.\r\r\n-- No detailed-table join, no COALESCE to zero, no sign/currency correction or channel remapping.\r\r\nSELECT ANO, MES, GENERO_ID, GENERO_NAME, TIPO_NAME, COLECCION_NAME, CANAL_NAME,\r\r\n       COUNT(*) AS source_rows,\r\r\n       COUNT(VENTA_RETAIL) AS known_sales_rows,\r\r\n       COUNT(COSTO_TOTAL) AS known_cost_rows,\r\r\n       COUNT(UNIDADES_TOTAL) AS known_unit_rows,\r\r\n       COUNTIF(VENTA_RETAIL IS NULL) AS null_sales_rows,\r\r\n       COUNTIF(COSTO_TOTAL IS NULL) AS null_cost_rows,\r\r\n       COUNTIF(UNIDADES_TOTAL IS NULL) AS null_unit_rows,\r\r\n       COUNTIF(VENTA_RETAIL < 0) AS negative_sales_rows,\r\r\n       COUNTIF(COSTO_TOTAL < 0) AS negative_cost_rows,\r\n       COUNTIF(VENTA_RETAIL = 0) AS zero_sales_rows,\r\n       COUNTIF(COSTO_TOTAL = 0) AS zero_cost_rows,\r\n       COUNTIF(UNIDADES_TOTAL = 0) AS zero_unit_rows,\r\n       COUNTIF(UNIDADES_TOTAL < 0) AS negative_unit_rows,\r\n       COUNTIF(COSTO_TOTAL * UNIDADES_TOTAL < 0) AS opposite_cost_unit_sign_rows,\r\r\n       SUM(VENTA_RETAIL) AS sales_original_unit,\r\r\n       SUM(COSTO_TOTAL) AS cost_original_unit,\r\r\n       SUM(UNIDADES_TOTAL) AS units_original\r\r\nFROM `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_VENTA_COSTO_TBX`\r\r\nWHERE MARCA_NAME = @marca AND CLASE_NAME = @clase\r\r\n  AND ANO BETWEEN @primer_anio AND @anio AND MES BETWEEN 1 AND 12\r\r\nGROUP BY ANO, MES, GENERO_ID, GENERO_NAME, TIPO_NAME, COLECCION_NAME, CANAL_NAME\r\r\nORDER BY ANO, MES, GENERO_ID, GENERO_NAME, TIPO_NAME, COLECCION_NAME, CANAL_NAME;\r\r\n"
});
export const TBX_COLUMNS:Readonly<Record<TbxRead,readonly string[]>>={
  "stock": [
    "ANO",
    "MES",
    "TIENDA_NAME",
    "TIENDA_NAME_NO_ESTANDAR",
    "CENTRO_COSTO_HOST",
    "CANAL_NAME",
    "CADENA_NAME",
    "MARCA_ID",
    "MARCA_NAME",
    "CLASE_ID",
    "CLASE_NAME",
    "GENERO_ID",
    "GENERO_NAME",
    "TIPO_NAME",
    "TEMPORADA_COLECCION_NAME",
    "COLECCION_NAME",
    "STOCK_COST",
    "STOCK_UNIT"
  ],
  "receipts": [
    "ANO",
    "MES",
    "GENERO_ID",
    "GENERO_NAME",
    "TIPO_NAME",
    "COLECCION_NAME",
    "RECEPCION_COST",
    "RECEPCION_UNIT",
    "MARCA_NAME",
    "CLASE_NAME"
  ],
  "commercial": [
    "ANO",
    "MES",
    "GENERO_ID",
    "GENERO_NAME",
    "TIPO_NAME",
    "COLECCION_NAME",
    "CANAL_NAME",
    "VENTA_RETAIL",
    "COSTO_TOTAL",
    "UNIDADES_TOTAL",
    "MARCA_NAME",
    "CLASE_NAME"
  ]
};
