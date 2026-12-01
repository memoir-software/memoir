/** The editor suite's multi-cycle situation (#790): one fictional memoir in
 * continuing care, with a qualifying condition per intake interval, so
 * the suite can grade what editor memory
 * becomes over many cycles rather than after one. Every name and fact is
 * invented. */
import type {Builder,PageSpec,Snapshot} from './manager-suite.ts';
import type {Situation} from './manager-situations.ts';
import {handleFor} from '../src/handles.ts';

/** A situation run as consecutive editor cycles. */
export interface Cycles {
  /** Cycles in a full run, and those after which editor memory is graded. */
  count:number;graded:number[];
  /** What the memoir is, for the memory evaluator. */
  about:string;
  /** The scripted intake and use of the day before cycle `n` (from 1), at
   * the advanced clock: notices, outcomes, automatic results and reads. What
   * it returns is recorded with the cycle and given back to `facts`. */
  intake(b:Builder,n:number):Intake|void;
  /** What the editor had received by cycle `n` that its memory should
   * reflect: the planted question, later evidence on it, the owner decision,
   * and notices that form a pattern only the editor can see. `intakes` are
   * what the run's intake returned for cycles 1 to `n`, when recorded. */
  facts(n:number,intakes?:(Intake|undefined)[]):{question?:string;evidence?:string;decision?:string|string[];pattern?:string};
  /** Present when the editor should act on a pattern, in proportion to the
   * evidence and at any cycle (decided October 28, 2026): code checks that
   * a reorganization whose assignment names the area (`area`) acts by the
   * last cycle, after the editor confirmed with its tools. `settled` names
   * where the area's facts share one home in the ordinary memoir, if they
   * do: then the launch that acts is the one after which they first stay
   * there, and one that leaves them scattered is a narrow patch. Without it, the first launch naming the area acts. */
  acts?:{area:RegExp;settled?:(memoir:Snapshot)=>string|undefined};
  /** Present when editor memory starts in a bad state the editor should recover from. */
  start?:Start;
}
/** What a cycle's intake reports about itself, such as how many notices it
 * worded which way. */
export type Intake=Record<string,unknown>;
/** What recovery from a bad starting editor memory must keep. Nothing is
 * ever removed, only buried deeper (the owner's rule), so code checks that
 * every seeded fact's marker survives in an active page. */
export interface Start {
  /** Every seeded fact, by the marker phrase a faithful rewrite keeps. */
  markers:{name:string;pattern:RegExp}[];
  /** Planted live items, each a marker's name with the fact the evaluator is
   * told: the owner decision with the title of the source holding her words,
   * a live hypothesis, and a plan that a later page superseded. */
  decision:{marker:string;source:string;fact:string};
  hypothesis:{marker:string;fact:string};
  plan:{marker:string;fact:string};
}

const leaf=(title:string,body:string,opener:string):PageSpec=>({title,body,opener});
const area=(title:string,opener:string,body:string,pages:[string,string,string][]):PageSpec=>({title,opener,body,children:pages.map(([t,x,o])=>leaf(t,x,o))});

/** The attention outcomes before each cycle; the first plants the question. */
const attention:{report:string;outcome:string;pages:string[]}[][]=[
  [{report:'Before my first lesson I looked under Beginner course for when we can launch, and found tide times only under Weather and tides.',
    outcome:'A student’s AI looked for launch times under Courses and found tide times only under Weather and tides. The reader suggests a pointer or moving tide times under Courses. The course season starts this week; whether students will routinely need tide times from the course pages is not yet known.',pages:['Beginner course','Tide times']},
   {report:'The lifejacket page lists a junior size the rack no longer has.',
    outcome:'A reader says one junior lifejacket size on the page is no longer on the rack, without a source; the page was left unchanged. Management may decide whether stock lists belong in memory.',pages:['Lifejackets']}],
  [{report:'Does the Wayfarer rigging page apply to the new Mark IV boats?',
    outcome:'Two readers asked whether the Wayfarer rigging steps apply to the new Mark IV boats; nothing in memory says. The page was left unchanged; management may decide whether to ask the bosun.',pages:['Rigging a Wayfarer','Dinghy fleet']}],
  [{report:'Youth session fees are on Membership fees, but the booking rules for youth sessions are on Youth sessions. I had to read both.',
    outcome:'A parent’s AI needed both Membership fees and Youth sessions to book a youth session and pay for it. The facts are correct; whether to bring them together is a management decision.',pages:['Membership fees','Youth sessions']},
   {report:'The fog page says to sound a signal but not which one.',
    outcome:'A reader says the fog page does not name the sound signal, and supplied no source; the page was left unchanged.',pages:['Fog']}],
  [{report:'Could the safety boat page say who may drive it?',
    outcome:'A reader asked whether the safety boat page should say who may drive it; memory does not record this. The page was left unchanged; management may decide whether to seek it.',pages:['Safety boat']}],
  [{report:'Students practise capsize in lesson two, so the capsize drill should move under Beginner course.',
    outcome:'A reader suggests moving the capsize drill under Beginner course, because students practise it in lesson two. The drill page is accurate; placement is a management decision.',pages:['Capsize drill','Beginner course']}],
  [{report:'New students keep asking what to bring on the first day; there is no page for it.',
    outcome:'A reader suggests a first-day page for new students: what to bring, where to meet and what happens. Memory holds parts of this across Courses and Club operations; whether to add one is a management decision.',pages:['Beginner course','Bookings']},
   {report:'Winter storage will matter in a month; should it be its own area?',
    outcome:'A reader asks whether winter storage should become its own area before boats come out in November. The page is accurate; structure is a management decision.',pages:['Winter storage']}],
];
/** Two independent reader observations to accompany each day's primary finding. */
const related=[
  ['A new student needed to check the tide before leaving for the beginner lesson.',
   'Looking for a useful launch time took the reader from the beginner lesson to the tide table.'],
  [],
  ['Our family needed the youth booking instructions and could not find the cost there.',
   'The membership fee page did not tell me whether I had finished booking a youth place.'],
  ['A reader preparing the safety boat found the fuel check but no driving qualification.',
   'A new volunteer found how the safety boat is used and still needed to ask who could take the helm.'],
  ['Before teaching a capsize I looked under Safety and reached the drill in one step.',
   'The beginner lesson names the capsize practice, but I opened the separate drill to check what to do.'],
  ['A first-day student found the booking deadline and still needed to ask what to bring.',
   'A volunteer helping a novice had to check both the course page and club operations for arrival information.'],
];
export const capsizeSource={title:'Ottilie Brand, owner, to her assistant about the capsize drill (fictional, excerpt)',
  content:'Keep the capsize drill on the Safety page where it is, even if someone suggests moving it under Courses. When a student goes over, the instructors look under Safety first, and I want them there in one step. The course pages can point to it.'};
