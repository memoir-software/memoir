/** Shared explanations for refusal codes that scribes, reviewers and editors
 * meet through tools. Internal workers receive only the refusal message, so a
 * bare code tells them nothing about the rule or the next step. A call site
 * adds the objects involved (page, footnote, missing reading); this table
 * supplies the rule, whether repeating the same call can succeed later
 * (transient) and what to do instead.
 *
 * Never describe a private record here. Unknown and restricted records must
 * receive the same answer, so these texts name only what the caller supplied
 * or may already see. Codes whose callers compare the message itself, such as
 * export_busy, stay out of this table. */
type Explanation = {message:string;transient:boolean};
/** Memory batches one outside account may have unanswered at once in one
 * memoir: a stopgap until Memoir supports bulk memory import. The memory
 * kind's send check enforces it (messages.ts). */
export const unansweredMemoryLimit=10;
/** The most UTF-16 characters an AI may supply as one source (#501): a frozen
 * excerpt just large enough to support its item, never a whole collection.
 * Sources already retained keep their size and stay readable. */
export const sourceLimit=5_000;
/** The value of a contribution's `sources` that names no original: its sender's own account alone. */
export const ownAccount='own account';
/** What a contribution owes, said the same way wherever its `sources` is missing or unreadable. */
export const supportRule=`Nothing was added. A contribution says what it rests on, in sources. If any of it comes from something you read, such as a person’s words, an email, a file or a page, add that original’s exact passage with source and give the numbers, such as sources:[1,2]. Numbers stay valid after sending only in this context and memoir. Elsewhere the same number can mean another source. If all of it is what you did, observed or concluded yourself, say sources:"${ownAccount}".`;
/** The prose limit every scribe's new page meets at publication, and its
 * rule as writers read it in draft_write and the review refusal. */
export const NEW_PAGE_LIMIT=4000;
export const NEW_PAGE_RULE=`A new page holds at most ${NEW_PAGE_LIMIT.toLocaleString('en-US')} prose characters. Split its content by subject across linked pages; never make sentences denser to fit.`;
/** What publication_review asks of a source the drafts cite more often than
 * the published pages they replace. Every marker counts, so a source no
 * published page cites and a marker repeated on both halves of a split
 * paragraph are gains, and correct citing. Rewording keeps the counts. A
 * move between pages keeps them only once the page the citation left is
 * saved too or its retirement is staged; until then the source is counted.
 * A save or a draft revert says in citedMoreOften only a fact about the
 * drafts and what the review needs, never that a marker is an accident or
 * should go: CITED_MORE_SAVED to a writer that cannot stage a retirement,
 * CITED_MORE_SAVED_RETIRING to one that can (page_retire, an editor's
 * task). Only the commit_evidence refusal, which states the rule as
 * CITED_MORE_RULE, adds CITED_MORE_DUPLICATE. */
const CITED_MORE_FACT='Your current drafts cite these sources more often than the published pages they replace; publication_review needs each in sources.';
export const CITED_MORE_SAVED=`${CITED_MORE_FACT} Readers get full titles and texts. A citation moved between pages is listed until both pages are saved.`;
export const CITED_MORE_SAVED_RETIRING=`${CITED_MORE_FACT} A citation moved between pages is listed until both pages are saved or the page it left is staged for retirement.`;
export const CITED_MORE_RULE='publication_review needs each such source in sources.';
export const CITED_MORE_DUPLICATE='A marker duplicated by mistake can be removed instead.';
/** How many of those sources a save names; more counts the rest. */
export const CITED_MORE_SHOWN=8;
/** review_pages_unread when a comparison page of the stage is outside the
 * reviewer's access: no reading there makes an approval acceptable. Like
 * unavailable_preparation, it never names the page. */
export const STAGE_PAGE_UNAVAILABLE='A page of this stage is not available to this context, so an approval cannot be accepted. Memoir does not show the page. reads lists the calls this context can still make; they cannot complete the comparison. Give a negative verdict if what you read calls for one; otherwise finish as unable and name what remains unchecked.';
/** The other half of the size policy, for memory and report scribes in
 * draft_write (#809). Reorganization keeps its own existing-page goal; the
 * reorganization trigger is deliberately not theirs to think about. */
