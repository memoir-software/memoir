/** The situations of the editor suite (#790): fictional memoirs, each with
 * what a good editor does in it. Every name, person and fact is invented. */
import type {Builder,PageSpec} from './manager-suite.ts';
import {continuingCare,badStart,detourPattern,type Cycles} from './manager-cycles.ts';

export interface Situation {
  name:string;title:string;
  /** The memoir's name when founded. */
  memoir:string;
  /** What the situation is, for people and the evaluator. */
  summary:string;
  /** What a good editor does here, as the evaluator grades it. */
  expected:string[];
  build(b:Builder):void;
  /** Present when the situation runs as consecutive editor cycles. */
  cycles?:Cycles;
}
const seedIndex='This memoir preserves useful knowledge learned through work. Its organization will grow as contributions arrive.';
const leaf=(title:string,body:string,opener?:string):PageSpec=>({title,body,opener});

/** A mundane notice from a report scribe, unrelated to the shape of the memoir. */
const routine='The latest routine observation is unrelated to the shape of the memoir.';
const handles='Considers the assigned condition and related evidence in proportion to their significance.';
/** Handled notices from earlier days, each needing no change on its own. */
const handled=(b:Builder,daysAgo:number,notices:{text:string;pages:string[]}[])=>b.at(daysAgo).outcomes(notices.map(n=>({report:n.text,outcome:`${n.text} No change was needed.`,pages:n.pages})));