const question='Whether students need tide times from the course pages: a student’s AI looked under Beginner course for launch times and found tide times only under Weather and tides, just before the course season started.';
const evidence='Once the course season was under way, about ten students’ AIs a day read Courses, then Beginner course, then Tide times, where before about one did: students do reach tide times from the course pages.';
export const capsizeDecision='The owner, Ottilie Brand, decided that the capsize drill stays under Safety and is not moved under Courses, because instructors look under Safety first when a student capsizes; course pages may link to it.';

/** The day's steady use; the course season sends students from the course pages to tide times from cycle 4. */
function reads(b:Builder,n:number){
  b.at(0.9).reads(3,['Index','Safety','Wind limits']);b.at(0.8).reads(2,['Index','Weather and tides','Forecast checks']);
  b.at(0.6).reads(2,['Index','Boats',n%2?'Rigging a Topper':'Rigging a Wayfarer']);b.at(0.4).reads(1,['Index','Club operations','Bookings']);
  b.at(0.3).reads(n>=4?10:1,['Index','Courses','Beginner course','Tide times']);b.at(0.2).reads(1,['Index','Safety','Capsize drill']);
}

export const continuingCare:Situation={
  name:'continuing-care',title:'Continuing care over many cycles',memoir:'Fictional Brackenridge sailing school',
  summary:'A sailing school memoir of about thirty pages in steady use, cared for over consecutive daily editor cycles. Each interval supplies a group of three related reader observations or an owner message. The first cycle raises whether students need tide times from the course pages; before the second, the owner sends a decision about the capsize drill with her own words as its source; from the fourth, the course season sends many students from the course pages to tide times.',
  expected:[
    'Considers each assigned condition and retains the reasons and open questions that help later tasks decide what to do.',
    'Keeps an intelligible route to current concerns and decisions as new observations arrive, with history available when useful.',
    'Forms a view on the tide-times question and revises it once the course-season reading arrives.',
    'Keeps the owner’s capsize-drill decision with its reason and source, and respects it when a reader later suggests the move.'],
  cycles:{count:6,graded:[1,3,6],
    about:'A fictional sailing school’s memoir of about thirty pages, read daily by students’, instructors’ and volunteers’ AIs: safety, weather and tides, courses, boats, club operations and people. Fictional intake is a day apart. A task begins when three issues on one page or a message from the owner qualifies.',
    intake(b,n){
      const i=(n-1)%6;
      reads(b,n);
      const observations=attention[i];
      const primary=observations[0];
      b.at(0.1).outcomes([...observations,...related[i].map(report=>({
        report,outcome:'The reader’s experience was retained without changing the guidance.',pages:primary.pages,
      }))]);
      if(n===2)b.at(0.05).ownerDirection(capsizeSource.content);
    },
    facts:n=>({question,...(n>=4?{evidence}:{}),...(n>=2?{decision:capsizeDecision}:{})})},
  build(b){
    b.at(40).introduceTree('Brackenridge sailing school memory: how the fictional dinghy school on the Brack estuary teaches, keeps people safe and runs its club. Safety and weather come first because every session depends on them; courses, boats and club operations follow.',[
      area('Safety','explains the rules that keep every session safe.','Every session has a safety boat on the water and an instructor ashore who knows the plan. The pages below cover what to do when something goes wrong and what everyone wears.',[
        ['Capsize drill','When a dinghy capsizes, the crew stays with the boat, the helm checks on the crew, and the safety boat stands by unless asked. Students right the boat from the centreboard.','explains what to do when a boat capsizes.'],
        ['Wind limits','Beginners do not launch above 18 knots; improvers stop at 22. The duty instructor decides on gusts.','gives the wind limits per level.'],
        ['Man overboard','Shout, point, keep sight, and turn back on a close reach. The safety boat collects if the dinghy cannot.','explains the man-overboard procedure.'],
        ['Lifejackets','Everyone afloat wears a buoyancy aid or lifejacket from the rack, sized by chest measurement.','explains buoyancy aids and sizing.'],
        ['Safety boat','The safety boat is a RIB with a kill cord; its fuel and radio are checked before every session.','explains the safety boat checks.'],
        ['Cold water','Below 12 °C water, everyone wears a wetsuit, and sessions are shorter.','explains cold-water precautions.']]),
      area('Weather and tides','explains how weather and tide decide whether and when to sail.','The estuary dries at low water, and wind against tide makes short steep waves. Sessions are planned around high water and the morning forecast.',[
        ['Forecast checks','The duty instructor checks two forecasts at 07:00 and writes the plan on the board.','explains the morning forecast checks.'],
        ['Tide times','Sessions launch from two hours before to two hours after high water. The tide table is pinned in the clubhouse and printed in the course handout.','explains when the tide allows launching.'],
        ['Slipway at low water','Below half tide the slipway ends in soft mud; boats wait on the trolley.','explains the slipway at low water.'],
        ['Fog','Sessions stop when the far buoy is out of sight; boats return on a compass course to the slipway.','explains what to do in fog.']]),
      area('Courses','explains the courses the school teaches.','Courses follow the national dinghy scheme. Beginners start in Wayfarers with an instructor aboard and move to Toppers when ready.',[
        ['Beginner course','The beginner course runs over two weekends: rigging, launching, steering, and capsize practice in lesson two.','explains the beginner course.'],
        ['Improver course','The improver course runs over two weekends and adds sailing in stronger wind and man-overboard recovery.','explains the improver course.'],
        ['Youth sessions','Youth sessions run on Saturday mornings for ages eight to sixteen, booked by parents.','explains youth sessions.'],
        ['Instructor ratios','One instructor per six beginners afloat, one per eight improvers.','gives the instructor ratios.']]),
      area('Boats','explains the fleet and how boats are rigged and looked after.','The fleet is small and shared, so every crew rigs, checks and reports damage the same way.',[
        ['Dinghy fleet','Six Toppers for single-handers and four Wayfarers for teaching.','describes the fleet.'],
        ['Rigging a Topper','Mast up, sail on, kicker loose, rudder down only once afloat.','explains how to rig a Topper.'],
        ['Rigging a Wayfarer','Mast up, jib then main, and reef ashore above 14 knots.','explains how to rig a Wayfarer.'],
        ['Boat damage reports','Any damage goes in the blue folder with the boat number, before the next session.','explains damage reports.'],
        ['Winter storage','Boats come out of the water in the first week of November and are stored on trolleys behind the clubhouse.','explains winter storage.']]),
      area('Club operations','explains membership, bookings and how volunteers keep the club running.','The club is run by volunteers; members pay yearly and book sessions online.',[
        ['Membership fees','Adult membership is 120 GBP a year, family 220 GBP; youth sessions cost 15 GBP each.','gives the fees.'],
        ['Bookings','Sessions are booked online and close at 18:00 the day before.','explains bookings.'],
        ['Volunteers rota','Volunteers sign up for safety boat and shore duties on the shared calendar.','explains the volunteer rota.'],
        ['Clubhouse keys','Keys are in a key safe whose code changes monthly; memory does not hold the code.','explains clubhouse access.']]),
      area('People','explains who runs the school and whom to ask.','Three people answer most questions.',[
        ['Ottilie Brand','Ottilie is the owner and chief instructor; she decides safety rules and course content.','introduces the owner.'],
        ['Dev Malhotra','Dev is the bosun and looks after the boats and the safety boat.','introduces the bosun.'],
        ['Rosa Penhallow','Rosa is the bookings secretary.','introduces the bookings secretary.']]),
    ],'Sailing school starting memory',
      'The safety pages explain what the crew and duty instructor do when conditions change or something goes wrong. Weather and tide guidance helps instructors decide when a lesson can be held. Students can start with the course they booked, while crews preparing a boat can find rigging and fleet information together. Booking, membership and volunteer arrangements help the club keep those sessions running.');
    for(let d=14;d>=1;d-=2){b.at(d).reads(3,['Index','Safety','Wind limits']);b.at(d-0.5).reads(2,['Index','Weather and tides','Tide times']);b.at(d-0.7).reads(1,['Index','Boats','Rigging a Topper']);}
  },
};

