import {test} from 'node:test';
import assert from 'node:assert/strict';
import {failureDetails,failureMessage} from '../src/diagnostics';
import {ModelError} from '../src/model';

test('failure diagnostics distinguish timeout and rate limits without leaking arbitrary error data',()=>{
  assert.deepEqual(failureDetails(new Error('secret prompt or provider body'),false),{
    code:'internal',stage:'request',status:undefined,provider_request_id:undefined
  });
  const error=new ModelError('upstream_http','inspection',429,'req_safe123');
  assert.equal(failureDetails(error,false).provider_request_id,'req_safe123');
  assert.equal(failureDetails(error,true).code,'timeout');
  assert.equal(failureDetails(new ModelError('network','answer',undefined,'bad\nprivate'),false).provider_request_id,undefined);
  assert.match(failureMessage('timeout',undefined,'test-ref'),/took too long/);
  assert.match(failureMessage('upstream_http',429,'test-ref'),/temporarily busy/);
  assert.match(failureMessage('internal',undefined,'test-ref'),/does not mean the information is unavailable/);
  assert.match(failureMessage('internal',undefined,'test-ref'),/test-ref/);
});
