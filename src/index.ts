import {failureDetails,failureMessage} from './diagnostics';
import {generationSettings} from './settings';
import bundle from '../generated/bots.json';
import {Bot,Env,HttpError,Item} from './types';
import {checkOrigin,hmac,session,startSession} from './auth';
import {quota,Store,threadView} from './store';
import {answer,classify,search} from './model';

const bots=Object.assign(Object.create(null),bundle) as Record<string,Bot>;
const encoder=new TextEncoder();
function json(data:unknown,status=200) {
  return Response.json(data,{status,headers:{
    'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
  }});
}
async function body(req:Request):Promise<Record<string,unknown>> {
  if(!req.body) throw new HttpError(400,'JSON body required');
  const reader=req.body.getReader();let size=0;const chunks:Uint8Array[]=[];
  try {
    while(true) {
      const {value,done}=await reader.read();if(done)break;
      size+=value.length;
      if(size>24000) {await reader.cancel();throw new HttpError(413,'Request too large')}
      chunks.push(value);
    }
    const raw=new Uint8Array(size);let offset=0;
    for(const chunk of chunks){raw.set(chunk,offset);offset+=chunk.length}
    const data=JSON.parse(new TextDecoder().decode(raw));
    if(!data||typeof data!=='object'||Array.isArray(data))throw Error();
    return data;
  } catch(error) {
    if(error instanceof HttpError)throw error;
    throw new HttpError(400,'Invalid JSON');
  } finally {reader.releaseLock()}
}
function details(bot:Bot) {
  return {id:bot.id,name:bot.name,description:bot.description,access:bot.access,prompts:bot.prompts};
}
function textInput(params:Record<string,unknown>) {
  const input=params.input as {content?:{type:string;text:string}[];attachments?:unknown[];quoted_text?:unknown}|undefined;
  if(!input||!Array.isArray(input.content)||input.content.length===0||
     input.content.some(c=>c.type!=='input_text'||typeof c.text!=='string')||
     (input.attachments!==undefined&&(!Array.isArray(input.attachments)||input.attachments.length>0))||
     input.quoted_text)
    throw new HttpError(400,'Only plain text messages are supported');
  const text=input.content.map(c=>c.text).join('\n').trim();
  if(!text||text.length>6000)throw new HttpError(400,'Message must contain 1–6000 characters');
  return text;
}
function threadId(params:Record<string,unknown>) {
  if(typeof params.thread_id!=='string'||!/^thr_[a-f0-9-]{36}$/.test(params.thread_id))
    throw new HttpError(400,'Invalid conversation ID');
  return params.thread_id;
}
async function chat(req:Request,env:Env,bot:Bot,ctx:ExecutionContext) {
  const context=await session(req,bot,env),store=new Store(env,context);
  const data=await body(req);
  if(!data.params||typeof data.params!=='object'||Array.isArray(data.params))
    throw new HttpError(400,'Invalid request parameters');
  const params=data.params as Record<string,unknown>;
  switch(data.type) {
    case 'threads.list': return json(await store.page('threads',null,params));
    case 'threads.get_by_id': {
      const id=threadId(params);
      return json(threadView(await store.thread(id),await store.page('items',id,{limit:20,order:'asc'})));
    }
    case 'items.list': return json(await store.page('items',threadId(params),params));
    case 'threads.update': {
      if(params.title!==null&&(typeof params.title!=='string'||params.title.length>200))
        throw new HttpError(400,'Invalid title');
      return json(await store.rename(threadId(params),params.title as string|null));
    }
    case 'threads.delete': await store.remove(threadId(params));return json({});
    case 'threads.create':
    case 'threads.add_user_message': break;
    default: throw new HttpError(400,'Unsupported ChatKit operation');
  }
  const text=textInput(params);
  const day=new Date().toISOString().slice(0,10),expires=Date.now()+172800000;
  const ip=req.headers.get('CF-Connecting-IP')||'local';
  const visitor=await hmac(env.SESSION_SECRET,'ip:'+ip);
  await quota(env,'ip:'+bot.id+':'+visitor+':'+day,bot.daily_requests,expires);
  await quota(env,'owner:'+bot.id+':'+context.owner+':'+day,bot.daily_requests,expires);
  await quota(env,'bot:'+bot.id+':'+day,Number(env.BOT_DAILY_LIMIT||1000),expires);
  const isNew=data.type==='threads.create';
  const thread=isNew?await store.create(text.slice(0,80)):await store.thread(threadId(params));
  const lock=await store.acquire(thread.id);
  const item:Item={id:'msg_'+crypto.randomUUID(),thread_id:thread.id,
    created_at:new Date().toISOString(),type:'user_message',
    content:[{type:'input_text',text}],attachments:[],inference_options:{}};
  try {await store.save(item,lock)} catch(error){await store.release(thread.id,lock);throw error}
  const reference=crypto.randomUUID(),started=Date.now();
  const stream=new TransformStream<Uint8Array,Uint8Array>(),writer=stream.writable.getWriter();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),generationSettings(env).timeoutMs);
  async function emit(event:unknown) {
    await writer.write(encoder.encode('data: '+JSON.stringify(event)+'\n\n'));
  }
  const heartbeat=setInterval(()=>{
    void writer.write(encoder.encode(': keep-alive\n\n')).catch(()=>{});
  },15000);
  const task=(async()=>{
    let output:Item|undefined;
    try {
      if(isNew)await emit({type:'thread.created',thread:threadView(thread)});
      await emit({type:'thread.item.done',item});
      const history=await store.history(thread.id);
      let result:AsyncIterable<string>;
      if(env.DEMO_MODE==='1') {
        result=(async function*(){
          yield 'Offline document preview — no model is connected.\n\n'+
            search(bot,text).map(c=>'**'+c.source+'**\n\n'+c.text.slice(0,1500)).join('\n\n');
        })();
      } else {
        if(!env.OPENAI_API_KEY||!(bot.model||env.OPENAI_MODEL))
          throw Error('Model configuration missing');
        const decision=await classify(env,bot,history,controller.signal);
        result=decision.allowed?answer(env,bot,history,search(bot,decision.query,text),controller.signal):
          (async function*(){yield decision.response||'This request is outside this assistant’s scope.'})();
      }
      output={id:'msg_'+crypto.randomUUID(),thread_id:thread.id,created_at:new Date().toISOString(),
        type:'assistant_message',content:[{type:'output_text',text:'',annotations:[]}]};
      await emit({type:'thread.item.added',item:output});
      for await(const delta of result) {
        output.content[0].text+=delta;
        await emit({type:'thread.item.updated',item_id:output.id,update:{
          type:'assistant_message.content_part.text_delta',content_index:0,delta
        }});
      }
      await store.save(output,lock);
      await emit({type:'thread.item.done',item:output});
    } catch(error) {
      const failure=failureDetails(error,controller.signal.aborted);
      console.error(JSON.stringify({event:'chat_failure',reference,bot:bot.id,...failure,elapsed_ms:Date.now()-started}));
      controller.abort();
      // No raw provider errors, prompts or credentials are logged or sent.
      try {
        if(output)await emit({type:'thread.item.removed',item_id:output.id});
        await emit({type:'error',code:'custom',message:failureMessage(failure.code,failure.status,reference),allow_retry:false});
      } catch {/* Client disconnected. */}
    } finally {
      clearInterval(heartbeat);clearTimeout(timeout);controller.abort();
      await store.release(thread.id,lock);
      await writer.close().catch(()=>{});
    }
  })();
  ctx.waitUntil(task);
  return new Response(stream.readable,{headers:{
    'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Request-ID':reference,
    'X-Content-Type-Options':'nosniff'
  }});
}
export default {
  async fetch(req:Request,env:Env,ctx:ExecutionContext):Promise<Response> {
    try {
      const url=new URL(req.url);
      if(url.pathname==='/health')return json({status:'ok',runtime:'cloudflare-workers',model:env.OPENAI_MODEL,retrieval:'adaptive-inspection-v2',generation:generationSettings(env)});
      if(url.pathname==='/api/bots'&&req.method==='GET')
        return json(Object.values(bots).filter(b=>b.access==='public').map(details));
      const match=url.pathname.match(/^\/api\/bots\/([a-z0-9-]+)(?:\/(session|chatkit))?$/);
      if(match) {
        const bot=bots[match[1]];if(!bot)throw new HttpError(404,'Bot not found');
        if(!match[2]&&req.method==='GET')
          return json({...details(bot),domainKey:env.CHATKIT_DOMAIN_KEY||'',demo:env.DEMO_MODE==='1'});
        if(req.method!=='POST')throw new HttpError(405,'Method not allowed');
        checkOrigin(req,env);
        if(match[2]==='session'){
          const data=await body(req);
          const hour=new Date().toISOString().slice(0,13);
          const ip=await hmac(env.SESSION_SECRET,'ip:'+(req.headers.get('CF-Connecting-IP')||'local'));
          await quota(env,'login:'+bot.id+':'+ip+':'+hour,30,Date.now()+7200000);
          return startSession(req,bot,env,data.access_key);
        }
        if(match[2]==='chatkit')return await chat(req,env,bot,ctx);
        throw new HttpError(404,'Not found');
      }
      if(req.method!=='GET'&&req.method!=='HEAD')throw new HttpError(405,'Method not allowed');
      let path=url.pathname;
      if(path==='/')path='/index.html';
      else if(/^\/bots\/[a-z0-9-]+$/.test(path)){
        if(!bots[path.split('/').at(-1)!])throw new HttpError(404,'Bot not found');
        path='/chat.html';
      } else if(!['/assets/bric.css','/assets/ku-sund.svg'].includes(path)) throw new HttpError(404,'Not found');
      const assetUrl=new URL(req.url);assetUrl.pathname=path;
      const response=await env.ASSETS.fetch(new Request(assetUrl,req));
      const headers=new Headers(response.headers);
      headers.set('Cache-Control','no-store');headers.set('X-Content-Type-Options','nosniff');
      return new Response(response.body,{status:response.status,headers});
    } catch(error) {
      return json({error:{message:error instanceof HttpError?error.message:'Service temporarily unavailable'}},
        error instanceof HttpError?error.status:500);
    }
  }
};
