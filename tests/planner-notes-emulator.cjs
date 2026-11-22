// Uses a read-only snapshot of production rules in a local demo emulator only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8189'||!process.env.GCLOUD_PROJECT?.startsWith('demo-')||!process.env.EE_ACTUAL_RULES)throw Error('Local demo emulator and actual rules snapshot are mandatory');
const resolve=name=>require.resolve(name,{paths:[path.resolve(process.env.EE_EMULATOR_DEPS||'.')]});
const {initializeTestEnvironment,assertSucceeds,assertFails}=require(resolve('@firebase/rules-unit-testing'));
const {doc,setDoc,updateDoc,getDoc}=require(resolve('firebase/firestore'));
(async()=>{
 const env=await initializeTestEnvironment({projectId:process.env.GCLOUD_PROJECT,firestore:{host:'127.0.0.1',port:8189,rules:fs.readFileSync(process.env.EE_ACTUAL_RULES,'utf8')}});
 try{
  await env.clearFirestore();
  const owner=env.authenticatedContext('notes-owner').firestore();
  const other=env.authenticatedContext('notes-other').firestore(),anonymous=env.unauthenticatedContext().firestore();
  for(const collection of ['personalTasks','personalRoutines']){
   const name='users/notes-owner/'+collection+'/fixture',ref=doc(owner,name);
   const data=collection==='personalTasks'?{title:'할 일',date:'2026-11-22',completed:false}:{title:'반복',startDate:'2026-11-22',frequency:'daily'};
   await assertSucceeds(setDoc(ref,data));
   const notes='한국어 메모\n두 번째 줄 <script>not executable</script>';
   await assertSucceeds(updateDoc(ref,{notes}));await assertSucceeds(updateDoc(ref,{title:'수정'}));
   assert.equal((await getDoc(ref)).data().notes,notes);
   for(const db of [other,anonymous]){await assertFails(getDoc(doc(db,name)));await assertFails(updateDoc(doc(db,name),{notes:'denied'}));}
   await assertSucceeds(updateDoc(ref,{notes:''}));assert.equal((await getDoc(ref)).data().notes,'');
  }
  console.log('PASS: actual rules allow owner task/routine note save, edit preservation and clearing; deny other users and anonymous reads/writes. Local demo only.');
 }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1});
