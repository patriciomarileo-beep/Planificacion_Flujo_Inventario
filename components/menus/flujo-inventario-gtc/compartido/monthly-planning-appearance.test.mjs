import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const v1=read('../../flujo-inventario/compartido/flujo-inventario.module.css');
const css=read('./monthly-planning-appearance.module.css').split('/* F.4.3:')[0],grid=read('./monthly-planning-grid.tsx');
const block=(text,selector)=>{const start=text.startsWith(selector+' {')?0:text.indexOf('\n'+selector+' {');assert.ok(start>=0,'Missing selector '+selector);return text.slice(text.indexOf('{',start)+1,text.indexOf('}',start));};
const declaration=(text,property)=>{text=text.replace(/\/\*[\s\S]*?\*\//g,'');const m=text.match(new RegExp('(?:^|;)\\s*'+property+'\\s*:\\s*([^;]+);'));assert.ok(m,'Missing '+property);return m[1].trim();};
const same=(source,target,props)=>props.forEach(p=>assert.equal(declaration(target,p),declaration(source,p),p));
test('sheet reuses V1 monthlySheet declarations and its later effective panel border',()=>{
 const target=block(css,'.monthlySheet2026.monthlySheet2026');
 same(block(v1,'.monthlySheet'),target,['container','padding','border-radius','background','box-shadow']);
 const override=v1.slice(v1.indexOf('.module :is(.monthlySheet,'));same(override.slice(override.indexOf('{')+1,override.indexOf('}')),target,['border']);
 assert.equal(declaration(block(css,'@media (max-width: 680px)').slice(block(css,'@media (max-width: 680px)').indexOf('{')+1),'padding'),'12px 8px 8px');
});
test('frame reuses original border, radius and dimensions without importing V1 overflow or cards',()=>{
 same(block(v1,'.planScroll'),block(css,'.monthlyFrame2026.monthlyFrame2026'),['width','min-width','border','border-radius']);
 assert.doesNotMatch(css,/overflow(?:-x|-y)?\s*:|@container|display:\s*(?:grid|none)|grid-template/);
});
test('monthly and semester header colors and typography come directly from original V1 selectors',()=>{
 same(block(v1,'.planTable thead th'),block(css,'.monthlyHeaderTable2026.monthlyHeaderTable2026 thead th'),['padding-block','background','color','text-align']);
 same(block(v1,'.planTable .planSemesterHeading > th'),block(css,'.monthlyHeaderTable2026.monthlyHeaderTable2026 thead .semesterHeading > th'),['height','padding-block','background','color','font-size','font-weight','text-align']);
 same(block(v1,'.planMonthHeading'),block(css,'.monthHeading.monthHeading'),['flex-wrap','gap','font-size','font-weight','letter-spacing']);
});
test('semester and annual header treatments match V1 without targeting body totals',()=>{
 same(block(v1,'.planTable thead th.planSemesterCell'),block(css,'.monthlyHeaderTable2026.monthlyHeaderTable2026 thead th.semesterTotal'),['background','color']);
 same(block(v1,'.planTable thead th.planAnnualCell'),block(css,'.monthlyHeaderTable2026.monthlyHeaderTable2026 thead th.annualHeading'),['background','color']);
 assert.doesNotMatch(css,/tbody|\.plan(?:Sales|Closing|Days|Negative|Group)|data-month-origin|data-origin-data/);
});
test('second sticky header row follows the source semester height and January is not pinned over the concept column',()=>{
 assert.equal(declaration(block(css,'.monthlyHeaderTable2026.monthlyHeaderTable2026 thead .monthsHeading > th'),'top'),declaration(block(v1,'.planTable .planSemesterHeading > th'),'height'));
 assert.equal(declaration(block(css,'.monthlyHeaderTable2026.monthlyHeaderTable2026 thead .monthsHeading > th:first-child'),'left'),'auto');
 const concept=block(css,'.monthlyHeaderTable2026.monthlyHeaderTable2026 thead th.conceptHeading');assert.equal(declaration(concept,'left'),'0');assert.equal(declaration(concept,'top'),'0');
});
test('appearance requires explicit opt-in, 2026 and class mode; other consumers retain the original header',()=>{
 assert.match(grid,/props.appearance === 'patricio-2026' && year === 2026 && props.mode === 'class'/);
 assert.match(grid,/!styled && <th scope="col">Concepto/);assert.match(grid,/column.kind === 'year'\) return styled \? null : <th/);
 assert.match(grid,/rowSpan=\{2\}/);assert.match(grid,/scope="colgroup" colSpan=\{group.count\}/);
 assert.doesNotMatch(grid,/from ['"].*flujo-inventario\/(?:planificacion|proyecciones)\//);
});
test('only authorized callers opt in, excluding Collection, local plans, reconstruction and 2027',()=>{
 const general=read('../planificacion/flujo-inventario-gtc-planificacion.tsx'),intermediate=read('./intermediate-planning-sheet.tsx');
 assert.match(general,/appearance=\{year === 2026 && props.historicalRatioScope\?\.year === 2026 && !reconstruction && !local && !prepared \? 'patricio-2026' : undefined\}/);
 assert.match(intermediate,/appearance=\{scope.year === 2026 && scope.collection === GTC_ALL && scope.gender !== GTC_ALL \? 'patricio-2026' : undefined\}/);
});

test('scrolling headers keep the exact original 11px cap on narrow viewports and retain original total borders/weights',()=>{
 const semester=block(css,'.monthlyHeaderTable2026.monthlyHeaderTable2026 thead th.semesterTotal');
 const annual=block(css,'.monthlyHeaderTable2026.monthlyHeaderTable2026 thead th.annualHeading');
 for(const target of[semester,annual])assert.equal(declaration(target,'font-size'),'11px');
 assert.match(declaration(block(v1,'.planTable th.planSemesterCell'),'font-size'),/^min\(11px,/);
 same(block(v1,'.planTable td.planSemesterCell, .planTable th.planSemesterCell'),semester,['border-left','font-weight']);
 same(block(v1,'.planTable td.planAnnualCell, .planTable th.planAnnualCell'),annual,['border-left','font-weight']);
});
