// Local atomic simulator only. It has no BigQuery/network dependency.
const {expandCompactHybridPlan}=await import('./hybrid-plan-save-transaction.ts');
const {hybridLocalStorageHeads,hybridLocalStorageRowJson}=await import('./hybrid-plan-storage-identity.ts');
const {HybridSaveError}=await import('./hybrid-plan-save-transport.ts');
export function localBackend(initial={general:[],gender:[],type:[]}){
 let state=structuredClone(initial),lock=Promise.resolve(),calls=0,failAt=null,loseResponse=false;
 const jobs=new Map();
 const backend={kind:'local-simulation',snapshot:async query=>(async function*(){for(const level of ['general','gender','type'])for(const row of state[level])if(row.ANIO===query.params.year&&row.MARCA===query.params.brand&&row.CLASE===query.params.className)yield{level,rowJson:hybridLocalStorageRowJson(row,level)};})(),lookup:async id=>jobs.get(id)??null,
  async submit(job,fingerprint){
   calls++;
   const previous=lock;let unlock;lock=new Promise(r=>unlock=r);await previous;
   try{
    const old=jobs.get(job.jobReference.jobId);if(old){if(old.fingerprint!==fingerprint)throw new HybridSaveError(409,'id-reused','Identificador usado');return old.receipt;}
    const params=Object.fromEntries(job.configuration.query.queryParameters.map(p=>[p.name,p.parameterValue.arrayValues?.map(v=>v.value)??p.parameterValue.value]));
    const manifest=JSON.parse(params.manifest),expected=JSON.parse(params.heads);
    const rows=expandCompactHybridPlan({rows:JSON.parse(params.rows),texts:params.texts,manifest,archive:Buffer.from(params.archive,'base64')});
    const levels=['general','gender','type'];
    const matches=r=>r.ANIO===Number(params.year)&&r.MARCA===params.brand&&r.CLASE===params.className;
    const selected=Object.fromEntries(levels.map(l=>[l,state[l].filter(matches)]));
    const observed=hybridLocalStorageHeads(selected);
    // Durable job lookup above handles retries; every new job must pass the CAS.
     for(const l of levels){const head=expected[l];if(head===null?selected[l].length!==0:selected[l].length!==head.count||selected[l].some(r=>r.ID_GUARDADO!==head.id||r.ACTUALIZADO_EN!==head.updatedAt)||head!==null&&observed[l]?.contentHash!==head.contentHash)throw new HybridSaveError(409,'conflict','Versi?n antigua');}
     if(levels.some(l=>selected[l].some(r=>{const m=JSON.parse(r.DETALLE_JSON).hybrid?.manifest;return m?.format!=='hybrid-applied-plan'||m.save?.identity?.model!=='hybrid';})))throw new HybridSaveError(409,'legacy-protected','Plan de Patricio protegido');
     const all=levels.flatMap(l=>selected[l]);
     if(all.length&&(selected.general.length!==12||selected.gender.length===0||selected.type.length===0
       ||['ID_GUARDADO','ACTUALIZADO_EN','ACTUALIZADO_POR'].some(key=>new Set(all.map(r=>r[key])).size!==1)
       ||new Set(all.map(r=>JSON.stringify(JSON.parse(r.DETALLE_JSON).hybrid?.manifest))).size!==1))throw new HybridSaveError(409,'existing-incompatible','Guardado parcial o mezclado');
     for(const l of levels){const groups=new Map();for(const r of selected[l]){const key=JSON.stringify([r.GENERO??null,r.TIPO??null]);const months=groups.get(key)??[];months.push(r.MES);groups.set(key,months);}
       for(const months of groups.values())if(months.length!==12||new Set(months).size!==12||Math.min(...months)!==1||Math.max(...months)!==12)throw new HybridSaveError(409,'existing-incompatible','Meses incompletos');}
     const draft={...state};
     for(const l of levels){draft[l]=state[l].filter(r=>!matches(r));if(failAt===l+'-delete')throw Error('simulated failure');draft[l]=[...draft[l],...rows[l]];if(failAt===l+'-insert')throw Error('simulated failure');}
     if(failAt==='commit')throw Error('simulated failure');state=draft;
    const heads=hybridLocalStorageHeads(rows);
    const receipt={id:params.saveId,updatedAt:params.savedAt,updatedBy:params.author,counts:Object.fromEntries(levels.map(l=>[l,rows[l].length])),hashes:Object.fromEntries(levels.map(l=>[l,heads[l].contentHash]))};
    jobs.set(job.jobReference.jobId,{fingerprint,receipt});
    if(loseResponse){loseResponse=false;throw Error('committed; response lost');}
    return receipt;
   }finally{unlock();}
  }
 };
 return {backend,get state(){return state;},get calls(){return calls;},fail(stage){failAt=stage;},lostResponse(){loseResponse=true;}};
}
