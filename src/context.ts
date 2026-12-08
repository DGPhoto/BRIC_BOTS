import type {Bot,Chunk} from './types';
import {sourceName} from './retrieval';

// Keep complete small collections, and expand matching windows in larger ones.
// Neighbouring sections often describe alternatives without repeating query terms.
export function evidenceContext(bot:Bot,seeds:Chunk[],budget=100000) {
  const selected:Chunk[]=[];
  const seen=new Set<Chunk>();
  let length=2;
  function add(chunk:Chunk) {
    if(seen.has(chunk))return true;
    const cost=JSON.stringify(chunk).length+(selected.length?1:0);
    if(length+cost>budget)return false;
    seen.add(chunk);selected.push(chunk);length+=cost;
    return true;
  }
  if(JSON.stringify(bot.chunks).length<=budget) {
    bot.chunks.forEach(add);
  } else {
    // Local operating notes apply even if they do not repeat query keywords.
    bot.chunks.filter(c=>c.role==='operating_guidance').forEach(add);
    // Exact hits next, then a short complete source or adjacent sections.
    seeds.forEach(add);
    const groups=new Map<string,Chunk[]>();
    for(const chunk of bot.chunks) {
      const name=sourceName(chunk);
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name)!.push(chunk);
    }
    for(const seed of seeds) {
      const source=groups.get(sourceName(seed))||[];
      if(JSON.stringify(source).length<=50000) {
        source.forEach(add);
      } else {
        const position=source.indexOf(seed);
        if(position>=0)source.slice(Math.max(0,position-5),position+6).forEach(add);
      }
    }
  }
  return {complete_collection:selected.length===bot.chunks.length,
    total_indexed_excerpts:bot.chunks.length,included_excerpts:selected.length,excerpts:selected};
}
