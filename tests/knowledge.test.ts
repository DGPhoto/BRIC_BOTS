import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runKnowledgeTool} from '../src/knowledge';
import {answer} from '../src/model';
import type {Bot,Env,Item} from '../src/types';
const bot={id:'test',instructions:'Use documents.',chunks:[
  {source:'guide.txt — document',text:'An example uses general.'+'x'.repeat(110000)},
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
    assert.equal(requests[0].reasoning.effort,'low');
    assert.equal(requests[0].max_output_tokens,4000);
    assert.equal(last.store,false);
    assert.ok(last.input.some((i:any)=>i.encrypted_content==='opaque'));
    const results=last.input.filter((i:any)=>i.type==='function_call_output');
    assert.equal(results.length,4);
    assert.equal(JSON.parse(results[1].output).excerpts.length,0);
    assert.match(results[3].output,/partition6/);
    assert.ok(requests.every(r=>!r.previous_response_id));
  } finally {globalThis.fetch=original}
});
test('incomplete inspection answers from verified context with explicit coverage warning',async()=>{
  const original=globalThis.fetch;
  const requests:any[]=[];
  globalThis.fetch=async(_url,init)=>{
    const request=JSON.parse(String(init?.body));requests.push(request);
    return request.stream?finalStream():Response.json({status:'incomplete',output:[]});
  };
  try {
    let text='';for await(const delta of answer(env,bot,history,[],new AbortController().signal))text+=delta;
    assert.equal(text,'Verified partitions.');
    assert.equal(requests.length,2);
    assert.match(requests[1].instructions,/last inspection was incomplete/);
    assert.equal(requests[1].input.length,1); // Do not replay incomplete tool calls or reasoning.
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
    await assert.rejects(async()=>{for await(const _ of answer(env,bot,history,[],new AbortController().signal)){}},/upstream_stream/);
    assert.equal(requests,5);
  } finally {globalThis.fetch=original}
});


test('complete collections answer without redundant inspection and keep high final reasoning',async()=>{
  const original=globalThis.fetch,requests:any[]=[];
  globalThis.fetch=async(_url,init)=>{
    const request=JSON.parse(String(init?.body));requests.push(request);return finalStream();
  };
  try {
    const small={...bot,chunks:bot.chunks.slice(1)};
    for await(const _ of answer(env,small,history,small.chunks,new AbortController().signal)){}
    assert.equal(requests.length,1);
    assert.equal(requests[0].stream,true);
    assert.equal(requests[0].reasoning.effort,'high');
    assert.match(requests[0].instructions,/Do not show internal filenames/);
    assert.match(requests[0].instructions,/public URL/);
    assert.match(requests[0].instructions,/partition6/);
  } finally {globalThis.fetch=original}
});

test('temporary HTTP failures retry once before streaming, permanent failures never retry',async()=>{
  const original=globalThis.fetch;
  const small={...bot,chunks:bot.chunks.slice(1)};
  try {
    let calls=0;
    globalThis.fetch=async()=>++calls===1?new Response('',{status:503,headers:{'retry-after':'0'}}):finalStream();
    for await(const _ of answer(env,small,history,[],new AbortController().signal)){}
    assert.equal(calls,2);
    calls=0;
    globalThis.fetch=async()=>{calls++;return new Response('private provider error',{status:400});};
    await assert.rejects(async()=>{for await(const _ of answer(env,small,history,[],new AbortController().signal)){}},/upstream_http/);
    assert.equal(calls,1);
    calls=0;
    globalThis.fetch=async()=>{calls++;return new Response('',{status:429,headers:{'retry-after':'0'}});};
    await assert.rejects(async()=>{for await(const _ of answer(env,small,history,[],new AbortController().signal)){}},/upstream_http/);
    assert.equal(calls,2);
  } finally {globalThis.fetch=original}
});


test('retry backoff respects cancellation without sending another request',async()=>{
  const original=globalThis.fetch,controller=new AbortController();let calls=0;
  globalThis.fetch=async()=>{calls++;controller.abort();return new Response('',{status:503});};
  try {
    await assert.rejects(async()=>{for await(const _ of answer(env,{...bot,chunks:bot.chunks.slice(1)},history,[],controller.signal)){}},/abort/i);
    assert.equal(calls,1);
  } finally {globalThis.fetch=original}
});

test('broken response bodies become sanitized stream errors without retrying generation',async()=>{
  const original=globalThis.fetch;let calls=0;
  globalThis.fetch=async()=>{
    calls++;let reads=0;
    return new Response(new ReadableStream({pull(controller){
      if(reads++===0)controller.enqueue(new TextEncoder().encode('data: {"type":"response.output_text.delta","delta":"partial"}\n\n'));
      else controller.error(new Error('private upstream transport detail'));
    }}));
  };
  try {
    await assert.rejects(async()=>{for await(const _ of answer(env,{...bot,chunks:bot.chunks.slice(1)},history,[],new AbortController().signal)){}},/stream_interrupted/);
    assert.equal(calls,1);
  } finally {globalThis.fetch=original}
});
