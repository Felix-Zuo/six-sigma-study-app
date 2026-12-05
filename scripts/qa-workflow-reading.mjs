import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {permitsReadingWorkflow,createWorkflowReadingHandler} from '../server/workflow-reading.mjs';
const now=new Date('2026-12-02T00:00:00+08:00'),sec=now.getTime()/1000;
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const key=publicKey.export({format:'jwk'});
const path='https://fly-view-personal.vercel.app/api/workflow-reading';
const repo='Felix-Zuo/six-sigma-study-app',ref='refs/heads/main';
const base={iss:'https://token.actions.githubusercontent.com',aud:path,iat:sec-3,exp:sec+300,ref,repository:repo,repository_id:'1276212027',repository_visibility:'public',event_name:'schedule',workflow_ref:repo+'/.github/workflows/fly-reading.yml@'+ref};
function token(changes={}){
 const b=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
 const body=b({kid:'test',alg:'RS256'})+'.'+b({...base,...changes});
 return body+'.'+sign('RSA-SHA256',Buffer.from(body),privateKey).toString('base64url');
}
const req=t=>new Request(path+'?date=2026-12-02',{headers:{authorization:'Bearer '+t}});
const allowed=t=>permitsReadingWorkflow(req(t),now,()=>key);
assert.equal(await allowed(token()),true);
for(const delta of [{aud:'other'},{ref:'refs/pull/2/merge'},{event_name:'pull_request_target'},{repository_id:'42'},{repository_visibility:'private'},{workflow_ref:repo+'/.github/workflows/ci.yml@'+ref},{exp:sec-1}]){
 assert.equal(await allowed(token(delta)),false);
}
const forged=token().split('.');forged[2]=Buffer.alloc(256).toString('base64url');assert.equal(await allowed(forged.join('.')),false);
assert.equal((await createWorkflowReadingHandler({clock:()=>now})(new Request(path))).status,401);
assert.equal((await createWorkflowReadingHandler({clock:()=>now,authorize:()=>true})(new Request(path+'?date=2030-01-01'))).status,400);
console.log('PASS: only the signed first-party workflow and an allowed learning date can request a draft.');
