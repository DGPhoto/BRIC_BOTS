import {Bot,Context,Env,HttpError} from './types';
const encoder = new TextEncoder();
function encode(bytes:Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
function decode(text:string) {
  return Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')), c=>c.charCodeAt(0));
}
async function key(secret:string) {
  if (!secret || secret.length<32) throw new HttpError(503,'Configure SESSION_SECRET with at least 32 characters');
  return crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
export async function hmac(secret:string,text:string) {
  return encode(new Uint8Array(await crypto.subtle.sign('HMAC',await key(secret),encoder.encode(text))));
}
export function cookieName(bot:Bot) {return 'bric_'+bot.id.replaceAll('-','_')}
function accessKey(bot:Bot,env:Env) {
  return env['BOT_'+bot.id.toUpperCase().replaceAll('-','_')+'_ACCESS_KEY'];
}
async function gate(bot:Bot,env:Env) {
  if (bot.access==='public') return 'public';
  const value=accessKey(bot,env);
  if(typeof value!=='string'||value.length<16) throw new HttpError(503,'Configure a strong access key for this bot');
  return hmac(env.SESSION_SECRET,'gate:'+bot.id+':'+value);
}
export function checkOrigin(req:Request,env:Env) {
  if(!env.APP_ORIGIN || new URL(env.APP_ORIGIN).origin!==new URL(req.url).origin)
    throw new HttpError(503,'APP_ORIGIN must match this website');
  const origin=req.headers.get('Origin');
  if(origin && origin!==env.APP_ORIGIN) throw new HttpError(403,'Origin not allowed');
}
export async function session(req:Request,bot:Bot,env:Env):Promise<Context> {
  const token=(req.headers.get('Cookie')||'').split(';').map(s=>s.trim())
    .find(s=>s.startsWith(cookieName(bot)+'='))?.slice(cookieName(bot).length+1);
  try {
    const [payload,signature,...extra]=(token||'').split('.');
    if(extra.length||!payload||!signature) throw Error();
    const valid=await crypto.subtle.verify('HMAC',await key(env.SESSION_SECRET),
      decode(signature),encoder.encode(payload));
    if(!valid) throw Error();
    const value=JSON.parse(new TextDecoder().decode(decode(payload)));
    if(value.bot!==bot.id||typeof value.owner!=='string'||value.expires<Date.now()||
       value.gate!==await gate(bot,env)) throw Error();
    return {bot,owner:value.owner};
  } catch(error) {
    if(error instanceof HttpError) throw error;
    throw new HttpError(401,'Start a session first');
  }
}
export async function startSession(req:Request,bot:Bot,env:Env,provided:unknown) {
  const currentGate=await gate(bot,env);
  if(bot.access==='restricted') {
    if(typeof provided!=='string'||
       await hmac(env.SESSION_SECRET,'gate:'+bot.id+':'+provided)!==currentGate)
      throw new HttpError(401,'Invalid access key');
  }
  let owner=crypto.randomUUID();
  try {owner=(await session(req,bot,env)).owner} catch(error) {
    if(!(error instanceof HttpError)||error.status!==401) throw error;
  }
  const payload=encode(encoder.encode(JSON.stringify({
    bot:bot.id,owner,expires:Date.now()+86400000,gate:currentGate
  })));
  const token=payload+'.'+await hmac(env.SESSION_SECRET,payload);
  const secure=new URL(req.url).protocol==='https:'?'; Secure':'';
  return new Response('{"ok":true}',{headers:{
    'Content-Type':'application/json',
    'Set-Cookie':cookieName(bot)+'='+token+'; HttpOnly; SameSite=Strict; Max-Age=86400; Path=/api/bots/'+bot.id+secure,
  }});
}
