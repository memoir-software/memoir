/** The editor's tools: one catalogue for the background editor, whose
 * runner offers them inside its task, and for the owner's AI acting as
 * editor, whose bridge offers them on the owner's own memoir (Editor: The
 * owner acting as editor). The engine checks that authority on every call;
 * a few tools work only on an editor task's fixed intake. */
import {Type,type TSchema} from 'typebox';
import type {Engine} from './engine/core.ts';

const text=()=>Type.String({minLength:1}),optional=Type.Optional;
const integer=(minimum:number,maximum?:number)=>Type.Integer({minimum,...(maximum?{maximum}:{})});
export interface EditorTool {
  name:string;description:string;
  /** Argument schemas. `page`, `reference` and `required` name pages by
   * name: the task's names in the runner, the owner's in the bridge. */
  fields:Record<string,TSchema>;
  execute(e:Engine,token:string,args:any,key:string):unknown;
}
/** The background editor's set when `task`, the owner's otherwise. */
export function editorTools(task:boolean):EditorTool[] {
  return [
    {name:'editor_status',description:task
      ?'Inspect this editor task’s remaining incoming messages, reviewer results and funding without message bodies. Pending lists concern this task, not the whole memoir.'
      :'Find the private editor memory index, the background editor’s task and eligibility, and the memoir’s available funds.',
    fields:{},execute:(e,token)=>task?e.editor.status(token):e.editor.overview(token)},
    {name:'editor_inbox',description:task
      ?'Preview this task’s assigned messages. Open each with editor_message_read for complete delivery. Follow a non-null next as after.'
      :'Read the background editor’s pending messages. Read-only: they stay in its inbox for its next task.',
    fields:task?{after:optional(text()),limit:optional(integer(1,100))}:{},execute:(e,token,a)=>task?e.editor.inbox(token,a):e.editor.pending(token)},
    ...(task?[
      {name:'editor_message_read',description:'Open one assigned message in full, with any original report.',
        fields:{message:text()},execute:(e:Engine,token:string,a:any)=>e.editor.read(token,a.message)},
      {name:'editor_conclude',description:'Conclude an assigned auxiliary notice with your actual handling or grounded deferral. It messages no one.',
        fields:{message:text(),text:text()},execute:(e:Engine,token:string,a:any,key:string)=>e.editor.conclude(token,a.message,a.text,key)},
    ]:[]),
    {name:'editor_explore',description:'Explore the tree with editorial-rule placement/scopes, sizes, usage and readership. Defaults: index page, same reference, 30-day half-life. No reading credit.',
      fields:{page:optional(text()),reference:optional(text()),after:optional(text()),limit:optional(integer(1,100)),days:optional(integer(1,90))},execute:(e,token,a)=>e.editor.explore(token,a)},
    {name:'editor_page_usage',description:'Inspect daily usage (1–90 days) and distinct-context readership (30-day half-life) relative to reference or index. Preparation counts, rereads do not; association is not importance.',
      fields:{page:text(),days:optional(integer(1,90)),reference:optional(text())},execute:(e,token,a)=>e.editor.pageUsage(token,a.page,a.days,a.reference)},
    {name:'editor_activity',description:(task
      ?'Inspect publication changes, assigned maintenance, and earlier editorRuns for this task’s same size or rule condition and exact target. Earlier runs are evidence, not assigned work.'
      :'Inspect bounded publication changes, size and rule maintenance, and editor runs over the last days (default 30).')+' Follow a non-null next cursor using its section name and after value. Inspection does not deliver task results.',
      fields:{section:optional(Type.Union([Type.Literal('changes'),Type.Literal('maintenance'),Type.Literal('editorRuns')])),after:optional(integer(0)),limit:optional(integer(1,100)),...(task?{}:{days:optional(integer(1,90))})},
      execute:(e,token,a)=>e.editor.activity(token,a)},
  ];
}
