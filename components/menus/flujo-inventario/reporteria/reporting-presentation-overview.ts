import type pptxgen from 'pptxgenjs';
import type { ReportingPresentation } from './reporting-presentation-model';
import { comparisonChartLayout } from '../compartido/planning-chart-model';
import { MONTHS } from '../compartido/demo-data';
import { formatPlanningMargin, formatPlanningMoney } from '../compartido/planning-number-format';

const C = { navy: '23384F', ink: '18324F', muted: '61748A', pale: 'F4F7FB', border: 'DCE5EF',
  current: '526584', previous: '8F929C', white: 'FFFFFF', blue: '164A7B', red: 'B42342', green: '15724B' };

/** A single closing dashboard. All objects remain editable in PowerPoint. */
export function addReportingOverview(pptx: pptxgen, page: pptxgen.Slide, model: ReportingPresentation) {
  const money = (value: number | null) => value === null ? '—' : formatPlanningMoney(value, model.moneyDecimals);
  const integer = (value: number | null) => value === null ? '—' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 }).format(value);
  const text = (value: string, x: number, y: number, w: number, h: number, options: pptxgen.TextPropsOptions = {}) =>
    page.addText(value, { x, y, w, h, fontFace: 'Arial', fontSize: 9, color: C.ink, margin: 0, fit: 'shrink', lang: 'es-CL', ...options });
  const rect = (x: number, y: number, w: number, h: number, color: string, transparency = 0) =>
    page.addShape(pptx.ShapeType.rect, { x, y, w, h, line: { transparency: 100, color }, fill: { color, transparency } });
  const cell = (value: string, options: pptxgen.TableCellProps = {}): pptxgen.TableCell => ({ text: value, options });
  const header = (labels: string[]) => labels.map((label, index) => cell(label, {
    fill: { color: C.pale }, color: C.muted, bold: true, align: index ? 'right' : 'left',
  }));
  const table = (rows: pptxgen.TableRow[], y: number, widths: number[], rowH: number, fontSize: number, verticalMargin = 2) =>
    page.addTable(rows, { x: 0.6, y, w: 6.45, colW: widths, rowH, fontFace: 'Arial', fontSize, color: C.ink,
      margin: [verticalMargin, 3, verticalMargin, 3], border: { color: C.border, pt: 0.4 }, valign: 'middle', autoPage: false });
  const heading = (title: string, y: number, detail?: string) => {
    rect(0.6, y, 6.45, 0.28, C.navy);
    text(title, 0.71, y + 0.055, 6.2, 0.16, { color: C.white, bold: true, fontSize: 9 });
    if (detail) text(detail, 0.65, y + 0.32, 6.35, 0.2, { color: C.muted, fontSize: 7.5 });
  };

  heading('Visión anual · Venta y rentabilidad', 1.5);
  const commercialRows = [header(['Indicador', String(model.year), String(model.year - 1), `PPTO ${model.year}`,
    String(model.year - 2), 'vs. año ant.', 'vs. PPTO', 'Histórica'])];
  for (const row of model.commercial.annual) {
    commercialRows.push([cell(row.unit === 'margin' ? 'Margen estimado · %' : 'Venta neta · MM CLP', { bold: true }),
      ...row.values.map((value, index) => cell(row.unit === 'margin' && index >= 4 ? ''
        : index >= 4 ? value === null ? '—' : `${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0, signDisplay: 'exceptZero' }).format(value)}%`
          : row.unit === 'margin' ? value === null ? '—' : formatPlanningMargin(value) : money(value), {
        align: 'right', bold: index === 0, fill: { color: index === 0 || index === 2 ? 'EAF1F9' : C.white },
        color: index >= 4 && value !== null && value !== 0 ? value < 0 ? C.red : C.green : index === 0 ? C.blue : C.ink,
      }))]);
  }
  table(commercialRows, 1.78, [1.55, ...Array(7).fill(4.9 / 7)], 0.29, 7.5);
  text(`Margen contable del año: ${model.annualAccountingMargin.value === null ? '—' : formatPlanningMargin(model.annualAccountingMargin.value) + '%'} · ${model.annualAccountingMargin.count}/12 meses`,
    0.65, 2.72, 6.35, 0.17, { fontSize: 8, bold: true, color: C.blue });

  heading('Días financieros y rotación', 3.0);
  const years = model.financial.years;
  const financialRows: pptxgen.TableRow[] = [
    [cell('Período', { rowspan: 2, bold: true, fill: { color: C.pale } }),
      cell('Promedio', { colspan: 3, bold: true, align: 'center', fill: { color: C.pale } }),
      cell('Cierre del período', { colspan: 3, bold: true, align: 'center', fill: { color: C.pale } })],
    header([...years, ...years].map(String)),
    ...model.financial.rows.map(row => [cell(row.label, { bold: row.label === 'Anual' }), ...row.values.map((value, index) => {
      const partial = row.completeness[index];
      const label = row.unit === 'days' ? integer(value) : value === null ? '—' : `${value.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`;
      return cell(label + (index < 3 && partial.count > 0 && partial.count < partial.expected ? ` (${partial.count}/${partial.expected})` : ''), {
        align: 'right', bold: row.label === 'Anual', fill: { color: row.label === 'Anual' ? 'EAF1F9' : C.white },
      });
    })]),
  ];
  table(financialRows, 3.28, [1.11, ...Array(6).fill(5.34 / 6)], 0.22, 8);

  const purchase = model.purchases, summary = purchase.summary;
  const purchaseDetail = `${purchase.collection || 'Sin colección'} · ${MONTHS[purchase.months[0] - 1]}–${MONTHS[purchase.months.at(-1)! - 1]} ${model.year} · MM CLP`;
  heading('Plan de compras', 4.72, summary ? purchaseDetail : undefined);
  if (summary) {
    // An unusually long class list stays readable here; its full detail remains on the purchase slides.
    const detailRows = [...summary.rows, summary.total], detailFont = detailRows.length > 5 ? 7 : 8.5;
    const charactersPerLine = Math.floor((2.25 * 72 - 6) / (detailFont * 0.6));
    const estimatedLines = 1 + detailRows.reduce((lines, row) => lines + Math.max(1, Math.ceil(row.label.length / charactersPerLine)), 0);
    const consolidated = summary.rows.length > 8 || estimatedLines * (detailFont * 1.2 + 2) / 72 > 1.46;
    const rows = [...(consolidated ? [] : summary.rows), summary.total];
    table([header(['Clase', 'TTL', 'Aprobado', 'A pedir']), ...rows.map(row => [
      cell(row.label, { bold: row === summary.total }), ...[row.total, row.approved, row.toOrder].map(value => cell(money(value), {
        align: 'right', bold: row === summary.total, fill: { color: row === summary.total ? 'EAF1F9' : C.white },
      })),
    ])], 5.28, [2.25, 1.4, 1.4, 1.4], Math.min(0.29, 1.3 / (rows.length + 1)), rows.length > 5 ? 7 : 8.5, 1);
    text(consolidated ? `Consolidado de ${summary.rows.length} clases · Detalle por clase y mes en las láminas de compras.`
      : 'TTL, Aprobado y A pedir del período seleccionado. Detalle mensual en las láminas de compras.',
    0.65, 6.76, 6.35, 0.14, { fontSize: 6.5, color: C.muted });
  } else text(purchase.message ?? 'Sin compras disponibles para los filtros seleccionados.', 0.72, 5.38, 6.15, 0.65, { color: C.muted, fontSize: 10 });

  model.charts.forEach((chart, chartIndex) => {
    const boxX = 7.35, boxY = 1.5 + chartIndex * 2.72, boxW = 5.38, boxH = 2.58;
    page.addShape(pptx.ShapeType.roundRect, { x: boxX, y: boxY, w: boxW, h: boxH,
      fill: { color: C.white }, line: { color: C.border, width: 0.5 } });
    text(`${chart.title} · ${model.year}`, boxX + 0.12, boxY + 0.1, 3.5, 0.2, { fontSize: 10, bold: true });
    const legendY = boxY + 0.38;
    text(chart.unit === 'MM CLP' ? 'Inventario (MM CLP)' : 'Días Financieros (días)', boxX + 0.12, legendY, 2.7, 0.16, { fontSize: 7, color: C.muted });
    [model.year, model.year - 1].forEach((year, index) => {
      const x = boxX + 3.6 + index * 0.8;
      rect(x, legendY + 0.025, 0.085, 0.085, index ? C.previous : C.current);
      text(String(year), x + 0.12, legendY, 0.6, 0.16, { fontSize: 7, color: C.muted });
    });
    const layout = comparisonChartLayout(chart.current, chart.previous);
    if (!layout.hasData) {
      text('Sin valores disponibles para los años comparados', boxX + 0.25, boxY + 1.05, boxW - 0.5, 0.6, { fontSize: 12, align: 'center', color: C.muted });
      return;
    }
    const originX = boxX + 0.07, originY = boxY + 0.63, sx = (boxW - 0.14) / 640, sy = 1.86 / 318;
    const graphRect = (x: number, y: number, w: number, h: number, color: string, transparency = 0) => rect(originX + x * sx, originY + y * sy, w * sx, h * sy, color, transparency);
    const graphText = (value: string, x: number, baseline: number, color: string, bold = false, size = 15) =>
      text(value, originX + (x - 25) * sx, originY + (baseline - size) * sy, 50 * sx, 20 * sy, {
        color, bold, fontSize: size * sy * 72, align: 'center', breakLine: false,
      });
    graphRect(layout.left, layout.y(0), layout.right - layout.left, 1, 'D4D4D4');
    chart.current.forEach((value, index) => {
      const prior = chart.previous[index], month = index + 1;
      const { zero, priorInset, priorHeight, priorLabelY, currentLabelY, priorLabel, badgeWidth } = layout.points[index];
      const barX = layout.x(month) - layout.barWidth / 2;
      if (value !== null) graphRect(barX, value === 0 ? zero - 1 : Math.min(layout.y(value), zero), layout.barWidth, Math.max(2, Math.abs(layout.y(value) - zero)), C.current);
      if (prior !== null) graphRect(barX + priorInset, prior === 0 ? zero - 1 : Math.min(layout.y(prior), zero), layout.barWidth - priorInset * 2, Math.max(2, priorHeight), C.previous, 45);
      graphText(integer(value), layout.x(month), currentLabelY, C.current, true);
      graphRect(layout.x(month) - badgeWidth / 2, priorLabelY - 14, badgeWidth, 22, C.previous);
      graphText(priorLabel, layout.x(month), priorLabelY + 2, C.white);
      graphText(MONTHS[index], layout.x(month), layout.bottom + 32, '777777', false, 14);
    });
    if ([...chart.current, ...chart.previous].some(value => value === null)) {
      page.addNotes(`${chart.title}: — Sin dato para ese mes y año. Los valores pendientes no se sustituyen por cero.`);
    }
  });
}
