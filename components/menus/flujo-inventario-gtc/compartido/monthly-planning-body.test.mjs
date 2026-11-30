import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const v1=read('../../flujo-inventario/compartido/flujo-inventario.module.css'),css=read('./monthly-planning-appearance.module.css'),grid=read('./monthly-planning-grid.tsx');
const block=(text,selector)=>{const start=text.startsWith(selector+' {')?0:text.indexOf('\n'+selector+' {');assert.ok(start>=0,'Missing selector '+selector);return text.slice(text.indexOf('{',start)+1,text.indexOf('}',start));};
const prop=(text,name)=>{text=text.replace(/\/\*[\s\S]*?\*\//g,'');const m=text.match(new RegExp('(?:^|;)\\s*'+name+'\\s*:\\s*([^;]+);'));assert.ok(m,'Missing '+name);return m[1].trim();};
const same=(a,b,keys)=>keys.forEach(k=>assert.equal(prop(a,k),prop(b,k),k));
const table='.monthlyHeaderTable2026.monthlyHeaderTable2026';
test('financial table uses original V1 typography without changing formatter precision',()=>{
 same(block(v1,'.planTable'),block(css,table),['background','color','font-size','font-weight','line-height','font-variant-numeric']);
 same(block(v1,'.planTable tbody td[data-planning-cell]'),block(css,table+' tbody td:not([colspan])'),['padding-inline','font-size','line-height','letter-spacing']);
 assert.match(grid,/formatPlanningMoney\(cell.value!, financialDaysDisplay \? moneyDecimals : 2\)/);
});
test('cell dividers, padding and units are copied from the original source',()=>{
 same(block(v1,'.planTable th, .planTable td'),block(css,table+' :is(th, td)'),['padding','border-right','border-bottom','text-align','vertical-align','white-space','overflow-wrap']);
 same(block(v1,'.planTable small'),block(css,table+' small'),['margin-top','color','font-size','font-weight','line-height']);
});
test('all three financial bands preserve original class declarations and icon dimensions',()=>{
 const pairs=[['.planGroup','.financialGroupBand'],['.planGroupHeading','.financialGroupHeading'],['.planGroupTitle','.financialGroupTitle'],['.planGroupIcon','.financialGroupIcon'],['.planGroupDescription','.financialGroupDescription']];
 for(const[a,b]of pairs){const source=block(v1,a).trim().replace(/\s+/g,' '),target=block(css,b).trim().replace(/\s+/g,' ');assert.equal(target,source,b);}
 same(block(v1,'.planTable tbody .planGroup > th'),block(css,table+' tbody .financialGroupBand > th'),['padding','border-block','border-left','background','color','text-align']);
 assert.match(grid,/TrendingUp/);assert.match(grid,/Package/);assert.match(grid,/ChartNoAxesCombined/);assert.match(grid,/<Icon size=\{17\} strokeWidth=\{1.8\}/);
 assert.match(grid,/row.groupStart \|\| row.id === 'financial-days'/);assert.match(grid,/group=\{row.groupStart \?\? 'ratios'\}/);
});
test('stock and total-period styles preserve V1 signed values and exact color/weight declarations',()=>{
 same(block(v1,'.planTable .planClosing th, .planTable .planClosing td'),block(css,table+' [data-financial-concept=closing] > *'),['border-top','border-bottom','background','color','font-weight']);
 same(block(v1,'.planTable td.planSemesterCell, .planTable th.planSemesterCell'),block(css,table+' tbody td[data-semester]'),['background','font-weight','border-left']);
 same(block(v1,'.planTable td.planAnnualCell, .planTable th.planAnnualCell'),block(css,table+' tbody td[data-annual]'),['background','color','font-weight','border-left']);
 same(block(v1,'.planTable .planNegative'),block(css,table+' [data-financial-negative=true]'),['color','background']);
});
test('gray requires observed commercial availability and never marks a whole October column',()=>{
 assert.match(css,/data-financial-concept=sales\] > td\[data-availability=observed\]/);assert.match(css,/data-financial-concept=cost\] > td\[data-availability=observed\]/);
 assert.doesNotMatch(css,/col\[data-month-origin|data-origin-data|nth-child.*REAL/);
});
test('full pending labels override legacy inline truncation only inside the authorized skin',()=>{
 const pending=block(css,table+' [data-financial-empty] [data-financial-value]');
 assert.equal(prop(pending,'white-space'),'normal !important');assert.equal(prop(pending,'overflow'),'visible !important');assert.equal(prop(pending,'text-overflow'),'clip !important');
 assert.match(grid,/data-financial-empty=\{financialAppearance && !valid \|\| undefined\}/);
});
test('layout adapts to actual formatted content and remains a table rather than mobile cards',()=>{
 assert.equal(prop(block(css,table),'table-layout'),'auto');assert.equal(prop(block(css,table),'min-width'),'1120px');
 assert.doesNotMatch(css,/@container|display:\s*(?:grid|none)|grid-template/);
});
