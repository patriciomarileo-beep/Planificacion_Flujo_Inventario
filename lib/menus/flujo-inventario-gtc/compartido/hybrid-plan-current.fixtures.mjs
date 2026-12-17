// SDK-shaped in-memory storage used only by tests; shares the existing atomic simulator.
export function localStorageClient(database){
 const jobs=new Map(),counts={reads:0,submits:0,lookups:0,pages:0},hooks={beforeCreate:null,readFailure:null};
 const writeHandle=id=>({
  async getMetadata(){
   counts.lookups++;const known=jobs.get(id);if(!known)throw {code:404};
   const completed=await database.backend.lookup(id);
   return[{...known.job,status:{state:'DONE',...(!completed&&known.error?{errorResult:{reason:'backendError',message:known.error.message}}:{})}}];
  },
  async getQueryResults(){const completed=await database.backend.lookup(id);return[completed?[{...completed.receipt,counts:JSON.stringify(completed.receipt.counts)}]:[],null];}
 });
 const client={kind:'local-simulation',
  job:id=>writeHandle(id),
  async createJob(job){counts.submits++;const fingerprint=job.labels.hybrid_digest+job.labels.hybrid_digest_tail;
   jobs.set(job.jobReference.jobId,{job});await hooks.beforeCreate?.(job);
   try{await database.backend.submit(job,fingerprint);}catch(error){jobs.get(job.jobReference.jobId).error=error;throw error;}
   return[writeHandle(job.jobReference.jobId)];
  },
  async createQueryJob(query){counts.reads++;if(hooks.readFailure)throw hooks.readFailure;
   const rows=[];for await(const row of await database.backend.snapshot(query))rows.push(row);
   return[{async getQueryResults(options){counts.pages++;const index=Number(options.pageToken??0);const end=index+options.maxResults;
    return[rows.slice(index,end),end<rows.length?{pageToken:String(end)}:null];}}];
  }
 };
 return{client,counts,hooks};
}
