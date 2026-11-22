/** The contribution vocabulary shared by outside accounts and internal workers.
 * Adapters add destination selection and enforce their actor's authority. The
 * retained item kind remains report: contribute is the operation, not a role. */
import {Type} from 'typebox';
import {sourceLimit} from './refusals.ts';
const text=()=>Type.String({minLength:1});
const number=()=>Type.Optional(Type.Integer({minimum:1}));
export const contributionCommands={
  contribute:{
    description:'Add knowledge, corrections or reader experience to the selected memoir’s unsent items. Reporting difficulties and successes is the main way memory improves. New knowledge needs supporting originals; your own witnessed experience is testimony. Sent text and references must suit that memoir’s readers, who can inspect them in full. Useful page hints are strongly encouraged; placement stays with the scribe.',
    fields:{text:text(),pages:Type.Optional(Type.Array(text()))},
  },
  feedback:{
    description:'Add test-mode feedback on Memoir’s software, tools or fixed instructions to this context’s unsent items for the developers. Developers receive the submitted text, independently of the memoir’s audience; exclude private names and content. Experience of a memoir’s knowledge or organization belongs with that memoir’s own reports and editorial work.',
  },
  source:{
    description:`Add an exact excerpt of at most ${sourceLimit.toLocaleString('en-US')} characters: all relevant original content and qualifications supporting the contribution, without unrelated material. Join passages from one original with […]. The title identifies the original. Supply only content shareable with the selected memoir’s readers, who can inspect it in full.`,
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
