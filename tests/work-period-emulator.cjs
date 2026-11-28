// All writes are restricted to an explicit local demo emulator using a read-only rules snapshot.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8189'||!process.env.GCLOUD_PROJECT?.startsWith('demo-')||!process.env.EE_ACTUAL_RULES)throw Error('Local demo emulator and actual rules snapshot required');
const resolve=name=>require.resolve(name,{paths:[path.resolve(process.env.EE_EMULATOR_DEPS||'.')]});
const {initializeTestEnvironment,assertSucceeds,assertFails}=require(resolve('@firebase/rules-unit-testing'));
const {doc,setDoc,getDoc,updateDoc,runTransaction}=require(resolve('firebase/firestore'));
(async()=>{
const env=await initializeTestEnvironment({projectId:process.env.GCLOUD_PROJECT,firestore:{host:'127.0.0.1',port:8189,rules:fs.readFileSync(process.env.EE_ACTUAL_RULES,'utf8')}});
try{
 await env.clearFirestore();const db=env.authenticatedContext('period-owner').firestore();
 const base='users/period-owner/',settingsPath=base+'weeklyWorkMeta/settingsIronPeak',settings=doc(db,settingsPath),shift=doc(db,base+'weeklyWorkShiftsIronPeak/history'),payout=doc(db,base+'weeklyWorkPayoutsIronPeak/history');
 const original={hourlyRate:28,payFrequency:'biweekly',periodAnchor:'2026-10-05',payoutDelay:5,payrollScheduleVersion:1,metadata:'keep'},history={date:'2026-11-01',checkIn:'09:00',checkOut:'17:00'},paid={periodStart:'2026-11-01',periodEnd:'2026-11-14',netPay:900};
 await setDoc(settings,original);await setDoc(shift,history);await setDoc(payout,paid);
 await assertSucceeds(runTransaction(db,async tx=>{const current=(await tx.get(settings)).data();tx.set(settings,{...current,payFrequency:'monthly',monthlyPayDay:'15',monthlyPayMonth:1});}));
 assert.deepEqual((await getDoc(settings)).data(),{...original,payFrequency:'monthly',monthlyPayDay:'15',monthlyPayMonth:1});
 await assertSucceeds(runTransaction(db,async tx=>{const current=(await tx.get(settings)).data();tx.set(settings,{...current,payFrequency:'biweekly',periodAnchor:'2026-07-31',payoutDelay:4});}));
 assert.equal((await getDoc(settings)).data().periodAnchor,'2026-07-31');assert.equal((await getDoc(settings)).data().hourlyRate,28);
 for(const other of [env.authenticatedContext('other').firestore(),env.unauthenticatedContext().firestore()]){await assertFails(getDoc(doc(other,settingsPath)));await assertFails(updateDoc(doc(other,settingsPath),{payFrequency:'monthly'}));}
 assert.deepEqual((await getDoc(shift)).data(),history);assert.deepEqual((await getDoc(payout)).data(),paid);
 console.log('PASS: actual rules permit owner biweekly/monthly settings transactions, deny other users, preserve shift history/actual payouts/unrelated settings. Local demo only.');
}finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1});
