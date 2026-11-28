// Actual production rules are read-only inputs; all test writes stay in a local demo emulator.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8189'||!process.env.GCLOUD_PROJECT?.startsWith('demo-')||!process.env.EE_ACTUAL_RULES)throw Error('Local demo emulator and actual rules snapshot required');
const resolve=name=>require.resolve(name,{paths:[path.resolve(process.env.EE_EMULATOR_DEPS||'.')]});
const {initializeTestEnvironment,assertSucceeds,assertFails}=require(resolve('@firebase/rules-unit-testing'));
const {doc,setDoc,getDoc,updateDoc,runTransaction}=require(resolve('firebase/firestore'));
const work=require('../widget-data.js');
(async()=>{
 const env=await initializeTestEnvironment({projectId:process.env.GCLOUD_PROJECT,firestore:{host:'127.0.0.1',port:8189,rules:fs.readFileSync(process.env.EE_ACTUAL_RULES,'utf8')}});
 try{
  await env.clearFirestore();
  const owner=env.authenticatedContext('work-owner').firestore(),other=env.authenticatedContext('other').firestore(),anon=env.unauthenticatedContext().firestore();
  const prefix='users/work-owner/',settingsPath=prefix+'weeklyWorkMeta/settings',shiftPath=prefix+'weeklyWorkShifts/history',payoutPath=prefix+'weeklyWorkPayouts/history';
  const settings=doc(owner,settingsPath),shift=doc(owner,shiftPath),payout=doc(owner,payoutPath);
  const originalShift={date:'2026-11-20',checkIn:'09:00',checkOut:'17:00',totalHours:7.5};
  const actualPayout={regularPay:100,netPay:95,note:'Actual paid amount, never recalculate'};
  await assertSucceeds(setDoc(settings,{hourlyRate:15,defaultBreakMode:'auto',breakPolicyVersion:0,periodAnchor:'2026-10-05',payoutDelay:7}));
  await assertSucceeds(setDoc(shift,originalShift));await assertSucceeds(setDoc(payout,actualPayout));
  await assertSucceeds(runTransaction(owner,async tx=>{const before=(await tx.get(settings)).data();tx.set(settings,{...before,hourlyRate:20,defaultBreakMode:'none',breakPolicyVersion:before.breakPolicyVersion+1});}));
  const policy=(await getDoc(settings)).data(),raw=(await getDoc(shift)).data();
  assert.equal(work.summarize(work.definitions[0],raw,policy).amount,160);
  assert.deepEqual(raw,originalShift);assert.deepEqual((await getDoc(payout)).data(),actualPayout);
  assert.equal(policy.periodAnchor,'2026-10-05');assert.equal(policy.payoutDelay,7);
  await assertSucceeds(updateDoc(shift,{breakMode:'30min',breakPolicyVersion:1}));
  assert.equal(work.summarize(work.definitions[0],(await getDoc(shift)).data(),policy).amount,150);
  for(const db of [other,anon])for(const name of [settingsPath,shiftPath,payoutPath]){await assertFails(getDoc(doc(db,name)));await assertFails(updateDoc(doc(db,name),{breakPolicyVersion:999}));}
  assert.deepEqual((await getDoc(payout)).data(),actualPayout);
  console.log('PASS: actual rules permit owner break-policy transaction and daily override, deny other users, preserve raw shifts/payday settings/actual payouts. Local demo only.');
 }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1});