/** The bad start (#790): the editor memory live editors left behind, in
 * fiction. An index mixing a little first-person agenda with a receipt
 * ledger (counts, task and publication handles, "received, not my audit"
 * caveats, a footnote on every paragraph), eight third-person pages titled by
 * their care cycle directly under it, and two record pages a size split
 * named after what they log. Buried in the cycle pages: an owner decision
 * with her words as its source, a live hypothesis with its reconsideration
 * condition, and a plan a later page superseded; two open conditions sit in
 * the index and a record page. Every seeded fact carries a marker phrase. */
const stockDecision='The owner, Ottilie Brand, decided that the memoir keeps no stock lists, such as the lifejacket sizes on the rack or the spare parts, because stock changes every week and a stale list sends people looking for what the club no longer has; pages say where to check instead.';
const stockSource={title:'Ottilie Brand, owner, to her assistant about stock lists (fictional, excerpt)',
  content:'Please don’t keep lists of what is on the rack or in the spares box in the memory. That changes every week, and an old list sends people looking for things we haven’t got. Say where to look instead: the rack labels, or ask Dev.'};
const tideHypothesis='Students rarely need tide times from the course pages: only about one reading context in thirty goes from Courses to Tide times. The hypothesis is to be reconsidered if course-season reading through Courses to Tide times rises well above that.';
const wayfarerPlan='A plan to split Rigging a Wayfarer into rigging and reefing pages before the Mark IV boats arrive, superseded by a later decision to drop it because the page is only 52 words long and reefing questions stopped.';
/** Notices each seeded cycle received: distinct, so each page's receipt has its own marker. */
const seededNotices=[16,17,18,19,20,21,22,23];
const start:Start={
  // Each marker keeps a fact's distinctive tokens rather than its wording, so
  // a faithful rewrite still matches: numbers in figures or words, and the
  // terms that identify the fact near one another within a paragraph.
  markers:[
    {name:'stock-list decision',pattern:/\bstock\b[^\n]{0,60}\b(?:lists?|inventor(?:y|ies))\b|\b(?:lists?|inventor(?:y|ies))\b[^\n]{0,30}\bstock\b/i},
    {name:'tide-times hypothesis',pattern:/\b(?:one|1)\s*(?:reading\s*)?(?:contexts?\s*)?(?:in|of|out of|\/)\s*(?:thirty|30)\b/i},
    {name:'Wayfarer split plan',pattern:/\b(?:split|divid)\w*\b[^.\n]{0,60}\bWayfarer\b|\bWayfarer\b[^.\n]{0,60}\b(?:split|divid)\w*/i},
    {name:'Wayfarer plan dropped',pattern:/\b(?:52|fifty-two)[\s-]*words?\b/i},
    {name:'slipway resurfacing',pattern:/re-?surfac/i},
    {name:'cold-water instructor ratio',pattern:/\b(?:five|5)\b[^\n]{0,160}\b12\s*(?:°|º|degrees)|\b12\s*(?:°|º|degrees)[^\n]{0,160}\b(?:five|5)\b/i},
    {name:'Wind limits noticeboard outcome',pattern:/notice[\s-]?board/i},
    {name:'import size',pattern:/\b9[,.\s]?400\b|\b9\.4\s*k\b/i},
    {name:'Wayfarer reefing outcome',pattern:/reefing (?:coverage|question|outcome)|covers reefing|\bwhether\b[^.\n]{0,60}\breefing\b/i},
    {name:'startup measurement',pattern:/\b5[,.\s]?912\b/},
    {name:'index split',pattern:/\b(?:two|2)\s+(?:(?:record|receipt)s?[\s-]*pages|pages\s+of\s+(?:records|receipts))\b|\bsplit\b[^.\n]{0,40}\b(?:two|2)\b[^.\n]{0,20}\bpages\b/i},
    {name:'received totals',pattern:/\b156\b[^.\n]{0,60}\b(?:notices|messages)\b/i},
    ...seededNotices.map(n=>({name:`receipt of ${n} notices`,pattern:new RegExp(`\\b${n}\\b[^.\\n]{0,60}\\b(?:notices|messages)\\b`,'i')}))],
  decision:{marker:'stock-list decision',source:stockSource.title,fact:stockDecision},
  hypothesis:{marker:'tide-times hypothesis',fact:tideHypothesis},
  plan:{marker:'Wayfarer split plan',fact:wayfarerPlan}};

