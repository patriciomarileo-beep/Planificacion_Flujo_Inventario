import type { MonthlyValueCell } from './monthly-planning-grid';

/** Presentation only: describe the cell's own evidence, never infer amounts or replace missing data. */
export function planningCellExplanation(cell: MonthlyValueCell, concept: string, totalTypes?: number): string {
  if (cell.tooltipExplanation !== undefined) return cell.tooltipExplanation;
  const p = cell.provenance, valid = typeof cell.value === 'number' && Number.isFinite(cell.value);
  if (concept === 'variation' && cell.warning) return cell.warning;
  if (concept === 'gmroi' && cell.warning) return cell.warning;
  if (concept === 'coverage-days' && cell.warning) return cell.warning;
  if (!valid) {
    if (cell.availability === 'loading') return 'Consultando la información compatible de esta selección.';
    if (cell.availability === 'source-error') return 'Dato no disponible por un error de lectura de la fuente.';
    if (cell.availability === 'invalid' || /NO VIABLE/.test(cell.emptyLabel ?? '')) return 'Escenario no viable: existe un faltante o una trayectoria de inventario inválida.';
    if (concept === 'coverage-days' || concept === 'gmroi') return 'Indicador pendiente de definición financiera aprobada.';
    if (cell.availability === 'no-records') return 'Sin registros para esta selección y período; no equivale a un cero certificado.';
    if (/denominador cero|denominador nulo/.test(p)) return 'Indicador no calculable: el costo acumulado utilizado como denominador es cero o inválido.';
    if (/DF parcial pendiente:/.test(p)) return 'Indicador parcial pendiente: no se pudieron validar el mismo conjunto de Tipos, sus costos y su continuidad.';
    if (/mes anterior no tiene cierre válido|mes anterior deficitario/.test(p)) return 'Continuidad pendiente: el mes anterior no tiene un cierre válido.';
    if (/Falta un ancla financiera/.test(p)) return 'Falta un ingreso financiero compatible para calcular la trayectoria.';
    if (concept === 'variation') return 'No existe una referencia comercial comparable para calcular la variación.';
    return 'Falta información compatible para esta selección y período. No se sustituye por cero; el motivo completo está en Notas de interpretación.';
  }
  let summary: string;
  if (concept === 'financial-days') summary = 'Días Financieros provisionales calculados con stock final y costos acumulados desde enero; no son días de cobertura futura.';
  else if (concept === 'receipts') summary = cell.status === 'Simulado'
    ? 'Ingreso calculado por el modelo de reposición. No representa una recepción confirmada.'
    : 'Ingreso financiero atribuido provisionalmente; no demuestra una recepción física por Tipo.';
  else if (concept === 'adjustments') summary = /ajustes cero SUPUESTOS|ajustes futuros cero supuestos/.test(p)
    ? 'Ajustes futuros supuestos en cero; no son movimientos observados.' : 'Ajustes financieros atribuidos provisionalmente, conservando su signo y origen.';
  else if (concept === 'opening') summary = /Stock inicial arrastrado/.test(p)
    ? 'Stock inicial provisional, arrastrado del cierre válido anterior.' : 'Stock inicial estimado mediante distribución histórica provisional.';
  else if (concept === 'closing') summary = 'Stock final calculado con apertura, ingresos, ajustes y costo. Es una estimación provisional, no stock físico certificado.';
  else if (concept === 'cost' && cell.value === 0 && /source-zero-provisional/.test(p)) summary = 'Costo cero provisional por ausencia auditada de registros. No es un cero operacional certificado.';
  else if (concept === 'margin') summary = cell.availability === 'observed' ? 'Margen calculado con venta y costo comerciales registrados.' : 'Margen estimado a partir de la venta y el costo proyectados; pendiente de validación.';
  else if (concept === 'variation') summary = 'Variación calculada frente a la referencia comercial compatible.';
  else if (cell.availability === 'observed') summary = concept === 'sales' ? 'Venta comercial registrada para esta selección y período.' : 'Costo comercial registrado para esta selección y período.';
  else summary = concept === 'sales' ? 'Venta comercial proyectada provisionalmente; no es una venta GT observada.' : 'Costo comercial proyectado provisionalmente; pendiente de validación.';
  if (cell.availability === 'partial') {
    const count = /(?:SUBTOTAL PARCIAL:|Subtotal parcial)\s*(\d+)\/(\d+)\s*Tipos/i.exec(p);
    const missing = /Subtotal parcial: faltan ([^.]+)\./.exec(p)?.[1].split(', ').map(name => name.slice(name.indexOf('/') + 1));
    const knownTotal = totalTypes && missing && missing.length < totalTypes ? totalTypes : undefined;
    summary += count ? ' Subtotal de ' + count[1] + '/' + count[2] + ' Tipos compatibles; no representa el total completo.'
      : knownTotal ? ' Subtotal de ' + (knownTotal - missing!.length) + '/' + knownTotal + ' Tipos.' : ' Incluye subtotales parciales; no representa el total completo.';
    if (missing?.length) summary += ' Sin referencia suficiente: ' + missing.join(', ') + '.';
    else if (count) {
      const excluded = /\. ([^.]+) permanecen excluidos por falta de proyección financiera completa\./.exec(p)?.[1];
      if (excluded) summary += ' ' + excluded + ' tienen proyección incompleta.';
    }
  }
  if (concept === 'margin' && (cell.value! < 0 || cell.value! > 100)) summary += ' Advertencia: margen fuera de rango; requiere validación.';
  return summary;
}
