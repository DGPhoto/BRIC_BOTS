import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evidenceContext} from '../src/context';
import type {Bot,Chunk} from '../src/types';

test('small knowledge bases include relevant alternatives even without lexical dye matches',()=>{
  const chunks=[
    {source:'catalog.md',text:'Widefield FITC TRITC automated imaging'},
    {source:'catalog.md',text:'Conventional confocal: 488 and 561 nm lasers; point scanning'},
    {source:'policy.md',text:'High-throughput system operated for large experiments'}
  ];
  const context=evidenceContext({chunks} as Bot,[chunks[0]]);
  assert.equal(context.complete_collection,true);
  assert.equal(context.excerpts.length,3);
  assert.ok(context.excerpts.some(c=>c.text.includes('561')));
});
test('large source expansion includes nearby alternatives with explicit incomplete coverage',()=>{
  const chunks:Chunk[]=Array.from({length:80},(_,i)=>({source:'catalog.md',text:`Section ${i}: `+'x'.repeat(1700)}));
  chunks[14].text='Conventional confocal 488 / 561 nm';
  const context=evidenceContext({chunks} as Bot,[chunks[10]]);
  assert.equal(context.complete_collection,false);
  assert.ok(context.excerpts.includes(chunks[14]));
  assert.ok(JSON.stringify(context.excerpts).length<=100000);
});
test('complete short matched sources and strict excerpt budgets are preserved',()=>{
  const chunks:Chunk[]=[
    ...Array.from({length:70},()=>({source:'other.md',text:'x'.repeat(1900)})),
    {source:'relevant.md',text:'query'},
    {source:'relevant.md',text:'alternative without that keyword'}
  ];
  assert.ok(evidenceContext({chunks} as Bot,[chunks[70]]).excerpts.includes(chunks[71]));
  const bounded=evidenceContext({chunks} as Bot,[chunks[70]],100);
  assert.ok(JSON.stringify(bounded.excerpts).length<=100);
  assert.equal(bounded.complete_collection,false);
});

test('reviewed operating guidance is included in large collections without a keyword match',()=>{
  const chunks:Chunk[]=[
    ...Array.from({length:70},()=>({source:'catalog.md',text:'FITC Cy3 '+ 'x'.repeat(1900)})),
    {source:'policy.md',text:'Local workflow restriction',role:'operating_guidance'}
  ];
  const context=evidenceContext({chunks} as Bot,[chunks[0]]);
  assert.ok(context.excerpts.includes(chunks[70]));
});