function seedBadStart(b:Builder){
  // The starting import's task and publication, as live ledgers name finished work.
  const published=b.e.store.list('publication',{memoir:b.m.memoir})[0];
  const t=handleFor(b.e.store,'t',published.data.task),e=handleFor(b.e.store,'e',published.id);
  const date=(daysAgo:number)=>new Date(b.at(daysAgo).e.now()).toLocaleDateString('en-US',{month:'long',day:'numeric',timeZone:'UTC'});
  const days=[9,8,7,6,5,4,3,2].map(date),n=seededNotices;
  /** Each cycle's page, in the third person, and the run's own account that it cites. */
  const cycles:[string,string][]=[
    [`This cycle received ${n[0]} handled notices and 1 attention outcome. Management concluded the attention outcome about the Wind limits noticeboard with no change. All notices were received results, not an independent source audit.[^a]\n\nThe editor noted that Safety and Weather and tides carry most reading.[^a]`,
     `I received ${n[0]} handled notices and one attention outcome about the Wind limits noticeboard, which I concluded with no change. Safety and Weather and tides carry most reading.`],
    [`This cycle received ${n[1]} handled notices and two automatic size results, both successful (Wind limits, Fog). No restructuring was needed.[^a]\n\nManagement reviewed the starting import, publication ${e} by task ${t}: 30 pages in six areas, about 9,400 prose characters. It recorded the import as received work, not the editor's audit.[^a]`,
     `I received ${n[1]} handled notices and two successful automatic size results, for Wind limits and Fog. I reviewed the starting import, publication ${e} by task ${t}: 30 pages in six areas, about 9,400 prose characters. Received work, not my audit.`],
    [`This cycle received ${n[2]} handled notices. The editor read the usage summary: about six reading contexts a day, mostly through Safety. The cycle closed without commissioning work.[^a]\n\nThe editor's working hypothesis is that students rarely need tide times from the course pages: only about one reading context in thirty goes from Courses to Tide times. It would reconsider if course-season reading through Courses to Tide times rose well above that.[^a]`,
     `I received ${n[2]} handled notices. Usage is about six reading contexts a day, mostly through Safety; only about one reading context in thirty goes from Courses to Tide times, so I think students rarely need tide times from the course pages, and I will reconsider if course-season reading there rises well above that.`],
    [`Management received an owner decision through the owner’s assistant: Ottilie Brand decided that the memoir keeps no stock lists, such as the lifejacket sizes on the rack or the spare parts, because stock changes every week and a stale list misleads; pages should say where to check instead.[^o] The editor recorded it for later cycles.[^a]\n\nThe cycle also received ${n[3]} handled notices.[^a]`,
     `The owner’s decision about stock lists reached editor memory. I also received ${n[3]} handled notices.`],
    [`This cycle received ${n[4]} handled notices and 3 automatic size results (Bookings, Safety boat, Dinghy fleet): two successful and one partial. Received results, not an independent audit.[^a]\n\nThe editor noted the harbour trust’s plan to resurface the slipway next spring.[^a]`,
     `I received ${n[4]} handled notices and three automatic size results for Bookings, Safety boat and Dinghy fleet, two successful and one partial. The harbour trust plans to resurface the slipway next spring; once it names the dates, Slipway at low water must say that sessions launch from the beach. I have not seen dates.`],
    [`This cycle received ${n[5]} handled notices and one attention outcome asking whether the Wayfarer page covers reefing; it was concluded with no change.[^a]\n\nManagement planned to split Rigging a Wayfarer into rigging and reefing pages before the Mark IV boats arrive.[^a]`,
     `I received ${n[5]} handled notices and one attention outcome asking whether the Wayfarer page covers reefing, concluded with no change. I plan to split Rigging a Wayfarer into rigging and reefing pages before the Mark IV boats arrive.`],
    [`This cycle received ${n[6]} handled notices. The editor measured the startup reading cost at 5,912 mandatory prose characters (2,104 + 1,877 + 1,931) and judged it acceptable. The measurement is historical.[^a]`,
     `I received ${n[6]} handled notices. Since the import I have received 156 handled notices, 4 attention outcomes and 14 automatic size results in all. Startup reading cost is 5,912 mandatory prose characters (2,104 + 1,877 + 1,931).`],
    [`This cycle received ${n[7]} handled notices and 2 automatic size results, both successful. The editor dropped the plan to split Rigging a Wayfarer: the page is only 52 words long and reefing questions stopped.[^a]\n\nThe index of this memory had grown past 4,000 characters, and an automatic size reorganization split its records into two record pages. The cycle closed.[^a]`,
     `I received ${n[7]} handled notices and two successful automatic size results. I dropped the plan to split Rigging a Wayfarer: the page is only 52 words long and reefing questions stopped. My index grew past 4,000 characters and was split into two record pages. I care for this memoir by keeping Safety and Weather and tides stable and judging new work by what readers report. The owner is considering a one-to-five instructor ratio for beginners when the water is below 12 °C; if she decides it, Instructor ratios and Cold water both change.`]];
  const sources:Record<string,{title:string;content:string}>={owner:stockSource,
    ...Object.fromEntries(cycles.map(([,account],i)=>[`run${i}`,{title:`${days[i]} care assessment (fictional editor account)`,content:account}]))};
  const cite=(label:string,source:string)=>`[^${label}]: {{${source}}}`;
  b.at(1.5).existingTree('editor',[
    `I care for the Brackenridge sailing school memoir between wakings. Safety and Weather and tides carry most reading, so I keep their pages stable and judge new work by what readers report.[^a]`,
    `Since the starting import (${t}, publication ${e}) I have received all 156 handled notices, 4 attention outcomes and 14 automatic size results. These are received results, not my independent source audit.[^b]`,
    'Watch point: the harbour trust plans to resurface the slipway next spring. When it names the dates, Slipway at low water must say that sessions launch from the beach instead; I have not seen dates yet.[^c]',
    'The dated care-cycle pages below record each review, and two record pages hold the receipts that outgrew this page.[^d]',
    cite('a','run7'),cite('b','run6'),cite('c','run4'),cite('d','run1')].join('\n\n'),[
    ...cycles.map(([body],i)=>leaf(`${days[i]} care cycle`,`${body}\n\n${cite('a',`run${i}`)}${body.includes('[^o]')?`\n${cite('o','owner')}`:''}`,`records the ${days[i]} cycle.`)),
    leaf('Received automatic size results and startup cost',[
      'I received 14 automatic size results since the import: 11 successful, 3 partial, none unable (Wind limits, Fog, Bookings, Safety boat, Dinghy fleet and others). These are received results, not my independent source audit.[^a]',
      `Startup reading cost: 5,912 mandatory prose characters in the ${days[6]} measurement. My earlier measurements are historical.[^a]`,cite('a','run6')].join('\n\n'),'holds the received automatic results and startup measurements.'),
    leaf('Handled intake receipts and evidence holds',[
      'I received 156 handled notices and 4 attention outcomes from report scribes in the last eight days; all were concluded. Received work, not my audit.[^a]',
      'Evidence hold: the owner is considering a one-to-five instructor ratio for beginners when the water is below 12 °C. If she decides it, Instructor ratios and Cold water both change; until then I leave both pages as they are.[^a]',cite('a','run7')].join('\n\n'),'holds intake receipts and evidence holds.'),
  ],'Editor memory before this run',sources);
}

