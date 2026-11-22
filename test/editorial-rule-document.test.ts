import test from 'node:test';
import assert from 'node:assert/strict';
import {companionText} from '../src/companions.ts';
import {parseRuleDocument,ruleDocument,emptyRuleDocument} from '../src/editorial-rule-document.ts';

test('one Markdown document unambiguously recovers both scopes and declared exclusions',()=>{
  const rules={thisPage:'Keep the overview useful.\n\n## Reader paths\n\nExplain each route.',everythingBelow:'Keep uncertainty with measurements.',exclusions:[
    {scope:'this-page' as const,message:'m-abc123',text:'Do not put personal addresses on the overview.'},
    {scope:'subtree' as const,message:'m-def456',text:'Exclude unrelated personal contact information.\n\nReopen if the owner changes the purpose.'},
  ]};
  assert.deepEqual(parseRuleDocument(ruleDocument(rules)),rules);
  assert.deepEqual(parseRuleDocument(emptyRuleDocument),{thisPage:'',everythingBelow:''});
  assert.deepEqual(parseRuleDocument(ruleDocument({thisPage:'Only this page.',everythingBelow:''})),{thisPage:'Only this page.',everythingBelow:''});
});

test('malformed scopes and ambiguous exclusion structure are refused, never interpreted as deletion',()=>{
  for(const markdown of ['', 'Unscoped policy\n'+emptyRuleDocument,'# Everything below\n\n# This page',
    '# This page','# This page\n\n# Everything below\n\n# This page',
    '# This page\n\n# Other\n\n# Everything below','# This page #\n\n# Everything below',
    '## This page\n\n# Everything below','# This page\n\n## Everything below',
    '# This page\n\nEverything below\n---',
    '# This page\n\n## Exclusion (owner message: m-abc123)\n\n# Everything below',
    '# This page\n\n## Exclusion (owner message: )\n\nDo not save addresses.\n\n# Everything below',
    '# This page\n\n## Exclusion (owner message: m-abc123)\n\nDo not save addresses.\n\n## Ordinary heading\n\nLater policy.\n\n# Everything below',
    '# This page\n\n```\n# Everything below',
    '# This page\n\n<!--\n# Everything below\n-->\nHidden scope.',
    '# This page\n\n<div>\n# Everything below\n</div>',
  ])assert.throws(()=>parseRuleDocument(markdown),{code:'editorial_rules_structure'},markdown);
});

test('headings inside closed code fences cannot create scopes or owner authority',()=>{
  const thisPage='An example, not a second scope:\n\n```markdown\n# Everything below\n## Exclusion (owner message: m-abc123)\nquoted example\n```';
  const rules={thisPage,everythingBelow:'Keep the governing prose distinct from examples.'};
  assert.deepEqual(parseRuleDocument(ruleDocument(rules)),rules);
  assert.deepEqual(parseRuleDocument(ruleDocument(rules).replaceAll('```','~~~~')), {...rules,thisPage:thisPage.replaceAll('```','~~~~')});
});


test('inherited projection cannot acquire local text through a quoted or inline scope marker',()=>{
 const rules={thisPage:'Inline # Everything below is an example.\n\n```markdown\n# Everything below\n```\nLOCAL ONLY',everythingBelow:'Only this applies to descendants.'};
 const inherited=companionText({text:ruleDocument(rules)},false);assert.equal(inherited,'# Everything below\n\nOnly this applies to descendants.');assert.doesNotMatch(inherited!,/LOCAL ONLY|example/);
});


test('stored policy has one document authority and never interprets unscoped historical text',()=>{
 const text=ruleDocument({thisPage:'Local overview.',everythingBelow:'Descendant evidence.'});
 assert.equal(companionText({text}),text);
 assert.equal(companionText({text:null}),null);
 assert.equal(companionText(undefined),null);
 assert.throws(()=>companionText({text:'Historical unscoped policy.'}),{code:'editorial_rules_structure'});
 assert.throws(()=>companionText({text:''}),{code:'editorial_rules_structure'});
});
