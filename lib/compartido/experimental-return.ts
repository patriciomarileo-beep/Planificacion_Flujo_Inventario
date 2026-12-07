const EXPERIMENTAL_DESTINATIONS = [
  '/?modulo=flujo-inventario-gtc&escenarioV2=lectura',
  '/?modulo=flujo-inventario-gtc&escenarioV2=edicion',
] as const;

/** Only two local destinations are permitted; never accept a caller-supplied origin or arbitrary path. */
export function experimentalReturnPath(value:unknown,mode=process.env.NODE_ENV,allowTest=process.env.NEXT_PUBLIC_V2_SCENARIO_TEST):string|undefined {
  if(mode!=='development'&&allowTest!=='true')return undefined;
  return typeof value==='string'&&EXPERIMENTAL_DESTINATIONS.some(path=>path===value)?value:undefined;
}
