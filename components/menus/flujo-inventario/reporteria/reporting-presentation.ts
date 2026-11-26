import pptxgen from 'pptxgenjs';
import type { ReportingPresentation } from './reporting-presentation-model';
import { MONTHS } from '../compartido/demo-data';
import { formatPlanningMargin, formatPlanningMoney } from '../compartido/planning-number-format';
import { addReportingOverview } from './reporting-presentation-overview';

const C = { navy: '0B2442', blue: '0055A4', cyan: '00A0B5', ink: '18324F', muted: '61748A',
  pale: 'F3F7FC', bluePale: 'EAF2FB', border: 'DCE6F0', green: '15724B', red: 'B42342', white: 'FFFFFF' };
const W = 13.333333, H = 7.5, X = 0.6, CONTENT = W - X * 2;
const percent = (value: number | null) => value === null ? '—'
  : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0, signDisplay: 'exceptZero' }).format(value) + '%';
const varianceColor = (value: number | null) => value === null || value === 0 ? C.muted : value < 0 ? C.red : C.green;
type Slide = pptxgen.Slide;
type Cell = pptxgen.TableCell;

export function createReportingPresentation(model: ReportingPresentation, logo?: string) {
  const pptx = new pptxgen();
  let slideNumber = 0;
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = model.owner; pptx.company = 'Forus';
  pptx.subject = `Reportería financiera · ${model.brand} · ${model.classLabel} · ${model.year}`;
  pptx.title = `Reporte financiero ${model.year} · ${model.brand}`;
  pptx.theme = { headFontFace: 'Arial', bodyFontFace: 'Arial' };
  pptx.revision = '1';
  const money = (value: number | null) => value === null ? '—' : formatPlanningMoney(value, model.moneyDecimals);
  const days = (value: number | null) => value === null ? '—' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 }).format(value);
  const text = (slide: Slide, value: string, x: number, y: number, w: number, h: number, options: pptxgen.TextPropsOptions = {}) => {
    slide.addText(value, { x, y, w, h, fontFace: 'Arial', fontSize: 14, color: C.ink, lang: 'es-CL', margin: 0, breakLine: false, fit: 'shrink', ...options });
  };
  const rect = (slide: Slide, x: number, y: number, w: number, h: number, color: string, transparency = 0) => {
    slide.addShape(pptx.ShapeType.rect, { x, y, w, h, line: { color, transparency: 100 }, fill: { color, transparency } });
  };
  const footer = (slide: Slide, dark = false) => {
    const color = dark ? 'B8CADE' : C.muted;
    rect(slide, X, 6.99, CONTENT, 0.012, dark ? '26415E' : C.border);
    text(slide, model.owner, X, 7.12, 5.2, 0.17, { color, fontSize: 9, bold: true });
    text(slide, `${model.brand} · ${model.classLabel} · ${model.year}`, 5.9, 7.11, 5.9, 0.2, { color, fontSize: 8, align: 'right' });
    text(slide, String(++slideNumber).padStart(2, '0'), 12.05, 7.1, 0.65, 0.22, { color, fontSize: 11, bold: true, align: 'right' });
    slide.addNotes(`Preparado por ${model.owner}. Filtros: ${model.brand}, ${model.classLabel}, ${model.year}. Generado: ${model.generatedLabel}. `
      + 'Fuente: valores de Reportería y Hoja mensual al momento de descargar; incluye las ediciones visibles. Importes en MM CLP. '
      + `Ejecución PPTO: ${model.budgetExecutionDate ?? 'no disponible'}. — indica falta de datos o base no calculable. `
      + model.warnings.map(() => 'Una fuente no pudo actualizarse; se conserva el estado mostrado en Reportería.').join(' '));
  };
  const slide = (section: string, title: string, subtitle: string) => {
    const page = pptx.addSlide();
    page.background = { color: C.white };
    rect(page, 0, 0, 0.1, H, C.blue);
    text(page, section.toLocaleUpperCase('es-CL'), X, 0.38, 10.5, 0.2, { fontSize: 10, bold: true, color: C.blue, charSpacing: 1.7 });
    text(page, title, X, 0.82, 11.9, 0.48, { fontSize: 27, bold: true });
    text(page, subtitle, X, 1.37, CONTENT, 0.32, { fontSize: 11, color: C.muted });
    text(page, 'FORUS', 11.5, 0.34, 1.18, 0.28, { fontSize: 18, bold: true, align: 'right', color: C.navy });
    footer(page);
    return page;
  };
  const note = (page: Slide, message: string, y = 6.65) => text(page, message, X, y, CONTENT, 0.23, { fontSize: 9, color: C.muted });
  const cell = (value: string, options: pptxgen.TableCellProps = {}): Cell => ({ text: value, options });
  const header = (labels: string[]): Cell[] => labels.map((label, index) => cell(label, {
    fill: { color: C.navy }, color: C.white, bold: true, align: index ? 'right' : 'left', fontSize: 11,
  }));
  const dataRow = (label: string, values: Array<string>, total = false, style: { current?: number[]; budget?: number | null } = {}): Cell[] => [
    cell(label, { align: 'left', bold: total, fill: { color: total ? C.bluePale : C.white }, color: C.ink }),
    ...values.map((value, index) => cell(value, { align: 'right', bold: total || (style.current ?? [0]).includes(index),
      fill: { color: total || (style.current ?? [0]).includes(index) ? C.bluePale : index === (style.budget === undefined ? 2 : style.budget) ? 'F3F5FA' : C.white }, color: (style.current ?? [0]).includes(index) ? C.blue : C.ink })),
  ];
  const table = (page: Slide, rows: pptxgen.TableRow[], y: number, widths: number[], rowH = 0.34, fontSize = 12) => {
    page.addTable(rows, { x: X, y, w: widths.reduce((sum, width) => sum + width, 0), colW: widths, rowH,
      fontFace: 'Arial', fontSize, color: C.ink, border: { type: 'solid', pt: 0.5, color: C.border },
      margin: [5, 7, 5, 7], valign: 'middle', autoPage: false, verbose: false });
  };
  const metric = (page: Slide, label: string, value: string, detail: string, x: number, y: number, w: number,
    options: { dark?: boolean; color?: string } = {}) => {
    const dark = options.dark;
    rect(page, x, y, w, 1.12, dark ? '173956' : C.pale);
    rect(page, x, y, 0.045, 1.12, options.color ?? C.cyan);
    text(page, label, x + 0.18, y + 0.13, w - 0.35, 0.2, { fontSize: 10, color: dark ? 'C2D4E7' : C.muted });
    text(page, value, x + 0.18, y + 0.4, w - 0.35, 0.36, { fontSize: 26, bold: true, color: options.color ?? (dark ? C.white : C.ink) });
    text(page, detail, x + 0.18, y + 0.85, w - 0.35, 0.15, { fontSize: 9, color: dark ? 'C2D4E7' : C.muted });
  };

  // Opening slide: editorial layout, corporate signature and the two headline indicators.
  const cover = pptx.addSlide(); cover.background = { color: C.navy };
  rect(cover, 9.45, 0, 3.89, H, '103758');
  rect(cover, 9.45, 0, 0.055, H, C.cyan);
  for (let index = 0; index < 7; index++) rect(cover, 10.1 + index * 0.37, 5.6 - index * 0.34, 0.2, 0.8 + index * 0.34, index % 2 ? C.cyan : C.blue, 32);
  if (logo) {
    rect(cover, X, 0.43, 1.6, 0.75, C.white);
    cover.addImage({ data: logo, x: X + 0.1, y: 0.5, w: 1.4, h: 0.63, altText: 'Forus' });
  } else text(cover, 'FORUS', X, 0.5, 2.7, 0.5, { color: C.white, fontSize: 32, bold: true });
  text(cover, 'REPORTE FINANCIERO', X, 1.67, 7.7, 0.28, { fontSize: 12, bold: true, charSpacing: 3, color: '62D6DE' });
  text(cover, 'Decisiones con\nvisión de inventario', X, 2.15, 8.5, 1.45, { fontSize: 40, bold: true, color: C.white, breakLine: true });
  text(cover, `${model.brand} · ${model.classLabel}`, X, 3.85, 8.2, 0.6, { fontSize: 20, color: 'D7E6F5' });
  text(cover, String(model.year), 9.92, 1.78, 2.75, 0.9, { fontSize: 57, bold: true, color: C.white });
  text(cover, 'Planificación\nFinanciera\nForus', 9.98, 2.95, 2.65, 1.2, { fontSize: 22, color: 'A8C5E0', breakLine: true });
  metric(cover, 'Venta neta proyectada', money(model.commercial.annual[0].values[0]), 'MM CLP · Enero–diciembre', X, 4.85, 4.05, { dark: true });
  metric(cover, 'Margen contable del año', model.annualAccountingMargin.value === null ? '—' : `${formatPlanningMargin(model.annualAccountingMargin.value)}%`,
    `Importe contable / venta · ${model.annualAccountingMargin.count}/12 meses`, 4.87, 4.85, 4.05, { dark: true });
  text(cover, `Preparado por ${model.owner}`, X, 6.27, 8.4, 0.25, { fontSize: 12, bold: true, color: C.white });
  text(cover, `Generado el ${model.generatedLabel}${model.warnings.length ? ' · Fuentes con actualización pendiente' : ''}`, X, 6.61, 8.4, 0.2, { fontSize: 10, color: 'B8CADE' });
  footer(cover, true);

  const commercial = slide('01 · Desempeño comercial', 'Venta, rentabilidad y ejecución anual', 'Valores en MM CLP · Margen y variaciones en % · Corte YTD: junio');
  const annualSales = model.commercial.annual[0];
  metric(commercial, `Venta vs. ${model.year - 1}`, percent(annualSales.values[4]), 'Variación anual de venta', X, 1.98, 3.82, { color: varianceColor(annualSales.values[4]) });
  metric(commercial, 'Venta vs. presupuesto', percent(annualSales.values[5]), 'Variación anual de venta', 4.76, 1.98, 3.82, { color: varianceColor(annualSales.values[5]) });
  metric(commercial, 'Margen contable del año', model.annualAccountingMargin.value === null ? '—' : `${formatPlanningMargin(model.annualAccountingMargin.value)}%`,
    `Año ${model.year} · ${model.annualAccountingMargin.count}/12 meses`, 8.92, 1.98, 3.82);
  const commercialRows: pptxgen.TableRow[] = [header(['Indicador / período', String(model.year), String(model.year - 1), `PPTO ${model.year}`, String(model.year - 2), `${model.year}/${model.year - 1}`, 'vs. PPTO', `${model.year - 1}/${model.year - 2}`])];
  for (const group of [{ label: 'Visión anual', rows: model.commercial.annual }, { label: 'Acumulado y saldo del año', rows: model.commercial.progress }, { label: 'Venta por temporada', rows: model.commercial.seasons }]) {
    commercialRows.push([cell(group.label, { colspan: 8, fill: { color: C.bluePale }, bold: true, color: C.blue, align: 'left', fontSize: 11 })]);
    for (const row of group.rows) {
      const labels: Record<string, string> = { 'annual-sales': 'Venta neta proyectada', 'annual-margin': 'Margen estimado · %', ytd: 'YTD · Ene–Jun', ytg: 'YTG · Jul–Dic', winter: 'Invierno · Ene–Jun', summer: 'Verano · Jul–Dic' };
      commercialRows.push([cell(labels[row.id], { align: 'left', bold: row.id === 'annual-sales' }), ...row.values.map((value, index) => cell(
        row.unit === 'margin' && index >= 4 ? 'No aplica' : index >= 4 ? percent(value) : row.unit === 'margin' ? value === null ? '—' : formatPlanningMargin(value) : money(value),
        { align: 'right', color: index >= 4 ? varianceColor(value) : index === 0 ? C.blue : C.ink,
          fill: { color: index === 0 ? C.bluePale : index === 2 ? 'F3F5FA' : C.white }, bold: index === 0 || index >= 4, fontSize: row.unit === 'margin' && index >= 4 ? 9 : 12 },
      ))]);
    }
  }
  table(commercial, commercialRows, 3.37, [2.7, ...Array(7).fill((CONTENT - 2.7) / 7)], 0.29, 12);
  note(commercial, `PPTO: ejecución ${model.budgetExecutionDate ?? 'no disponible'} · — Sin dato o base de comparación cero.`);

  // Each purchase page keeps the same selected collection and period as the dashboard.
  const purchase = model.purchases;
  if (!purchase.summary) {
    const page = slide('02 · Plan de compra', 'Compras por colección', `${model.brand} · ${model.classLabel} · ${model.year}`);
    rect(page, X, 2.15, CONTENT, 2.5, C.pale);
    text(page, 'Sin información de compras disponible', 1.0, 2.64, 11.2, 0.45, { fontSize: 25, bold: true });
    text(page, purchase.message ?? 'Sin datos.', 1.0, 3.35, 11.2, 0.5, { color: C.muted, fontSize: 16 });
    note(page, 'El reporte conserva el estado de los datos al momento de la descarga.');
  } else {
    const monthGroups = purchase.months.length > 6 ? [purchase.months.slice(0, 6), purchase.months.slice(6)] : [purchase.months];
    for (const months of monthGroups) {
      for (let start = 0; start < Math.max(1, purchase.summary.rows.length); start += 7) {
        const page = slide('02 · Plan de compra', `Compras · ${purchase.collection}`, `${MONTHS[months[0] - 1]}–${MONTHS[months[months.length - 1] - 1]} ${model.year} · Desglose por clase · MM CLP`);
        const total = purchase.summary.total;
        metric(page, 'Compra total del período', money(total.total), 'MM CLP', X, 1.98, 3.82);
        metric(page, 'Aprobado', money(total.approved), 'Valor fijo del cuadro', 4.76, 1.98, 3.82);
        metric(page, 'A pedir', money(total.toOrder), 'Compra total − Aprobado', 8.92, 1.98, 3.82);
        const rows = [header(['Clase', 'Adelanto', ...months.map(month => MONTHS[month - 1]), 'TTL', 'Aprobado', 'A pedir'])];
        for (const row of [...purchase.summary.rows.slice(start, start + 7), total]) {
          rows.push(dataRow(row.label, [row.advance, ...months.map(month => row.values[purchase.months.indexOf(month)]), row.total, row.approved, row.toOrder].map(money), row === total, { current: [months.length + 1, months.length + 3], budget: null }));
        }
        table(page, rows, 3.5, [1.65, ...Array(months.length + 4).fill((CONTENT - 1.65) / (months.length + 4))], 0.35, 11);
        note(page, `TTL, Aprobado y A pedir corresponden al período seleccionado completo (${purchase.months.length} meses). Adelanto y Aprobado: 0.`);
      }
    }
  }

  const financial = slide('03 · Eficiencia del inventario', 'Días financieros y rotación', 'Comparación de tres años · Promedios y cierre del período');
  metric(financial, 'Promedio anual', days(model.financial.rows[2].values[2]), `Días · ${model.year}`, X, 1.98, 3.82);
  metric(financial, 'Cierre de diciembre', days(model.financial.rows[2].values[5]), `Días · ${model.year}`, 4.76, 1.98, 3.82);
  const rotation = model.financial.rows[3].values[2];
  metric(financial, 'Rotación anual', rotation === null ? '—' : `${rotation.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`, '365 / promedio anual de días', 8.92, 1.98, 3.82);
  const financialRows = [header(['Período / indicador', ...model.financial.years.map(year => `Prom. ${year}`), ...model.financial.years.map(year => `Cierre ${year}`)])];
  for (const row of model.financial.rows) {
    financialRows.push(dataRow(row.label, row.values.map((value, index) => {
      const format = value === null ? '—' : row.unit === 'days' ? days(value) : `${value.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`;
      const complete = row.completeness[index];
      return format + (index < 3 && complete.count > 0 && complete.count < complete.expected ? `\n${complete.count}/${complete.expected} meses` : '');
    }), row.label === 'Anual', { current: [2, 5], budget: null }));
  }
  table(financial, financialRows, 3.65, [2.25, ...Array(6).fill((CONTENT - 2.25) / 6)], 0.49, 13);
  note(financial, 'Invierno: cierre junio · Verano y anual: cierre diciembre · Promedios parciales identificados por meses disponibles.');

  for (const chart of model.charts) {
    const page = slide('04 · Evolución mensual', chart.title, `${model.year} frente a ${model.year - 1} · ${chart.unit} · Mismos valores que los gráficos de Reportería`);
    const hasData = [...chart.current, ...chart.previous].some(value => value !== null);
    if (hasData) {
      // Runtime supports null as a blank point; keep it instead of turning missing financial data into zero.
      const series = [{ name: String(model.year), labels: [...MONTHS], values: chart.current as number[] },
        { name: String(model.year - 1), labels: [...MONTHS], values: chart.previous as number[] }];
      page.addChart(pptx.ChartType.bar, series, {
        x: X, y: 2.0, w: CONTENT, h: 3.6, catAxisLabelFontFace: 'Arial', catAxisLabelFontSize: 11,
        valAxisLabelFontFace: 'Arial', valAxisLabelFontSize: 10, catAxisLabelColor: C.muted, valAxisLabelColor: C.muted,
        chartColors: [C.blue, '9EAFBF'], showLegend: true, legendPos: 'b', legendFontFace: 'Arial', legendFontSize: 11,
        showTitle: false, showValue: false,
        valGridLine: { color: C.border, size: 0.5 }, catAxisLineShow: false, valAxisLineShow: false,
        displayBlanksAs: 'gap',
        barDir: 'col', barGrouping: 'clustered', barGapWidthPct: 75,
        showPercent: false, showValAxisTitle: false,
        chartArea: { fill: { color: C.white }, border: { color: C.white, pt: 0 } },
        plotArea: { fill: { color: C.white }, border: { color: C.white, pt: 0 } },
        valAxisLabelFormatCode: '#,##0', lang: 'es-CL',
      });
    } else {
      rect(page, X, 2.25, CONTENT, 2.85, C.pale);
      text(page, 'Sin valores disponibles para los años comparados', 1, 3.1, 11.3, 0.7, { fontSize: 23, color: C.muted, align: 'center' });
    }
    const format = chart.id === 'stock' ? money : days;
    table(page, [header(['Año', ...MONTHS]), dataRow(String(model.year), chart.current.map(format), true, { current: [], budget: null }), dataRow(String(model.year - 1), chart.previous.map(format), false, { current: [], budget: null })],
      5.73, [0.95, ...Array(12).fill((CONTENT - 0.95) / 12)], 0.25, 9);
    note(page, '— Sin dato para ese mes y año. Los gráficos mantienen los meses pendientes sin reemplazarlos por cero.');
  }

  const costValues = slide('05 · Salidas a costo', 'Ejecución mensual y presupuesto', 'Importes en MM CLP · Enero–diciembre · Incluye el total anual');
  table(costValues, [header(['Mes / período', String(model.year), String(model.year - 1), `PPTO ${model.year}`, String(model.year - 2)]),
    ...[...model.costs.months, model.costs.annual].map(row => dataRow(row.month ? MONTHS[row.month - 1] : row.label, row.values.slice(0, 4).map(money), !row.month))],
    2.0, [2.0, ...Array(4).fill((CONTENT - 2.0) / 4)], 0.31, 12);
  note(costValues, 'PPTO corresponde al escenario del año seleccionado. Si falta un mes, su total anual se mantiene pendiente.');

  const diffHeaders = ['Período', `Δ ${model.year}/${model.year - 1}`, 'Acum.', 'Δ vs. PPTO', 'Acum.', `Δ ${model.year - 1}/${model.year - 2}`, 'Acum.'];
  const differences = slide('05 · Control de desviaciones', 'Diferencias y acumulados mensuales', 'Diferencias absolutas en MM CLP · Δ = importe del período · Acum. = enero hasta el cierre del mes');
  table(differences, [header(diffHeaders), ...[...model.costs.months, model.costs.annual].map(row =>
    dataRow(row.month ? MONTHS[row.month - 1] : row.label, row.values.slice(4).map(value => value !== null && value > 0 ? `+${money(value)}` : money(value)), !row.month))],
    2.0, [1.55, ...Array(6).fill((CONTENT - 1.55) / 6)], 0.31, 12);
  note(differences, 'Una diferencia positiva representa mayor salida a costo frente a la referencia; su evaluación depende del contexto comercial.');

  const quarters = slide('06 · Lectura trimestral', 'Salidas a costo · Visión por trimestre', 'Valores y desviaciones en MM CLP · Acumulados desde enero hasta el cierre de cada trimestre');
  text(quarters, 'VALORES COMPARADOS', X, 1.91, CONTENT, 0.2, { fontSize: 10, bold: true, color: C.blue });
  table(quarters, [header(['Trimestre', String(model.year), String(model.year - 1), `PPTO ${model.year}`, String(model.year - 2)]),
    ...model.costs.quarters.map(row => dataRow(row.label, row.values.slice(0, 4).map(money)))], 2.23, [2.0, ...Array(4).fill((CONTENT - 2.0) / 4)], 0.32, 12);
  text(quarters, 'DIFERENCIAS Y ACUMULADOS', X, 4.22, CONTENT, 0.2, { fontSize: 10, bold: true, color: C.blue });
  table(quarters, [header(diffHeaders), ...model.costs.quarters.map(row => dataRow(row.label, row.values.slice(4).map(value => value !== null && value > 0 ? `+${money(value)}` : money(value))))],
    4.55, [1.55, ...Array(6).fill((CONTENT - 1.55) / 6)], 0.32, 12);
  note(quarters, 'Cifras presentadas con los decimales seleccionados en Reportería. Los cálculos utilizan la precisión original.');
  const overview = pptx.addSlide();
  overview.background = { color: C.white };
  rect(overview, 0, 0, 0.1, H, C.blue);
  text(overview, '07 · RESUMEN FINANCIERO', X, 0.28, 10.5, 0.2, { fontSize: 10, bold: true, color: C.blue, charSpacing: 1.7 });
  text(overview, 'Visión consolidada del negocio', X, 0.67, 11.9, 0.42, { fontSize: 25, bold: true });
  text(overview, `${model.brand} · ${model.classLabel} · ${model.year} · Valores de Reportería al descargar`, X, 1.16, CONTENT, 0.2, { fontSize: 10, color: C.muted });
  text(overview, 'FORUS', 11.5, 0.28, 1.18, 0.28, { fontSize: 18, bold: true, align: 'right', color: C.navy });
  footer(overview);
  addReportingOverview(pptx, overview, model);
  return pptx;
}
