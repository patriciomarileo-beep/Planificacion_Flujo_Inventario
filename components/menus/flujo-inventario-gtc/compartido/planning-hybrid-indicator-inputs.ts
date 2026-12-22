import { hybridInventoryCalendarActive, hybridInventoryStockCalendar } from './planning-hybrid-financial-calendar';
import { hybridReceiptMonth } from './planning-hybrid-compatibility';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { INTERMEDIATE_COMMERCIAL_METHOD, compatibleEstimatedAggregateActual } from './intermediate-commercial-distribution';
import { REPLENISHMENT_METHOD, COVERAGE_REPLENISHMENT_POLICY } from './intermediate-replenishment';
import { inventoryUnits, inventoryMoney } from './inventory-distribution-money';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import { auditedCommercialAbsence } from './commercial-source-absence';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import type { JointReplenishment } from './intermediate-replenishment';
import type { auxiliaryCoverageCosts } from './coverage-cost-horizon';

export interface HybridIndicatorGroup { id: string; gender: string; type: string }
export interface HybridIndicatorMembership { month: number; groupIds: string[]; total: number; partial: boolean; excluded: string[] }
export const hybridIndicatorSnapshot = (s: ObservedPlanningSnapshot | null): boolean =>
    s?.kind === 'hybrid-inventory-planning-2026' && s.hybridStocks?.source.identity.model === 'hybrid';
const q = (n: string | number) => inventoryUnits(n, 9);
export const hybridIndicatorSum = (values: readonly number[]) => Number(inventoryMoney(values.reduce((n,v)=>n+q(v),0n),9));
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const need = (valid: unknown, reason: string) => { if (!valid) throw Error(reason); };

