export interface Chunk {source:string; text:string; url?:string; retrieved?:string; role?:'operating_guidance'}
export interface Bot {
  id:string; name:string; description:string; scope:string; access:'public'|'restricted';
  instructions:string; prompts:string[]; daily_requests:number; model?:string; chunks:Chunk[];
}
export interface Env {
  DB:D1Database; ASSETS:Fetcher;
  SESSION_SECRET:string; APP_ORIGIN:string; OPENAI_API_KEY?:string; OPENAI_MODEL:string;
  OPENAI_BASE_URL?:string; CHATKIT_DOMAIN_KEY?:string; DEMO_MODE?:string;
  INSPECTION_REASONING_EFFORT?:string; REASONING_EFFORT?:string; INSPECTION_MAX_OUTPUT_TOKENS?:string; ANSWER_MAX_OUTPUT_TOKENS?:string;
  RESPONSE_TIMEOUT_SECONDS?:string; BOT_DAILY_LIMIT?:string; [key:string]:unknown;
}
export interface Context {bot:Bot; owner:string}
export interface ThreadRow {
  id:string;bot:string;owner:string;created_at:string;title:string|null;
  lock_token:string|null;lock_until:number;
}
export interface Item {
  id:string;thread_id:string;created_at:string;type:'user_message'|'assistant_message';
  content:{type:'input_text'|'output_text';text:string;annotations?:unknown[]}[];
  attachments?:unknown[]; inference_options?:Record<string,never>;
}
export class HttpError extends Error {
  constructor(public status:number,message:string) {super(message)}
}
