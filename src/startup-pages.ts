import {Type} from 'typebox';
import {Check} from 'typebox/value';

export interface StartupPage {memoir:string;page:string;}

export const startupPagesSchema=Type.Array(Type.Object({
  memoir:Type.String({pattern:'^[a-zA-Z][a-zA-Z0-9_-]{0,63}$'}),
  page:Type.String({minLength:1,maxLength:1024}),
},{additionalProperties:false}),{maxItems:64});

export function validStartupPages(value:unknown):value is StartupPage[] {
  return Check(startupPagesSchema,value)&&value.every(ref=>ref.memoir!=='system'&&ref.page.trim()===ref.page);
}
