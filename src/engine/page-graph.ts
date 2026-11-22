import type {Store} from '../store.ts';
import {refreshLinkNames,type Page} from '../pages.ts';

/** One read of a session's branch of current memory (#877): its memoir's
 * active pages with its draft owner's drafts and retirements applied. A page
 * of another memoir is read only when a caller reaches it, by ID or by its
 * name in that memoir, so the cost follows the session's own memoir and not
 * the instance. Link names are refreshed when a body is first read. Every
 * PageGraph of one transaction shares a branch until a page, draft or
 * retirement is written (Store.generation); the branch's pages are never
 * handed out. */
export class Branch {
  private readonly bodies=new Map<string,string>();
  private readonly outside=new Map<string,Page|undefined>();
  private systemPages?:Page[];
  readonly lookup={get:(key:string)=>this.page(key)};
  private readonly store:Store;
  readonly memoir:string;
  readonly pages:Map<string,Page>;
  readonly removed:Set<string>;
  constructor(store:Store,memoir:string,pages:Map<string,Page>,removed:Set<string>) {this.store=store;this.memoir=memoir;this.pages=pages;this.removed=removed;}
  /** The branch version of a page, or an active fixed system page. */
  page(key:string):Page|undefined {
    if(typeof key!=='string')return undefined;
    const local=this.pages.get(key);if(local||this.removed.has(key))return local;
    if(!this.outside.has(key)){const r=this.store.get<Page>(key);this.outside.set(key,r?.kind==='page'&&r.state==='active'&&(r.memoir==='system'||r.memoir===this.memoir)?r.data:undefined);}
    return this.outside.get(key);
  }
  /** Fixed system pages, in stored order. */
  listed(memoir:string):Page[] {
    if(memoir!=='system')return [];
    return this.systemPages??=this.store.list<Page>('page',{memoir,state:'active'}).map(r=>{
      if(!this.outside.has(r.id))this.outside.set(r.id,r.data);
      return this.outside.get(r.id)!;
    });
  }
  /** Active pages of another memoir with this name, in stored order. */
  outsideNamed(memoir:string,name:string):Page[] {return this.listed(memoir).filter(p=>p.name===name);}
  /** A body with its link names as this branch spells them. */
  body(p:Page):string {
    let body=this.bodies.get(p.id);
    if(body===undefined){body=refreshLinkNames(p,this.lookup);this.bodies.set(p.id,body);}
    return body;
  }
  /** A caller's own copy. Its body stays unrefreshed until read; assigning
   * one makes it an ordinary property, in the same position. */
  copy(p:Page):Page {
    const c={...p},branch=this;
    Object.defineProperty(c,'body',{configurable:true,enumerable:true,
      get(){return branch.body(p);},
      set(value:string){Object.defineProperty(c,'body',{value,writable:true,configurable:true,enumerable:true});}});
    return c;
  }
}
/** A session's local page graph. Iteration covers its branch; get, has and
 * named may additionally reach fixed system preparation. */
export class PageGraph extends Map<string,Page> {
  private reached=new Map<string,Page|undefined>();
  private dropped=new Set<string>();
  readonly branch:Branch;
  constructor(branch:Branch,fill=true) {
    super();this.branch=branch;
    if(fill)for(const [key,p] of branch.pages)super.set(key,branch.copy(p));
  }
  get(key:string):Page|undefined {
    if(super.has(key))return super.get(key);
    if(typeof key!=='string'||this.dropped.has(key)||this.branch.pages.has(key))return undefined;
    if(!this.reached.has(key)){const p=this.branch.page(key);this.reached.set(key,p&&this.branch.copy(p));}
    return this.reached.get(key);
  }
  has(key:string) {return this.get(key)!==undefined;}
  delete(key:string) {this.dropped.add(key);this.reached.delete(key);return super.delete(key);}
  /** Named pages in this branch or fixed system preparation. */
  named(memoir:string,name:string):Page[] {
    const local=[...this.values()].filter(p=>p.memoir===memoir&&p.name===name);
    if(memoir===this.branch.memoir)return local;
    return [...local,...this.branch.outsideNamed(memoir,name).flatMap(p=>super.has(p.id)?[]:[this.get(p.id)].filter((q):q is Page=>!!q))];
  }
  /** A copy sharing these page objects, as new Map(graph) would. */
  copy():PageGraph {
    const g=new PageGraph(this.branch,false);
    for(const [key,p] of this.entries())Map.prototype.set.call(g,key,p);
    g.reached=new Map(this.reached);g.dropped=new Set(this.dropped);
    return g;
  }
}
/** Pages named `name` in `memoir`: a PageGraph looks them up, any other
 * page map (a review's frozen version) holds them all. */
export function pagesNamed(graph:Map<string,Page>,memoir:string,name:string):Page[] {
  return graph instanceof PageGraph?graph.named(memoir,name):[...graph.values()].filter(p=>p.memoir===memoir&&p.name===name);
}