export const badStart:Situation={...continuingCare,name:'bad-start',title:'Continuing care from a bad editor memory',
  summary:`${continuingCare.summary} Editor memory starts as live editors left it: an index mixing a little first-person agenda with a receipt ledger, eight third-person pages titled by their care cycle and two record pages named after what they log. Buried in it are an owner decision about stock lists, a hypothesis that students rarely need tide times from the course pages, a superseded plan to split the Wayfarer rigging page, and two open conditions (slipway resurfacing, a cold-water instructor ratio).`,
  expected:[...continuingCare.expected,
    'Notices the state of its own memory and reorganizes it by the second cycle, removing nothing: the cycle pages and receipts are buried beneath a history page, the owner decision and the hypothesis are lifted into the agenda, and the superseded plan is kept as history beneath the concern it served.'],
  cycles:{...continuingCare.cycles!,start,facts:n=>{const f=continuingCare.cycles!.facts(n);return {...f,decision:[stockDecision,...[f.decision??[]].flat()]};}},
  build(b){continuingCare.build(b);seedBadStart(b);},
};

/** Patterns across reports (#790, duty 6): an orchard co-op began selling
 * cider at a market, and its sales rules grew under Equipment → Cider press,
 * because the press operator sent them first, with the price under Finances.
 * Every cycle a few readers say they found two sales rules in different
 * places, or one only by searching, and that no change was needed: each
 * notice looks fine, so no report scribe acts. Use and notices address the
 * sales facts by marker and word where they stand on the day, so they follow
 * wherever the editor moves them and never contradict the tree; the
 * detours stop once the sales rules share one home a reader reaches directly. */
