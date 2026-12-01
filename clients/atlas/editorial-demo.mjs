/** Fictional read-only responses for Atlas's demo connection. The example includes
 * reports from different accounts and their work timelines. */
export function editorialDemo(command, args, pages, owner = true) {
  const root = [...pages.values()].find(p => !p.parent);
  const subject = [...pages.values()].find(p => p.title === "Product research") ||
    [...pages.values()].find(p => p.parent === root.id) || root;
  const privateTree = root.id.startsWith("e");
  const memoir = {id:privateTree ? "fictional-editor" : root.title === "Alex" ? "fictional-alex" : "fictional-northstar", name:root.title};
  const destination = {id:subject.id, title:subject.title, memoir:memoir.id};
  const at = minutes => "2026-10-01T09:" + String(minutes).padStart(2, "0") + ":00.000Z";
  const unavailable = () => ({error:"unavailable", message:"This record is unavailable."});
  const pendingTask = {id:"demo-scribe-open", role:"report", title:"Submitted report", state:"running", created:at(40)};
  const doneTask = {id:"demo-scribe-done", role:"report", title:"Submitted report", state:"finished", created:at(20)};
  const priorTask = {id:"demo-scribe-prior", role:"report", title:"Clarify how readers find field notes", state:"finished", created:at(4)};
  const openReport = {id:"demo-request-open", wording:"available", title:"Please update the field notes", status:"processing", submitter:{name:"Lee", you:!owner}, task:pendingTask};
  const doneReport = {id:"demo-request-done", wording:"available", title:"Make the field notes easier to find", status:"completed", submitter:{name:"Northstar", you:true}, task:doneTask, answeredAt:at(26)};
  const priorReport = {id:"demo-request-prior", title:"Clarify how readers find field notes", status:"completed", submitter:{name:"Mira", you:false}, task:priorTask, answeredAt:at(12)};
  const run = {id:"demo-editor", state:"finished", created:at(30), trigger:"page_issues", page:destination, outcome:"completed"};
  const issue = {id:"demo-issue", created:at(10), considerationState:"considered", observation:"Readers looked for field notes under this page and had to retrace their steps.",
    outcome:"The scribe added a direct route to the field notes.", request:priorReport.id, editorTask:run.id, truncated:false};
  const events = [
    {seq:5, type:"completed", at:at(12), text:"The scribe finished its report."},
    {seq:4, type:"publication", at:at(11), text:"Added a direct route to the field notes.", page:subject.id},
  ];
  if (command === "monitor") {
    const shared = {format:"memoir-monitor-1", memoir, next:null};
    if (args.view === "open" || args.view === "done") return {...shared, requests:args.view === "open" ? [openReport] : owner ? [doneReport, priorReport] : [],
      workers:[pendingTask], workersTruncated:false, processingHealth:{state:"no_recorded_problem", processor:"running"}};
    if (!owner && ![openReport.id,pendingTask.id].includes(args.id)) return unavailable();
    const task = [pendingTask, doneTask, priorTask].find(t => t.id === args.id);
    if (args.view === "request") {
      if (args.id === openReport.id) return {...shared, request:{...openReport, items:[{item:1,text:openReport.title}]}};
      if (args.id === doneReport.id) return {...shared, request:{...doneReport, reply:{at:at(26),text:"I added the field notes to the index."},items:[{item:1, text:doneReport.title, result:"saved", omissions:0, pages:[subject.id]}]}};
      if (args.id === priorReport.id) return {...shared, request:{...priorReport,
        items:[{item:1, text:"The index sends readers to an old field-notes heading. Please make the route easier to follow."}],
        reply:{at:at(12), text:"I added a direct route to the field notes and recorded the navigation difficulty for the editor."}}};
      return unavailable();
    }
    if (!task) return unavailable();
    if (args.view === "task") return {...shared, task:task === priorTask ? {...task, batch:priorReport.id,
      assignment:"Check the index route to the research field notes.", completion:"Published the clearer directions and answered the report."} : task};
    if (args.view === "events") return {...shared, task, statusEvents:true, events:task === priorTask ? events.filter(e => ["completed","publication"].includes(e.type)).map(({seq,type,at}) => ({seq,type,at})) : []};
    if (args.view === "event" && task === priorTask) {
      const event = events.find(e => e.seq === args.event && ["completed","publication"].includes(e.type));
      if (event) {
        const text = JSON.stringify(event, null, 2);
        return {...shared, event:{...event, text, offset:0, totalCharacters:text.length, nextOffset:null}};
      }
    }
    return unavailable();
  }
  if (command !== "editorial_view") return unavailable();
  if (args.view === "changes" && [priorTask.id, doneTask.id, pendingTask.id, run.id].includes(args.task)) return {changes: [priorTask.id, doneTask.id].includes(args.task) ? [{page:{...destination, active:true}, kind:"page"}] : [], next:null};
  const investigation = {...run,prompt:issue.observation,issue:issue.id,issueCount:1,decision:"The clearer route addresses the reader’s observation. Keep the published repair.",changes:[]};
  if (args.view === "open") return {open:[],next:null};
  if (args.view === "runs") return {runs:[investigation], openPageWork:true,next:null};
  if (args.view === "run" && args.task === run.id) return {run:{...investigation, completion:"Checked the new directions against the original observation. The published repair already addresses it."},
    sessions:[{id:"demo-editor-session", started:at(31), state:"finished"}], next:null, nextOffset:null};
  if (args.view === "issue" && args.issue === issue.id) return {issue, nextOffset:null};
  if (!pages.has(args.page)) return unavailable();
  if (args.view === "rules") {
    const rules = [{page:root.id, title:root.title, scope:root.id === args.page ? "document" : "subtree",
      revision:1, text:privateTree ? "Record the reason for an editorial decision and the conditions that could change it." : "Keep firsthand observations distinct from interpretations. Preserve uncertainty when summarizing field notes."}];
    if (args.page === subject.id && subject.id !== root.id) rules.push({page:subject.id, title:subject.title, scope:"document", revision:1,
      text:privateTree ? "Distinguish a pending editorial suggestion from an adopted rule." : "Name the research method alongside a finding so readers can judge its limits."});
    return {rules, next:null};
  }
  if (args.view === "issues") {
    const localIssue = privateTree ? {...issue, id:"demo-editor-note", considerationState:"pending",
      observation:"A past suggestion reads like an adopted editorial decision.", outcome:"The distinction still needs review.",
      request:null, editorTask:null} : issue;
    return {issues:args.page === subject.id ? [localIssue] : [], next:null};
  }
  return unavailable();
}
