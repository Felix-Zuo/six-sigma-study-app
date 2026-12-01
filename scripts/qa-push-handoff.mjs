import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const source=readFileSync(new URL('../apps/reader/src/lib/pushHandoff.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const subscriptionId='a'.repeat(64),ticket='b'.repeat(43);
const connection={endpoint:'https://fly-view-personal.vercel.app',token:'synthetic-push-pairing-token'};
let events=[],reading=0,changed=false,confirmation={browserRegistered:true,subscriptionId},registrationError=false;
const module={exports:{}};
vm.runInNewContext(compiled,{module,exports:module.exports,Error,AbortSignal,fetch:async(url,options)=>{events.push('complete');assert.equal(url,connection.endpoint+'/api/push');assert.equal(options.headers.Authorization,'Bearer '+connection.token);assert.equal(JSON.parse(options.body).nativeDaily.notificationsAllowed,true);return{ok:true,json:async()=>confirmation};},require:name=>({
 './appUpdates':{getSavedConnection:async()=>{reading++;return changed&&reading>1?{...connection,token:'changed-synthetic-token'}:connection;}},
 './dailyReminders':{getDailyReminderStatus:async()=>({supported:true,backgroundDelivery:true,article:true,report:false,updates:true,notificationsAllowed:true}),setDailyReminders:async value=>{events.push('configure');assert.equal(value.materials,false);assert.equal(value.article,true);}},
 './personalSync':{SERVICE_URL:connection.endpoint},
 './nativeBackgroundSync':{registerNativePushSubscription:async id=>{events.push('register');assert.equal(id,subscriptionId);if(registrationError)throw Error('Synthetic registration failure');}}
}[name])});
const run=async()=>{events=[];reading=0;return module.exports.completePushHandoff(ticket);};
await run();assert.deepEqual(events,['complete','register','configure']);
confirmation={browserRegistered:true,subscriptionId:'invalid'};await assert.rejects(run);assert.deepEqual(events,['complete']);
confirmation={browserRegistered:true,subscriptionId};changed=true;await assert.rejects(run);assert.deepEqual(events,['complete']);changed=false;
registrationError=true;await assert.rejects(run);assert.deepEqual(events,['complete','register']);
assert.ok(!events.includes('configure'));
console.log('PASS: confirmed subscription registered before notification handoff; malformed ID, changed connection, and native save failure preserve old reminders. Mock transport only.');
