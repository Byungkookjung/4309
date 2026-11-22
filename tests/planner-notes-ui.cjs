const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const mock=fs.readFileSync(require.resolve('./planner-calendar-ui.cjs'),'utf8').match(/const mock=`([\s\S]*?)`;/)[1];
(async()=>{for(const [name,engine] of [['Chrome',chromium],['WebKit',webkit]]){
 const browser=await engine.launch(name==='Chrome'?{channel:'chrome',headless:true}:{headless:true});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.clock.setFixedTime(new Date('2026-11-22T18:00:00Z'));
 await page.route('https://www.gstatic.com/**',r=>r.fulfill({body:'window.firebase={auth(){},firestore(){}};'}));
 await page.route('**/auth.js',r=>r.fulfill({body:mock}));
 await page.goto((process.env.MOBILE_TEST_URL||'http://localhost:8000')+'/mobile/planner.html');
 await page.waitForFunction(()=>!document.querySelector('#addTask').disabled);
 await page.evaluate(()=>{
  store.personalTasks.task={title:'Memo task',date:'2026-11-22',completed:false};
  store.personalRoutines.routine={title:'Memo routine',startDate:'2026-11-22',frequency:'daily',weekdays:[]};emit('personalTasks');emit('personalRoutines');
 });
 const open=title=>page.getByRole('button',{name:'Task options: '+title,exact:true}).click();
 await open('Memo task');assert.equal(await page.locator('#taskNotes').inputValue(),'');
 const note='한국어 메모\n두 번째 줄 <script>window.bad=true</script>';
 await page.locator('#taskNotes').fill(note);await page.locator('#saveNotes').click();
 await page.waitForFunction(()=>document.querySelector('#notesStatus').textContent==='메모를 저장했어요.');
 assert.equal(await page.evaluate(()=>store.personalTasks.task.notes),note);
 assert.equal(await page.locator('.task-note-mark').count(),1);
 assert.equal(await page.locator('.task-note-mark').textContent(),note);
 assert.equal(await page.getByText('메모 있음',{exact:true}).count(),0);
 for(const width of [320,390,768]){
  await page.setViewportSize({width,height:844});
  const aligned=await page.locator('.task-open.has-note').evaluate(el=>{
   const title=el.querySelector('.task-title-label').getBoundingClientRect(),note=el.querySelector('.task-note-mark').getBoundingClientRect();
   return note.left>=title.right&&Math.abs(title.y+title.height/2-note.y-note.height/2)<1;
  });
  assert.equal(aligned,true,'note stays to the right at '+width);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 }
 await page.locator('#closeTaskMenu').click();await open('Memo task');
 assert.equal(await page.locator('#taskNotes').inputValue(),note);
 await page.locator('#menuEdit').click();await page.locator('#taskTitle').fill('Renamed');await page.locator('#saveTask').click();
 await page.waitForFunction(()=>!document.querySelector('#taskEditor').open);
 assert.equal(await page.evaluate(()=>store.personalTasks.task.notes),note);
 await open('Renamed');await page.locator('#taskNotes').fill('retry draft');await page.evaluate(()=>failWrites=true);
 await page.locator('#saveNotes').click();await page.waitForFunction(()=>document.querySelector('#notesStatus').textContent.includes('저장하지 못했어요'));
 assert.equal(await page.locator('#taskNotes').inputValue(),'retry draft');
 assert.equal(await page.locator('#taskNotes').isEnabled(),true);
 await page.evaluate(()=>failWrites=false);await page.locator('#taskNotes').fill('');await page.locator('#saveNotes').click();
 await page.waitForFunction(()=>store.personalTasks.task.notes==='');assert.equal(await page.locator('.task-note-mark').count(),0);
 await page.locator('#closeTaskMenu').click();await open('Memo routine');
 assert.match(await page.locator('#notesLabel').textContent(),/반복 일정 전체/);
 await page.locator('#taskNotes').fill('Routine note');await page.locator('#saveNotes').click();
 await page.waitForFunction(()=>store.personalRoutines.routine.notes==='Routine note');
 for(const width of [320,390,768]){await page.setViewportSize({width,height:844});assert.equal(await page.locator('#taskMenu').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);}
 await page.locator('#closeTaskMenu').click();await page.locator('[data-date="2026-11-23"]').click();await open('Memo routine');
 assert.equal(await page.locator('#taskNotes').inputValue(),'Routine note');
 await page.evaluate(()=>authCallback(null));assert.equal(await page.locator('#taskMenu').evaluate(el=>el.open),false);
 assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>window.bad),undefined);
 console.log(name,'notes save/reopen/edit preservation/clear/failure/routine/account isolation/responsive PASS');
 }finally{await browser.close();}
}})().catch(error=>{console.error(error);process.exit(1)});
