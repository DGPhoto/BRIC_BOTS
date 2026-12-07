import {test} from 'node:test';
import assert from 'node:assert/strict';
import {search} from '../src/model';
import type {Bot} from '../src/types';
const bot={chunks:[
  ...Array.from({length:6},(_,i)=>({source:'faq.html — document',text:'partition priority partitions '+i})),
  {source:'slurm.conf — document',text:'ControlMachine=test'},
  {source:'slurm.conf — document',text:'PartitionName=normal_prio'},
  {source:'slurm.conf — document',text:'PartitionName=interactive'}
]} as Bot;

test('explicit filename in user request survives classifier query rewriting',()=>{
  const found=search(bot,'partition priority partitions','usa `SLURM.CONF` come fonte');
  assert.equal(found.length,3);
  assert.ok(found.every(c=>c.source.startsWith('slurm.conf')));
  assert.ok(found.some(c=>c.text.includes('interactive')));
});
test('filenames are searchable even when absent from document text',()=>{
  const found=search(bot,'slurm.conf');
  assert.equal(found.length,3);
});
test('filename matching respects boundaries and does not use arbitrary classifier source choices',()=>{
  assert.ok(search(bot,'priority','use not-slurm.conf').every(c=>c.source.startsWith('faq')));
  assert.ok(search(bot,'slurm.conf partition','which partitions?').some(c=>c.source.startsWith('faq')));
});
test('missing source does not invent an indexed document',()=>{
  assert.deepEqual(search(bot,'missing.zzz','use missing.zzz'),[]);
});

const cluster={chunks:[
  ...Array.from({length:8},(_,i)=>({source:'nutshell.html — document',text:
    'Available cluster partitions Slurm queue example general guide '+i})),
  {source:'cluster.cfg — document',text:'PartitionName=normal_prio MaxTime=1-00:00:00\nPartitionName=gpu'},
  {source:'cluster.cfg — document',text:'PartitionName=interactive\nPartitionName=reserved\nPartitionName=archive Hidden=yes'},
  {source:'cluster.cfg — document',text:'NodeName=worker01 CPUs=64'},
  {source:'cluster.cfg — document',text:'PriorityWeightPartition=1000'}
]} as Bot;

test('first partition question retrieves named configuration records ahead of generic guides',()=>{
  const found=search(cluster,'available cluster Slurm partitions queues','quali partizioni sono disponibili?');
  assert.equal(found[0].source,'cluster.cfg — document');
  assert.equal(found[1].source,'cluster.cfg — document');
  assert.ok(found.some(c=>c.text.includes('PartitionName=archive')));
});
test('configuration node records outrank guides and unrelated configuration settings',()=>{
  const found=search(cluster,'cluster nodes');
  assert.equal(found[0].text,'NodeName=worker01 CPUs=64');
});
test('explicit tutorial selection still overrides configuration preference',()=>{
  const found=search(cluster,'Slurm partitions','use nutshell.html');
  assert.ok(found.every(c=>c.source.startsWith('nutshell.html')));
});