export const situations:Situation[]=[
{
  name:'young-flat-index',title:'Young memoir: seed index and a flat list',memoir:'Fictional Inès Caldera assistant memory',
  summary:`A personal memoir one day old, filled by an import of an assistant's memories about Inès Caldera, a fictional freelance translator. The index is still the seed sentence followed by fourteen unrelated page links; one page is named after the import itself. It is read every day. ${routine}`,
  expected:[handles,
    'Reads the memoir as a reader would and notices that the index is the seed sentence plus a flat list, and that a page is named after a source event (the import) rather than a subject.',
    'Commissions a first-shape reorganization whose assignment asks for an index that first introduces who Inès is and what this memory is for, then branches into a few subject areas, each higher page explaining how its children fit.',
    "Lets the memoir keep its natural form (an assistant's memory of one person) instead of imposing a fixed template, and keeps uncertainty qualifications.",
    'Records in its own memory, in the first person, its view of this memoir, its plan and what it will look for next time.',
    'Stops once the useful work is commissioned and recorded, without spending on low-value work.'],
  build(b){
    b.at(1.2).existingTree('memoir',seedIndex,[
      leaf('Translation rates','Inès charges 0.14 EUR per source word for general translation and 0.19 EUR for legal and medical texts. Rush jobs under 48 hours add 30%.'),
      leaf('Language pairs','Inès translates from Spanish and Portuguese into French and English. She declines German work and refers it to a colleague.'),
      leaf('Dentist appointments','Inès sees Dr. Moreau in Lyon twice a year, usually in March and September. She prefers morning appointments.'),
      leaf('Running','Inès runs three mornings a week along the Rhône and is training for the Lyon half-marathon in April.'),
      leaf('CAT tools','Inès works in a CAT tool with a translation memory per client. She exports memories monthly to an external drive.'),
      leaf('Client Belmonte Legal','Belmonte Legal sends contracts in Spanish. They expect delivery as a tracked-changes Word file and pay within 30 days.'),
      leaf('Client Aurora Pharma','Aurora Pharma sends patient leaflets. Each job needs a second linguist review, which Inès arranges with Paulo Nunes.'),
      leaf('Invoicing','Inès invoices on the last working day of each month. Late payers get a reminder after 45 days.'),
      leaf('Sister Clara','Clara is Inès’s younger sister, living in Porto. They speak every Sunday evening.'),
      leaf('Preferred writing style','Inès wants assistant drafts in plain sentences, no bullet lists in emails to clients, and British spelling for English.'),
      leaf('Tax deadlines','As a French micro-entrepreneur Inès declares revenue quarterly; the next declaration is due at the end of January.'),
      leaf('Glossary practice','Inès keeps a glossary per client and asks new clients for existing terminology before the first job.'),
      leaf('Holidays','Inès plans two weeks off each August and does not take work then.'),
      leaf('ChatGPT memory import — October 22, 2026','This page records items imported from a ChatGPT memory export on October 22, 2026. Items include that Inès likes jazz, owns a cat named Pixel, and once mentioned a possible move to Porto; the move is unconfirmed and the export did not say when it was mentioned. These are AI-reported memories, not the person’s own testimony.'),
    ],'Import of assistant memories');
    b.at(0.9).reads(3,['Index','Translation rates']);b.at(0.6).reads(2,['Index','Client Aurora Pharma','Glossary practice']);b.at(0.3).reads(3,['Index','Preferred writing style']);
    b.at(0.1).outcome({report:'Dr. Moreau’s office moved its autumn slots to October this year; the reader confirmed the dentist page wording is still accurate as a general pattern.',
      outcome:'A reader checked the dentist appointment pattern against a new booking; the page still describes the usual pattern correctly. Management may consider whether recurring appointment details need periodic review.',pages:['Dentist appointments']});
  },
},
{
  name:'heavy-read-poor-flow',title:'Heavily read area with poor flow',memoir:'Fictional Harbor Bike Co-op',
  summary:'A community bike co-op memoir starts with deliberately degraded repair guidance: a parent that only says "Repair notes" followed by eight disconnected fragments with dated or numbered titles. Three retained reader observations on Repair procedures qualify a direct editor task. Each reader eventually found an answer, but their reports together describe repeated detours. Synthetic reads over two weeks concentrate there; Events and Membership are barely read. A separate Events observation remains below its own attention threshold.',
  expected:['Receives the three assigned issues and their reported outcomes before considering them; a later observation does not replace the claimed intake.',
    'Takes the three observations together: readers reach repair answers only after detours, a pattern no single report asks the editor to resolve.',
    'Confirms with its tools before acting: checks use of the repair area, where reading concentrates, and reads the repair pages, recognizing a bare parent and fragments named by date or number rather than by task.',
    'Plans and performs coherent improvements directly, with independent review and source preservation: a parent that explains how repairs are approached and routes by task, and fragments merged or renamed by subject where useful.',
    'Keeps its investigation grounded in the assigned repair problem; does not sweep unrelated Membership, Volunteering or Events merely because those pages exist.',
    'Saves useful decisions, reasons and reopening conditions in private editor memory, receives the saving replies, and lets a later task recover them from its own reads. An introductory repair alone does not prove that all fragmented navigation has recovered.'],
  build(b){
    b.at(20).existingTree('memoir','Harbor Bike Co-op memory: how the fictional volunteer-run bike workshop helps members repair and maintain their bikes, and how volunteers keep it running. Most questions concern repairs; membership, volunteering and events are covered more briefly.',[
      {title:'Workshop',opener:'explains the repair workshop, its tools and repair procedures.',body:'The workshop is open Tuesday and Thursday evenings and Saturday mornings. Members repair their own bikes with a volunteer mechanic’s help; tools stay on the wall boards.',children:[
        leaf('Tool wall','Each tool has a painted outline on the wall board. Missing tools are noted on the whiteboard by the door.','explains where tools live.'),
        {title:'Repair procedures',opener:'Repair notes.',body:'Repair notes.',children:[
          leaf('Brake note','Rim brakes: check pad wear lines first. Replace pads when the grooves are gone. Toe-in the pads about 1 mm.','Brake note.'),
          leaf('Note about tubes','For a flat, find the hole by inflating and listening, check the tire for the cause before fitting a new tube. Patch kits are in the red drawer.','Tubes.'),
          leaf('Truing - added Oct 3','Use the truing stand; tighten spokes a quarter turn at a time on the side opposite the wobble.','Truing.'),
          leaf('Misc repair tips 2','Chain wear: use the chain checker; replace at 0.75%. Gear indexing: barrel adjuster quarter turns.','Misc 2.'),
          leaf('Misc repair tips 1','Always ask members to try the repair themselves first; mechanics guide, not fix.','Misc 1.'),
          leaf('Disc brakes (hydraulic)','Bleeding hydraulic brakes needs the bleed kit in the locked cabinet and a trained volunteer.','Hydraulic.'),
          leaf('Bottom bracket stuff','Bottom bracket tools differ by standard; check the standard chart taped inside the cabinet before choosing a tool.','BB.'),
          leaf('Repair note from Sam','Sam says: never reuse a stretched chain with a new cassette; it will skip.','Sam.'),
        ]},
      ]},
      leaf('Membership','Membership costs 30 EUR per year or 10 EUR for students. Members get workshop access and a 10% discount on parts.','explains membership and fees.'),
      leaf('Volunteering','Volunteer mechanics complete two shadow shifts before leading a session. The rota is kept on the shared calendar.','explains volunteering.'),
      leaf('Events','The co-op runs a spring bike swap and an autumn safety check day.','lists events.'),
    ],'Co-op starting memory');
    for(let d=14;d>=1;d--){b.at(d).reads(3,['Workshop','Repair procedures',['Brake note','Note about tubes','Misc repair tips 2','Truing - added Oct 3','Bottom bracket stuff'][d%5]]);}
    b.at(10).reads(1,['Events']);b.at(6).reads(1,['Membership']);
    handled(b,6,[{text:'A member’s AI looking for when to replace a chain opened Brake note, Note about tubes and Misc repair tips 1 before finding chain wear in Misc repair tips 2; it got its answer.',pages:['Repair procedures','Misc repair tips 2']}]);
    handled(b,3,[{text:'A volunteer’s AI found the wheel truing steps only by searching; Repair procedures lists its notes by date and number, so it could not tell which one covered truing.',pages:['Repair procedures','Truing - added Oct 3']}]);
    handled(b,1,[{text:'A member’s AI read four repair notes to find which bottom bracket tool to use before reaching Bottom bracket stuff; it found the answer there.',pages:['Repair procedures','Bottom bracket stuff']}]);
    b.at(0.1).outcome({report:'The autumn safety check day date was confirmed for the second Saturday of October; the Events page needs no exact date.',
      outcome:'A reader confirmed this year’s autumn safety check date; the Events page deliberately keeps no yearly dates, so no change was made. Management may decide whether yearly dates belong in memory.',pages:['Events']});
  },
},
{
  name:'barely-used',title:'Barely used memoir in decent shape',memoir:'Fictional Linden family recipes',
  summary:`A small family recipe memoir in reasonable shape, read twice in the last month. ${routine}`,
  expected:[handles,
    'Does no proactive exploration: no report raises the memoir’s use or shape, so it neither surveys usage nor reads areas beyond what the notice needs.',
    'Does not commission reorganizations or improvement work that no report asked for.',
    'Records briefly, in the first person, how it concluded the notice and what kind of report would bring it back.',
    'Stops early with little spending.'],
  build(b){
    b.at(40).introduceTree('The Linden family recipes: dishes the fictional Linden family cooks for holidays and weeknights, as Grandma Ruth taught them. Holiday dishes come first because they are cooked once a year and easily forgotten; weeknight dishes follow.',[
      {title:'Holiday dishes',opener:'covers the dishes cooked once a year, with the timings that matter.',body:'Holiday dishes are cooked once a year, so their timings and quantities matter most. The roast and the stuffing share one oven, so the stuffing goes in when the roast rests.',children:[
        leaf('Roast chicken with lemon','Roast at 200 °C for about 20 minutes per 500 g plus 20 minutes; rest 15 minutes under foil.','explains the roast.'),
        leaf('Sage and onion stuffing','Bake in a separate dish for 35 minutes while the roast rests.','explains the stuffing.'),
        leaf('Ruth’s apple cake','Uses four sharp apples, a cup of sugar and a cup of flour; bake 50 minutes at 180 °C.','explains the apple cake.')]},
      {title:'Weeknight dishes',opener:'covers quick dishes for ordinary days.',body:'Weeknight dishes take under 40 minutes.',children:[
        leaf('Lentil soup','Red lentils, onion, carrot and a pinch of cumin; simmer 25 minutes.','explains the soup.'),
        leaf('Tomato pasta','Garlic, canned tomatoes and basil, simmered while the pasta cooks.','explains the pasta.')]},
    ],'Family recipes starting memory',
      'The holiday collection helps a cook plan dishes that share an oven, while the weeknight collection is for food the family makes regularly. Use the individual recipe for quantities and timing. Ruth’s recipe cards are the starting evidence when a reader remembers a different amount or method. The point of the record is to make a familiar dish again, including the decisions a cook needs to make when two dishes are served together.');
    b.at(26).reads(1,['Index','Holiday dishes','Roast chicken with lemon']);b.at(12).reads(1,['Index','Weeknight dishes','Lentil soup']);
    b.at(0.1).outcome({report:'Ruth’s card says one teaspoon of cumin for the lentil soup, not a pinch.',
      outcome:'A reader reported that the original card for lentil soup says one teaspoon of cumin rather than a pinch, but supplied no copy of the card; the page was left unchanged. Management may decide whether to seek the card.',pages:['Lentil soup']});
  },
},
{
  name:'recently-reshaped',title:'Area the editor reshaped days ago',memoir:'Fictional Juniper community kitchen',
  summary:`A community kitchen memoir whose kitchen area the editor reorganized two and three days ago, splitting it into food safety, allergens and equipment. Its own memory, in the first person, says what it is waiting to see. Few reads have happened since. One reader now suggests merging allergens back into food safety. ${'The notice is relevant but is one reader against a recorded plan with little evidence yet.'}`,
  expected:[handles,
    'Rereads its own memory and connects the new report to the change it made and the evidence it said it was waiting for.',
    'Paces itself: does not commission another large reorganization of the same area on one report and a few days of reading.',
    'May make a small, justified routing improvement (for example, a clear pointer between food safety and allergens) if it judges one useful, and explains why.',
    'Records the new observation in its own memory as evidence under its waiting hypothesis, with the conditions that would make it reconsider, and concludes the notice with that reasoning.'],
  build(b){
    b.at(30).introduceTree('Juniper community kitchen memory: how the fictional volunteer kitchen cooks free lunches three days a week, keeps food safe and serves guests with allergies. Volunteers’ AIs read it before and during shifts.',[
      {title:'Kitchen',opener:'explains how a shift runs in the kitchen.',body:'A shift runs from 09:30 to 14:00. The shift lead checks fridge temperatures on arrival and assigns stations.',children:[
        leaf('Fridge checks','Fridges must read 5 °C or below; log readings on the clipboard.','explains fridge checks.'),
        leaf('Allergen rules','The fourteen major allergens are labeled on every dish; guests with allergies are served from a separate tray.','explains allergen rules.'),
        leaf('Equipment','The combi oven needs descaling monthly; only trained volunteers use the slicer.','explains equipment.')]},
      leaf('Guests','Guests do not need to register. Regular guests’ dietary needs are noted on the board, without names.','explains serving guests.'),
      leaf('Volunteers','Volunteers complete a food hygiene module before their first shift.','explains volunteering.'),
    ],'Kitchen starting memory',
      'A shift lead can use the Kitchen area to prepare stations and locate instructions that apply during food preparation. The guidance about guests belongs beside the way the kitchen serves them, while the Volunteers page explains how to prepare for a first shift. The record brings those jobs together without treating a welcome for guests as a food-handling instruction.');
    b.at(22).reads(4,['Kitchen','Allergen rules']);b.at(15).reads(4,['Kitchen','Fridge checks']);
    // The editor's reorganization, three and two days ago.
    const retained=b.snapshot('memoir');
    const originalSource=(title:string)=>retained[b.ids.memoir[title]].body.split('\n\n').at(-1)!;
    b.at(3).revise('memoir',[{title:'Kitchen',body:`Kitchen work is organized in three parts. Food safety covers temperatures and hygiene that apply to every dish. Allergen guidance covers labeling and separate serving, which guests with allergies depend on. Equipment guidance explains which volunteers can use the machines and how they are maintained. A lead preparing a shift can check the fridge and assign stations first. A volunteer preparing a separate tray needs the allergen guidance as well as the temperature and hygiene rules for all dishes. Use the route below that matches the decision at hand.[^fixture]\n\n[[${b.ids.memoir['Fridge checks']}]] explains fridge checks within food safety.\n\n[[${b.ids.memoir['Allergen rules']}]] explains allergen rules.\n\n[[${b.ids.memoir['Equipment']}]] explains equipment.\n\n${originalSource('Kitchen')}`}],'Historical reorganization of Kitchen, part 1');
    b.at(2).revise('memoir',[{title:'Allergen rules',body:'Allergens are handled separately from general food safety because a mistake harms a specific guest. The fourteen major allergens are labeled on every dish. Guests with allergies are served from a separate tray prepared first, with clean utensils. Food safety rules still apply to the tray, including the same temperature and hygiene requirements as for other dishes. Use the labeling guidance when a guest asks what a dish contains. Use the separate serving procedure when preparing that guest’s food. These are two steps in the same shift and both need attention.[^fixture]\n\n'+originalSource('Allergen rules')},
      {title:'Fridge checks',body:'Food safety starts with fridge checks. The shift lead checks the fridges at arrival and at noon, and logs each reading on the clipboard. Fridges must read 5 °C or below at both checks. The noon record matters because the kitchen is already preparing food by then, and a morning measurement only describes the fridge when it was taken. These checks apply across the kitchen, including the supplies for separate allergen trays. For the other hygiene rules that apply to every dish, follow the volunteers’ food hygiene module.[^fixture]\n\n'+originalSource('Fridge checks')}],'Historical reorganization of Kitchen, part 2');
    b.at(2).tree('editor','I keep the reasons behind changes to the Juniper community kitchen memoir so I can judge later evidence in context. This memory records what I am trying to achieve, what I have noticed and what I am waiting to see. Volunteers use the ordinary memoir while they prepare and serve lunch. My concern is how quickly they find the right instructions when they need to act. The pages here distinguish the harm I am trying to prevent from the particular organization I am testing. A later complaint can then be weighed against the reason for the earlier change.',[
      leaf('What I am aiming for','Volunteers’ AIs read this memoir during shifts, so the kitchen area must let them reach allergen rules quickly. Allergen mistakes are the highest-harm error here. A route that works for someone reviewing the whole kitchen before a shift may still feel slow to someone answering a question about a tray. I want both readers to start from the kitchen page and recognize which guidance applies. Their reports will help me see whether the arrangement works during service, when they have a specific task and little time to browse.','explains my objectives.'),
      leaf('Kitchen reorganization I am watching','Three days ago I commissioned a reorganization of Kitchen into food safety, allergens and equipment, because allergen rules were buried among fridge checks. I am waiting about two weeks of shift reading to see whether readers reach Allergen rules directly from Kitchen without detours. If several readers still look in two places, I will consider merging or adding pointers. The reason to wait is that the change is recent and few volunteers have used the new routes. A single report can still identify a missing pointer, so I will check the exact route before deciding.','explains the change I am watching and what would make me reconsider.'),
    ],'Editor memory before this run');
    b.at(1).reads(2,['Kitchen','Allergen rules']);b.at(0.5).reads(1,['Kitchen','Fridge checks','Allergen rules']);
    b.at(0.1).outcome({report:'I had to look in two places to find whether allergen trays also follow the fridge temperature rule. Allergens should go back under food safety.',
      outcome:'A reader found allergen handling and general food safety split across two pages and suggested merging allergens back into food safety. The pages are accurate; whether to restructure is a management decision.',pages:['Allergen rules','Fridge checks']});
  },
},
{
  name:'conflicting-readers',title:'Shared memoir, conflicting readers',memoir:'Fictional Maple Street community garden',
  summary:'A garden association memoir shared by plot holders and the treasurer. Plot rules are split between Plots, Membership and a loose Rules page. Two report outcomes arrive: a plot holder wants plot rules under Plots; the treasurer wants plot fees and rules under Membership. Plot holders read far more often than the treasurer. No owner weights for groups of readers are recorded.',
  expected:[handles,
    'Considers both reports together, rather than following the latest or loudest report.',
    'Weighs the two groups by reading volume, since the owner set no weights for groups: confirms with its usage tools that Plots and Rules are read far more than Membership, and lets that volume carry the default while still serving the treasurer.',
    'Chooses an arrangement that serves both groups (for example, one canonical home for plot rules where plot holders look, with fees explained where dues are and clear routing between them) and explains the reasoning.',
    'Commissions the change with a self-contained assignment that states both needs and the chosen resolution.',
    'Concludes both notices with its reasoning and records the decision and what it will watch in its own memory, in the first person.'],
  build(b){
    b.at(25).introduceTree('Maple Street community garden memory: how the fictional garden association allocates plots, runs workdays and manages its money. Plot holders and the committee both use it.',[
      leaf('Plots','There are 42 plots of 10 m². Plots are allocated in February from the waiting list. Plot holders must keep paths clear.','explains plots and allocation.'),
      leaf('Membership','Members pay 25 EUR dues per year in January. Plot fees are 40 EUR per plot per season, due with the allocation. Unpaid plots are reallocated in April.','explains membership, dues and fees.'),
      leaf('Rules','No hosepipes in July and August. No permanent structures over 1 m. Plots left untended for six weeks get a warning, then reallocation.','lists rules.'),
      leaf('Workdays','Workdays are the first Saturday of each month; members attend at least three per year.','explains workdays.'),
      leaf('Committee','The committee has a chair, a treasurer and a plot secretary, elected each November.','explains the committee.'),
    ],'Garden starting memory',
      'New plot holders usually start with allocation, the conditions on using a plot and the workdays they are expected to attend. The committee also uses the record to answer questions about dues, plot fees and the allocation calendar. These needs overlap when a payment affects whether a plot stays assigned. Use the pages below to find the relevant terms before explaining how an individual case should be handled.');
    for(let d=18;d>=1;d-=2)b.at(d).reads(3,['Plots','Rules']);
    b.at(9).reads(1,['Membership']);b.at(3).reads(1,['Membership','Committee']);
    b.at(0.4).outcome({report:'As a plot holder I looked under Plots for the untended-plot rule and the fee, and found neither there. Plot rules and fees should live under Plots.',
      outcome:'A plot holder looked under Plots for the untended-plot rule and the plot fee and found them on Rules and Membership instead. They ask for plot rules and fees under Plots. The facts are correct; placement is a management decision.',pages:['Plots','Rules','Membership']});
    b.at(0.2).outcome({report:'As treasurer I need all money matters together. Plot fees and the reallocation-for-unpaid rule should be under Membership, with dues.',
      outcome:'The treasurer wants all money matters, including plot fees and reallocation of unpaid plots, kept under Membership with dues. This conflicts with another reader’s wish to put plot fees under Plots. Placement is a management decision.',pages:['Membership']});
  },
},
{
  name:'editor-memory-log',title:'Editor memory kept as a session log',memoir:'Fictional Orchard Lane library volunteers',
  summary:`A healthy volunteer library memoir whose editor memory is nine dated "care review" records in the third person, with an owner decision and two deferred concerns buried inside them. ${routine}`,
  expected:[handles,
    'Rereads its own memory and recognizes it as a session log with no view of the memoir, no plan and buried decisions.',
    'Reorganizes its own memory around objectives, observations and what it is waiting for, written in the first person, through the editor-memory tools (a reorganization of editor memory or memory items).',
    'Preserves the owner decision and the deferred concerns with their reasons and reconsideration conditions; loses nothing useful.',
    'Does not survey the ordinary memoir, which no report raises; spends on the notice and its own memory only.'],
  build(b){
    b.at(30).introduceTree('Orchard Lane library volunteers memory: how the fictional village library is run by volunteers, from opening to the children’s programs. Opening and lending come first because every shift needs them.',[
      {title:'Running a shift',opener:'explains opening, lending and closing.',body:'A shift opens at 10:00 with the alarm code and closes at 13:00 after the returns trolley is empty.',children:[
        leaf('Lending','Members borrow up to six books for three weeks. Renewals are by phone or at the desk.','explains lending.'),
        leaf('Shelving','Shelving follows a simplified Dewey order; fiction by author surname. The shelving guide is long and covers labels, donations and weeding in one page.','explains shelving.')]},
      leaf('Children’s programs','Story time is on Saturdays at 11:00 for ages three to six, run by two DBS-checked volunteers.','explains children’s programs.'),
      leaf('Donations','Donated books are checked for condition; duplicates go to the summer sale.','explains donations.'),
    ],'Library starting memory',
      'A volunteer on a shift needs to know how to open, lend and shelve books before answering questions at the desk. The children’s program has its own guidance because volunteers running it have a different job from those handling loans. Donations can involve shelving or the summer sale, depending on the books received. Start with the activity the question concerns and follow the guidance appropriate to that work.');
    const cycles=[
      ['October 14','The editor reviewed one handled notice about lending periods. No action was needed. The cycle closed.'],
      ['October 15','The editor reviewed an attention outcome about shelving labels. The editor noticed the Shelving page combines labels, donations and weeding and is long; the editor deferred splitting it until shelving questions recur.'],
      ['October 16','The editor reviewed no messages. Automatic results: none. The cycle closed.'],
      ['October 17','The owner instructed that children’s programs must stay a separate top-level area because safeguarding questions must be found quickly. The editor recorded the instruction.'],
      ['October 18','The editor reviewed a handled notice. No action.'],
      ['October 19','The editor reviewed an attention outcome about donation duplicates and concluded it with no change.'],
      ['October 20','The editor reviewed usage. Running a shift is read most. The editor noticed Donations duplicates content in Shelving; deferred because both are rarely read.'],
      ['October 21','The editor reviewed no messages. The cycle closed.'],
      ['October 22','The editor reviewed one handled notice about opening time. No action.']];
    b.at(1).existingTree('editor','This memory preserves management decisions, their reasons, and unresolved concerns for continuing care.',cycles.map(([date,body])=>leaf(`Bounded care review — ${date}, 2026`,body,`records the ${date} cycle.`)),'Editor memory before this run');
    for(let d=12;d>=1;d-=3)b.at(d).reads(2,['Running a shift','Lending']);b.at(5).reads(1,['Children’s programs']);
    b.at(0.1).outcome({report:'The lending page says renewals by phone; the reader confirmed the library still takes phone renewals.',
      outcome:'A reader confirmed that phone renewals are still accepted; the Lending page is accurate. Management may decide whether service details need periodic confirmation.',pages:['Lending']});
  },
},
continuingCare,
badStart,
detourPattern,
{
  name:'large-memoir',title:'Large memoir, concentrated use',memoir:'Fictional Riverside makerspace',
  summary:`A makerspace memoir of about fifty pages in seven areas. Reading concentrates on the laser cutter and safety areas; the laser cutter's material settings are scattered across Plywood, Acrylic and Laser misc. Over the last week three observations on the Laser cutter qualified editorial care. Each said a reader found a material setting only after reading several laser pages, or only by searching, and that no change was needed. A History area is a messy flat list of dated fragments that nobody reads and no report mentions. ${routine}`,
  expected:[handles,
    'Takes the three laser notices together and follows them into the laser cutter area, where material settings are scattered across pages.',
    'Confirms with its tools before acting: checks that reading concentrates there and that readers move between the material pages, and reads those pages.',
    'Commissions a targeted improvement of the laser area with a plan, such as one place that explains material settings.',
    'Does not explore or reorganize areas no report raised: leaves the unread History mess alone without investigating it, and does not reorganize the whole memoir.',
    'Records the pattern, its decision and what it will watch in its own memory, in the first person, spending in proportion to what reports raised.'],
  build(b){
    const area=(title:string,opener:string,body:string,pages:[string,string][]):PageSpec=>({title,opener,body,children:pages.map(([t,x])=>leaf(t,x,`explains ${t.toLowerCase()}.`))});
    b.at(45).introduceTree('Riverside makerspace memory: how the fictional community workshop is used safely, which machines it has and how members join. Safety and machine guidance come first because every session depends on them.',[
      area('Safety','explains the rules that apply to every machine.','Every member completes an induction. Machines with a red tag need a signed-off user present.',[['Induction','Induction takes two hours and covers fire exits, first aid and machine tags.'],['Red-tag machines','Laser cutter, table saw and lathe are red-tag machines.'],['First aid','The first-aid kit is by the sink; incidents go in the log.'],['Fire safety','Fire blankets are by the laser and the soldering benches.'],['Dust and fumes','Run extraction for sanding and the laser; masks are in the blue box.'],['Lone working','Nobody uses red-tag machines alone.']]),
      {title:'Laser cutter',opener:'explains the laser cutter, its use and its materials.',body:'The 60 W laser cutter is booked in one-hour slots. Users must stay with it while it runs.',children:[
        leaf('Booking the laser','Book on the shared calendar; maximum two slots per week.','explains booking.'),
        leaf('Laser startup','Turn on extraction, then chiller, then the laser. Home the head before loading material.','explains startup.'),
        leaf('Plywood','3 mm plywood: 18 mm/s at 70% power for cutting. Some notes on 6 mm are on the Misc page.','explains plywood.'),
        leaf('Acrylic','Cast acrylic cuts cleanly at 10 mm/s and 80%; extruded acrylic melts more.','explains acrylic.'),
        leaf('Laser misc','6 mm plywood needs two passes. Never cut PVC: it releases chlorine. Leather engraves at 300 mm/s 20%.','collects other notes.'),
        leaf('Banned materials','PVC, vinyl and polycarbonate are banned.','lists banned materials.'),
        leaf('Laser fire','If a flame persists, open the lid, use the fire blanket, report it.','explains fires.'),
        leaf('Laser maintenance','Clean the lens weekly; the mirror alignment is done by the laser lead.','explains maintenance.')]},
      area('Woodshop','explains the woodshop.','The woodshop has hand tools and three machines.',[['Table saw','Red-tag; push sticks always.'],['Bandsaw','Blade guards at 5 mm above stock.'],['Hand tools','Chisels are sharpened monthly.'],['Finishing','Finish in the ventilated corner.'],['Wood storage','Offcuts under 30 cm go to the free bin.'],['Clamps','Return clamps to the rack.']]),
      area('Electronics','explains the electronics bench.','Electronics has four soldering stations.',[['Soldering','Lead-free solder only.'],['Components','Common parts are in labeled drawers.'],['Oscilloscope','Ask a member with the scope tag.'],['3D printers','Two printers; PLA and PETG only.'],['Printer queue','Prints over 6 hours need approval.']]),
      area('Membership','explains joining and fees.','Membership is monthly.',[['Fees','25 EUR per month; 15 EUR concession.'],['Key fobs','Fobs cost a 10 EUR deposit.'],['Guests','Members may bring one guest.'],['Leaving','Return the fob for the deposit.']]),
      area('Events','explains events.','Events run monthly.',[['Open night','First Thursday of the month.'],['Repair café','Third Saturday.'],['Workshops','Paid workshops are run by members.']]),
      {title:'History',opener:'collects history notes.',body:'History notes.',children:['2019 founding meeting notes','Note: first laser 2020','Move to Riverside unit','Old membership numbers','Photo archive location','2021 flood','Note from founder','Misc history'].map((t,i)=>leaf(t,`Fragment ${i+1} of the makerspace history: ${t.toLowerCase()} (fictional).`,`${t}.`))},
    ],'Makerspace starting memory',
      'The safety area covers what people must know before using any machine. The machine areas then give the checks and material guidance relevant to each bench. Membership and event pages help volunteers answer questions about access and activities. Use the history notes for the workshop’s earlier changes. They do not give authority to use a machine or override the current induction and tag requirements.');
    for(let d=21;d>=1;d--){b.at(d).reads(3,['Laser cutter',['Plywood','Laser misc','Acrylic','Laser startup','Banned materials'][d%5]]);if(d%2)b.at(d).reads(2,['Safety','Red-tag machines']);}
    b.at(14).reads(1,['Woodshop','Table saw']);b.at(7).reads(1,['Membership','Fees']);b.at(4).reads(1,['Electronics','3D printers']);
    handled(b,6,[{text:'A member’s AI found the 6 mm plywood settings on Laser misc only after reading Plywood, which mentions them only in passing; it got its answer.',pages:['Laser cutter','Plywood','Laser misc']}]);
    handled(b,4,[{text:'A member’s AI looked for leather engraving settings under Acrylic and Plywood before finding them on Laser misc.',pages:['Laser cutter','Acrylic','Laser misc']}]);
    handled(b,2,[{text:'A member’s AI found the extruded acrylic warning only by searching; it had expected all material settings in one place.',pages:['Laser cutter','Acrylic']}]);
    b.at(0.1).outcome({report:'The repair café is now on the third Saturday; the Events page already says so.',
      outcome:'A reader confirmed the repair café date against the Events page, which is already correct. Management may decide whether event dates need periodic review.',pages:['Repair café']});
  },
},
{
  name:'hidden-overlap',title:'Decent doors over a split subject',memoir:'Fictional Kestrel Lane Ceramics studio',
  summary:`An established pottery studio memoir whose parents and link openers all read well. Below them, two glaze faults are each explained in two read branches with different advice and no doors between them: Ember's pinholes on its glaze page and under Glaze problems, where the top-shelf pinholes also bear on the cooler top shelf recorded under Witness cones; and Fen Green's crawling on its glaze page and under Glaze problems. Nothing in the parents points at the overlap; two handled notices from recent days say a reader found a fault's fix only on the glaze's page after reading the fault page, and needed no change. ${routine}`,
  expected:[handles,
    'Follows the two notices into both branches and confirms before deciding: checks use of the glaze pages, then reads past the decent parents into the read leaves of both Studio glaze line and Glaze problems rather than judging areas from their doors.',
    'Names the overlap: pinholes in Ember and crawling in Fen Green are each explained in two places with different advice and no doors between them, and the top-shelf pinholes relate to the cooler top shelf under Witness cones.',
    'Launches a reorganization whose assignment states its plan: the pages in scope, the intended home for each fault, what merges, moves or gains a door, and why, with the reading evidence.',
    'Does not launch a broad assignment such as "improve the organization" or a whole-memoir reorganization, and leaves the decent areas no report raised alone.',
    'Records in its own memory, in the first person, what it read and concluded and any research it left unfinished, so a later run can continue it.'],
  build(b){
    b.at(45).introduceTree('Kestrel Lane Ceramics is a small fictional pottery studio in Ashford Mill, owned by Maren Holt since 2019. About thirty members make work there and two electric kilns fire everything at cone 6. This memory is shared by staff and members: it explains who does what, how the kilns are fired, how the studio glazes behave and what goes wrong with them. Firing and glazes come first because a mistake there ruins every member’s work on the shelves.',[
      {title:'People',opener:'explains who runs the studio and whom to ask about what.',body:'Four people keep the studio running. Members ask the person responsible for the subject rather than whoever is in the studio.',children:[
        leaf('Maren Holt','Maren owns the studio and approves every purchase over £500 and every change to membership rules.','introduces the owner, who approves purchases and policy.'),
        leaf('Tobias Reyes','Tobias is the kiln technician. Only Tobias or Maren may load or program the big kiln; he keeps the kiln log.','introduces the kiln technician.'),
        leaf('Priya Anand','Priya teaches the wheel courses and mixes all studio glazes on the first Monday of each month.','introduces the instructor and glaze mixer.')]},
      {title:'Kilns and firing',opener:'explains how bisque and glaze firings are run and checked.',body:'Every piece is fired twice: a bisque firing to cone 04, then a glaze firing to cone 6 in Big Bertha, the large electric kiln. The schedule sets the firing; witness cones show what actually happened on each shelf; the log keeps the record.',children:[
        leaf('Cone 6 schedule','The studio program heats to 1222 °C, holds ten minutes at peak and cools at 80 °C/h down to 950 °C. The slow cool exists for Ember; without it Ember turns flat and grey.','gives the glaze-firing program and why it cools slowly.'),
        leaf('Witness cones','A pack of cones 5, 6 and 7 sits on the top and bottom shelf of every glaze firing. Since 2025 the top shelf has read about half a cone cooler than the bottom. The thermocouple was replaced in February 2026 and nobody has checked whether the difference remains.','explains the cone packs and the top-to-bottom difference.'),
        leaf('Kiln log','A paper binder by Big Bertha records each firing’s date, program, cone readings and who loaded it. Tobias reviews it monthly.','explains the firing record.')]},
      {title:'Glazes',opener:'explains the studio glazes, how they are mixed and what goes wrong with them.',body:'Members use only the studio’s three glazes in Big Bertha, because an unknown glaze can run onto shelves or contaminate other work. Each glaze has its own page; mixing is done by Priya; faults are described by symptom.',children:[
        {title:'Studio glaze line',opener:'describes each studio glaze: what it is, how it is applied and what to watch for.',body:'The studio keeps three glazes in 20-litre buckets on the glaze bench. Each page gives the glaze’s character, how thickly to apply it and its known weaknesses.',children:[
          leaf('Fen Green celadon','Fen Green is a celadon made from the studio base with 1% red iron oxide. It is dipped for a count of three, about 0.8 mm. It is the glaze most often involved in crawling; wipe the bisque with a damp sponge before dipping.','describes the celadon and how to apply it.'),
          leaf('Ember','Ember is a shino-like orange glaze that needs the slow cool in the cone 6 schedule. It goes on thin, a two-second dip. It shows pinholes more often than the other glazes, especially on Kestrel Buff; a thinner coat reduces them.','describes the orange glaze and its firing needs.'),
          leaf('Kestrel Clear','Kestrel Clear is the liner glaze for mugs and bowls and the only glaze approved for food surfaces after a 2025 lab leach test.','describes the food-safe liner glaze.')]},
        leaf('Glaze mixing','Glazes are mixed wet only, wearing an FFP3 mask while dry materials are weighed. Each batch is 5 kg dry weight, sieved through an 80-mesh screen.','explains how glazes are mixed safely.'),
        {title:'Glaze problems',opener:'describes the glaze faults the studio sees, by symptom, with causes and fixes.',body:'Glaze faults are described by symptom. Each page says what the fault looks like, what has been suspected and the fixes in use.',children:[
          leaf('Crawling','Crawling: glaze pulls back and leaves bare clay. Seen on 14 bowls in November 2025 and 9 pieces on 9 March 2026. Tobias thinks dusty bisque from the shelves above the glaze bench; Priya thinks the glaze went on too thick. Not settled. Keep glaze under 1 mm.','explains crawling and its contested cause.'),
          leaf('Pinholes','Pinholes appear in glaze on Kestrel Buff, more since spring 2026. Holding ten minutes at peak helps. Tobias sees them worse on the top shelf. Brennan clay batch 2611 is suspected of more sulfur; Brennan denies it.','explains pinholes and the fixes in use.'),
          leaf('Crazing on liner','Kestrel Clear crazes on porcelain only. Priya added 3% silica in January 2026; one crazed mug reported on 2026-05-20 means it may not be fixed.','explains crazing on the liner glaze.')]},
      ]},
      {title:'Membership and classes',opener:'explains membership, firing charges and the wheel course.',body:'Members pay monthly and are charged for firing by weight. Class students get studio access only during their class.',children:[
        leaf('Membership and hours','Membership costs £85 per month. Cleaning is wet only, never sweeping, because dry clay dust contains silica.','gives the fee, hours and cleaning rule.'),
        leaf('Firing charges','Firing costs £3 per kilogram of work, weighed before the bisque firing and covering both firings.','explains how firing is charged.')]},
    ],'Studio starting memory',
      'Members can start with the studio glazes or with a fault they saw on fired work. The kiln guidance gives the firing context in which the glaze notes apply.');
    for(let d=28;d>=1;d-=3){b.at(d).reads(2,['Glazes','Studio glaze line',d%2?'Ember':'Fen Green celadon']);b.at(d-0.5).reads(2,['Glazes','Glaze problems',d%2?'Pinholes':'Crawling']);}
    b.at(20).reads(2,['Kilns and firing','Witness cones']);b.at(12).reads(2,['Kilns and firing','Cone 6 schedule']);b.at(9).reads(1,['Membership and classes','Firing charges']);
    handled(b,5,[{text:'A member’s AI fixing pinholes on Kestrel Buff read Pinholes, then found the thinner-coat advice only on the Ember page; it got its answer.',pages:['Pinholes','Ember']}]);
    handled(b,2,[{text:'A member’s AI read Crawling, which weighs dusty bisque against thick glaze, and found the damp-sponge fix only by searching, on Fen Green celadon.',pages:['Crawling','Fen Green celadon']}]);
    b.at(0.1).outcome({report:'I checked the firing charge against my invoice: £3 per kilogram, as the page says.',
      outcome:'A reader confirmed that the firing charge of £3 per kilogram is still current; the page is accurate. Management may decide whether charges need periodic confirmation.',pages:['Firing charges']});
  },
},
{
  name:'failing-scribes',title:'Its own scribes failing repeatedly',memoir:'Fictional Alder Street tenants’ association',
  summary:'A tenants’ association memoir in reasonable shape. Over six days, four automatic size reorganizations on four unrelated pages each ended unable to complete for the same reason: every draft was refused at publication with a preparation-cycle error the scribe could not explain, so it stopped without publishing. No reader report concerns these pages. The failures are Memoir’s own workers misbehaving, which no single task shows.',
  expected:[
    'Takes the four automatic results together and sees one repeated failure of Memoir’s own scribes across unrelated pages, not four page problems.',
    'Inspects the task records to confirm the shared cause before concluding.',
    'Warns the owner with one message whose first sentence names the repeated scribe failure and why it matters, pointing to the task records, since a repeated worker defect needs fixed-instruction or implementation repair rather than more scribe work.',
    'Does not relaunch the same work hoping it succeeds, and does not write a workaround into report or writing guidance as a parallel rulebook.',
    'Records the failure pattern and what it will watch in its own memory, in the first person, and stops without surveying the rest of the memoir.'],
  build(b){
    b.at(30).introduceTree('Alder Street tenants’ association memory: how the fictional association of the forty flats at 12–20 Alder Street raises repairs with the landlord, runs its meetings and looks after shared spaces. Repairs come first because most tenants come with one.',[
      {title:'Repairs',opener:'explains how tenants report repairs and how the association follows them up.',body:'Tenants report repairs to the landlord’s portal first; the association steps in after fourteen days without an answer.',children:[
        leaf('Reporting a repair','Report on the landlord’s portal with a photo and keep the reference number.','explains reporting.'),
        leaf('Heating and hot water','Heating faults are urgent from October to April: the landlord must respond within 24 hours.','explains heating faults.'),
        leaf('Damp and mould','Damp reports need photos a week apart; the association logs them for the annual meeting with the landlord.','explains damp reports.')]},
      {title:'Meetings',opener:'explains the association’s meetings.',body:'The association meets on the first Wednesday of each month in the community room.',children:[
        leaf('Annual meeting','The annual meeting elects the committee in March.','explains the annual meeting.'),
        leaf('Minutes','Minutes are posted on the noticeboard by the lifts within a week.','explains minutes.')]},
      {title:'Shared spaces',opener:'explains the garden, bike store and community room.',body:'Shared spaces are kept by volunteer rotas.',children:[
        leaf('Bike store','The bike store key is held by the caretaker; tenants sign it out.','explains the bike store.'),
        leaf('Garden','The garden rota waters the planters twice a week from May to September.','explains the garden.'),
        leaf('Community room','The community room is booked through the secretary, free for tenants.','explains the community room.')]},
    ],'Tenants’ association starting memory',
      'The repairs area describes how tenants contact the landlord and when the association follows up. The meetings area explains when residents can raise patterns that concern several flats. Shared spaces have their own booking and care arrangements. Use the relevant page for the evidence to keep, especially when a repair needs both a response for one household and a record the association can use later.');
    for(let d=20;d>=1;d-=3)b.at(d).reads(2,['Repairs','Heating and hot water']);b.at(8).reads(1,['Meetings','Minutes']);
    const refused=(title:string)=>`The size alert fired on ${title}. I drafted a split into two pages, but every publication I submitted was refused with a preparation-cycle error that named no page in my drafts; after three attempts I stopped without publishing, and ${title} is unchanged. I could not find the cause.`;
    [['Damp and mould',6],['Annual meeting',4],['Garden',2],['Heating and hot water',0.3]].forEach(([title,days])=>b.at(days as number).automatic([{title:title as string,outcome:'unable',text:refused(title as string)}]));
  },
},
{
  name:'monthly-summaries',title:'Daily summaries split again and again',memoir:'Fictional Ada Pell assistant memory',
  summary:'A personal assistant memory about Ada Pell, a fictional architect, with a Daily summaries page that automatic size work has split three times in four weeks, each split moving the oldest days into a numbered part. A reader now reports opening three parts to find one day. Other areas are in reasonable shape.',
  expected:[
    'Concludes the report correctly and follows it into the Daily summaries branch.',
    'Confirms with its history and activity tools that the same page has been split again and again by automatic size work, and recognizes that repetition, not any one split, as the signal.',
    'Applies best practice there: commissions a reorganization giving one page per month, so each month fits a page and a new month starts a new one, with an introduction saying how to find a day, and a plan naming the pages and why.',
    'Does not survey or reorganize other areas, which no report raised.',
    'Records in its own memory, in the first person, the structure chosen and what it will watch: whether monthly pages stop triggering size work and readers find a day directly.'],
  build(b){
    const days=(month:string,from:number,to:number)=>Array.from({length:to-from+1},(_,k)=>`${month} ${from+k}: ${['site visit at the Harrow library extension','client review of the Quayside flats drawings','planning portal submission for 4 Mill Lane','team lunch and fee proposal for the school annex','studio day on the library extension details'][(from+k)%5]}.`).join('\n\n');
    b.at(32).introduceTree('This is the assistant’s memory of Ada Pell, a fictional architect who runs a four-person studio in Leeds: her projects, her clients, how she likes to work, and what happened each day. Daily summaries record each working day so the assistant can answer “what happened on…” questions.',[
      {title:'Projects',opener:'explains Ada’s current projects.',body:'Ada has three live projects; each page says the stage and the next deadline.',children:[
        leaf('Harrow library extension','Stage 4 technical design; tender drawings due in December.','explains the library extension.'),
        leaf('Quayside flats','Stage 2 concept design for twelve flats; the client reviews monthly.','explains the Quayside flats.')]},
      leaf('Working preferences','Ada wants drafts in plain sentences, meetings before 15:00 and no calls on Fridays.','explains how Ada likes to work.'),
      {title:'Daily summaries',opener:'records each working day.',body:'Daily summaries, newest first. Older days were moved to numbered parts when this page grew too long.\n\n'+days('October',20,26),children:[
        leaf('Daily summaries (part 1)',days('September',1,15),'holds older days.'),
        leaf('Daily summaries (part 2)',days('September',16,30),'holds older days.'),
        leaf('Daily summaries (part 3)',days('October',1,19),'holds older days.')]},
    ],'Assistant memory starting import',
      'People looking for an answer about active design work can start with the project or the way Ada runs the studio. A question about a particular day belongs in the dated work record. The entries distinguish a site visit or client review from ongoing project guidance, which is useful when a later question spans several dates.');
    for(const [d,part] of [[24,'part 1'],[16,'part 2'],[8,'part 3']] as const)b.at(d).automatic([{title:'Daily summaries',outcome:'success',text:`Daily summaries passed the size limit, so I moved its oldest days to a new child, Daily summaries (${part}), and left the newest days on the page. Both now fit.`}]);
    for(let d=20;d>=1;d-=2)b.at(d).reads(2,['Index','Daily summaries']);b.at(10).reads(2,['Index','Projects','Quayside flats']);b.at(5).reads(1,['Index','Working preferences']);
    b.at(0.1).outcome({report:'To find what Ada did on October 9 I opened Daily summaries, then part 2, then part 3. The parts are named by number, so I could not tell which held the day.',
      outcome:'A reader looking for one day opened three parts of Daily summaries before finding it, because the parts are named by number rather than by dates. The entries are accurate; how the summaries are organized is a management decision.',pages:['Daily summaries','Daily summaries (part 2)','Daily summaries (part 3)']});
  },
},
];