/** Read-only dependencies, not a calculator or an allocator. Every caller specifies its own required window. */
export function hybridIndicatorInputs(s: ObservedPlanningSnapshot, c: JointCommercialDistribution | null,
    d: JointReplenishment | null, scope: GtcHistoryFilters, now: number,
    horizon?: ReturnType<typeof auxiliaryCoverageCosts> | null) {
    need(hybridIndicatorSnapshot(s) && scope.collection === GTC_ALL && scope.gender !== GTC_ALL, 'Contexto híbrido no compatible.');
    validateObservedPlanningSnapshot(s,scope,now);
    const groups = s.study.input.composition.groups.filter(g=>JSON.stringify(g.gender)===scope.gender
        && (scope.type===GTC_ALL || JSON.stringify(g.type)===scope.type));
    need(groups.length>0,'Selección fuera del universo híbrido.');
    const independent=hybridInventoryCalendarActive(s),directStocks=hybridInventoryStockCalendar(s),historical=new Set(s.study.input.months.map(m=>m.month));
    const stocks = new Map<string,number>(), costs = new Map<string,number>();
    const checkedComponents=new Map<string,JointCommercialDistribution['months'][number]>();
    const margins = new Map<string,{value:number;zeros:NonNullable<ReturnType<typeof auditedCommercialAbsence>>[]}>();
    let commercialChecked=false, financialChecked=false, horizonChecked=false;
    function commercial(month: number) {
        need(c,'Falta la fuente comercial del período requerido.');
        if (!commercialChecked) {
            const r=JSON.parse(c!.revision) as unknown[];
            need(c!.brand===s.brand && c!.className===s.className && c!.year===s.year
                && r[0]===INTERMEDIATE_COMMERCIAL_METHOD && r[1]===s.brand && r[2]===s.className && r[3]===s.year && r[4]===s.revision
                && c!.projection?.cutoffMonth===9 && r.at(-1)===c!.projection.policy,'Fuente comercial de otro contexto o revisión.');
            commercialChecked=true;
        }
        const rows=c!.months.filter(m=>m.month===month),m=rows[0];
        need(rows.length===1 && (m.mode==='estimated'||independent&&m.mode==='observed') && ['available','partial'].includes(m.status)
            && (m.origin!=='REAL' || compatibleEstimatedAggregateActual(c!,m)),'Pareja comercial mensual ausente o incompatible.');
        need(new Set(m.allocations.map(g=>g.id)).size===m.allocations.length
            && m.allocations.length===s.study.input.composition.groups.length
            && m.allocations.every(g=>g.id===JSON.stringify([g.gender,g.type]) && s.study.input.composition.groups.some(p=>p.id===g.id)),
        'Granularidad comercial incompatible.');
        return m;
    }
    function allocation(group:HybridIndicatorGroup,month:number,field:'sales'|'cost'){
        const key=JSON.stringify([month,field]);
        let m=checkedComponents.get(key);
        if(!m){
            m=commercial(month);
            const residual=field==='cost'?m.unassignedCost:m.unassignedSales;
            need(m[field]!==null&&residual!==null&&q(residual)>=0n
                && m.allocations.reduce((n,g)=>n+(g[field]===null?0n:q(g[field]!)),0n)+q(residual)===q(m[field]!), 'Componente comercial no conciliado.');
            checkedComponents.set(key,m);
        }
        const rows=m.allocations.filter(g=>g.id===group.id);need(rows.length===1,'Grupo comercial ausente o duplicado.');return rows[0];
    }
    function projectedCost(group:HybridIndicatorGroup,month:number){
        const g=allocation(group,month,'cost');need(g.cost!==null,'Costo proyectado pendiente.');
        const cost=Number(g.cost);need(finite(cost)&&cost>=0,'Costo proyectado inválido.');return{cost,evidence:g.costEvidence};
    }
    function projected(group: HybridIndicatorGroup, month: number) {
        const g=allocation(group,month,'sales'),p=projectedCost(group,month);
        need(g.sales!==null,'Venta proyectada pendiente.');
        const sales=Number(g.sales),cost=p.cost;
        need(finite(sales)&&finite(cost)&&sales>=0&&cost>=0,'Pareja proyectada inválida.');
        return {sales,cost,evidence:p.evidence};
    }
    function stock(group: HybridIndicatorGroup, month: number): number {
        const key=JSON.stringify([group.id,month]),held=stocks.get(key);if(held!==undefined)return held;
        const direct=directStocks?.get(JSON.stringify([s.year,month,group.id]));
        if(direct?.direct!=null){const value=Number(direct.direct);stocks.set(key,value);return value;}
        if(independent?historical.has(month):month<=9){
            const rows=s.study.reconstruction.rows.filter(r=>r.groupId===group.id&&r.month===month);
            need(rows.length===1 && finite(Number(rows[0].closing)) && q(rows[0].closing)>=0n,'Cierre histórico efectivo ausente o incompatible.');
            const n=Number(rows[0].closing);stocks.set(key,n);return n;
        }
        need(d,'Falta el cierre futuro del período requerido.');
        if(!financialChecked){
            const r=JSON.parse(d!.revision) as unknown[],coverage=d!.allocationPolicy==='future-coverage';
            need(d!.brand===s.brand && d!.className===s.className && d!.year===s.year
                && r[0]===REPLENISHMENT_METHOD && r[1]===s.brand && r[2]===s.className && r[3]===s.revision && r[4]===s.fetchedAt
                && r[5]===c?.revision && r[7]==='base-september' && d!.scenario==='base-september' && (independent?d!.independentInventory===true&&d!.lastObservedMonth!==null:d!.lastObservedMonth===9)
                && r[8]===(coverage?30:0) && d!.coverageDays===(coverage?30:0)
                && (!coverage||r[9]===COVERAGE_REPLENISHMENT_POLICY),'Cierre futuro de otro escenario, contexto o revisión.');
            financialChecked=true;
        }
        if(independent){
            const frames=d!.months.filter(m=>m.month===month),m=frames[0],rows=m?.rows.filter(r=>r.id===group.id)??[],r=rows[0];
            const previous=stock(group,month-1),pair=projectedCost(group,month);
            need(frames.length===1&&rows.length===1&&r.state==='provisional'&&r.opening!==null&&r.closing!==null&&r.receipts!==null&&r.cost!==null&&r.adjustments==='0','Cierre efectivo pendiente o incompatible.');
            if(r.receiptOrigin==='direct-conditioned'){
                const proof=hybridReceiptMonth(s.hybridReceipts!.source.context,month,s.hybridReceipts!.source.table.rows.filter(p=>Number(p.ANO)===s.year&&Number(p.MES)===month),s.study.input.composition.groups);
                need(!proof.reason&&proof.direct.get(group.id)===q(r.receipts!),'Recepción directa de otra evidencia.');
            }else need(m.budget!==null&&m.assigned!==null&&m.residual!==null&&q(m.assigned)>=0n&&q(m.residual)>=0n
                &&q(m.assigned)+q(m.residual)===q(m.budget)&&m.rows.reduce((n,p)=>n+(p.receipts===null?0n:q(p.receipts)),0n)===q(m.assigned),'Presupuesto mensual incompatible.');
            need(q(r.opening!)===q(previous)&&q(r.cost!)===q(pair.cost)&&q(r.receipts!)>=0n&&q(r.closing!)>=0n
                &&q(r.opening!)+q(r.receipts!)-q(r.cost!)===q(r.closing!),'Continuidad o identidad financiera incompatible.');
            const value=Number(r.closing);stocks.set(key,value);return value;
        }
        let previous=q(stock(group,9));
        for(let n=10;n<=month;n++){
            const frames=d!.months.filter(m=>m.month===n),m=frames[0];need(frames.length===1,'Mes financiero ausente o duplicado.');
            const rows=m.rows.filter(r=>r.id===group.id),r=rows[0],pair=projectedCost(group,n);
            need(rows.length===1 && r.gender===group.gender && r.type===group.type && r.state==='provisional'
                && r.opening!==null && r.closing!==null && r.receipts!==null && r.cost!==null,'Cierre futuro pendiente o inviable.');
            need(m.budget!==null && m.assigned!==null && m.residual!==null && q(m.assigned)>=0n && q(m.residual)>=0n
                && q(m.assigned)+q(m.residual)===q(m.budget)
                && m.rows.reduce((v,r)=>v+(r.receipts===null?0n:q(r.receipts)),0n)===q(m.assigned),'Presupuesto mensual incompatible.');
            need(q(r.opening!)===previous && q(r.cost!)===q(pair.cost) && q(r.receipts!)>=0n && q(r.closing!)>=0n
                && q(r.opening!)+q(r.receipts!)+q(r.adjustments!)-q(r.cost!)===q(r.closing!), 'Continuidad o identidad financiera incompatible.');
            previous=q(r.closing!);stocks.set(JSON.stringify([group.id,n]),Number(r.closing));
        }
        return Number(inventoryMoney(previous,9));
    }
    function historicalCost(group: HybridIndicatorGroup, month: number, auditedZero?: (id:string,month:number)=>boolean) {
        const points=s.study.input.months.filter(m=>m.month===month),m=points[0],rows=m?.costs.filter(r=>r.groupId===group.id)??[],r=rows[0];
        need(points.length===1 && m.coverage==='complete' && m.commercialRevision===s.sources.commercial.version
            && m.financialRevision===s.sources.financial.version && rows.length===1 && r.value!==null,'Costo histórico ausente o de otra revisión.');
        const value=Number(r.value);need(finite(value)&&(!auditedZero||value>=0),'Costo histórico inválido.');
        const cell=s.study.coverage.cells.find(c=>c.month===month&&c.groupId===group.id);
        const certified=value===0 && r.evidence==='certified-zero' && cell?.kind==='certified-zero' && cell.periodLoadConfirmed===true;
        const provisional=value===0 && r.evidence==='source-zero-provisional' && cell?.kind==='source-audited-zero'
            && s.study.coverage.audit.periods.some(p=>p.year===2026&&p.month===month&&p.state==='passed');
        need(r.evidence==='observed'||certified||provisional&&(!auditedZero||auditedZero(group.id,month)), 'Evidencia histórica insuficiente; ausencia no equivale a cero.');
        return value;
    }
    function cost(group: HybridIndicatorGroup, year: number, month: number, auditedZero?: (id:string,month:number)=>boolean): number {
        const key=JSON.stringify([group.id,year,month,!!auditedZero]),held=costs.get(key);if(held!==undefined)return held;
        let value:number;
        if(year===2026){
            if(independent?c?.months.find(m=>m.month===month)?.mode==='observed':month<=9)value=historicalCost(group,month,auditedZero);
            else {const p=projectedCost(group,month);need(p.cost>0 || p.evidence?.kind==='certified-zero'&&p.evidence.revision===c!.revision&&!!p.evidence.reference,
                'Costo futuro cero sin certificación compatible.');value=p.cost;}
        }else{
            need(year===2027&&horizon,'Falta el horizonte de costos requerido.');
            if(!horizonChecked){const r=JSON.parse(horizon!.revision) as unknown[];need(r[1]===s.revision&&r[2]===c?.revision,'Horizonte auxiliar de otra revisión.');horizonChecked=true;}
            const frames=horizon!.frames.filter(m=>m.year===year&&m.month===month),f=frames[0],rows=f?.allocations.filter(g=>g.id===group.id)??[];
            need(frames.length===1 && f.method!=='pending' && rows.length===1 && rows[0].cost!==null,'Costo auxiliar ausente o incompatible.');
            value=Number(rows[0].cost);need(finite(value)&&value>=0,'Costo auxiliar inválido.');
        }
        costs.set(key,value);return value;
    }
    function margin(group: HybridIndicatorGroup, month:number){
        const key=JSON.stringify([group.id,month]),held=margins.get(key);if(held)return held;
        if(independent?c?.months.find(m=>m.month===month)?.mode!=='observed':month>9){const p=projected(group,month),value={value:p.sales-p.cost,zeros:[] as NonNullable<ReturnType<typeof auditedCommercialAbsence>>[]};margins.set(key,value);return value;}
        const raw=s.commercial.filter(r=>r.year===2026&&r.month===month&&JSON.stringify([r.gender,r.type])===group.id);
        const zero=!raw.length?auditedCommercialAbsence(s,scope,group.id,month,now):null;
        if(zero){const value={value:0,zeros:[zero]};margins.set(key,value);return value;}
        need(raw.length>0 && new Set(raw.map(r=>r.collection)).size===raw.length && raw.every(r=>Number.isSafeInteger(r.records)&&r.records>0
            &&r.invalidSales===0&&r.invalidCost===0&&finite(r.sales)&&finite(r.cost)),'Margen comercial histórico ausente o incompatible.');
        const value={value:raw.reduce((n,r)=>n+r.sales!-r.cost!,0),zeros:[] as NonNullable<ReturnType<typeof auditedCommercialAbsence>>[]};margins.set(key,value);return value;
    }
    const provenance='Stocks efectivos del híbrido, con procedencia directa o de respaldo conservada. Fuente complementaria '+s.hybridStocks!.source.table.table
        +' · revisión '+s.hybridStocks!.source.table.revision+'. Las incorporaciones TBX mantienen las hipótesis CLP, cierre mensual, valorización y aditividad pendientes de confirmar. '
        +(independent?'Cierres directos compatibles por mes; solo los saldos sin respaldo directo se proyectan desde el último cierre efectivo.':'Los cierres futuros son simulados desde septiembre efectivo; no inventario observado certificado.');
    return {groups,stock,cost,margin,provenance};
}

/** A member is included in both numerator and denominator for the entire requested window. */
export function hybridIndicatorCohort<T>(groups: readonly HybridIndicatorGroup[], month:number, read:(group:HybridIndicatorGroup)=>T){
    const members:Array<{group:HybridIndicatorGroup;value:T}>=[],excluded:string[]=[];
    for(const group of groups)try{members.push({group,value:read(group)});}catch(error){excluded.push(group.gender+'/'+group.type+': '+(error instanceof Error?error.message:'Dato incompatible.'));}
    const membership:HybridIndicatorMembership={month,groupIds:members.map(m=>m.group.id),total:groups.length,partial:members.length!==groups.length,excluded};
    return {members,membership};
}
