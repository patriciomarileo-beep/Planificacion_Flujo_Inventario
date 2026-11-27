import type pptxgen from 'pptxgenjs';
import type { ReportingPresentation } from './reporting-presentation-model';
import { MONTHS } from '../compartido/demo-data';
import { formatPlanningMoney } from '../compartido/planning-number-format';

/** Mirrors Compras por colección, including every class and selected month. */
export function addOverviewPurchases(pptx: pptxgen, page: pptxgen.Slide, model: ReportingPresentation) {
  const x = 0.6, y = 4.18, width = 7.28;
  const purchase = model.purchases, summary = purchase.summary;
  const money = (value: number | null) => value === null ? '—' : formatPlanningMoney(value, model.moneyDecimals);
  const text = (value: string, left: number, top: number, w: number, h: number, options: pptxgen.TextPropsOptions = {}) =>
    page.addText(value, { x: left, y: top, w, h, fontFace: 'Arial', fontSize: 9, margin: 0, color: '18324F', lang: 'es-CL', ...options });
  page.addShape(pptx.ShapeType.rect, { x, y, w: width, h: 0.28, line: { transparency: 100 }, fill: { color: '23384F' } });
  text('Plan de compras · Compras por colección', x + 0.11, y + 0.045, width - 0.22, 0.19, { bold: true, color: 'FFFFFF', fontSize: 10 });
  if (!summary) {
    text(purchase.message ?? 'Sin compras por colección para los filtros seleccionados.', x + 0.12, y + 0.5, width - 0.24, 0.6, { color: '61748A', fontSize: 10 });
    return;
  }
  const period = `${MONTHS[purchase.months[0] - 1]}–${MONTHS[purchase.months.at(-1)! - 1]} ${model.year}`;
  text(`${purchase.collection} · ${period} · ${model.brand} · ${model.classLabel} · MM CLP`, x + 0.05, y + 0.36, width - 0.1, 0.18, { color: '61748A', fontSize: 8.5 });
  const dense = summary.rows.length > 4;
  const metricsY = y + 0.63, metricsH = dense ? 0.32 : 0.42;
  const metrics = [
    { label: 'Compra total del período', value: summary.total.total },
    { label: 'Aprobado', value: summary.total.approved },
    { label: 'A pedir', value: summary.total.toOrder },
  ];
  metrics.forEach((metric, index) => {
    const left = x + index * (width + 0.1) / 3, w = (width - 0.2) / 3;
    page.addShape(pptx.ShapeType.roundRect, { x: left, y: metricsY, w, h: metricsH,
      line: { color: 'DCE5EF', width: 0.5 }, fill: { color: 'F4F7FB' } });
    text(metric.label, left + 0.08, metricsY + 0.035, w - 0.16, 0.12, { fontSize: 7.5, color: '61748A' });
    text(`${money(metric.value)} MM CLP`, left + 0.08, metricsY + 0.16, w - 0.16, dense ? 0.12 : 0.19, { fontSize: dense ? 10 : 12, bold: true, color: '164A7B' });
  });

  const tableY = metricsY + metricsH + 0.1, availableH = 6.85 - tableY;
  const rows = [...summary.rows, summary.total];
  const labelWidth = 1.2, numberWidth = (width - labelWidth) / (purchase.months.length + 4);
  const headerH = 0.29, rowH = Math.min(0.3, (availableH - headerH) / rows.length);
  const fontSize = Math.min(purchase.months.length > 6 ? 9 : 10.5, (rowH * 72 - 2) / 1.2);
  const fitFont = (value: string, cellWidth: number, height: number, preferred: number, wrap = false, characterWidth = 0.6) => {
    let font = preferred;
    while (font > 2.5) {
      const lines = wrap ? Math.max(1, Math.ceil(value.length * font * characterWidth / (cellWidth * 72 - 4))) : 1;
      if (value.length * font * characterWidth <= (cellWidth * 72 - 4) * lines && lines * font * 1.2 <= height * 72 - 2) break;
      font -= 0.25;
    }
    return font;
  };
  const labels = ['Clase', 'Adelanto', ...purchase.months.map(month => `${MONTHS[month - 1]}-${String(model.year).slice(-2)}`), 'TTL', 'Aprobado', 'A pedir'];
  const header: pptxgen.TableCell[] = labels.map((label, index) => ({ text: label, options: {
    bold: true, color: 'FFFFFF', fill: { color: '003B71' }, align: index ? 'right' : 'left',
    fontSize: fitFont(label, index ? numberWidth : labelWidth, headerH, 8.5, false, 0.65),
  } }));
  const tableRows: pptxgen.TableRow[] = [header, ...rows.map(row => {
    const total = row === summary.total;
    const label = total ? row.label : row.label.charAt(0) + row.label.slice(1).toLocaleLowerCase('es');
    return [{ text: label, options: { bold: total, color: total ? '164A7B' : '18324F',
      fill: { color: total ? 'E5F0FC' : 'FFFFFF' }, fontSize: fitFont(label, labelWidth, rowH, Math.min(9.5, fontSize), true, 0.52) } },
      ...[row.advance, ...row.values, row.total, row.approved, row.toOrder].map((value, index) => ({ text: money(value), options: {
        align: 'right' as const, bold: total || index === purchase.months.length + 1 || index === purchase.months.length + 3,
        color: index === 0 || index === purchase.months.length + 2 ? '61748A' : '164A7B',
        fill: { color: index === purchase.months.length + 3 ? 'E5F0FC' : total || index === purchase.months.length + 1 ? 'F0F6FD' : 'FFFFFF' },
        fontSize: fitFont(money(value), numberWidth, rowH, fontSize),
      } }))];
  })];
  page.addTable(tableRows, { x, y: tableY, w: width, colW: [labelWidth, ...Array(purchase.months.length + 4).fill(numberWidth)],
    rowH: [headerH, ...rows.map(() => rowH)], fontFace: 'Arial', fontSize, color: '18324F',
    margin: [1, 2, 1, 2], border: { color: 'DCE5EF', pt: 0.4 }, valign: 'middle', autoPage: false });
}
