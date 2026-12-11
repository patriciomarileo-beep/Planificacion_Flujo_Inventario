import { absInventory, inventoryApportion, inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import type { InventoryAmount } from './inventory-distribution-money';

export interface ObservedInventoryContext {
  brand: string; className: string; year: 2026; poolKey: string; scenarioKey: string; unit: string;
  financialRevision: string; commercialRevision: string;
}
export interface InventoryGroup { id: string; gender: string; type: string }
export interface HistoricalCostRow { groupId: string; cost: InventoryAmount }
export interface HistoricalInventoryWindow {
  year: 2024 | 2025 | 2026; months: readonly number[]; comparisonKey: string; sourceRevision: string;
  coverage: 'complete' | 'partial' | 'unknown'; coverageReference: string;
  /** Same raw source, scope, valuation and window for the complete group universe and control. */
  parentCost: InventoryAmount; rows: readonly HistoricalCostRow[];
}
export interface InventoryCompositionInput {
  context: ObservedInventoryContext; amountDecimals: number; groups: readonly InventoryGroup[];
  windows: readonly HistoricalInventoryWindow[];
  /** An explicit decision, not an automatic 50/50 average. */
  method: 'pooled-costs' | 'single-window' | 'retrospective-costs' | 'matched-retrospective-pooled-costs'; rationale: string;
  retrospectiveReference?: string;
}
export interface InventoryIssue { code: string; message: string; month?: number; groupId?: string; amount?: string }
export interface InventoryComposition {
  status: 'ready' | 'incomplete-data' | 'invalid-input'; context: ObservedInventoryContext; amountDecimals: number;
  method: InventoryCompositionInput['method']; rationale: string; informationTiming: 'before-2026' | 'retrospective-2026'; windows: readonly HistoricalInventoryWindow[];
  denominator: string | null; groups: (InventoryGroup & { numerator: string; denominator: string; share: number })[];
  issues: InventoryIssue[];
}
const nonempty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
function validContext(c: ObservedInventoryContext): boolean {
  return !!c && c.year === 2026 && ['brand', 'className', 'poolKey', 'scenarioKey', 'unit', 'financialRevision', 'commercialRevision']
    .every(k => nonempty(c[k as keyof ObservedInventoryContext]));
}
export function buildInventoryComposition(input: InventoryCompositionInput): InventoryComposition {
  const issues: InventoryIssue[] = [];
  const result: InventoryComposition = { status: 'invalid-input', context: { ...input.context }, amountDecimals: input.amountDecimals,
    method: input.method, rationale: input.rationale, informationTiming: input.method.includes('retrospective') ? 'retrospective-2026' : 'before-2026', windows: structuredClone(input.windows), denominator: null, groups: [], issues };
  try {
    if (!validContext(input.context) || !nonempty(input.rationale)) throw Error('Context and historical rationale are required');
    inventoryUnits(0, input.amountDecimals);
    if (!input.groups.length || input.groups.some(g => !nonempty(g.id) || !nonempty(g.gender) || !nonempty(g.type))
      || new Set(input.groups.map(g => g.id)).size !== input.groups.length
      || new Set(input.groups.map(g => JSON.stringify([g.gender, g.type]))).size !== input.groups.length) throw Error('Invalid joint group universe');
    if (!['single-window', 'pooled-costs', 'retrospective-costs', 'matched-retrospective-pooled-costs'].includes(input.method) || !input.windows.length
      || (input.method === 'single-window' && input.windows.length !== 1)
      || (input.method === 'retrospective-costs' && (input.windows.length !== 1 || !nonempty(input.retrospectiveReference)))
      || (input.method === 'matched-retrospective-pooled-costs' && (!nonempty(input.retrospectiveReference) || input.windows.length !== 3 || ![2024,2025,2026].every(year=>input.windows.some(w=>w.year===year))))) throw Error('Invalid historical method');
    const signatures = new Set<string>(), numerators = new Map(input.groups.map(g => [g.id, 0n]));
    let total = 0n;
    for (const w of input.windows) {
      if (!(input.method === 'retrospective-costs' ? w.year === 2026 : input.method==='matched-retrospective-pooled-costs' ? [2024,2025,2026].includes(w.year) : [2024, 2025].includes(w.year)) || !w.months.length || w.months.some(m => !Number.isInteger(m) || m < 1 || m > 12)
        || new Set(w.months).size !== w.months.length || !nonempty(w.sourceRevision) || !nonempty(w.coverageReference)
        || !nonempty(w.comparisonKey) || w.sourceRevision !== input.context.commercialRevision) throw Error('Invalid historical window or provenance');
      if (signatures.has(String(w.year))) throw Error('Overlapping or repeated historical year');
      signatures.add(String(w.year));
      const first = input.windows[0];
      if (w.comparisonKey !== first.comparisonKey || w.sourceRevision !== first.sourceRevision
        || [...w.months].sort((a,b)=>a-b).join(',') !== [...first.months].sort((a,b)=>a-b).join(',')) throw Error('Historical windows have incompatible scope, valuation, revision or seasonal coverage');
      if (w.coverage !== 'complete') { issues.push({ code: 'historical-coverage', message: 'Historical coverage is not complete: ' + w.year }); continue; }
      if (w.parentCost === null || w.rows.some(r => r.cost === null)) { issues.push({ code: 'missing-historical-cost', message: 'Historical costs are missing: ' + w.year }); continue; }
      const seen = new Set<string>(); let sum = 0n;
      for (const row of w.rows) {
        if (!numerators.has(row.groupId) || seen.has(row.groupId)) throw Error('Unknown or repeated historical group');
        seen.add(row.groupId);
        const amount = inventoryUnits(row.cost, input.amountDecimals);
        if (amount < 0n) throw Error('Negative net historical weight; signed raw rows must be aggregated without clipping');
        numerators.set(row.groupId, numerators.get(row.groupId)! + amount); sum += amount;
      }
      if (sum !== inventoryUnits(w.parentCost, input.amountDecimals) || sum <= 0n) throw Error('Historical denominator does not conserve the complete parent');
      total += sum;
    }
    if (issues.length) { result.status = 'incomplete-data'; return result; }
    if (total <= 0n) throw Error('No positive historical denominator');
    result.denominator = inventoryMoney(total, input.amountDecimals);
    result.groups = [...input.groups].sort((a,b)=>a.id < b.id ? -1 : 1).map(g => {
      const value = numerators.get(g.id)!;
      return { ...g, numerator: inventoryMoney(value, input.amountDecimals), denominator: result.denominator!,
        share: Number(value * 1_000_000_000_000_000n / total) / 1_000_000_000_000_000 };
    });
    for (const g of result.groups) if (inventoryUnits(g.numerator, input.amountDecimals) === 0n)
      issues.push({ code: 'missing-participation', groupId: g.id, message: 'Group has no positive participation in the joint historical composition' });
    result.status = issues.length ? 'incomplete-data' : 'ready';
    return result;
  } catch (error) { issues.push({ code: 'invalid-composition', message: error instanceof Error ? error.message : 'Invalid composition' }); return result; }
}

export interface InventoryAssignmentBound { groupId: string; minimum: InventoryAmount; maximum: InventoryAmount }
export interface ObservedInventoryMonth {
  month: number; financialRevision: string; commercialRevision: string;
  coverage: 'complete' | 'partial' | 'unknown'; coverageReference: string;
  receipts: InventoryAmount; adjustments: InventoryAmount;
  /** Reconciliation-only controls may be unknown; never synthesize published subgroup balances. */
  financialCost: InventoryAmount;
  publishedOpening: InventoryAmount; publishedClosing: InventoryAmount;
  /** Each cost is observed (including signed returns), or an independently evidenced zero. */
  costs: readonly { groupId: string; value: InventoryAmount; evidence: 'observed' | 'certified-zero' | 'source-zero-provisional' | 'missing'; reference: string }[];
  parentObservedCost: InventoryAmount;
  receiptBounds: readonly InventoryAssignmentBound[];
  /** An explicit independent financial anchor starts a new optimization block. Never a receipt. */
  anchor?: { opening: InventoryAmount; reference: string };
}
export interface ObservedInventoryInput {
  scope?: 'full-parent' | 'conditional-cohort';
  context: ObservedInventoryContext; composition: InventoryComposition; amountDecimals: number;
  opening: InventoryAmount; openingReference: string; openingBounds: readonly InventoryAssignmentBound[];
  /** Required justification for allowed assignment ranges; no unbounded automatic business approval. */
  redistributionReference: string;
  months: readonly ObservedInventoryMonth[];
}
export interface ObservedInventoryRow {
  month: number; groupId: string; gender: string; type: string;
  opening: string; receipts: string; adjustments: string; observedCost: string; closing: string;
  preferredOpening: string; preferredReceipts: string; openingDifference: string; receiptDifference: string;
  origin: { opening: 'estimated-historical' | 'redistributed-by-constraint' | 'calculated' | 'direct-conditioned'; receipts: 'estimated-historical' | 'redistributed-by-constraint';
    adjustments: 'attributed-financial-residual' | 'calculated-source-residual'; cost: 'observed' | 'certified-zero' | 'source-zero-provisional'; closing: 'calculated' | 'direct-conditioned' };
  anchor: string | null;
  originalShare: number; openingShare: number | null; receiptShare: number | null;
}
export interface InventoryMonthControl {
  month: number; opening: string; receipts: string; adjustments: string; observedCost: string; closing: string;
  publishedOpening: string | null; publishedClosing: string | null; difference: string | null; commercialMinusFinancialCost: string | null;
  sourceEquationDifference: string | null; anchorDifference: string | null;
  reconciled: boolean;
}
export interface ObservedInventoryResult {
  status: 'feasible' | 'unreconciled' | 'infeasible' | 'incomplete-data' | 'invalid-input'; simulation: true;
  method: 'bounded-historical-l1-v1' | 'hybrid-current-direct-stocks-v1'; scope: 'full-parent' | 'conditional-cohort'; context: ObservedInventoryContext; amountDecimals: number;
  rows: ObservedInventoryRow[]; controls: InventoryMonthControl[]; issues: InventoryIssue[];
  objectiveDeviation: string | null; unfulfilled: string | null;
  /** Counterfactual historical deficits are diagnostics, never accepted stock balances. */
  historicalDeficits: { month: number; groupId: string; amount: string }[];
}
interface Edge { to: number; reverse: number; capacity: bigint; initial: bigint; cost: number }
class InventoryFlow {
  edges: Edge[][] = []; balances: bigint[] = [];
  node() { this.edges.push([]); this.balances.push(0n); return this.edges.length - 1; }
  edge(from: number, to: number, capacity: bigint, cost = 0): Edge {
    if (capacity < 0n) throw Error('Negative flow capacity');
    const a = { to, reverse: this.edges[to].length, capacity, initial: capacity, cost };
    const b = { to: from, reverse: this.edges[from].length, capacity: 0n, initial: 0n, cost: -cost };
    this.edges[from].push(a); this.edges[to].push(b); return a;
  }
  solve(): { missing: bigint; unsatisfied: { node: number; amount: bigint }[] } {
    const source = this.node(), sink = this.node(); let required = 0n;
    const demands: { node: number; edge: Edge }[] = [];
    for (let n = 0; n < source; n++) {
      const balance = this.balances[n];
      if (balance > 0n) { this.edge(source, n, balance); required += balance; }
      if (balance < 0n) demands.push({ node: n, edge: this.edge(n, sink, -balance) });
    }
    let sent = 0n;
    // Successive shortest augmenting paths; Bellman-Ford supports reverse residual arcs.
    while (sent < required) {
      const distance = Array(this.edges.length).fill(Infinity) as number[], previous = Array(this.edges.length).fill(null) as ({ node: number; edge: number } | null)[];
      distance[source] = 0;
      for (let pass = 0; pass < this.edges.length - 1; pass++) {
        let changed = false;
        for (let u = 0; u < this.edges.length; u++) if (distance[u] !== Infinity) {
          for (let e = 0; e < this.edges[u].length; e++) {
            const arc = this.edges[u][e];
            if (arc.capacity > 0n && distance[u] + arc.cost < distance[arc.to]) {
              distance[arc.to] = distance[u] + arc.cost; previous[arc.to] = { node: u, edge: e }; changed = true;
            }
          }
        }
        if (!changed) break;
      }
      if (!previous[sink]) break;
      let amount = required - sent;
      for (let v = sink; v !== source;) { const p = previous[v]!; const edge = this.edges[p.node][p.edge]; if (edge.capacity < amount) amount = edge.capacity; v = p.node; }
      for (let v = sink; v !== source;) { const p = previous[v]!; const edge = this.edges[p.node][p.edge]; edge.capacity -= amount; this.edges[v][edge.reverse].capacity += amount; v = p.node; }
      sent += amount;
    }
    return { missing: required - sent, unsatisfied: demands.filter(d => d.edge.capacity > 0n).map(d => ({ node: d.node, amount: d.edge.capacity })) };
  }
}
function assignment(flow: InventoryFlow, from: number, to: number, preferred: bigint, bound: InventoryAssignmentBound, decimals: number) {
  if (bound.minimum === null || bound.maximum === null) throw Error('Missing explicit allocation bounds');
  const lower = inventoryUnits(bound.minimum, decimals), upper = inventoryUnits(bound.maximum, decimals);
  if (lower < 0n || upper < lower) throw Error('Invalid allocation bounds');
  flow.balances[from] -= lower; flow.balances[to] += lower;
  const cheap = preferred > lower ? (preferred < upper ? preferred : upper) - lower : 0n;
  const a = flow.edge(from, to, cheap), b = flow.edge(from, to, upper - lower - cheap, 1);
  return () => lower + a.initial - a.capacity + b.initial - b.capacity;
}
function sameContext(a: ObservedInventoryContext, b: ObservedInventoryContext): boolean {
  return ['brand','className','year','poolKey','scenarioKey','unit','financialRevision','commercialRevision'].every(key => a[key as keyof typeof a] === b[key as keyof typeof b]);
}
function boundMap(bounds: readonly InventoryAssignmentBound[], ids: readonly string[]): Map<string, InventoryAssignmentBound> {
  const map = new Map(bounds.map(b => [b.groupId, b]));
  if (bounds.length !== ids.length || map.size !== ids.length || ids.some(id => !map.has(id))) throw Error('Allocation bounds must cover exactly the complete sibling universe');
  return map;
}
/** Observed costs never enter an allocation decision. Only estimated opening and positive receipts can change. */
export function reconstructObservedInventory(input: ObservedInventoryInput): ObservedInventoryResult {
  const result: ObservedInventoryResult = { status: 'invalid-input', simulation: true, method: 'bounded-historical-l1-v1', scope: input.scope??'full-parent', context: { ...input.context }, amountDecimals: input.amountDecimals,
    rows: [], controls: [], issues: [], objectiveDeviation: null, unfulfilled: null, historicalDeficits: [] };
  const d = input.amountDecimals, money = (n: bigint) => inventoryMoney(n, d);
  try {
    if(input.scope!==undefined&&!['full-parent','conditional-cohort'].includes(input.scope))throw Error('Invalid reconstruction scope');
    if (!validContext(input.context) || !sameContext(input.context, input.composition.context) || d !== input.composition.amountDecimals)
      throw Error('Composition and financial context, unit or revision are incompatible');
    if (input.composition.status !== 'ready') { result.status = input.composition.status; result.issues.push(...input.composition.issues); return result; }
    if (!nonempty(input.openingReference) || !nonempty(input.redistributionReference)) throw Error('Opening provenance and redistribution justification are required');
    const groups = input.composition.groups, ids = groups.map(g => g.id), weights = groups.map(g => ({ id: g.id, cost: inventoryUnits(g.numerator, d) }));
    if (!groups.length || weights.some(w => w.cost <= 0n) || weights.reduce((s,w)=>s+w.cost,0n) !== inventoryUnits(input.composition.denominator, d)) throw Error('Invalid complete composition');
    const openingBounds = boundMap(input.openingBounds, ids);
    if (!input.months.length) { result.status = 'incomplete-data'; result.issues.push({ code: 'no-observed-months', message: 'No observed months supplied' }); return result; }
    for (let i = 0; i < input.months.length; i++) {
      const month = input.months[i];
      if (!Number.isInteger(month.month) || month.month < 1 || month.month > 12 || (i > 0 && month.month !== input.months[i-1].month + 1)) throw Error('Observed months must be unique and consecutive');
      if (month.financialRevision !== input.context.financialRevision || month.commercialRevision !== input.context.commercialRevision) throw Error('Incompatible monthly source revision');
      if (!['complete','partial','unknown'].includes(month.coverage) || !nonempty(month.coverageReference)) throw Error('Missing coverage provenance');
      if (month.coverage !== 'complete' || [month.receipts,month.adjustments,month.parentObservedCost].some(v=>v === null)
        || month.costs.some(c=>c.value === null || c.evidence === 'missing')) {
        result.issues.push({ code: 'missing-month-data', month: month.month, message: 'Incomplete observed costs or financial movements; absence is not zero' });
      }
      if (month.costs.length !== ids.length || new Set(month.costs.map(c=>c.groupId)).size !== ids.length || month.costs.some(c=>!ids.includes(c.groupId)))
        result.issues.push({ code: 'missing-cost-universe', month: month.month, message: 'Observed cost does not cover the full sibling universe' });
    }
    if (input.opening === null) result.issues.push({ code: 'missing-opening', message: 'Opening is unknown' });
    if (result.issues.length) { result.status = 'incomplete-data'; return result; }
    let start = 0, nextOpening = inventoryUnits(input.opening, d), deviation = 0n;
    if (nextOpening < 0n) { result.status = 'infeasible'; result.unfulfilled = money(-nextOpening); result.issues.push({ code: 'negative-opening', amount: result.unfulfilled, message: 'A negative parent opening is not a valid financial plan' }); return result; }
    while (start < input.months.length) {
      let end = start + 1;
      while (end < input.months.length && !input.months[end].anchor) end++;
      const months = input.months.slice(start, end), anchor = months[0].anchor;
      let anchorDifference: string | null = null;
      if (anchor) {
        if (!nonempty(anchor.reference) || anchor.opening === null) throw Error('Anchor requires independent financial evidence');
        const value = inventoryUnits(anchor.opening, d);
        if (value < 0n) throw Error('Negative independent anchor');
        anchorDifference = money(value - nextOpening); nextOpening = value;
        result.issues.push({ code: 'independent-anchor', month: months[0].month, amount: anchorDifference, message: 'Explicit financial anchor starts a separate block; the base difference is not a movement' });
      }
      const flow = new InventoryFlow(), nodes = months.map(()=>groups.map(()=>flow.node()));
      const controls: InventoryMonthControl[] = [];
      const receiptAmounts: bigint[] = [], adjustmentAmounts: bigint[][] = [], costs: bigint[][] = [], preferredReceipts: bigint[][] = [];
      const preferredOpening = inventoryApportion(nextOpening, weights), openBucket = flow.node(); flow.balances[openBucket] = nextOpening;
      const openingAssignments = groups.map((g,i)=>assignment(flow, openBucket, nodes[0][i], preferredOpening[i], openingBounds.get(g.id)!, d));
      const receiptAssignments: (()=>bigint)[][] = [];
      let aggregate = nextOpening, counterfactual = [...preferredOpening];
      // An upper bound larger than all available gross inflows, avoiding infinity floats.
      const infinity = nextOpening + months.reduce((s,m)=>s + absInventory(inventoryUnits(m.receipts,d)) + absInventory(inventoryUnits(m.adjustments,d))
        + m.costs.reduce((n,c)=>n + absInventory(inventoryUnits(c.value,d)),0n),0n) + 1n;
      for (let t = 0; t < months.length; t++) {
        const month = months[t], receipt = inventoryUnits(month.receipts,d), adjustment = inventoryUnits(month.adjustments,d);
        const cmap = new Map(month.costs.map(c=>[c.groupId,c]));
        const monthlyCosts = groups.map(g=> {
          const c = cmap.get(g.id)!;
          if (!['observed','certified-zero','source-zero-provisional'].includes(c.evidence) || !nonempty(c.reference)) throw Error('Cost provenance is not observed at detail level');
          const value = inventoryUnits(c.value,d);
          if ((c.evidence === 'certified-zero'||c.evidence==='source-zero-provisional') && value !== 0n) throw Error('A certified zero must equal zero');
          return value;
        });
        const sumCost = monthlyCosts.reduce((s,n)=>s+n,0n);
        if (sumCost !== inventoryUnits(month.parentObservedCost,d)) throw Error('Observed costs do not conserve the compatible parent');
        const financialCost = month.financialCost===null?null:inventoryUnits(month.financialCost,d), publishedOpening = month.publishedOpening===null?null:inventoryUnits(month.publishedOpening,d), publishedClosing = month.publishedClosing===null?null:inventoryUnits(month.publishedClosing,d);
        const attribAdjustments = inventoryApportion(adjustment,weights), prefReceipt = inventoryApportion(receipt,weights);
        receiptAmounts.push(receipt); adjustmentAmounts.push(attribAdjustments); costs.push(monthlyCosts); preferredReceipts.push(prefReceipt);
        if (receipt >= 0n) {
          const bucket = flow.node(); flow.balances[bucket] = receipt;
          const bounds = boundMap(month.receiptBounds,ids);
          receiptAssignments.push(groups.map((g,i)=>assignment(flow,bucket,nodes[t][i],prefReceipt[i],bounds.get(g.id)!,d)));
        } else {
          // Signed returns remain fixed to the historical attribution; never converted into positive supply.
          if (month.receiptBounds.length) throw Error('Negative receipts are fixed signed attributions and cannot have redistribution bounds');
          receiptAssignments.push(prefReceipt.map(value=>()=>value));
        }
        for (let i = 0; i < groups.length; i++) {
          flow.balances[nodes[t][i]] += attribAdjustments[i] - monthlyCosts[i] + (receipt < 0n ? prefReceipt[i] : 0n);
          if (t + 1 < months.length) flow.edge(nodes[t][i],nodes[t+1][i],infinity);
          counterfactual[i] += prefReceipt[i] + attribAdjustments[i] - monthlyCosts[i];
          if (counterfactual[i] < 0n) result.historicalDeficits.push({ month: month.month, groupId: groups[i].id, amount: money(-counterfactual[i]) });
        }
        const opening = aggregate; aggregate += receipt + adjustment - sumCost;
        const difference = publishedClosing===null?null:publishedClosing - aggregate;
        const sourceEquationDifference = publishedClosing===null||publishedOpening===null||financialCost===null?null:publishedClosing - (publishedOpening + receipt + adjustment - financialCost);
        controls.push({ month: month.month, opening: money(opening), receipts: money(receipt), adjustments: money(adjustment), observedCost: money(sumCost), closing: money(aggregate),
          publishedOpening: publishedOpening===null?null:money(publishedOpening), publishedClosing: publishedClosing===null?null:money(publishedClosing), difference: difference===null?null:money(difference),
          commercialMinusFinancialCost: financialCost===null?null:money(sumCost-financialCost), sourceEquationDifference: sourceEquationDifference===null?null:money(sourceEquationDifference), anchorDifference: t === 0 ? anchorDifference : null,
          reconciled: difference === 0n && publishedOpening === opening && sourceEquationDifference === 0n });
        if (aggregate < 0n) result.issues.push({ code: 'parent-stock-shortfall', month: month.month, amount: money(-aggregate), message: 'Insufficient parent inventory before fixed observed costs; future receipts cannot cover this month' });
      }
      const finalNode = flow.node();
      // A negative aggregate is a real shortage, not an invented supply to balance the graph.
      if (aggregate < 0n || result.issues.some(i=>i.code === 'parent-stock-shortfall')) {
        result.status = 'infeasible'; result.unfulfilled = result.issues.find(i=>i.code === 'parent-stock-shortfall')!.amount!;
        result.controls.push(...controls); return result;
      }
      flow.balances[finalNode] = -aggregate;
      for (const node of nodes.at(-1)!) flow.edge(node,finalNode,infinity);
      const solution = flow.solve();
      if (solution.missing > 0n) {
        result.status = 'infeasible'; result.unfulfilled = money(solution.missing);
        for (const unmet of solution.unsatisfied) {
          let identified = false;
          for (let t=0;t<nodes.length;t++) for(let i=0;i<groups.length;i++) if(nodes[t][i]===unmet.node) {
            result.issues.push({ code:'assignment-shortfall',month:months[t].month,groupId:groups[i].id,amount:money(unmet.amount),message:'No feasible attribution within the declared bounds; observed costs remain unchanged' }); identified=true;
          }
          if(!identified) result.issues.push({code:'allocation-bounds-shortfall',amount:money(unmet.amount),message:'Financial supply cannot be allocated within the declared bounds'});
        }
        result.controls.push(...controls); return result;
      }
      let openings = openingAssignments.map(fn=>fn());
      for (let i=0;i<groups.length;i++) deviation += absInventory(openings[i]-preferredOpening[i]);
      for (let t=0;t<months.length;t++) {
        const assigned = receiptAssignments[t].map(fn=>fn()), closing = groups.map((_,i)=>openings[i]+assigned[i]+adjustmentAmounts[t][i]-costs[t][i]);
        if (closing.some(n=>n<0n) || closing.reduce((s,n)=>s+n,0n)!==inventoryUnits(controls[t].closing,d)) throw Error('Internal flow conservation failure');
        for (let i=0;i<groups.length;i++) {
          deviation += absInventory(assigned[i]-preferredReceipts[t][i]);
          const g=groups[i], c=months[t].costs.find(c=>c.groupId===g.id)!;
          result.rows.push({month:months[t].month,groupId:g.id,gender:g.gender,type:g.type,opening:money(openings[i]),receipts:money(assigned[i]),adjustments:money(adjustmentAmounts[t][i]),observedCost:money(costs[t][i]),closing:money(closing[i]),
            preferredOpening:money(t===0?preferredOpening[i]:openings[i]),preferredReceipts:money(preferredReceipts[t][i]),openingDifference:money(t===0?openings[i]-preferredOpening[i]:0n),receiptDifference:money(assigned[i]-preferredReceipts[t][i]),
            origin:{opening:t>0?'calculated':openings[i]===preferredOpening[i]?'estimated-historical':'redistributed-by-constraint',receipts:assigned[i]===preferredReceipts[t][i]?'estimated-historical':'redistributed-by-constraint',adjustments:'attributed-financial-residual',cost:c.evidence as 'observed'|'certified-zero'|'source-zero-provisional',closing:'calculated'},anchor:t===0?anchor?.reference??null:null,originalShare:g.share,
            openingShare:inventoryUnits(controls[t].opening,d)===0n?null:Number(openings[i]*1_000_000_000_000_000n/inventoryUnits(controls[t].opening,d))/1_000_000_000_000_000,
            receiptShare:receiptAmounts[t]===0n?null:Number(assigned[i]*1_000_000_000_000_000n/receiptAmounts[t])/1_000_000_000_000_000});
        }
        openings=closing;
      }
      result.controls.push(...controls); nextOpening=aggregate; start=end;
    }
    result.objectiveDeviation=money(deviation); result.unfulfilled='0';
    result.status=result.controls.every(c=>c.reconciled)?'feasible':'unreconciled';
    if(result.status==='unreconciled') result.issues.push({code:'published-balance-difference',message:'Nonnegative mathematical reconstruction differs from published balances; it is not financially reconciled'});
    return result;
  } catch(error) {
    result.status='invalid-input'; result.rows=[]; result.issues.push({code:'invalid-input',message:error instanceof Error?error.message:'Invalid input'}); return result;
  }
}
/** Aggregate only complete model rows, never sums of unknown stock. */
export function inventoryGenderRows(result: ObservedInventoryResult, gender: string): {month:number;opening:string;receipts:string;adjustments:string;observedCost:string;closing:string}[] {
  if(result.scope==='conditional-cohort'||!['feasible','unreconciled'].includes(result.status)) return [];
  return [...new Set(result.rows.map(r=>r.month))].map(month=>{
    const rows=result.rows.filter(r=>r.month===month&&r.gender===gender), sum=(field:'opening'|'receipts'|'adjustments'|'observedCost'|'closing')=>inventoryMoney(rows.reduce((s,r)=>s+inventoryUnits(r[field],result.amountDecimals),0n),result.amountDecimals);
    return {month,opening:sum('opening'),receipts:sum('receipts'),adjustments:sum('adjustments'),observedCost:sum('observedCost'),closing:sum('closing')};
  }).filter(row=>result.rows.some(r=>r.month===row.month&&r.gender===gender));
}


export type InventoryValidationState = 'validated' | 'provisional' | 'incomplete-or-infeasible';
export interface InventoryFinancialReview {
  context: ObservedInventoryContext;
  decision: 'accepted'; methodologyReference: string; allocationLimitsReference: string; coverageReference: string;
  compositionMethod: InventoryComposition['method']; compositionDenominator: string;
  /** Explicit accepted monetary tolerance. Omission never authorizes a tolerance or approval. */
  reconciliationTolerance: InventoryAmount;
}
export interface InventoryValidationReport {
  state: InventoryValidationState; reasons: string[];
  months: { month: number; state: InventoryValidationState; reasons: string[] }[];
}
/** Factibility, coverage and financial acceptance are distinct. This never changes source amounts. */
export function validateObservedInventory(input: ObservedInventoryInput, result: ObservedInventoryResult, review?: InventoryFinancialReview): InventoryValidationReport {
  const complete = result.status === 'feasible' || result.status === 'unreconciled';
  const reasons: string[] = [];
  if(!complete) reasons.push('The joint reconstruction is incomplete or infeasible');
  if(result.scope==='conditional-cohort')reasons.push('A conditional cohort is not a complete parent or gender reconstruction');
  const sourceOnly=input.months.some(m=>m.costs.some(c=>c.evidence==='source-zero-provisional'));
  if(sourceOnly)reasons.push('No-recorded-cost zeros are limited to an audited source snapshot, not a certified complete business-period load');
  const accepted = !sourceOnly && result.scope!=='conditional-cohort' && review?.decision === 'accepted' && sameContext(review.context,input.context)
    && review.compositionMethod===input.composition.method && review.compositionDenominator===input.composition.denominator
    && nonempty(review.methodologyReference) && nonempty(review.coverageReference)
    && review.allocationLimitsReference===input.redistributionReference;
  if(!accepted) reasons.push('No compatible documented financial acceptance of methodology, coverage and allocation limits');
  let tolerance=0n;
  if(accepted) {
    try { tolerance=inventoryUnits(review!.reconciliationTolerance,input.amountDecimals);if(tolerance<0n)throw Error('Negative tolerance'); }
    catch { reasons.push('The accepted reconciliation tolerance is invalid'); }
  }
  const invalidReview=reasons.some(r=>r.includes('tolerance'));
  const externalDifference=result.issues.some(i=>i.code==='original-financial-difference');
  if(externalDifference) reasons.push('Original inventory and published financial balances have an unresolved difference');
  const months=input.months.map(m=>{
    const control=result.controls.find(c=>c.month===m.month), own=[...reasons];
    const hasRows=result.rows.filter(r=>r.month===m.month).length===input.composition.groups.length;
    if(!control || !hasRows || m.coverage!=='complete' || m.costs.some(c=>c.value===null||c.evidence==='missing'))
      return {month:m.month,state:'incomplete-or-infeasible' as const,reasons:[...own,'No complete feasible joint rows for this month']};
    const discrepancy=[control.difference,control.commercialMinusFinancialCost,control.sourceEquationDifference,
      control.publishedOpening===null?null:inventoryMoney(inventoryUnits(control.opening,input.amountDecimals)-inventoryUnits(control.publishedOpening,input.amountDecimals),input.amountDecimals)]
      .some(v=>v===null||absInventory(inventoryUnits(v,input.amountDecimals))>tolerance);
    if(discrepancy) own.push('Source or continuity differences exceed the explicitly accepted reconciliation tolerance');
    return {month:m.month,state:complete&&accepted&&!invalidReview&&!externalDifference&&!discrepancy?'validated' as const:'provisional' as const,reasons:own};
  });
  const state=!months.length||months.some(m=>m.state==='incomplete-or-infeasible')?'incomplete-or-infeasible'
    :months.every(m=>m.state==='validated')?'validated':'provisional';
  return {state,reasons,months};
}


export interface InventoryTechnicalAssessment {
  state:'technically-reconciled'|'provisional'|'incomplete'|'infeasible';
  coverageBasis:'recorded-and-certified'|'audited-source-snapshot-only';
  months:{month:number;state:'technically-reconciled'|'provisional'|'incomplete'|'infeasible';nonnegative:boolean|null;conserved:boolean|null;
    reconciliation:'within-quantization-envelope'|'different'|'unknown';quantizationEnvelope:string;reasons:string[]}[];
}
/** Numeric verification is separate from business acceptance and does not change any reconciliation difference. */
export function assessInventoryTechnically(input:ObservedInventoryInput,result:ObservedInventoryResult,precisionEnvelopes:Readonly<Record<number,string>>={}):InventoryTechnicalAssessment {
  const d=input.amountDecimals, sourceOnly=input.months.some(m=>m.costs.some(c=>c.evidence==='source-zero-provisional'));
  const months=input.months.map(m=>{
    const rows=result.rows.filter(r=>r.month===m.month),control=result.controls.find(c=>c.month===m.month),budget=precisionEnvelopes[m.month]??'0',reasons:string[]=[];
    let envelope:bigint;
    try{envelope=inventoryUnits(budget,d);if(envelope<0n)throw Error('Invalid quantum envelope');}catch{return {month:m.month,state:'incomplete' as const,nonnegative:null,conserved:null,reconciliation:'unknown' as const,quantizationEnvelope:budget,reasons:['Invalid technical quantization envelope']};}
    if(result.status==='infeasible')return {month:m.month,state:'infeasible' as const,nonnegative:null,conserved:null,reconciliation:'unknown' as const,quantizationEnvelope:budget,reasons:['No feasible joint attribution']};
    if(!control||rows.length!==input.composition.groups.length||m.costs.some(c=>c.value===null||c.evidence==='missing')||m.coverage!=='complete')
      return {month:m.month,state:'incomplete' as const,nonnegative:null,conserved:null,reconciliation:'unknown' as const,quantizationEnvelope:budget,reasons:['Incomplete joint rows or source coverage']};
    const nonnegative=rows.every(r=>inventoryUnits(r.closing,d)>=0n&&inventoryUnits(r.opening,d)+inventoryUnits(r.receipts,d)+inventoryUnits(r.adjustments,d)-inventoryUnits(r.observedCost,d)===inventoryUnits(r.closing,d));
    const conserved=(['opening','receipts','adjustments','observedCost','closing'] as const).every(k=>rows.reduce((n,r)=>n+inventoryUnits(r[k],d),0n)===inventoryUnits(control[k],d));
    const differences=[control.difference,control.commercialMinusFinancialCost,control.sourceEquationDifference,control.publishedOpening===null?null:inventoryMoney(inventoryUnits(control.opening,d)-inventoryUnits(control.publishedOpening,d),d)];
    const reconciliation=differences.some(v=>v===null)?'unknown' as const:differences.some(v=>absInventory(inventoryUnits(v,d))>envelope)?'different' as const:'within-quantization-envelope' as const;
    if(reconciliation!=='within-quantization-envelope')reasons.push('Source balances or monthly costs do not reconcile in the documented precision envelope');
    if(sourceOnly)reasons.push('Coverage is audited only for the frozen source population; a complete operational load is not certified');
    const state=!nonnegative||!conserved?'infeasible' as const:reconciliation==='within-quantization-envelope'&&result.scope!=='conditional-cohort'&&!sourceOnly?'technically-reconciled' as const:'provisional' as const;
    return {month:m.month,state,nonnegative,conserved,reconciliation,quantizationEnvelope:budget,reasons};
  });
  return {state:months.some(m=>m.state==='infeasible')?'infeasible':!months.length||months.some(m=>m.state==='incomplete')?'incomplete':months.every(m=>m.state==='technically-reconciled')?'technically-reconciled':'provisional',coverageBasis:sourceOnly?'audited-source-snapshot-only':'recorded-and-certified',months};
}
