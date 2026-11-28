# Referencia de paridad de V2

`legacy/` contiene únicamente los 24 archivos de referencia que requieren las
pruebas de paridad heredadas. Origen: Plan_flujo_financiero_prototipo,
commit 1ecfbc2e2b458e597c9cf70e91c46c907c28db0f.

No es un menú ni una dependencia de producción. Las pruebas verifican el motor
y la presentación heredados sin exigir que el módulo actual de Patricio tenga
el mismo comportamiento que su versión anterior. Se adaptaron rutas de importación;
las expectativas financieras originales se conservaron. La navegación se prueba
contra el dashboard real del repositorio destino.
