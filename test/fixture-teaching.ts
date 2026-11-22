/** Minimal fixed teaching for provider-free engine fixtures. */
export const fixtureTeaching = [
  {name:'index',title:'Memoir',body:'Memoir preserves useful knowledge across work. These test pages exercise delivery, not production teaching.',parent:null},
  {name:'dated-review',title:'Dated review',body:'Review dated memory against available evidence.',parent:'index'},
  {name:'testing',title:'Development tests',body:'This fixture exercises retained testing feedback and final reflection.',parent:'index'},
  {name:'editor-memory-writing',title:'Writing the editor memory',body:'This fixture prepares scribes writing editor memory.',parent:'index'},
  ...['external','report','editor','reviewer'].map(name=>({name,title:name,body:'This fixture identifies the assigned role. Engine authority is independent of this text.',parent:'index'}))
];
