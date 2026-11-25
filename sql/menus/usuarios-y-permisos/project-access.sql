CREATE TABLE IF NOT EXISTS `forus-cl-planificacion.Planificacion.ft_cl_planificacion_ROLES_MARCAS_FLUJO_INV` (
  ID_PERSONA STRING NOT NULL,
  EMAIL STRING NOT NULL,
  ROL STRING NOT NULL,
  MARCAS ARRAY<STRING>,
  ACTUALIZADO_EN TIMESTAMP NOT NULL,
  ACTUALIZADO_POR STRING NOT NULL
)
CLUSTER BY EMAIL, ID_PERSONA
OPTIONS (description = 'Roles del portal Flujo Inventario y marcas autorizadas. El estado activo se valida en Talana.');
