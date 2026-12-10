import {ModelError} from './model';

// Deliberately allowlist fields: never serialize arbitrary errors/provider bodies.
export function failureDetails(error:unknown,timedOut:boolean) {
  const model=error instanceof ModelError?error:undefined;
  return {
    code:timedOut?'timeout':model?.code||'internal',
    stage:model?.stage||'request',
    status:model?.status,
    provider_request_id:model?.requestId?.match(/^[a-zA-Z0-9_-]{1,160}$/)?.[0]
  };
}
export function failureMessage(code:string,status:number|undefined,reference:string) {
  const message=code==='timeout'?'This request took too long. Please try again with a more specific question.':
    status===429?'The service is temporarily busy. Please wait a moment and try again.':
    'A technical problem interrupted the response. Please try again. This does not mean the information is unavailable.';
  return message+' If it persists, contact the facility with reference '+reference+'.';
}
