/** A memoir's identity is its stable ID; a name is only the namer's label for
 * it (#742). Each namer keeps its own mapping and resolves its conflicts:
 * a name already issued keeps its memoir, and a later binding that wants it
 * takes the namer's prefix instead. */

/** The name a binding takes beside the names already issued: its own, or
 * `prefix-name` (then `prefix-name-2`, …) when that is taken. */
export function freeName(taken:(name:string)=>boolean,prefix:string,name:string){
  if(!taken(name))return name;
  let free=`${prefix}-${name}`,n=2;while(taken(free))free=`${prefix}-${name}-${n++}`;
  return free;
}
/** Keep each binding's spelling, including distinct aliases for one identity.
 * Repeated discovery reuses an already issued name instead of allocating again. */
export function nameMemoirs(names:Map<string,string>,bindings:{name:string;memoir:string}[],prefix:string){
  for(const binding of bindings){
    names.set(freeName(name=>names.has(name)&&names.get(name)!==binding.memoir,prefix,binding.name),binding.memoir);
  }
  return names;
}
