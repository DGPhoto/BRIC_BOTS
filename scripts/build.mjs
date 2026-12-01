import {readFile, readdir, mkdir, writeFile} from 'node:fs/promises';
const shared = await readFile(new URL('../instructions.md', import.meta.url), 'utf8');
const root = new URL('../bots/', import.meta.url);
const bots = {};
for (const name of (await readdir(root)).sort()) {
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(name)) throw Error('Invalid bot ID: '+name);
  const dir = new URL(name+'/', root);
  const config = JSON.parse(await readFile(new URL('bot.json', dir),'utf8'));
  if (!['public','restricted'].includes(config.access)) throw Error('Invalid bot access');
  if (!config.name || !config.scope || !Number.isInteger(config.daily_requests) || config.daily_requests < 1)
    throw Error('Incomplete bot config: '+name);
  const chunks = JSON.parse(await readFile(new URL('index.json',dir),'utf8'));
  if (!Array.isArray(chunks) || chunks.some(c=>typeof c.source!=='string'||typeof c.text!=='string'))
    throw Error('Invalid index: '+name);
  bots[name] = {...config, id:name, instructions:shared+'\n\n'+
    await readFile(new URL('instructions.md',dir),'utf8'), chunks};
}
await mkdir(new URL('../generated/',import.meta.url),{recursive:true});
await writeFile(new URL('../generated/bots.json',import.meta.url), JSON.stringify(bots));
console.log('Bundled bots:',Object.keys(bots).join(', '));
