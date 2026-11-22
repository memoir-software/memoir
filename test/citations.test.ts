import test from 'node:test';
import assert from 'node:assert/strict';
import {citations} from '../src/pages.ts';
test('footnote definitions respect line boundaries with optional descriptions and CRLF',()=>{
 for(const newline of ['\n','\r\n'])for(const description of ['', ' A source description.']){
 const text=['Both claims have evidence.[^a][^b]','','[^a]: s_first'+description,'[^b]: s_second'].join(newline);
 assert.deepEqual([...citations(text)],[['a','s_first'],['b','s_second']]);
 }
 assert.throws(()=>citations('A claim.[^a]\n\n[^a]:\ns_not-on-the-definition-line'),{code:'missing_citation',message:/one source.*"issue":"definition_format"/});
 assert.throws(()=>citations('A claim.[^a]\n\n[^a]: s_first\n[^a]: s_second'),/duplicate_citation/);
});
test('writing refuses a second source ID written as the description; reading tolerates older pages',()=>{
 const listed='A claim.[^a]\n\n[^a]: s_first s_second';
 assert.throws(()=>citations(listed,true),{code:'missing_citation',message:/more than one source ID.*exactly one source.*"issue":"definition_format"/});
 assert.deepEqual([...citations(listed)],[['a','s_first']]);
 assert.deepEqual([...citations('A claim.[^a]\n\n[^a]: s_first Notes on s_second and its revision.',true)],[['a','s_first']]);
 assert.deepEqual([...citations('A claim.[^a][^b]\n\n[^a]: s_first\n[^b]: s_second',true)],[['a','s_first'],['b','s_second']]);
});
