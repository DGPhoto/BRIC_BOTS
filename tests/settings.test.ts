import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generationSettings} from '../src/settings';
import {Store} from '../src/store';
import type {Env,Context} from '../src/types';

test('inspection, final response and lock use consistent expanded budgets',async()=>{
  const settings=generationSettings({} as Env);
  assert.equal(settings.reasoningEffort,'high');
  assert.equal(settings.inspectionMaxOutputTokens,4000);
  assert.equal(settings.inspectionReasoningEffort,'low');
  assert.equal(settings.answerMaxOutputTokens,25000);
  assert.equal(settings.timeoutMs,300000);
  assert.equal(settings.leaseMs,360000);
  let args:any[]=[];
  const db={prepare:()=>({bind:(...values:any[])=>{args=values;return {first:async()=>({id:'thread'})}}})};
  const before=Date.now();
  await new Store({DB:db,RESPONSE_TIMEOUT_SECONDS:'600'} as unknown as Env,
    {bot:{id:'bot'},owner:'owner'} as Context).acquire('thread');
  assert.ok(args[1]>=before+660000);
  assert.ok(args[1]<=Date.now()+660000);
});
test('invalid settings use safe defaults and valid overrides remain consistent',()=>{
  const invalid=generationSettings({REASONING_EFFORT:'none',INSPECTION_MAX_OUTPUT_TOKENS:'Infinity',
    ANSWER_MAX_OUTPUT_TOKENS:'999999999',RESPONSE_TIMEOUT_SECONDS:'-1'} as Env);
  assert.deepEqual(invalid,generationSettings({} as Env));
  const custom=generationSettings({REASONING_EFFORT:'xhigh',INSPECTION_MAX_OUTPUT_TOKENS:'16000',
    ANSWER_MAX_OUTPUT_TOKENS:'32000',RESPONSE_TIMEOUT_SECONDS:'600'} as Env);
  assert.equal(custom.reasoningEffort,'xhigh');
  assert.equal(custom.inspectionMaxOutputTokens,16000);
  assert.equal(custom.answerMaxOutputTokens,32000);
  assert.equal(custom.leaseMs,custom.timeoutMs+60000);
});
