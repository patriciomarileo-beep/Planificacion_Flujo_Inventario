import { salesFromVariation } from './planning-model';
import type { PlanningEditorCell } from './planning-scenario-editor-engine';

/** A percentage is presentation text; it becomes the existing set-sales operation. */
export function planningEditorText(cell:PlanningEditorCell,text:string){
  if(cell.variationReference===undefined||text.trim()===''||/^[+-]$|^-?\d+[.,]$/.test(text))return text;
  if(!/^-?\d+(?:[.,]\d+)?$/.test(text))return 'invalid';
  const value=salesFromVariation(cell.variationReference,Number(text.replace(',','.')));
  return value===null?'invalid':String(value);
}
