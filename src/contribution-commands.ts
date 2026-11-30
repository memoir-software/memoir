/** The contribution vocabulary shared by outside accounts and internal workers.
 * Adapters add destination selection and enforce their actor's authority. The
 * retained item kind remains report: contribute is the operation, not a role. */
import {Type} from 'typebox';
import {sourceLimit} from './refusals.ts';
const text=()=>Type.String({minLength:1});
const number=()=>Type.Optional(Type.Integer({minimum:1}));
export const contributionCommands={
  contribute:{
    description:'Add knowledge, corrections or reader experience to the selected memoir’s unsent items. Reporting difficulties and successes is the main way memory improves. New knowledge needs supporting originals; your own witnessed experience is testimony. Send only material authorized for this destination. Its scribe receives the complete report. Readers can inspect evidence selected for publication. Useful page hints are strongly encouraged; placement stays with the scribe.',
    fields:{text:text(),pages:Type.Optional(Type.Array(text()))},
    /** Outside contexts only: the numbered sources this item relies on. */
    sources:{sources:Type.Optional(Type.Array(Type.Integer({minimum:1}),{description:'Numbers of the sources this item relies on, as source returned them. A named source travels with this item even if an earlier send already took it.'}))},
  },
  feedback:{
    description:'Add test-mode feedback on Memoir’s software, tools or fixed instructions to this context’s unsent items for the developers. Developers receive the submitted text, independently of the memoir’s audience; exclude private names and content. Experience of a memoir’s knowledge or organization belongs with that memoir’s own reports and editorial work.',
  },
  source:{
    description:`Add an exact excerpt of at most ${sourceLimit.toLocaleString('en-US')} characters to this memoir’s next report. Identify the supporting original in each item that uses it. Keep relevant qualifications, omit unrelated material and join exact passages from one original with […]. The title identifies the original. Send only authorized material. Readers can inspect evidence selected for publication.`,
    fields:{title:text(),excerpt:text()},
    /** Outside contexts only, beside contribute's sources. */
    naming:' It returns the source’s number: name it in the sources of each item that relies on it.',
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
