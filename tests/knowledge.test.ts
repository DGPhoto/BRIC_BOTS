import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runKnowledgeTool} from '../src/knowledge';
import {answer} from '../src/model';
import type {Bot,Env,Item} from '../src/types';
const bot={id:'test',instructions:'Use documents.',chunks:[
  {source:'guide.txt — document',text:'An example uses general.'},
  ...Array.from({length:7},(_,i)=>({source:'cluster.conf — document',text:'PartitionName=partition'+i})),
]} as Bot;
const env={OPENAI_API_KEY:'fake',OPENAI_MODEL:'test'} as Env;
const history=[{type:'user_message',content:[{type:'input_text',text:'Which partitions are available?'}]}] as Item[];

test('tools stay within bot knowledge and paginate complete indexed documents',()=>{
  const page=runKnowledgeTool(bot,'read_document',{filename:'cluster.conf',offset:0}) as any;
  assert.equal(page.excerpts.length,5);
  assert.equal(page.next_offset,5);
  const tail=runKnowledgeTool(bot,'read_document',{filename:'cluster.conf',offset:5}) as any;
  assert.equal(tail.excerpts.length,2);
  assert.equal(tail.next_offset,null);
  assert.ok(runKnowledgeTool(bot,'read_document',{filename:'../other-bot/secrets.txt',offset:0}).error);
  assert.ok(runKnowledgeTool(bot,'read_document',{filename:'cluster.conf',offset:-1}).error);
  assert.ok(runKnowledgeTool(bot,'shell',{command:'rm -rf /'}).error);
  const list=runKnowledgeTool(bot,'list_documents',{offset:0}) as any;
  assert.deepEqual(list.documents.map((d:any)=>d.filename),['guide.txt','cluster.conf']);
});
test('search is repeatable and accepts new model-selected terms',()=>{
  assert.equal((runKnowledgeTool(bot,'search_knowledge',{query:'nonexistent'}) as any).excerpts.length,0);
  assert.ok((runKnowledgeTool(bot,'search_knowledge',{query:'PartitionName'}) as any).excerpts.length>0);
});

function finalStream(failed=false) {
  return new Response([
    {type:'response.output_text.delta',delta:'Verified partitions.'},
    {type:failed?'response.failed':'response.completed'}
  ].map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''));
}
function tool(call_id:string,name:string,args:unknown) {
  return {type:'function_call',call_id,name,arguments:JSON.stringify(args)};
}
test('model can list, search again, and read a source; outputs and encrypted reasoning are replayed',async()=>{
  const requests:any[]=[];
  const outputs=[
    [{type:'reasoning',id:'r1',summary:[],encrypted_content:'opaque'},tool('a','list_documents',{offset:0})],
    [tool('b','search_knowledge',{query:'unknown phrase'})],
    [tool('c','search_knowledge',{query:'PartitionName'})],
    [tool('d','read_document',{filename:'cluster.conf',offset:5})]
  ];
  const original=globalThis.fetch;
  globalThis.fetch=async(_url,init)=>{
    const request=JSON.parse(String(init?.body));requests.push(request);
    if(request.stream)return finalStream();
    return Response.json({status:'completed',output:outputs[requests.length-1]});
  };
  try {
    let text='';for await(const delta of answer(env,bot,history,[],new AbortController().signal))text+=delta;
    assert.equal(text,'Verified partitions.');
    assert.equal(requests.length,5);
    const last=requests.at(-1);
    assert.equal(last.tool_choice,'none');
    assert.equal(last.reasoning.effort,'high');
    assert.equal(last.max_output_tokens,25000);
    assert.equal(requests[0].reasoning.effort,'high');
    assert.equal(requests[0].max_output_tokens,12000);
    assert.equal(last.store,false);
    assert.ok(last.input.some((i:any)=>i.encrypted_content==='opaque'));
    const results=last.input.filter((i:any)=>i.type==='function_call_output');
    assert.equal(results.length,4);
    assert.equal(JSON.parse(results[1].output).excerpts.length,0);
    assert.match(results[3].output,/partition6/);
    assert.ok(requests.every(r=>!r.previous_response_id));
  } finally {globalThis.fetch=original}
});
test('incomplete inspection fails before any final answer is generated',async()=>{
  const original=globalThis.fetch;
  globalThis.fetch=async()=>Response.json({status:'incomplete',output:[]});
  try {
    await assert.rejects(async()=>{for await(const _ of answer(env,bot,history,[],new AbortController().signal)){}},/did not complete/);
  } finally {globalThis.fetch=original}
});
test('tool loops stop at their round limit and final failures are propagated',async()=>{
  const original=globalThis.fetch;
  let requests=0;
  globalThis.fetch=async(_url,init)=>{
    requests++;
    const request=JSON.parse(String(init?.body));
    if(request.stream)return finalStream(true);
    return Response.json({status:'completed',output:[tool('call'+requests,'list_documents',{offset:0})]});
  };
  try {
    await assert.rejects(async()=>{for await(const _ of answer(env,bot,history,[],new AbortController().signal)){}},/did not complete/);
    assert.equal(requests,5);
  } finally {globalThis.fetch=original}
});
