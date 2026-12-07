import type {Bot,Chunk} from './types';
import {search,sourceName} from './retrieval';

// Read-only tools: no filesystem, network, shell, or access to other bots.
function definition(name:string,description:string,properties:Record<string,unknown>) {
  return {type:'function',name,description,strict:true,parameters:{
    type:'object',properties,required:Object.keys(properties),additionalProperties:false
  }};
}
export const knowledgeTools=[
  definition('list_documents','List this bot\'s indexed documents. Paginated; start at offset 0.',{
    offset:{type:'integer',minimum:0}
  }),
  definition('search_knowledge','Search this bot\'s knowledge base. Use English keywords; retry with synonyms or exact configuration keys if results are weak. Returns source names and excerpts.',{
    query:{type:'string',minLength:1,maxLength:500}
  }),
  definition('read_document','Read successive indexed excerpts from a named document in this bot. Use its exact filename from the catalog/search. Start at offset 0; follow next_offset if more content is needed. Offsets count excerpts, not pages. Text extraction can contain overlaps.',{
    filename:{type:'string',minLength:1,maxLength:300},offset:{type:'integer',minimum:0}
  })
];
function integer(value:unknown):value is number {
  return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
}
export function runKnowledgeTool(bot:Bot,name:string,args:unknown):Record<string,unknown> {
  if(!args||typeof args!=='object'||Array.isArray(args))return {error:'Invalid arguments'};
  const data=args as Record<string,unknown>;
  const keys=Object.keys(data).sort().join(',');
  if(name==='list_documents') {
    if(keys!=='offset'||!integer(data.offset))return {error:'Expected a nonnegative integer offset'};
    const names=[...new Set(bot.chunks.map(sourceName))];
    const documents=names.slice(data.offset,data.offset+40).map(filename=>({
      filename,excerpts:bot.chunks.filter(c=>sourceName(c)===filename).length
    }));
    return {documents,total:names.length,next_offset:data.offset+40<names.length?data.offset+40:null};
  }
  if(name==='search_knowledge') {
    if(keys!=='query'||typeof data.query!=='string'||!data.query.trim()||data.query.length>500)
      return {error:'Expected a search query of 1–500 characters'};
    return {excerpts:search(bot,data.query).map(c=>({...c,text:c.text.slice(0,2000)})),
      hint:'These are search results, not the complete knowledge base. Read a document or search again if insufficient.'};
  }
  if(name==='read_document') {
    if(keys!=='filename,offset'||typeof data.filename!=='string'||data.filename.length>300||!integer(data.offset))
      return {error:'Expected an exact filename and nonnegative excerpt offset'};
    const chunks=bot.chunks.filter(c=>sourceName(c)===data.filename);
    if(!chunks.length)return {error:'Document is not indexed in this bot. Use list_documents to inspect available names.'};
    const excerpts:Chunk[]=chunks.slice(data.offset,data.offset+5).map(c=>({...c,text:c.text.slice(0,2000)}));
    return {filename:data.filename,excerpts,total_excerpts:chunks.length,
      next_offset:data.offset+5<chunks.length?data.offset+5:null};
  }
  return {error:'Unknown tool. Only list_documents, search_knowledge and read_document are available.'};
}
