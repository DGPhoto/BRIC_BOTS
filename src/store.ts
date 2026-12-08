import {generationSettings} from './settings';
import {Context,Env,HttpError,Item,ThreadRow} from './types';

export class Store {
  constructor(readonly env:Env,readonly ctx:Context) {}
  async thread(id:string):Promise<ThreadRow> {
    const row=await this.env.DB.prepare('SELECT * FROM threads WHERE id=? AND bot=? AND owner=?')
      .bind(id,this.ctx.bot.id,this.ctx.owner).first<ThreadRow>();
    if(!row) throw new HttpError(404,'Conversation not found');
    return row;
  }
  async create(title:string) {
    const id='thr_'+crypto.randomUUID();
    await this.env.DB.prepare('INSERT INTO threads(id,bot,owner,created_at,title) VALUES(?,?,?,?,?)')
      .bind(id,this.ctx.bot.id,this.ctx.owner,new Date().toISOString(),title).run();
    return this.thread(id);
  }
  async acquire(id:string) {
    const token=crypto.randomUUID();
    const row=await this.env.DB.prepare(
      'UPDATE threads SET lock_token=?,lock_until=? WHERE id=? AND bot=? AND owner=? AND lock_until<? RETURNING id')
      .bind(token,Date.now()+generationSettings(this.env).leaseMs,id,this.ctx.bot.id,this.ctx.owner,Date.now()).first();
    if(!row) {await this.thread(id);throw new HttpError(409,'This conversation is busy. Please wait.')}
    return token;
  }
  async release(id:string,token:string) {
    await this.env.DB.prepare('UPDATE threads SET lock_token=NULL,lock_until=0 WHERE id=? AND lock_token=?')
      .bind(id,token).run();
  }
  async save(item:Item,token:string) {
    const result=await this.env.DB.prepare(
      'INSERT INTO items(id,thread_id,data) SELECT ?,?,? FROM threads WHERE id=? AND bot=? AND owner=? AND lock_token=? AND lock_until>?')
      .bind(item.id,item.thread_id,JSON.stringify(item),item.thread_id,this.ctx.bot.id,this.ctx.owner,token,Date.now()).run();
    if(result.meta.changes!==1) throw new HttpError(409,'Conversation lease expired');
  }
  async history(id:string) {
    await this.thread(id);
    const rows=await this.env.DB.prepare('SELECT data FROM (SELECT seq,data FROM items WHERE thread_id=? ORDER BY seq DESC LIMIT 20) ORDER BY seq ASC')
      .bind(id).all<{data:string}>();
    return rows.results.map(r=>JSON.parse(r.data) as Item);
  }
  async page(kind:'threads'|'items',id:string|null,params:Record<string,unknown>) {
    const order=params.order==='asc'?'ASC':'DESC';
    const limit=params.limit===undefined||params.limit===null?20:params.limit;
    if(typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>100)
      throw new HttpError(400,'Invalid page size');
    if(params.order!==undefined&&!['asc','desc'].includes(String(params.order)))
      throw new HttpError(400,'Invalid order');
    if(kind==='items') await this.thread(id!);
    // All fragments below are constant SQL or validated ASC/DESC.
    const from=kind==='threads'?'threads':'items';
    const where=kind==='threads'?'bot=? AND owner=?':'thread_id=?';
    const args:(string|number)[]=kind==='threads'?[this.ctx.bot.id,this.ctx.owner]:[id!];
    const sort=kind==='threads'?'created_at':'seq';
    let cursor='';
    if(params.after) {
      if(typeof params.after!=='string') throw new HttpError(400,'Invalid cursor');
      const row=await this.env.DB.prepare('SELECT '+sort+' AS position,id FROM '+from+' WHERE '+where+' AND id=?')
        .bind(...args,params.after).first<{position:string|number;id:string}>();
      if(!row) throw new HttpError(404,'Cursor not found');
      const compare=order==='ASC'?'>':'<';
      cursor=' AND ('+sort+compare+'? OR ('+sort+'=? AND id'+compare+'?))';
      args.push(row.position,row.position,row.id);
    }
    const rows=await this.env.DB.prepare('SELECT * FROM '+from+' WHERE '+where+cursor+
      ' ORDER BY '+sort+' '+order+',id '+order+' LIMIT ?')
      .bind(...args,limit+1).all<Record<string,unknown>>();
    const data=rows.results.slice(0,limit).map(row=>kind==='threads'?threadView(row as unknown as ThreadRow):JSON.parse(row.data as string));
    return {data,has_more:rows.results.length>limit,after:rows.results.length>limit?data.at(-1)?.id??null:null};
  }
  async rename(id:string,title:string|null) {
    await this.thread(id);
    const changed=await this.env.DB.prepare('UPDATE threads SET title=? WHERE id=? AND bot=? AND owner=? AND lock_until<?')
      .bind(title,id,this.ctx.bot.id,this.ctx.owner,Date.now()).run();
    if(!changed.meta.changes) throw new HttpError(409,'Conversation is busy');
    return threadView(await this.thread(id));
  }
  async remove(id:string) {
    await this.thread(id);
    const result=await this.env.DB.prepare('DELETE FROM threads WHERE id=? AND bot=? AND owner=? AND lock_until<?')
      .bind(id,this.ctx.bot.id,this.ctx.owner,Date.now()).run();
    if(!result.meta.changes) throw new HttpError(409,'Conversation is busy');
  }
}
export function threadView(t:ThreadRow,items:unknown={data:[],has_more:false,after:null}) {
  return {id:t.id,title:t.title,created_at:t.created_at,status:{type:'active'},items};
}
export async function quota(env:Env,key:string,limit:number,expires:number) {
  if(!Number.isInteger(limit)||limit<1) throw new HttpError(503,'Invalid quota configuration');
  const row=await env.DB.prepare(
    'INSERT INTO quotas(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count<? RETURNING count')
    .bind(key,expires,limit).first();
  if(!row) throw new HttpError(429,'Usage limit reached. Please try again later.');
}
