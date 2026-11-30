/** The contribution vocabulary shared by outside accounts and internal workers.
 * Adapters add destination selection and enforce their actor's authority. The
 * retained item kind remains report: contribute is the operation, not a role. */
import {Type} from 'typebox';
import {sourceLimit,ownAccount} from './refusals.ts';
const text=()=>Type.String({minLength:1});
const number=()=>Type.Optional(Type.Integer({minimum:1}));
export const contributionCommands={
  contribute:{
    description:'Add knowledge, corrections or reader experience to the selected memoir’s unsent items. Reporting difficulties and successes is the main way memory improves. New knowledge needs supporting originals; your own witnessed experience is testimony; sources says which this item rests on. Send only material authorized for this destination. Its scribe receives the complete report. Readers can inspect evidence selected for publication. Useful page hints are strongly encouraged; placement stays with the scribe.',
    fields:{text:text(),pages:Type.Optional(Type.Array(text()))},
    /** What the item rests on, wherever the context may add sources: owed by an
     * outside contribution, and by the editor's to its private memory. */
    sources:()=>Type.Union([Type.Array(Type.Integer({minimum:1}),{minItems:1}),Type.Literal(ownAccount)],{description:`Required wherever this context can add sources with source. What this item rests on: either the numbers source returned for the originals it relies on, such as [1,2] (a named source travels with this item even if an earlier send already took it), or "${ownAccount}" when all of it is what you did, observed or concluded yourself. Anything you only read, such as a person’s words, an email or a file, needs its original as a source.`}),
  },
  feedback:{
    description:'Add test-mode feedback on Memoir’s software, tools or fixed instructions to this context’s unsent items for the developers. Developers receive the submitted text, independently of the memoir’s audience; exclude private names and content. Experience of a memoir’s knowledge or organization belongs with that memoir’s own reports and editorial work.',
  },
  source:{
    description:`Add an exact excerpt of at most ${sourceLimit.toLocaleString('en-US')} characters to this memoir’s next report and receive its number. Name that number in the sources of each item that relies on it, and say in the item which original supports which claim. Keep relevant qualifications, omit unrelated material and join exact passages from one original with […]. The title identifies the original. Send only authorized material. Readers can inspect evidence selected for publication.`,
    fields:{title:text(),excerpt:text()},
  },
  unsent:{
    description:'List this context’s unsent items and sources for the selected memoir. Remove one item or source by its number; to change it, remove it and add it again.',
    fields:{remove:Type.Optional(Type.Object({item:number(),source:number()},{additionalProperties:false}))},
  },
  send:{
    description:'Send the selected unsent items. Contributions become one session-report batch, handled together by one ordinary scribe. Other messages are delivered. Acceptance is not saving; wait for the batch’s reply when you need its result.',
    fields:{},
  },
  wait:{
    description:'Wait for a sent batch’s reply, pause or needed attention. Waiting follows the same work and starts no new writer.',
    fields:{batch:text()},
  },
};