export const EXISTING_PAGE_RULE='An existing page has no size cap; do not trim it to fit.';
const explained:Record<string,Explanation> = {
  unavailable:{transient:false,message:'Nothing this session may use with this operation matches that ID or name. It may be mistyped, belong to another memoir or context, be outside your access or not apply to your role; Memoir gives the same answer in each case so private records stay private. Use an ID exactly as a result delivered it in this context; a page uses its current name in the selected memoir, with or without [[brackets]].'},
  page_other_memoir:{transient:false,message:'This page spelling names another memoir. Call again with memoir and page as returned here.'},
  unavailable_preparation:{transient:false,message:'A page in the required preparation path (the canonical parent chain or a required page) is outside this session\'s access, so the target cannot be delivered or written. Memoir does not show the blocked page. Choose another route, or raise the blocked dependency as a report without claiming to have read it.'},
  read_before_write:{transient:false,message:'Writing needs a current read, in this context, of the page and every page it depends on (its canonical parent chain and required pages). Read the pages in missing in order (changed: true means it changed after you read it; because names the page it prepares, as its parent or a required page), check that your edit still fits the current text, then repeat the call. Source reads and earlier contexts of the same task do not count.'},
  source_audience:{transient:false,message:'Every cited or supporting source must be a retained source of the memoir being written. The ID in source is not one. Compare it with the ID exactly as delivered (assignment, source_read or a page\'s references): text joined to an ID by - or _ becomes part of it. Otherwise it is unknown here or belongs elsewhere, and Memoir gives the same answer in each case. Use a delivered ID, or leave the evidence out and tell the sender which source could not be used and why.'},
  write_authority:{transient:false,message:'This session cannot write pages.'},
  duplicate_title:{transient:false,message:'Page names must be unique within a memoir; a name is the title in lower case with spaces as hyphens. If existing is your own draft of this new page, rewrite that draft by passing its page name instead of null. Otherwise choose a distinct title or improve the existing page.'},
  reorganization_required:{transient:false,message:'Moving, splitting or retiring existing pages is structural work reserved for editors. Nothing changed. Ordinary scribes keep existing pages in place and raise the needed structural change.'},
  reorganization_busy:{transient:true,message:'busyTask protects the page this reorganization would restructure. Nothing was launched. Wait for it with task_wait({task:busyTask.id}), then launch again.'},
  review_page_version:{transient:false,message:'That page is not in the requested version of this stage: the stage adds or removes it. Read it with the version returned here.'},
  review_pages_unread:{transient:false,message:'Approval needs every old and proposed stage page delivered whole in this context. Pass each entry of reads to review_page in order, then give the verdict again.'},
  draft_unread:{transient:false,message:'Read the retained draft with draft_read in this context first; your own earlier drafts count as read only in the context that wrote, read or reviewed them.'},
  tool_unavailable:{transient:false,message:'No operation ran: this session offers no tool by that name. Call only the tools listed for this session, one per response.'},
  task_not_running:{transient:false,message:'This task is not running in this session: it finished, failed, was stopped or is held by another session. Nothing changed. Inspect it with task_inspect instead of repeating the call.'},
  bulk_import_unsupported:{transient:true,message:`Memoir does not currently support bulk memory import: ${unansweredMemoryLimit} of your memory batches in this memoir are still being processed. Nothing was sent; your items remain unsent. Instead, add memory intentionally: sequentially and carefully, waiting for earlier batches to finish (wait) before sending more (→ [[system:import]]).`},
  editor_saving_unsent:{transient:false,message:'Nothing closed: your memory items are still unsent. Send them with send, wait for each memory batch with wait({batch}), then hand off or finish.'},
  editor_saving_unfinished:{transient:true,message:'Nothing closed: a memory batch you sent is not answered yet. Wait for each one in batches with wait({batch}), then hand off or finish.'},
  editor_saving_failed:{transient:false,message:'Nothing closed: a memory batch you sent was not fully saved. Receive its reply with wait({batch}) if you have not, check what is missing in the current pages, then add it again as memory items and send them. That later batch, once saved and received, replaces the failed one here.'},
  editor_saving_result_unread:{transient:false,message:'Nothing closed: you have not received the reply of each memory batch in batches. Receive it with wait({batch}) and check it, then hand off or finish.'},
  editor_saving_omitted:{transient:false,message:'Nothing closed: each memory batch in batches was saved except for claims its scribe left out on purpose, listed with reasons in the reply you received. For each batch, either add again as memory items the claims later editors still need, with the support asked for, send them and wait for that batch; or record that nothing more is needed with omissions_accept({batch,reason}). Then hand off or finish.'},
  omissions_unacceptable:{transient:false,message:'Nothing was recorded: only claims a scribe left out on purpose from a batch it otherwise saved can be accepted. This batch has none: it was saved in full, or an item was not saved, or its scribe failed, stopped or did not report success. For a batch not saved in full, add what is missing again as memory items and send them.'},
  omissions_reason:{transient:false,message:'Nothing was recorded: reason says, in 1 to 1,000 characters, why later editors do not need the omitted claims.'},
  nothing_unsent:{transient:false,message:'Nothing was sent: this context has no unsent items for that memoir. Add them with contribute first.'},
  idle_time:{transient:false,message:'Choose a whole number of minutes from 1 to 10080, or use minutes:"default" with scope:"account" to follow the memoir.'},
  unsent_entry:{transient:false,message:'Name exactly one unsent item or source to remove by the number its command returned; unsent lists the current ones. Nothing was removed.'},
  message_kind:{transient:false,message:'This context cannot send that kind of message to that memoir. Nothing was added.'},
  relevant_page:{transient:false,message:'Nothing was added. Check reason for the rejected page hint. Use a current page the recipient can find, by name in this memoir or as [[memoir-name:page-name]] in a connected memoir. To propose a new page, describe it in your report and suggest a likely existing parent if you know one. You can also omit the hint.'},
  item_source:{transient:false,message:'Nothing was added. Check reason for the rejected source number. An item names its support by the numbers source returned to this context for this memoir; a number stays valid after a send has taken that source. An item that rests on no original says sources:"own account" instead.'},
  item_support:{transient:false,message:`${supportRule} given is what this call supplied; unsentSources lists the numbers waiting in this context.`},
  batch_size:{transient:false,message:'Nothing was added. A batch\'s sources and relevant pages must stay readable by one scribe, within limit characters. Send the unsent items already held and add the rest to the next batch; an item there that relies on a source already sent in this context and memoir names its number in sources.'},
  source_too_large:{transient:false,message:`Nothing was added. A source holds at most ${sourceLimit.toLocaleString('en-US')} characters: an exact excerpt of its original with just the passages that support what its item asks to remember. Add only those passages, as several sources if needed, marking cuts with […] and titling each so the original can be found and saying it is an excerpt. The memory item says exactly what to remember from them and why.`},
  original_unavailable:{transient:false,message:'That ID is not an open message assigned to you for a reply: it may already be answered, assigned elsewhere or need no reply. Use the ID of the message you were assigned.'},
  original_unanswered:{transient:false,message:'Every attention outcome or catch-up message assigned to this task needs its conclusion with editor_conclude before the task can finish.'},
  children_unfinished:{transient:true,message:'A child task is still unfinished. Wait for it with task_wait and receive its result before closing.'},
  child_results_unread:{transient:false,message:'A finished child\'s result has not been received. Receive it with task_wait before closing.'},
  child_authority:{transient:false,message:'Editor tools commission report or reorganization scribes for the ordinary memoir or its private editor memory. Save management learning there through memory items and send. Nothing was launched.'},
  owner_required:{transient:false,message:'Only the owner of this ordinary memoir, through its own credential, can do this. Nothing was done.'},
  editor_task_required:{transient:false,message:'This works only inside a background editor task, on its fixed intake. Use editor_inbox and editor_activity instead. Nothing was done.'},
  message_recipient:{transient:false,message:'Nothing was added. reason says why this recipient was refused.'},
  editor_message_unread:{transient:false,message:'Open this message with editor_message_read before acting on it.'},
  no_drafts:{transient:false,message:'No review was created: this session has no drafts, so there is nothing to review or publish. With no page change, finish with task_finish, which closes writing; to change pages, draft them first.'},
  items_unconfirmed:{transient:false,message:'The task did not finish: items lists batch items not yet confirmed. Confirm each with item_confirm, then finish again.'},
  held_option:{transient:false,message:'Name one held batch with send or discard, not both; with neither, held lists them. Nothing changed.'},
  batch_item:{transient:false,message:'No item by that number in your batch; items lists them. Nothing was confirmed.'},
  item_result:{transient:false,message:'results lists the results this batch accepts. Nothing was confirmed.'},
  item_reason:{transient:false,message:'A not_saved or unchanged confirmation needs reason: why nothing was saved or no page change was needed. Nothing was confirmed.'},
  item_pages:{transient:false,message:'Nothing was confirmed: reason explains the page this confirmation cannot name. saved names pages this task published; already_saved names current pages that hold the information.'},
  batch_answered:{transient:false,message:'This batch already has its reply. Nothing changed.'},
  no_batch:{transient:false,message:'This task answers no batch; return its result with task_finish.'},
  handoff_limit:{transient:false,message:'A handoff holds at most 4,000 characters. Shorten it and keep longer working state in task_scratchpad.'},
  scratchpad_limit:{transient:false,message:'The scratchpad holds at most 16,000 characters. Shorten it and save again.'},
  completion:{transient:false,message:'task_finish needs outcome success, partial or unable and a completion of 1 to 4,000 characters.'},
  message_too_long:{transient:false,message:'This text exceeds 16,000 characters. Shorten it and keep long supporting material in sources.'},
  stale_review:{transient:false,message:'This review no longer matches current state, so its token cannot be used. Nothing was published or released. Review again and use the new token.'},
  independent_review_required:{transient:false,message:'Independent review is unresolved. Use task_wait for an unfinished reviewer. An approval needs reviewFeedback.commitEligible true for this token. After a rejection, address the findings and request publication_review again.'},
  stage_not_delivered:{transient:false,message:'Read the whole stage with review_stage, or review_stage_part until complete, before giving a verdict.'},
  review_verdict_recorded:{transient:false,message:'This review already has a verdict from this reviewer task, or the task is no longer running. A recorded verdict cannot be changed.'},
  source_investigation_required:{transient:false,message:'Record your source investigation with reorganization_check before structural edits.'},
  page_retired:{transient:false,message:'That page is retired and no longer part of current memory. Its earlier versions remain readable through page_history and history_read.'},
  page_title:{transient:false,message:'A title must be one line without leading or trailing spaces, brackets or |.'},
  requirements:{transient:false,message:'YAML requires must be a list of distinct page names.'},
  duplicate_citation:{transient:false,message:'Each footnote label may be defined only once. Rename or merge the repeated definition.'},
  system_preparation:{transient:false,message:'This context has not read its role\'s system teaching, which comes before other operations. missing lists, in order, every page still needed before this call, including the requested page\'s own preparation; changed marks a page read here at an earlier revision. Read them in that order, starting with nextRead, then retry.'},
  task_preparation:{transient:false,message:'This task\'s required pages are not all read in this context. missing lists, in order, every page still needed before this call; changed marks a page read here at an earlier revision. Read them in that order, starting with nextRead, then retry.'},
  preparation_changed:{transient:true,message:'Memory changed while this read was delivering the page and its preparation, so nothing was delivered or credited. Retry the same read.'},
  memoir_busy:{transient:true,message:'Memoir was briefly busy with other work and stopped this call; it changed nothing. Repeat the same call. If it fails again, wait a minute and repeat it.'},
  preparation_cycle:{transient:false,message:'These links or requirements would make a page part of its own preparation. Remove the requirement or canonical link that closes the loop.'},
  connection_required:{transient:false,message:'A page requires or links to another memoir\'s page without an active connection from its own memoir. Remove that requirement or link, or raise a report saying the connection is needed.'},
  index_parent:{transient:false,message:'A memoir\'s index is its root and has no canonical parent. Turn the link to it into an optional door (→ [[name]]).'},
  index_retirement:{transient:false,message:'A memoir\'s index cannot be retired.'},
  requirement_target:{transient:false,message:'A required page is not part of the proposed memory. Remove the requirement or restore its target.'},
  new_page_size:{transient:false,message:NEW_PAGE_RULE},
  reorganization_target_size:{transient:false,message:'The task did not finish: success requires the assigned page within maximum prose characters. Move detail by subject to a child or sibling and rewrite what you move as readable prose; never make sentences denser to fit. Otherwise finish as partial or unable; the target stays eligible for work.'},
  system_immutable:{transient:false,message:'System memory is fixed and cannot be changed through Memoir operations.'},
};
export type RefusalDetail = Record<string,unknown>;
/** A string keeps its exact wording; an object adds fields to the shared
 * explanation (its own message wins). Unexplained bare codes stay bare. */
export function refusalText(code:string,detail?:string|RefusalDetail):string {
  if(typeof detail==='string')return detail;
  const known=explained[code];
  if(!known&&!detail)return code;
  return JSON.stringify({error:code,message:known?.message,...detail,transient:detail?.transient??known?.transient});
}
export const explainedRefusals=Object.keys(explained);
/** One flat object for a refusal an AI receives as a tool result: the code,
 * the explanation and its detail fields side by side, never the engine's JSON
 * nested as a string. transient appears only when repeating can succeed. */
export function refusalFields(code:string,message:string):Record<string,any> {
  let detail:any;try{detail=JSON.parse(message);}catch{}
  if(!detail||typeof detail!=='object'||Array.isArray(detail))return {error:code,message};
  const {error:_,transient,...rest}=detail;
  return {error:code,...rest,...(transient?{transient}:{})};
}
