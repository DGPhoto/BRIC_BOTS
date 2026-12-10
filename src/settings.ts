import type {Env} from './types';

function bounded(value:unknown,fallback:number,min:number,max:number):number {
  const number=Number(value);
  return value!==undefined&&value!==''&&Number.isInteger(number)&&number>=min&&number<=max?number:fallback;
}
export function generationSettings(env:Env) {
  const effort=typeof env.REASONING_EFFORT==='string'&&['low','medium','high','xhigh','max'].includes(env.REASONING_EFFORT)
    ? env.REASONING_EFFORT:'high';
  const timeoutSeconds=bounded(env.RESPONSE_TIMEOUT_SECONDS,300,30,900);
  return {
    reasoningEffort:effort,
    inspectionReasoningEffort:typeof env.INSPECTION_REASONING_EFFORT==='string'&&['low','medium','high'].includes(env.INSPECTION_REASONING_EFFORT)?env.INSPECTION_REASONING_EFFORT:'low',
    inspectionMaxOutputTokens:bounded(env.INSPECTION_MAX_OUTPUT_TOKENS,4000,1000,64000),
    answerMaxOutputTokens:bounded(env.ANSWER_MAX_OUTPUT_TOKENS,25000,1000,64000),
    timeoutMs:timeoutSeconds*1000,
    leaseMs:(timeoutSeconds+60)*1000
  };
}