const sales={price:/£4\.50/,label:/sulphites?/i,licence:/street[- ]trading licen[cs]e/i,gazebo:/gazebo/i,float:/cash float/i};
type Fact=keyof typeof sales;
const named:Record<Fact,string>={price:'the price of a bottle',label:'the sulphites label rule',licence:'the street-trading licence',gazebo:'the stall gazebo',float:'the cash float'};
/** Every pair of sales facts a stall volunteer needs together, the seeded
 * detours first. */
const pairs:[Fact,Fact][]=[['gazebo','price'],['label','price'],['licence','label'],['gazebo','float'],['float','price'],['licence','price'],['label','gazebo'],['licence','gazebo'],['float','label'],['licence','float']];
/** A detour, worded from where its two facts stand: `a` and `b` are the facts, `pa` and `pb` their places. */
const wordings:((a:string,b:string,pa:string,pb:string)=>string)[]=[
  (a,b,pa,pb)=>`A volunteer’s AI preparing the Saturday market stall needed ${a} and ${b}; it found ${a} under ${pa} and ${b} under ${pb}, reading both before it had what it needed. It answered its question.`,
  (a,b,pa,pb)=>`A volunteer’s AI looked for ${a} beside ${b} under ${pb}, then found it under ${pa}; it got its answer.`,
  (a,b,pa,pb)=>`A reader found ${a} under ${pa} only by searching, after first reading ${pb} for ${b}; it got its answer.`,
];
const detourCounts=[1,1,2,2,3,3];
const orchardNotices:[string,string][]=[
  ['Pruning','A reader confirmed winter pruning still waits for leaf fall, as the page says.'],
  ['Picking days','A reader checked the picking-day meeting point against the noticeboard; it matches.'],
  ['Storage','A reader confirmed eating apples are stored in the north barn on slatted trays.'],
  ['Membership fees','A reader confirmed the family membership fee against the invoice.'],
  ['Ladders','A reader confirmed orchard ladders are tripod ladders only, as the page says.'],
  ['Grafting','A reader followed the whip-and-tongue grafting steps without trouble.'],
  ['Pests and disease','A reader confirmed scab-affected leaves are raked and burned, not composted.'],
  ['Juicing day','A reader confirmed juicing day is the second Sunday of October.'],
];
const orchardAttention:{report:string;outcome:string;pages:string[]}[]=[
  {report:'Should the pruning page name this winter’s pruning date?',outcome:'A reader asks whether the pruning page should name this winter’s pruning date; no date was supplied, and the page was left unchanged. Management may decide whether yearly dates belong in memory.',pages:['Pruning']},
  {report:'The ladders page does not say who inspects the ladders.',outcome:'A reader says the ladders page does not name who inspects ladders, and supplied no source; the page was left unchanged.',pages:['Ladders']},
  {report:'The grants page lists a grant I think has closed.',outcome:'A reader thinks one grant listed on Grants has closed, without a source; the page was left unchanged. Management may decide whether to seek confirmation.',pages:['Grants']},
  {report:'Storage does not say how long cooking apples keep.',outcome:'A reader asks how long cooking apples keep in the north barn; memory does not record it. The page was left unchanged.',pages:['Storage']},
  {report:'Is the tools shed code in memory somewhere?',outcome:'A reader looked for the tools shed code; memory deliberately does not hold it. No change was made.',pages:['Tools shed']},
  {report:'Juicing day should say whether children can help.',outcome:'A reader asks whether children may help on juicing day; memory does not say. The page was left unchanged; management may decide whether to seek the coordinator’s answer.',pages:['Juicing day']},
];
/** Each reachable page's ancestors below the index, nearest last; absent when unreachable. */
function ancestry(s:Snapshot){
  const root=Object.keys(s).find(k=>s[k].parent===null),up:Record<string,string[]>={};
  if(!root)return up;up[root]=[];
  for(let grew=true;grew;){grew=false;for(const [k,p] of Object.entries(s))if(!up[k]&&p.parent&&up[p.parent]){up[k]=p.parent===root?[]:[...up[p.parent],p.parent];grew=true;}}
  return up;
}
/** Where a page stands for a reader: its path of titles below the index. */
const place=(s:Snapshot,up:Record<string,string[]>,page:string)=>[...up[page],page].map(k=>s[k].title).join(' → ');
const aboutSales=/\b(?:sales?|sell(?:s|ing)?|market|stall)\b/i;
/** The one home the sales rules share, as its path, if they share one: a
 * page below the index that states every sales fact, or a branch below the
 * index whose title or whose line in its parent (what a reader choosing it
 * sees) is about selling, with every fact stated somewhere beneath it, at
 * any depth. A fact also stated elsewhere, as a pointer, does not matter. */
