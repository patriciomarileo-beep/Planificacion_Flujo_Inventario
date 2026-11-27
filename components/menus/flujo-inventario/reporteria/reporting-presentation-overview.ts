import type pptxgen from 'pptxgenjs';
import type { ReportingPresentation } from './reporting-presentation-model';
import { comparisonChartLayout } from '../compartido/planning-chart-model';
import { MONTHS } from '../compartido/demo-data';
import { formatPlanningMargin, formatPlanningMoney } from '../compartido/planning-number-format';
import { addOverviewPurchases } from './reporting-presentation-purchases';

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
  const cell = (value: string | pptxgen.TextProps[], options: pptxgen.TableCellProps = {}): pptxgen.TableCell => ({ text: value, options });
  const header = (labels: string[]) => labels.map((label, index) => cell(label, {
    fill: { color: C.pale }, color: C.muted, bold: true, align: index ? 'right' : 'left',
  }));
  const table = (rows: pptxgen.TableRow[], x: number, y: number, widths: number[], rowH: number | number[], fontSize: number, horizontalMargin = 3) =>
    page.addTable(rows, { x, y, w: widths.reduce((sum, width) => sum + width, 0), colW: widths, rowH, fontFace: 'Arial', fontSize, color: C.ink,
      margin: [1, horizontalMargin, 1, horizontalMargin], border: { color: C.border, pt: 0.4 }, valign: 'middle', autoPage: false });
  const heading = (title: string, x: number, y: number, w: number) => {
    rect(x, y, w, 0.28, C.navy);
    text(title, x + 0.11, y + 0.045, w - 0.22, 0.19, { color: C.white, bold: true, fontSize: 10 });
  };

  heading('Desempeño comercial · MM CLP y %', 0.6, 1.5, 7.28);
  const commercialRows = [header(['Sección', 'Ítem', String(model.year), String(model.year - 1), `PPTO ${model.year}`,
    String(model.year - 2), 'vs. año ant.', 'vs. PPTO', 'Histórica'])];
  for (const group of [
    { label: 'Visión anual', rows: model.commercial.annual },
    { label: 'Acumulado y saldo del año', rows: model.commercial.progress },
    { label: 'Venta por temporada', rows: model.commercial.seasons },
  ]) for (const [rowIndex, row] of group.rows.entries()) {
    commercialRows.push([
      ...(rowIndex === 0 ? [cell(group.label, { rowspan: group.rows.length, bold: true, fontSize: 10, fill: { color: C.pale } })] : []),
      cell(row.unit === 'margin' ? 'Mgn%' : row.label, { bold: true, fontSize: 9 }),
      ...row.values.map((value, index) => cell(row.unit === 'margin' && index >= 4 ? ''
        : index >= 4 ? value === null ? '—' : `${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0, signDisplay: 'exceptZero' }).format(value)}%`
          : row.unit === 'margin' ? value === null ? '—' : formatPlanningMargin(value) : money(value), {
        align: 'right', bold: index === 0, fill: { color: index === 0 || index === 2 ? 'EAF1F9' : C.white },
        color: index >= 4 && value !== null && value !== 0 ? value < 0 ? C.red : C.green : index === 0 ? C.blue : C.ink,
      }))]);
  }
  commercialRows[0].forEach(item => { item.options = { ...item.options, fontSize: 9 }; });
  table(commercialRows, 0.6, 1.78, [1.32, 0.59, 0.86, 0.86, 0.91, 0.86, ...Array(3).fill(1.88 / 3)], [0.36, ...Array(6).fill(0.27)], 10.5);
  text(`Margen contable del año: ${model.annualAccountingMargin.value === null ? '—' : formatPlanningMargin(model.annualAccountingMargin.value) + '%'} · ${model.annualAccountingMargin.count}/12 meses`,
    0.65, 3.86, 7.18, 0.18, { fontSize: 9, bold: true, color: C.blue });

  heading('Días financieros y rotación', 8.13, 1.5, 4.6);
  const years = model.financial.years;
  const financialRows: pptxgen.TableRow[] = [
    [cell('Período', { rowspan: 2, bold: true, fill: { color: C.pale } }),
      cell('Promedio', { colspan: 3, bold: true, align: 'center', fill: { color: C.pale } }),
      cell('Cierre del período', { colspan: 3, bold: true, align: 'center', fill: { color: C.pale } })],
    header([...years, ...years].map(String)),
    ...model.financial.rows.map(row => [cell(row.label, { bold: row.label === 'Anual' }), ...row.values.map((value, index) => {
      const partial = row.completeness[index];
      const label = row.unit === 'days' ? integer(value) : value === null ? '—' : `${value.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`;
      const content = index < 3 && partial.count > 0 && partial.count < partial.expected
        ? [{ text: label, options: { fontSize: 10 } }, { text: ` (${partial.count}/${partial.expected})`, options: { fontSize: 7 } }]
        : label;
      return cell(content, {
        align: 'right', bold: row.label === 'Anual', fill: { color: row.label === 'Anual' ? 'EAF1F9' : C.white },
      });
    })]),
  ];
  financialRows.slice(0, 2).flat().forEach(item => { item.options = { ...item.options, fontSize: 9 }; });
  table(financialRows, 8.13, 1.78, [1.04, ...Array(6).fill(3.56 / 6)], 0.215, 10, 1);

  addOverviewPurchases(pptx, page, model);

  model.charts.forEach((chart, chartIndex) => {
    const boxX = 8.13, boxY = 3.3 + chartIndex * 1.84, boxW = 4.6, boxH = 1.72;
    page.addShape(pptx.ShapeType.roundRect, { x: boxX, y: boxY, w: boxW, h: boxH,
      fill: { color: C.white }, line: { color: C.border, width: 0.5 } });
    text(`${chart.title} · ${model.year}`, boxX + 0.12, boxY + 0.1, 3.5, 0.2, { fontSize: 10, bold: true });
    const legendY = boxY + 0.33;
    text(chart.unit === 'MM CLP' ? 'Inventario (MM CLP)' : 'Días Financieros (días)', boxX + 0.12, legendY, 2.7, 0.16, { fontSize: 7, color: C.muted });
    [model.year, model.year - 1].forEach((year, index) => {
      const x = boxX + boxW - 1.78 + index * 0.8;
      rect(x, legendY + 0.025, 0.085, 0.085, index ? C.previous : C.current);
      text(String(year), x + 0.12, legendY, 0.6, 0.16, { fontSize: 7, color: C.muted });
    });
    const layout = comparisonChartLayout(chart.current, chart.previous);
    if (!layout.hasData) {
      text('Sin valores disponibles para los años comparados', boxX + 0.25, boxY + 0.8, boxW - 0.5, 0.6, { fontSize: 12, align: 'center', color: C.muted });
      return;
    }
    const originX = boxX + 0.07, originY = boxY + 0.53, sx = (boxW - 0.14) / 640, sy = 1.12 / 318;
    const graphRect = (x: number, y: number, w: number, h: number, color: string, transparency = 0) => rect(originX + x * sx, originY + y * sy, w * sx, h * sy, color, transparency);
    const graphText = (value: string, x: number, baseline: number, color: string, bold = false, size = 15) =>
      text(value, originX + (x - 25) * sx, originY + (baseline - size) * sy, 50 * sx, 20 * sy, {
        color, bold, fontSize: Math.max(7, size * sy * 72), align: 'center', breakLine: false,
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
