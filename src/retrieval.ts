import type {Bot,Chunk} from './types';

export function sourceName(chunk:Chunk):string {
  return chunk.source.split(' — ')[0];
}
function searchTerms(text:string):string[] {
  // PartitionName, partition_name and partitions must share the term partition.
  return (text.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)||[])
    .map(word=>word.length>3&&word.endsWith('s')&&!word.endsWith('ss')?word.slice(0,-1):word);
}
export function search(bot:Bot,query:string,userRequest=query):Chunk[] {
  const words=[...new Set(searchTerms(query))].slice(0,80);
  // Match known filenames against the actual user text, not model-generated keywords.
  const mentioned=new Set([...new Set(bot.chunks.map(sourceName))].filter(name=>{
    const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    return new RegExp('(^|[^\\p{L}\\p{N}_.-])'+escaped+'($|[^\\p{L}\\p{N}_.-])','iu').test(userRequest);
  }));
  return bot.chunks.map(chunk=>{
    const name=sourceName(chunk);
    const terms=new Set(searchTerms(name+' '+chunk.text));
    const lexical=words.reduce((sum,w)=>sum+(terms.has(w)?1:0),0);
    // Named records in actual configuration files outrank tutorial examples.
    // This covers PartitionName / NodeName without assuming a specific filename.
    const recordKeys=/\.(conf|cfg|ini)$/i.test(name)
      ? [...chunk.text.matchAll(/^\s*([A-Za-z][A-Za-z0-9_]*Name)\s*=/gm)]
          .flatMap(match=>searchTerms(match[1]).filter(term=>term!=='name'))
      : [];
    const configuredRecord=recordKeys.some(term=>words.includes(term));
    const score=lexical+(configuredRecord?100:0);
    return {chunk,score,selected:mentioned.has(name)};
  }).filter(c=>mentioned.size?c.selected:c.score>0)
    .sort((a,b)=>b.score-a.score).slice(0,5).map(c=>c.chunk);
}