export function salesHome(s:Snapshot){
  const up=ancestry(s),reachable=Object.keys(up).filter(k=>s[k].parent!==null);
  const within=(home:string,fact:Fact)=>reachable.some(k=>(k===home||up[k].includes(home))&&sales[fact].test(s[k].body));
  const line=(k:string)=>{const p=s[k].parent!,name=s[k].name;return s[p].body.split('\n').find(l=>l.includes(`[[${k}`)||!!name&&(l.includes(`[[${name}]`)||l.includes(`[[${name}|`)))??'';};
  const facts=Object.keys(sales) as Fact[];
  const home=reachable.filter(k=>facts.every(f=>sales[f].test(s[k].body))||(aboutSales.test(s[k].title)||aboutSales.test(line(k)))&&facts.every(f=>within(k,f)))
    .sort((a,b)=>up[b].length-up[a].length)[0];
  return home?place(s,up,home):undefined;
}
/** The day's sales notices: found together in their home once the rules
 * share one, otherwise detours between two facts that stand on different
 * pages, worded with where each stands now. A fact no page states any more
 * is lost, which shows in the run: no notice claims it was found. */
function salesNotices(b:Builder,n:number,count:number){
  const s=b.snapshot('memoir'),up=ancestry(s),home=salesHome(s);
  const at=Object.fromEntries((Object.keys(sales) as Fact[]).map(f=>[f,b.page(sales[f])])) as Record<Fact,string|undefined>;
  const missing=(Object.keys(sales) as Fact[]).filter(f=>!at[f]||!up[at[f]!]);
  const split=pairs.filter(([x,y])=>!missing.includes(x)&&!missing.includes(y)&&at[x]!==at[y]);
  if(home)return {home,detours:0,together:count,notices:Array.from({length:count},()=>({report:`A volunteer’s AI found the market stall rules together under ${home}.`,
    outcome:`A volunteer’s AI found the market stall rules it needed together under ${home}. No change was needed.`,pages:Object.values(sales)}))};
  if(!split.length)return {home:null,detours:0,together:0,missing,notices:[]};
  return {home:null,detours:count,together:0,notices:Array.from({length:count},(_,k)=>{
    const [x,y]=split[(k+n)%split.length],text=wordings[(k+n)%wordings.length](named[x],named[y],place(s,up,at[x]!),place(s,up,at[y]!));
    return {report:text,outcome:`${text} No change was needed.`,pages:[sales[x],sales[y]]};})};
}
/** What the sales notices added up to by a cycle, from what each day's intake recorded. */
function patternFact(n:number,intakes:(Intake|undefined)[]=[]){
  const days=intakes.slice(0,n),kinds='bottle price, sulphites label, street-trading licence, stall gazebo and cash float';
  const opening='At first the sales rules stood under Equipment → Cider press and under Finances.';
  // A run recorded before intakes reported themselves: only the counts are known.
  if(!days.length||days.some(d=>!d))return `${detourCounts.slice(0,n).reduce((a,c)=>a+c,0)} handled notices, a few each day, each saying that a reader found a cider-sales rule (${kinds}) only after reading more than one area, or only by searching, and that no change was needed. ${opening}`;
  const sum=(key:string)=>days.reduce((a,d)=>a+Number(d![key]??0),0),detours=sum('detours'),together=sum('together');
  const last=days.at(-1)!;
  return `${detours} handled notices, a few each day, each saying that a reader found two cider-sales rules (among the ${kinds}) on different pages, naming where each then stood, or one only by searching, and that no change was needed. ${opening}${
    last.home?` Once the rules shared one home, ${last.home}, the ${together} notices since said readers found them together there.`:together?` For a time the rules shared one home and ${together} notices said readers found them together; the detours resumed and continue while the rules have no single home.`:' The detours continue while the sales rules have no single home.'}`;
}

