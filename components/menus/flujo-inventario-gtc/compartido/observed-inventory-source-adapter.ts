import { buildInventoryComposition, reconstructObservedInventory, validateObservedInventory, assessInventoryTechnically, inventoryGenderRows } from './observed-inventory-distribution';
import { inventoryApportion, inventoryMoney, inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';
import type { SegmentReconstructionData } from './segment-reconstruction-2026';
import type { HistoricalInventoryWindow, InventoryComposition, InventoryIssue, ObservedInventoryInput, ObservedInventoryResult, InventoryGroup, InventoryFinancialReview, InventoryValidationReport, InventoryTechnicalAssessment } from './observed-inventory-distribution';

export interface InventoryStudyOptions {
  amountDecimals: number; quantizationJustification: string;
  historicalYears: readonly (2024 | 2025)[]; historicalMonths: readonly number[];
  historicalCoverage: 'complete' | 'partial' | 'unknown'; historicalCoverageReference: string;
  historicalRationale: string;
  /** Explicit scope proof for the joint financial collection set; not inferred from a row count. */
  financialCollections: readonly string[]; financialCoverageReference: string;
  scenarioKey: string; redistributionReference: string;
  /** An absent transactional row is not a zero unless this independent evidence exists. */
  referenceMode?: 'historical' | 'retrospective-observed-2026' | 'matched-retrospective-pooled-2026';
  /** Strict remains the default. The auxiliary mode records source zeros, never certified real-period zeros. */
  coverageMode?: 'strict' | 'audited-source-snapshot-provisional';
  extractionProof?: InventoryExtractionProof;
  retrospectiveReference?: string;
  zeroCertificates?: readonly InventoryZeroCertificate[];
  financialReview?: InventoryFinancialReview;
  /** Legacy unscoped declarations are retained for audit, but cannot certify a zero. */
  certifiedZeros?: readonly { month: number; gender: string; type: string; reference: string }[];
}
export interface InventoryStudy {
  availablePrefix: { reconstruction: ObservedInventoryResult; validation: InventoryValidationReport } | null;
  technical: InventoryTechnicalAssessment;
  coverage: InventoryCoverageReport; validation: InventoryValidationReport; financialDiagnostics: InventoryFinancialDiagnostic[];
  fetchedAt: string; sources: SegmentReconstructionData['sources']; composition: InventoryComposition;
  input: ObservedInventoryInput; reconstruction: ObservedInventoryResult; issues: InventoryIssue[];
  quantization: { reference: string; original: string; value: string; difference: string }[];
  stockContrasts: { month: number; collection: string; financial: string | null; original: string | null; difference: string | null; state: 'matched' | 'different' | 'unavailable' }[];
  proposals: { month: number; gender: string; type: string; opening: string | null; receipts: string; adjustments: string;
    observedCost: string | null; closing: string | null; status: 'historical-proposal-not-validated' }[];
}
export const inventoryGroupId = (gender: string, type: string): string => JSON.stringify([gender, type]);
const identity = (value: string | null): string => (value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Prepare an offline experimental input. No reader call, saved plan, forecast, UI or current engine is invoked. */
export function prepareObservedInventoryStudy(data: SegmentReconstructionData, options: InventoryStudyOptions): InventoryStudy {
  if(data.year!==2026 || data.source!=='bigquery' || data.kind!=='reconstruction-2026') throw Error('Only the existing 2026 observed source contract is supported');
  const d = options.amountDecimals;
  inventoryUnits(0,d);
  if (!options.quantizationJustification.trim() || !options.financialCoverageReference.trim()) throw Error('Explicit quantization and financial coverage evidence are required');
  const quantization: InventoryStudy['quantization'] = [], issues: InventoryIssue[] = [];
  const q = (value: number | null, reference: string): string | null => {
    if(value === null || !Number.isFinite(value)) return null;
    const converted = quantizeInventorySource(value,d); quantization.push({reference,...converted}); return converted.value;
  };
  const sum = (values: (number|null)[], reference:string): string|null => {
    if (!values.length || values.some(v=>v===null || !Number.isFinite(v))) return null;
    // Quantization is explicit for each source aggregate; the ledger records every difference.
    return inventoryMoney(values.reduce<bigint>((s,v,i)=>s+inventoryUnits(q(v,reference+'/'+i),d),0n),d);
  };
  const context = { brand:data.brand,className:data.className,year:2026 as const,poolKey:JSON.stringify([data.brand,data.className,2026]),scenarioKey:options.scenarioKey,
    unit:'MMCLP',financialRevision:data.sources.financial?.version??'',commercialRevision:data.sources.commercial?.version??'' };
  const relevant = data.commercial.filter(r=>r.year===2026 || options.historicalYears.includes(r.year as 2024|2025));
  const groups = [...new Map(relevant.filter(r=>r.gender && r.type).map(r=>[inventoryGroupId(r.gender!,r.type!),{id:inventoryGroupId(r.gender!,r.type!),gender:r.gender!,type:r.type!}])).values()].sort((a,b)=>a.id<b.id?-1:1);
  if(relevant.some(r=>!r.gender || !r.type)) issues.push({code:'unclassified-commercial',message:'Unclassified commercial costs cannot be discarded from the parent'});
  const historical: HistoricalInventoryWindow[] = options.historicalYears.map(year=> {
    const rows = relevant.filter(r=>r.year===year&&options.historicalMonths.includes(r.month));
    const invalid = rows.some(r=>r.invalidCost>0 || r.cost===null || !Number.isFinite(r.cost));
    const values = groups.map(g=>({groupId:g.id,cost:sum(rows.filter(r=>inventoryGroupId(r.gender??'',r.type??'')===g.id).map(r=>r.cost),'historical/'+year+'/'+g.id)})).filter(r=>r.cost!==null);
    const parent = sum(rows.map(r=>r.cost),'historical/'+year+'/parent-control');
    return {year,months:[...options.historicalMonths],comparisonKey:JSON.stringify([data.brand,data.className,'all-collections','commercial-net-cost','MMCLP']),sourceRevision:context.commercialRevision,
      coverage:invalid || rows.some(r=>!r.gender || !r.type) || data.errors.commercial?'partial':options.historicalCoverage,coverageReference:options.historicalCoverageReference,parentCost:parent,rows:values};
  });
  let selected=historical;
  if(options.referenceMode==='retrospective-observed-2026') {
    if(!options.retrospectiveReference?.trim())throw Error('A retrospective 2026 scenario requires explicit evidence and look-ahead disclosure');
    const rows=relevant.filter(r=>r.year===2026&&r.records>0);
    const values=groups.map(g=>({groupId:g.id,cost:sum(rows.filter(r=>inventoryGroupId(r.gender??'',r.type??'')===g.id).map(r=>r.cost),'retrospective/'+g.id)})).filter(r=>r.cost!==null);
    selected=[{year:2026,months:[...new Set(rows.map(r=>r.month))].sort((a,b)=>a-b),comparisonKey:JSON.stringify([data.brand,data.className,'all-collections','recorded-observed-cost','MMCLP']),sourceRevision:context.commercialRevision,
      coverage:data.errors.commercial||rows.some(r=>r.cost===null||r.invalidCost>0||!r.gender||!r.type)?'partial':'complete',coverageReference:options.retrospectiveReference,
      parentCost:sum(rows.map(r=>r.cost),'retrospective/parent-control'),rows:values}];
  }
  if(options.referenceMode==='matched-retrospective-pooled-2026') {
    if(!options.retrospectiveReference?.trim()||options.historicalYears.length!==2||![2024,2025].every(y=>options.historicalYears.includes(y as 2024|2025)))
      throw Error('Matched retrospective pooling requires explicit 2024/2025 references and disclosure of later 2026 information');
    const window=[...new Set(relevant.filter(r=>r.year===2026&&r.records>0).map(r=>r.month))].sort((a,b)=>a-b),audit=auditInventorySourcePeriods(data,options.extractionProof,d);
    selected=([2024,2025,2026] as const).map(year=>{
      const rows=relevant.filter(r=>r.year===year&&window.includes(r.month)),values=groups.map(g=>({groupId:g.id,cost:sum(rows.filter(r=>inventoryGroupId(r.gender??'',r.type??'')===g.id).map(r=>r.cost),'matched-retrospective/'+year+'/'+g.id)})).filter(r=>r.cost!==null);
      return {year,months:window,comparisonKey:JSON.stringify([data.brand,data.className,'all-collections','matched-observed-calendar-months','MMCLP']),sourceRevision:context.commercialRevision,
        coverage:window.length&&window.every(month=>audit.periods.some(p=>p.year===year&&p.month===month&&p.state==='passed'))?'complete':'partial',
        coverageReference:options.retrospectiveReference!,parentCost:sum(rows.map(r=>r.cost),'matched-retrospective/'+year+'/parent'),rows:values};
    });
  }
  const composition=buildInventoryComposition({context,amountDecimals:d,groups,windows:selected,
    method:options.referenceMode==='matched-retrospective-pooled-2026'?'matched-retrospective-pooled-costs':options.referenceMode==='retrospective-observed-2026'?'retrospective-costs':historical.length===1?'single-window':'pooled-costs',
    rationale:options.referenceMode==='retrospective-observed-2026'||options.referenceMode==='matched-retrospective-pooled-2026'?options.retrospectiveReference!:options.historicalRationale,
    retrospectiveReference:options.retrospectiveReference});
  const coverage=buildInventoryCoverage(data,groups,options);
  issues.push(...coverage.issues);
  const expected = new Set(options.financialCollections.map(identity));
  if (!expected.size || expected.size!==options.financialCollections.length || expected.has('')) throw Error('Financial collection universe must be explicit and unique');
  const observedMonths=[...new Set(data.commercial.filter(r=>r.year===2026&&r.records>0).map(r=>r.month))].sort((a,b)=>a-b);
  if(observedMonths.length && observedMonths[0]!==1) issues.push({code:'initial-observed-gap',message:'January coverage is missing; a later explicit anchor is required'});
  const bounds=(total:string|number|null)=>groups.map(g=>({groupId:g.id,minimum:'0',maximum:total}));
  const months: ObservedInventoryInput['months'][number][]=[];
  for(const month of observedMonths) {
    const financial=data.financial.filter(r=>r.year===2026&&r.month===month), keys=financial.map(r=>identity(r.collection));
    const unique=keys.length===expected.size&&new Set(keys).size===expected.size&&keys.every(k=>expected.has(k));
    const commercial=data.commercial.filter(r=>r.year===2026&&r.month===month);
    if(commercial.some(r=>!expected.has(identity(r.collection)))) issues.push({code:'commercial-financial-scope',month,message:'Commercial collections are outside the explicit financial collection universe; no automatic exclusion or aggregation'});
    const costs=coverage.cells.filter(c=>c.month===month).map(c=>({groupId:c.groupId,value:c.value,
      evidence:c.kind==='source-audited-zero'?'source-zero-provisional' as const:c.kind==='certified-zero'?'certified-zero' as const:c.kind==='observed'||c.kind==='observed-net-zero'?'observed' as const:'missing' as const,
      reference:c.reference}));
    for(const cost of costs) if(cost.value===null) issues.push({code:'missing-observed-group-cost',month,groupId:cost.groupId,message:'No usable observed cost or independently certified zero for this sibling and month'});
    const total=(key:'opening'|'closing'|'receipts'|'adjustments'|'cost')=>unique?sum(financial.map(r=>r[key]),'financial/'+month+'/'+key):null;
    const receipts=total('receipts');
    months.push({month,financialRevision:context.financialRevision,commercialRevision:context.commercialRevision,
      coverage:unique&&!data.errors.financial&&!data.errors.commercial?'complete':'partial',coverageReference:options.financialCoverageReference,
      receipts,adjustments:total('adjustments'),financialCost:total('cost'),publishedOpening:total('opening'),publishedClosing:total('closing'),
      parentObservedCost:costs.some(c=>c.value===null)?null:inventoryMoney(costs.reduce((s,c)=>s+inventoryUnits(c.value,d),0n),d),costs,
      receiptBounds:receipts!==null&&inventoryUnits(receipts,d)<0n?[]:bounds(receipts)});
  }
  const opening=months[0]?.publishedOpening??null;
  const input: ObservedInventoryInput={context,composition,amountDecimals:d,opening,openingReference:options.financialCoverageReference+'/opening',openingBounds:bounds(opening),
    redistributionReference:options.redistributionReference,months};
  const reconstruction=reconstructObservedInventory(input);
  const stockContrasts: InventoryStudy['stockContrasts']=[];
  for(const m of months) for(const collection of expected){
    const financial=data.financial.filter(r=>r.year===2026&&r.month===m.month&&identity(r.collection)===collection);
    const original=data.original.filter(r=>r.year===2026&&r.month===m.month&&identity(r.collection)===collection);
    const f=financial.length===1?q(financial[0].closing,'contrast/financial/'+m.month+'/'+collection):null;
    const o=original.length===1&&original[0].records>0&&original[0].invalid===0&&original[0].invalidDates===0?q(original[0].closing,'contrast/original/'+m.month+'/'+collection):null;
    const difference=f!==null&&o!==null?inventoryMoney(inventoryUnits(f,d)-inventoryUnits(o,d),d):null;
    stockContrasts.push({month:m.month,collection,financial:f,original:o,difference,state:difference===null?'unavailable':difference==='0'?'matched':'different'});
  }
  if(stockContrasts.some(c=>c.state==='different')){
    reconstruction.issues.push({code:'original-financial-difference',message:'Some published financial collection balances differ from the original historical inventory; no correction was applied'});
    if(reconstruction.status==='feasible')reconstruction.status='unreconciled';
  }
  if(issues.length){reconstruction.status='incomplete-data';reconstruction.rows=[];reconstruction.issues.push(...issues);}
  // Per-group historical proposals are explicitly diagnostic, even when joint validation is blocked.
  const proposals: InventoryStudy['proposals']=[];
  if(composition.denominator!==null && composition.groups.length && opening!==null){
    const weights=composition.groups.map(g=>({id:g.id,cost:inventoryUnits(g.numerator,d)}));
    let balances:(bigint|null)[]=inventoryApportion(inventoryUnits(opening,d),weights);
    for(const m of months){
      if(m.receipts===null||m.adjustments===null){balances=balances.map(()=>null);continue;}
      const r=inventoryApportion(inventoryUnits(m.receipts,d),weights),a=inventoryApportion(inventoryUnits(m.adjustments,d),weights);
      balances=composition.groups.map((g,i)=>{
        const rawCost=m.costs.find(c=>c.groupId===g.id)?.value??null, c=rawCost===null?null:String(rawCost), op=balances[i], close=op===null||c===null?null:op+r[i]+a[i]-inventoryUnits(c,d);
        proposals.push({month:m.month,gender:g.gender,type:g.type,opening:op===null?null:inventoryMoney(op,d),receipts:inventoryMoney(r[i],d),adjustments:inventoryMoney(a[i],d),observedCost:c,closing:close===null?null:inventoryMoney(close,d),status:'historical-proposal-not-validated'});
        return close;
      });
    }
  }
  let availablePrefix:InventoryStudy['availablePrefix']=null;
  if(reconstruction.status==='incomplete-data'&&composition.status==='ready'&&!issues.some(i=>i.code!=='missing-observed-group-cost')){
    const prefix=months.findIndex(m=>m.coverage!=='complete'||m.receipts===null||m.adjustments===null||m.parentObservedCost===null||m.costs.some(c=>c.value===null||c.evidence==='missing'));
    if(prefix>0){const prefixInput={...input,months:months.slice(0,prefix)},prefixResult=reconstructObservedInventory(prefixInput);
      availablePrefix={reconstruction:prefixResult,validation:validateObservedInventory(prefixInput,prefixResult,options.financialReview)};}
  }
  return {technical:assessInventoryTechnically(input,reconstruction,inventoryPrecisionEnvelopes(data,d)),availablePrefix,coverage,validation:validateObservedInventory(input,reconstruction,options.financialReview),financialDiagnostics:inventoryFinancialDiagnostics(data,input,coverage),fetchedAt:data.fetchedAt,sources:structuredClone(data.sources),composition,input,reconstruction,issues,quantization,stockContrasts,proposals};
}


export interface InventoryZeroCertificate {
  brand: string; className: string; year: 2026; month: number; gender: string; type: string;
  scope: 'all-collections'; sourceTable: string; sourceRevision: string; snapshotTime: string;
  kind: 'independent-no-movements-control'; loadCoverage: 'complete'; records: 0; cost: 0; controlReference: string;
}
export interface InventoryCoverageCell {
  month: number; groupId: string; gender: string; type: string; records: number; value: string|null;
  kind: 'observed'|'observed-net-zero'|'certified-zero'|'source-audited-zero'|'missing'|'invalid';
  sourceRecordedValue?: string|null; periodLoadConfirmed?: boolean;
  activity?: 'recorded'|'no-records-in-audited-source'|'no-records-in-observed-window'|'unverifiable';
  absencePattern: 'before-first-record'|'after-last-record'|'between-records'|'no-records-in-year'|null;
  reference: string; reason: string;
}
export interface InventoryCoverageReport {
  mode:'strict'|'audited-source-snapshot-provisional';
  sourceTable: string; sourceRevision: string; snapshotTime: string; months: number[];
  cells: InventoryCoverageCell[]; missing: number; invalid: number; observedNetZeros: number; certifiedZeros: number;
  sourceAuditedZeros: number; sourceOnlyAbsences: number; audit: InventorySourceAudit;
  unclassifiedRows: number; issues: InventoryIssue[];
}
/** A missing row is classified, never certified from absence alone. Certificates are scoped to the exact extraction. */
export function buildInventoryCoverage(data: SegmentReconstructionData, groups: readonly InventoryGroup[], options: Pick<InventoryStudyOptions,'amountDecimals'|'zeroCertificates'|'certifiedZeros'|'coverageMode'|'extractionProof'>): InventoryCoverageReport {
  const current=data.commercial.filter(r=>r.year===2026), months=[...new Set(current.filter(r=>r.records>0).map(r=>r.month))].sort((a,b)=>a-b);
  const source=data.sources.commercial, issues:InventoryIssue[]=[], cells:InventoryCoverageCell[]=[];
  const certificates=options.zeroCertificates??[],audit=auditInventorySourcePeriods(data,options.extractionProof,options.amountDecimals);
  const sourceMode=options.coverageMode==='audited-source-snapshot-provisional';
  for(const cert of certificates) {
    if(!groups.some(g=>g.gender===cert.gender&&g.type===cert.type)||!months.includes(cert.month))
      issues.push({code:'certificate-outside-universe',month:cert.month,message:'Zero certificate does not belong to the active observed sibling/month universe'});
  }
  for(const group of groups) {
    const activity=current.filter(r=>r.gender===group.gender&&r.type===group.type&&r.records>0).map(r=>r.month), first=activity.length?Math.min(...activity):null,last=activity.length?Math.max(...activity):null;
    for(const month of months) {
      const rows=current.filter(r=>r.month===month&&r.gender===group.gender&&r.type===group.type);
      const certs=certificates.filter(c=>c.month===month&&c.gender===group.gender&&c.type===group.type);
      const validCertificate=certs.length===1&&certs[0].brand===data.brand&&certs[0].className===data.className&&certs[0].year===2026&&certs[0].scope==='all-collections'
        &&certs[0].sourceTable===source?.table&&certs[0].sourceRevision===source?.version&&certs[0].snapshotTime===data.fetchedAt
        &&certs[0].kind==='independent-no-movements-control'&&certs[0].loadCoverage==='complete'&&certs[0].records===0&&certs[0].cost===0
        &&!!certs[0].controlReference?.trim()&&!rows.length&&!data.errors.commercial;
      if(certs.length&&!validCertificate)issues.push({code:'invalid-zero-certificate',month,groupId:group.id,message:'Certificate is stale, incompatible, repeated, incomplete, or contradicted by observed rows; no zero applied'});
      if(options.certifiedZeros?.some(c=>c.month===month&&c.gender===group.gender&&c.type===group.type))
        issues.push({code:'unscoped-zero-declaration',month,groupId:group.id,message:'Legacy zero declaration has no verifiable source/snapshot scope and cannot certify absence'});
      const invalid=!!data.errors.commercial||!source?.version||rows.some(r=>r.cost===null||!Number.isFinite(r.cost)||r.invalidCost>0||!Number.isInteger(r.records)||r.records<=0);
      const auditedAbsence=!rows.length&&audit.periods.some(p=>p.year===2026&&p.month===month&&p.state==='passed');
      const value=invalid?null:rows.length?inventoryMoney(rows.reduce((s,r)=>s+inventoryUnits(quantizeInventorySource(r.cost!,options.amountDecimals).value,options.amountDecimals),0n),options.amountDecimals):validCertificate?'0':sourceMode&&auditedAbsence?'0':null;
      const netZero=rows.length>0&&rows.reduce((s,r)=>s+(r.cost??0),0)===0;
      const kind=invalid?'invalid':rows.length?netZero?'observed-net-zero':'observed':validCertificate?'certified-zero':sourceMode&&auditedAbsence?'source-audited-zero':'missing';
      cells.push({month,groupId:group.id,gender:group.gender,type:group.type,records:rows.reduce((s,r)=>s+r.records,0),value,kind,sourceRecordedValue:auditedAbsence?'0':value,periodLoadConfirmed:validCertificate,
        activity:rows.length?'recorded':auditedAbsence?activity.length?'no-records-in-audited-source':'no-records-in-observed-window':'unverifiable',
        absencePattern:rows.length?null:first===null?'no-records-in-year':month<first?'before-first-record':month>last!?'after-last-record':'between-records',
        reference:validCertificate?certs[0].controlReference:auditedAbsence?audit.reference+'/source-only-no-records/'+month+'/'+group.id:(source?.version??'unavailable')+'/recorded-transactions/'+month,
        reason:invalid?'Source or cost-quality error':rows.length?netZero?'Recorded net cost zero; not proof of no physical movements':'Recorded transactional cost':validCertificate?'Independent complete-population no-movements control for this exact snapshot':auditedAbsence?'No recorded cost in two complete, matching source extractions; business-period load remains unconfirmed':'No rows and no independent coverage certificate; unknown is not zero'});
    }
  }
  return {mode:sourceMode?'audited-source-snapshot-provisional':'strict',sourceTable:source?.table??'',sourceRevision:source?.version??'',snapshotTime:data.fetchedAt,months,cells,
    missing:cells.filter(c=>c.kind==='missing').length,invalid:cells.filter(c=>c.kind==='invalid').length,
    observedNetZeros:cells.filter(c=>c.kind==='observed-net-zero').length,certifiedZeros:cells.filter(c=>c.kind==='certified-zero').length,
    sourceAuditedZeros:cells.filter(c=>c.kind==='source-audited-zero').length,sourceOnlyAbsences:cells.filter(c=>c.sourceRecordedValue==='0'&&!c.periodLoadConfirmed&&!c.records).length,audit,
    unclassifiedRows:current.filter(r=>!r.gender||!r.type).length,issues};
}
export interface InventoryFinancialDiagnostic {
  month:number; publishedOpening:string|null; receipts:string|null; adjustments:string|null; registeredCost:string|null; financialCost:string|null; publishedClosing:string|null;
  /** Arithmetic over registered source costs, NOT a valid stock reconstruction if group coverage is missing. */
  registeredLedgerClosing:string|null; publishedMinusRegisteredLedger:string|null; commercialMinusFinancialCost:string|null; sourceEquationDifference:string|null;
  missingGroups:string[]; classifications:('incomplete-coverage'|'source-cost-difference'|'financial-equation-difference'|'financial-continuity-difference'|'classification-difference'|'source-snapshot-only-coverage')[];
  collectionDifferences:{collection:string;registeredCost:string;financialCost:string;difference:string;costEvidence?:'recorded'|'source-zero-provisional'}[];
  unknownCommercialCollections:string[];
}
/** Reconciliation evidence is available even if missing weights prevent optimization. No movement is changed. */
export function inventoryFinancialDiagnostics(data: SegmentReconstructionData,input:ObservedInventoryInput,coverage:InventoryCoverageReport):InventoryFinancialDiagnostic[] {
  const d=input.amountDecimals, money=(n:bigint)=>inventoryMoney(n,d), units=(v:number|string|null)=>inventoryUnits(v,d);
  const sum=(values:(number|null)[])=>values.length&&values.every(v=>v!==null&&Number.isFinite(v))?money(values.reduce<bigint>((s,v)=>s+units(quantizeInventorySource(v!,d).value),0n)):null;
  let ledger=input.opening===null?null:units(input.opening),lastPublished:string|null=null;
  return input.months.map(m=>{
    const rows=data.commercial.filter(r=>r.year===2026&&r.month===m.month), finance=data.financial.filter(r=>r.year===2026&&r.month===m.month);
    const registered=rows.some(r=>r.invalidCost>0)?null:sum(rows.map(r=>r.cost));
    if(ledger!==null&&registered!==null&&m.receipts!==null&&m.adjustments!==null)ledger+=units(m.receipts)+units(m.adjustments)-units(registered);else ledger=null;
    const missingGroups=coverage.cells.filter(c=>c.month===m.month&&(c.kind==='missing'||c.kind==='invalid')).map(c=>c.groupId);
    const costDifference=registered!==null&&m.financialCost!==null?money(units(registered)-units(m.financialCost)):null;
    const equation=[m.publishedOpening,m.publishedClosing,m.receipts,m.adjustments,m.financialCost].every(v=>v!==null)
      ?money(units(m.publishedClosing)-units(m.publishedOpening)-units(m.receipts)-units(m.adjustments)+units(m.financialCost)):null;
    const classifications:InventoryFinancialDiagnostic['classifications']=[];
    const sourceOnly=coverage.mode==='audited-source-snapshot-provisional'&&coverage.audit.periods.some(p=>p.year===2026&&p.month===m.month&&p.state==='passed');
    if(sourceOnly)classifications.push('source-snapshot-only-coverage');
    if(missingGroups.length||m.coverage!=='complete')classifications.push('incomplete-coverage');
    if(costDifference!==null&&units(costDifference)!==0n)classifications.push('source-cost-difference');
    if(equation!==null&&units(equation)!==0n)classifications.push('financial-equation-difference');
    if(lastPublished!==null&&m.publishedOpening!==null&&units(lastPublished)!==units(m.publishedOpening))classifications.push('financial-continuity-difference');
    lastPublished=m.publishedClosing===null?null:String(m.publishedClosing);
    const fkeys=new Set(finance.map(r=>identity(r.collection)));
    if(rows.some(r=>!fkeys.has(identity(r.collection))))classifications.push('classification-difference');
    const collectionDifferences:InventoryFinancialDiagnostic['collectionDifferences']=[],unknownCommercialCollections:string[]=[];
    for(const collection of fkeys){
      const fr=finance.filter(r=>identity(r.collection)===collection),cr=rows.filter(r=>identity(r.collection)===collection);
      const f=fr.length===1&&fr[0].cost!==null?quantizeInventorySource(fr[0].cost,d).value:null,c=cr.some(r=>r.invalidCost>0)?null:!cr.length&&sourceOnly?'0':sum(cr.map(r=>r.cost));
      if(c===null)unknownCommercialCollections.push(collection);
      if(c!==null&&f!==null&&units(c)!==units(f))collectionDifferences.push({collection,registeredCost:c,financialCost:f,difference:money(units(c)-units(f)),costEvidence:cr.length?'recorded':'source-zero-provisional'});
    }
    return {month:m.month,publishedOpening:m.publishedOpening===null?null:String(m.publishedOpening),receipts:m.receipts===null?null:String(m.receipts),adjustments:m.adjustments===null?null:String(m.adjustments),
      registeredCost:registered,financialCost:m.financialCost===null?null:String(m.financialCost),publishedClosing:m.publishedClosing===null?null:String(m.publishedClosing),
      registeredLedgerClosing:ledger===null?null:money(ledger),publishedMinusRegisteredLedger:ledger!==null&&m.publishedClosing!==null?money(units(m.publishedClosing)-ledger):null,
      commercialMinusFinancialCost:costDifference,sourceEquationDifference:equation,missingGroups,classifications,collectionDifferences,unknownCommercialCollections};
  });
}


export interface InventoryCohortStudy {
  scope: 'conditional-cohort'; parentValidated: false; reference: string;
  input: ObservedInventoryInput; reconstruction: ObservedInventoryResult; validation: InventoryValidationReport;
  envelope: {month:number;component:'opening'|'receipts'|'adjustments';parent:string;cohort:string;outsideUnchanged:string;conserved:boolean}[];
}
/** Reuse H4.2 on a declared subset with its FIXED prior combined budget; never relabel it as the whole parent. */
export function studyObservedInventoryCohort(study: InventoryStudy, groupIds: readonly string[], reference: string): InventoryCohortStudy {
  if(!reference.trim()||groupIds.length<2||new Set(groupIds).size!==groupIds.length)throw Error('A conditional cohort requires distinct sibling groups and an explicit scope limitation');
  const base=study.input,d=base.amountDecimals,all=base.composition.groups;
  if(base.months.some(m=>m.anchor))throw Error('Conditional cohorts with independent anchors require explicit anchor budgets; anchors cannot be silently removed');
  if(!all.length||groupIds.some(id=>!all.some(g=>g.id===id)))throw Error('Unknown conditional cohort groups');
  const selected=all.filter(g=>groupIds.includes(g.id)), weights=all.map(g=>({id:g.id,cost:inventoryUnits(g.numerator,d)}));
  const envelope:InventoryCohortStudy['envelope']=[];
  const budget=(total:number|string|null,month:number,component:'opening'|'receipts'|'adjustments'):string|null=>{
    if(total===null)return null;
    const units=inventoryUnits(total,d), assigned=inventoryApportion(units,weights),sum=assigned.reduce((s,n,i)=>s+(groupIds.includes(all[i].id)?n:0n),0n),outside=units-sum;
    envelope.push({month,component,parent:inventoryMoney(units,d),cohort:inventoryMoney(sum,d),outsideUnchanged:inventoryMoney(outside,d),conserved:sum+outside===units});
    return inventoryMoney(sum,d);
  };
  const context={...base.context,poolKey:base.context.poolKey+'/conditional-cohort/'+JSON.stringify([...groupIds].sort()),scenarioKey:base.context.scenarioKey+'/conditional-cohort'};
  const windows=base.composition.windows.map(w=>{
    const rows=w.rows.filter(r=>groupIds.includes(r.groupId));
    return {...w,comparisonKey:w.comparisonKey+'/conditional-cohort/'+JSON.stringify([...groupIds].sort()),rows,parentCost:inventoryMoney(rows.reduce((s,r)=>s+inventoryUnits(r.cost,d),0n),d)};
  });
  const composition=buildInventoryComposition({context,amountDecimals:d,groups:selected,windows,method:base.composition.method,rationale:base.composition.rationale+'; '+reference,
    retrospectiveReference:base.composition.informationTiming==='retrospective-2026'?reference:undefined});
  const opening=budget(base.opening,base.months[0]?.month??1,'opening'),bounds=(total:string|null)=>selected.map(g=>({groupId:g.id,minimum:'0',maximum:total}));
  const months=base.months.map(m=>{
    const costs=m.costs.filter(c=>groupIds.includes(c.groupId)),receipts=budget(m.receipts,m.month,'receipts'),adjustments=budget(m.adjustments,m.month,'adjustments');
    return {...m,costs,receipts,adjustments,financialCost:null,publishedOpening:null,publishedClosing:null,anchor:undefined,
      parentObservedCost:costs.length===selected.length&&costs.every(c=>c.value!==null)?inventoryMoney(costs.reduce((s,c)=>s+inventoryUnits(c.value,d),0n),d):null,
      receiptBounds:receipts!==null&&inventoryUnits(receipts,d)<0n?[]:bounds(receipts)};
  });
  const input:ObservedInventoryInput={...base,scope:'conditional-cohort',context,composition,opening,openingBounds:bounds(opening),months,
    openingReference:base.openingReference+'/estimated-fixed-cohort-budget',redistributionReference:reference};
  const reconstruction=reconstructObservedInventory(input);
  reconstruction.issues.push({code:'conditional-cohort-not-parent',message:'Combined prior assignments are fixed estimated budgets. Missing parent groups remain unresolved; these are not published subgroup balances or a validation of the whole gender/brand'});
  return {scope:'conditional-cohort',parentValidated:false,reference,input,reconstruction,validation:validateObservedInventory(input,reconstruction),envelope};
}


export interface InventoryExtractionProof {
  brand:string;className:string;firstYear:number;lastYear:2026;sourceTable:string;sourceRevision:string;snapshotTime:string;
  contract:'segment-reader-v2-commercial-and-business';scope:'all-collections-all-gt-all-businesses';
  allPagesRead:true;stableBeforeAfter:true;reference:string;
}
export interface InventorySourceAudit {
  basis:'source-snapshot-only';reference:string;
  periods:{year:number;month:number;state:'passed'|'failed'|'unavailable';primaryRecords:number;businessRecords:number;
    primaryCost:string|null;businessCost:string|null;difference:string|null;quantizationEnvelope:string;reasons:string[]}[];
}
/** Two independent exhaustive aggregations control the population read, not the completeness of ERP loading. */
export function auditInventorySourcePeriods(data:SegmentReconstructionData,proof:InventoryExtractionProof|undefined,d:number):InventorySourceAudit {
  const a=data.sources.commercial,b=data.sources.commercialBusiness,details=data.commercialBusinesses??[];
  const periods=[...new Map(data.commercial.map(r=>[JSON.stringify([r.year,r.month]),{year:r.year,month:r.month}])).values()].sort((a,b)=>a.year-b.year||a.month-b.month);
  const valid=proof&&proof.brand===data.brand&&proof.className===data.className&&proof.lastYear===2026&&Number.isInteger(proof.firstYear)&&proof.firstYear<=2024
    &&proof.sourceTable===a?.table&&proof.sourceRevision===a?.version&&proof.snapshotTime===data.fetchedAt&&proof.contract==='segment-reader-v2-commercial-and-business'
    &&proof.scope==='all-collections-all-gt-all-businesses'&&proof.allPagesRead===true&&proof.stableBeforeAfter===true&&!!proof.reference?.trim()
    &&a?.table===b?.table&&a?.version===b?.version&&!!a?.jobId&&!!b?.jobId&&a.jobId!==b.jobId
    &&!data.errors.commercial&&!data.errors.commercialBusiness&&!data.notices?.commercialBusiness&&details.length>0;
  const aggregate=(rows:readonly {cost:number|null;records:number}[])=>{
    let cost=0n,envelope=0n;
    for(const row of rows){const q=quantizeInventorySource(row.cost!,d);cost+=inventoryUnits(q.value,d);if(q.difference!=='0')envelope++;}
    return {cost,envelope};
  };
  const key=(r:SegmentReconstructionData['commercial'][number])=>JSON.stringify([r.collection,r.gender,r.type]);
  return {basis:'source-snapshot-only',reference:proof?.reference??'No verified exhaustive-extraction contract',periods:periods.map(period=>{
    const primary=data.commercial.filter(r=>r.year===period.year&&r.month===period.month),business=details.filter(r=>r.year===period.year&&r.month===period.month),reasons:string[]=[];
    const out={...period,state:'unavailable' as 'passed'|'failed'|'unavailable',primaryRecords:primary.reduce((s,r)=>s+r.records,0),businessRecords:business.reduce((s,r)=>s+r.records,0),primaryCost:null as string|null,businessCost:null as string|null,difference:null as string|null,quantizationEnvelope:'0',reasons};
    if(!valid||period.year<proof!.firstYear||period.year>proof!.lastYear){reasons.push('Missing or incompatible exhaustive source-extraction proof, revisions, job identities or business control');return out;}
    if(!business.length||[...primary,...business].some(r=>r.cost===null||!Number.isFinite(r.cost)||r.invalidCost>0||!Number.isInteger(r.records)||r.records<=0||!r.gender||!r.type)||business.some(r=>!('business' in r))){out.state='failed';reasons.push('Missing business control, unclassified group or invalid cost/record count');return out;}
    const keys=[...new Set([...primary,...business].map(key))];
    const pa=aggregate(primary),ba=aggregate(business);out.primaryCost=inventoryMoney(pa.cost,d);out.businessCost=inventoryMoney(ba.cost,d);out.difference=inventoryMoney(pa.cost-ba.cost,d);out.quantizationEnvelope=inventoryMoney(pa.envelope+ba.envelope,d);
    for(const k of keys){
      const x=primary.filter(r=>key(r)===k),y=business.filter(r=>key(r)===k);
      if(x.length!==1||!y.length||new Set(y.map(r=>JSON.stringify(r.business))).size!==y.length){reasons.push('Duplicate or missing collection/GT/business aggregate: '+k);continue;}
      if(x[0].records!==y.reduce((s,r)=>s+r.records,0))reasons.push('Record count mismatch: '+k);
      const px=aggregate(x),by=aggregate(y),delta=px.cost-by.cost;
      if((delta<0n?-delta:delta)>px.envelope+by.envelope)reasons.push('Cost control outside the measured quantization envelope: '+k);
    }
    if(out.primaryRecords!==out.businessRecords)reasons.push('Parent record counts differ');
    out.state=reasons.length?'failed':'passed';return out;
  })};
}
/** A precision envelope from actual nonzero boundary-rounding errors, not a business tolerance. */
export function inventoryPrecisionEnvelopes(data:SegmentReconstructionData,d:number):Record<number,string> {
  const errors=(values:(number|null)[])=>values.reduce<bigint>((s,v)=>v!==null&&Number.isFinite(v)&&quantizeInventorySource(v,d).difference!=='0'?s+1n:s,0n);
  let accumulated=0n;const result:Record<number,string>={};
  const months=[...new Set(data.commercial.filter(r=>r.year===2026).map(r=>r.month))].sort((a,b)=>a-b);
  for(const month of months){const f=data.financial.filter(r=>r.year===2026&&r.month===month),c=data.commercial.filter(r=>r.year===2026&&r.month===month);
    if(month===months[0])accumulated+=errors(f.map(r=>r.opening));
    accumulated+=errors(f.flatMap(r=>[r.receipts,r.adjustments]))+errors(c.map(r=>r.cost));
    const direct=errors(f.flatMap(r=>[r.opening,r.closing,r.receipts,r.adjustments,r.cost]))+errors(c.map(r=>r.cost));
    result[month]=inventoryMoney(accumulated+direct,d);
  }return result;
}


export interface InventoryGenderStudy {
  gender:string;types:string[];state:'provisional'|'incomplete'|'infeasible';
  rows:{month:number;gender:string;type:string;opening:string|null;receipts:string|null;adjustments:string|null;observedCost:string|null;closing:string|null;
    costEvidence:string;state:'provisional'|'incomplete'|'infeasible'}[];
  totals:{month:number;opening:string|null;receipts:string|null;adjustments:string|null;observedCost:string|null;closing:string|null;registeredCosts:string;completeFinancialRows:boolean;state:'provisional'|'incomplete'|'infeasible'}[];
}
/** Projection AFTER a full-parent optimization. Never optimize the chosen gender independently. */
export function inventoryGenderStudy(study:InventoryStudy,gender:string):InventoryGenderStudy {
  const input=study.input,result=study.reconstruction,d=input.amountDecimals;
  if(input.scope==='conditional-cohort'||result.scope==='conditional-cohort')throw Error('A cohort cannot supply a complete gender projection');
  const groups=input.composition.groups.filter(g=>g.gender===gender),types=groups.map(g=>g.type).sort();
  const state=result.status==='infeasible'?'infeasible' as const:['feasible','unreconciled'].includes(result.status)?'provisional' as const:'incomplete' as const;
  const rows=input.months.flatMap(m=>groups.map(g=>{
    const available=result.rows.filter(r=>r.month===m.month),r=state==='provisional'&&available.length===input.composition.groups.length?available.find(r=>r.groupId===g.id):undefined,c=m.costs.find(c=>c.groupId===g.id);
    return {month:m.month,gender,type:g.type,opening:r?.opening??null,receipts:r?.receipts??null,adjustments:r?.adjustments??null,observedCost:c?.value===null||c?.value===undefined?null:String(c.value),closing:r?.closing??null,costEvidence:c?.evidence??'missing',state:r?state:state==='infeasible'?'infeasible' as const:'incomplete' as const};
  }));
  const aggregated=inventoryGenderRows(result,gender);
  const totals=input.months.map(m=>{
    const a=aggregated.find(r=>r.month===m.month),own=rows.filter(r=>r.month===m.month);
    const complete=!!a&&own.length===groups.length&&own.every(r=>r.closing!==null)&&result.rows.filter(r=>r.month===m.month).length===input.composition.groups.length;
    return {month:m.month,opening:complete?a!.opening:null,receipts:complete?a!.receipts:null,adjustments:complete?a!.adjustments:null,
      observedCost:own.length&&own.every(r=>r.observedCost!==null)?inventoryMoney(own.reduce((s,r)=>s+inventoryUnits(r.observedCost,d),0n),d):null,
      closing:complete?a!.closing:null,registeredCosts:inventoryMoney(own.filter(r=>r.costEvidence==='observed'&&r.observedCost!==null).reduce((s,r)=>s+inventoryUnits(r.observedCost,d),0n),d),completeFinancialRows:complete,state:complete?state:state==='infeasible'?'infeasible' as const:'incomplete' as const};
  });
  return {gender,types,state,rows,totals};
}

export interface InventoryTimingComparison {
  firstMonth:number;secondMonth:number;collection:string;firstDifference:string|null;secondDifference:string|null;sumDifference:string|null;
  classification:'unresolved-coverage'|'monthly-and-cumulative-source-difference'|'offsetting-monthly-differences-unproven-shift'|'no-difference';
}
/** Opposing differences are only a candidate timing pattern; no accounting movement is moved. */
export function compareInventoryCostPeriods(diagnostics:readonly InventoryFinancialDiagnostic[],firstMonth:number,secondMonth:number,d:number):InventoryTimingComparison[] {
  const a=diagnostics.find(r=>r.month===firstMonth),b=diagnostics.find(r=>r.month===secondMonth);
  if(!a||!b)throw Error('Both observed periods are required');
  const keys=[...new Set([...a.collectionDifferences,...b.collectionDifferences].map(r=>r.collection))].sort();
  return keys.map(collection=>{
    const x=a.collectionDifferences.find(r=>r.collection===collection),y=b.collectionDifferences.find(r=>r.collection===collection);
    const aUnknown=a.unknownCommercialCollections.includes(collection),bUnknown=b.unknownCommercialCollections.includes(collection);
    const av=aUnknown&&!x?null:x?.difference??'0',bv=bUnknown&&!y?null:y?.difference??'0';
    const sum=av===null||bv===null?null:inventoryMoney(inventoryUnits(av,d)+inventoryUnits(bv,d),d);
    return {firstMonth,secondMonth,collection,firstDifference:av,secondDifference:bv,sumDifference:sum,
      classification:sum===null?'unresolved-coverage':inventoryUnits(sum,d)!==0n?'monthly-and-cumulative-source-difference':av!=='0'||bv!=='0'?'offsetting-monthly-differences-unproven-shift':'no-difference'};
  });
}
