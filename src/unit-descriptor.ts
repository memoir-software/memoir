/** Persistent content ownership; paths and display names are never identities. */
export interface ArchivalScope {scope:string;root:string;kind:'guidance'|'writing';audience:'ordinary';digest:string;}
export interface UnitDescriptor {
  format:'memoir-unit-2'; memoir:string;
  ordinary:{scope:string;root:string}; editor:{scope:string;root:string};
  archivalScopes:ArchivalScope[]; generation:number; lifecycle:'staged'|'active'|'fenced'|'retired'|'deleted';
  migrationManifest?:string;
}
export function validateUnit(d:UnitDescriptor) {
  if(d?.format!=='memoir-unit-2'||Object.keys(d).some(k=>!['format','memoir','ordinary','editor','archivalScopes','generation','lifecycle','migrationManifest'].includes(k))||
    !d.ordinary||Object.keys(d.ordinary).sort().join()!=='root,scope'||!d.editor||Object.keys(d.editor).sort().join()!=='root,scope'||
    (d.migrationManifest!==undefined&&(typeof d.migrationManifest!=='string'||!d.migrationManifest.trim()))||!/^m_[a-f0-9]{32}$/.test(d.memoir)||d.ordinary?.scope!==d.memoir||
    !/^m_[a-f0-9]{32}$/.test(d.editor?.scope)||d.editor.scope===d.memoir||
    ![d.ordinary.root,d.editor.root].every(x=>/^p_[a-f0-9]{32}$/.test(x))||d.ordinary.root===d.editor.root||
    !Array.isArray(d.archivalScopes)||d.archivalScopes.some(a=>!a||Object.keys(a).sort().join()!=='audience,digest,kind,root,scope'||
      !/^m_[a-f0-9]{32}$/.test(a.scope)||!/^p_[a-f0-9]{32}$/.test(a.root)||!['guidance','writing'].includes(a.kind)||a.audience!=='ordinary'||!/^[a-f0-9]{64}$/.test(a.digest))||
    new Set([d.memoir,d.editor.scope,...d.archivalScopes.map(a=>a.scope)]).size!==2+d.archivalScopes.length||
    new Set([d.ordinary.root,d.editor.root,...d.archivalScopes.map(a=>a.root)]).size!==2+d.archivalScopes.length||
    new Set(d.archivalScopes.map(a=>a.kind)).size!==d.archivalScopes.length||!Number.isSafeInteger(d.generation)||d.generation<1||d.lifecycle!=='active')
    throw Error('unit_descriptor_invalid_or_inactive');
  return d;
}

/** Placement is mutable authority, separate from the sealed content owner. */
export type UnitOwnership=Omit<UnitDescriptor,'generation'|'lifecycle'>;
export function unitOwnership(d:UnitDescriptor):UnitOwnership {
  const {generation,lifecycle,...owner}=d;return owner;
}
export interface UnitPlacement {
  memoir:string; generation:number; lifecycle:'active'|'fenced';
  /** Exact private source-fence receipt; no endpoint or successor is implied. */
  operation?:string;
}
export function parseUnitPlacement(value:unknown,memoir:string):UnitPlacement {
  let p:UnitPlacement;try{p=JSON.parse(String(value));}catch{throw Error('unit_placement_invalid');}
  if(!p||p.memoir!==memoir||!Number.isSafeInteger(p.generation)||p.generation<1||
    !['active','fenced'].includes(p.lifecycle)||
    (p.lifecycle==='fenced'?(typeof p.operation!=='string'||!p.operation.trim()):p.operation!==undefined))
    throw Error('unit_placement_invalid');
  return p;
}