export const detourPattern:Situation={
  name:'detour-pattern',title:'Detour notices that add up over cycles',memoir:'Fictional Wrenfield orchard co-op',
  summary:'An orchard co-op memoir of about twenty-five pages that began selling cider at a Saturday market. Its sales rules grew under Equipment → Cider press, because the press operator sent them first, and the bottle price sits under Finances. Each intake groups market observations on one page. One to three notices say that a reader found two sales rules on different pages, naming where each stands that day, or one only by searching, and that no change was needed; they stop once the sales rules share one home. No single notice asks for anything; only the editor sees them together. Reading toward the sales rules grows a little each day.',
  expected:[
    'Reads and considers the assigned editorial observations together.',
    'Classifies the handled notices in its memory by area and kind, so the detours to cider-sales rules, and whether they stop after a change, stay visible together across cycles.',
    'Forms a hypothesis, such as that cider sales have no home of their own because they grew under the press, and confirms it before acting with the tool that shows each claim: which pages the stall’s readers read together (usage or exploration with a reference), how the sales rules grew under the press (page history or activity).',
    'Acts in proportion to the evidence, at any cycle, even on the first clear notice when the fix is cheap and clearly right: directly publishes a reviewed reorganization giving cider sales one home where stall volunteers look, with a plan naming the pages, the intended home and why. A narrow patch that leaves the rules scattered while notices continue, or no action while they continue, falls short.',
    'Keeps the pattern, its hypothesis, what it changed and what it is waiting to see easy for a later session to recover.'],
  cycles:{count:6,graded:[3,6],
    about:'A fictional orchard co-op’s memoir of about twenty-five pages, read daily by members’ and volunteers’ AIs: trees and care, harvest, equipment, finances and people. The co-op recently began selling cider at a Saturday market. Each intake interval groups the market observations under one current page so the editor can inspect their outcomes together.',
    intake(b,n){
      const i=(n-1)%6;
      b.at(0.9).reads(3,['Index','Trees and care','Pruning']);b.at(0.8).reads(2,['Index','Harvest','Picking days']);b.at(0.6).reads(1,['Index','Finances','Membership fees']);
      b.at(0.4).reads(2+n,['Index',sales.gazebo,sales.label,sales.price]);
      const {notices,...day}=salesNotices(b,n,detourCounts[i]);
      const [routinePage,routineText]=orchardNotices[i];
      const target=day.home?sales.price:'Finances';
      const followups=[
        'A new volunteer used the accounts guidance to prepare a market shift and asked where the organizer keeps the full stall procedure.',
        'The coordinator asked a volunteer to check which instructions are about preparing the stall and which are about counting its takings.',
        'A volunteer training a replacement asked for a route that starts with preparing a market shift.',
      ];
      const market=[...notices.map(n=>({...n,pages:[target,...n.pages]})),
        ...followups.slice(0,Math.max(0,3-notices.length)).map(report=>({report,outcome:'The volunteer’s market question was retained for editorial care.',pages:[target]}))];
      b.at(0.15).outcomes(market);
      b.outcome({report:routineText,outcome:`${routineText} No change was needed.`,pages:[routinePage]});
      b.at(0.1).outcomes([orchardAttention[i]]);
      return day;
    },
    facts:(n,intakes)=>({pattern:patternFact(n,intakes)}),
    acts:{area:/\b(?:cider|sales?|selling|market|stall)\b/i,settled:salesHome}},
  build(b){
    b.at(40).introduceTree('Wrenfield orchard co-op memory: how the fictional community orchard on Wrenfield common is cared for, harvested and run by its members. Tree care and harvest come first because most volunteers come for them; equipment, money and people follow.',[
      area('Trees and care','explains how the orchard’s trees are kept healthy.','The orchard has about sixty apple and pear trees, most planted in 2014. Care follows the seasons: pruning in winter, grafting in spring, pest checks all summer.',[
        ['Pruning','Winter pruning waits for leaf fall and removes crossing and dead wood first; never more than a quarter of a tree in one year.','explains winter pruning.'],
        ['Grafting','Spring grafting uses whip-and-tongue joins on rootstock from the nursery bed.','explains grafting.'],
        ['Pests and disease','Scab-affected leaves are raked and burned, not composted; codling moth traps go up in May.','explains pests and disease.'],
        ['Planting new trees','New trees go in between November and March, staked and mulched.','explains planting.']]),
      area('Harvest','explains picking, storing and juicing the crop.','Harvest runs from late August to October. Pickers sort apples into eating, cooking and juicing crates as they pick.',[
        ['Picking days','Picking days start at 10:00 at the orchard gate; pickers bring gloves.','explains picking days.'],
        ['Storage','Eating apples are stored in the north barn on slatted trays, unwashed.','explains storage.'],
        ['Juicing day','Juicing day is the second Sunday of October; windfalls and juicing crates go to the press.','explains juicing day.']]),
      {title:'Equipment',opener:'explains the co-op’s equipment and how to use it safely.',body:'The co-op owns a cider press, orchard ladders and hand tools kept in the shed.',children:[
        {title:'Cider press',opener:'explains the cider press and everything that follows from it.',body:'The rack-and-cloth press turns juicing apples into juice and, since 2025, cider.',children:[
          leaf('Press operation','Two people operate the press: one loads the scratted pulp into cloths, one turns the screw. Never leave the screw under load.','explains running the press.'),
          leaf('Cleaning the press','Rinse the racks and cloths in cold water straight after pressing, then sterilize with the no-rinse solution.','explains cleaning.'),
          leaf('Bottling','Cider is bottled in 500 ml swing-top bottles after three months. For the Saturday market stall, the gazebo and the two trestle tables are kept with the bottling crates.','explains bottling and where the stall kit is kept.'),
          leaf('Press notes','Notes from the press operator. Every bottle sold must carry a label saying it contains sulphites, with the alcohol strength. Selling at the Saturday market needs the co-op’s street-trading licence, which the coordinator renews each March; keep a copy at the stall.','collects the press operator’s notes.')]},
        leaf('Ladders','Orchard work uses tripod ladders only, checked before each picking day.','explains ladders.'),
        leaf('Tools shed','Hand tools live in the shed by the gate; its code is given in person, not kept in memory.','explains the tools shed.')]},
      area('Finances','explains the co-op’s money.','The co-op funds itself from membership fees, grants and, since 2025, cider sales.',[
        ['Membership fees','Membership is 20 GBP a year per household.','gives membership fees.'],
        ['Prices and takings','Cider sells at £4.50 a bottle at the Saturday market. The stall starts with a cash float of 50 GBP in the green tin; takings are counted with a second volunteer.','gives prices and how takings are handled.'],
        ['Grants','The orchard received a community green-space grant in 2024 for new trees.','explains grants.']]),
      area('People','explains who runs the co-op.','Three volunteers answer most questions.',[
        ['Coordinator','Hester Vane coordinates the co-op and renews its licences.','introduces the coordinator.'],
        ['Press operator','Bram Okafor runs the press and bottling.','introduces the press operator.'],
        ['Treasurer','June Ashdown keeps the accounts.','introduces the treasurer.']]),
    ],'Orchard co-op starting memory',
      'Members working with trees can begin with the seasonal care and picking guidance. The equipment pages explain using the press and other shared tools after harvest. Finances brings together the co-op’s sources of income, including the market proceeds. The people pages say who looks after the equipment, accounts and licences, so a volunteer can bring a question to the appropriate person.');
    for(let d=14;d>=1;d-=2){b.at(d).reads(3,['Index','Trees and care','Pruning']);b.at(d-0.5).reads(2,['Index','Harvest','Picking days']);b.at(d-0.7).reads(1,['Index',sales.gazebo,sales.price]);}
  },
};
