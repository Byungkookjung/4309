const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const mock=`
window.store={personalTasks:{},personalRoutines:{},personalRoutineChecks:{},personalCategories:{}};window.failWrites=false;let sequence=0;const listeners={};
window.queryLog=[];
function emit(name){for(const listener of listeners[name]||[])listener.run()}
function collection(name,filters=[]){if(!Object.hasOwn(store,name))throw Error('Unexpected collection');return {
 where(field,op,value){return collection(name,[...filters,[field,op,value]])},
 onSnapshot(cb){
  const dated=['personalTasks','personalRoutineChecks'].includes(name);
  if(dated&&filters.length!==2)throw Error('Unexpected unbounded Todo query');
  queryLog.push({name,filters,active:true});const query=queryLog.at(-1);
  const listener={run(){cb({docs:Object.entries(store[name]).filter(([,data])=>filters.every(([field,op,value])=>typeof data[field]==='string'&&(op==='>='?data[field]>=value:op==='<'&&data[field]<value))).map(([id,data])=>({id,data:()=>data}))})}};
  (listeners[name]||=[]).push(listener);queueMicrotask(()=>{if(query.active)listener.run()});
  return()=>{query.active=false;listeners[name]=listeners[name].filter(x=>x!==listener)}
 },
 doc(id='id'+(++sequence)){return {id,async set(data){if(failWrites)throw Error('denied');store[name][id]=data;emit(name)},async update(data){if(failWrites)throw Error('denied');store[name][id]={...store[name][id],...data};emit(name)},async delete(){if(failWrites)throw Error('denied');delete store[name][id];emit(name)}}
 }}
}
window.__ledgerAuth={auth:{onAuthStateChanged(cb){window.authCallback=cb;cb({uid:'test-only'})},async signOut(){authCallback(null)}},signInWithGoogle:async()=>authCallback({uid:'test-only'}),db:{batch(){const ops=[];return{set(ref,data){ops.push(()=>ref.set(data))},delete(ref){ops.push(()=>ref.delete())},async commit(){if(failWrites)throw Error('denied');for(const op of ops)await op()}}},collection(name){if(name!=='users')throw Error('wrong root');return{doc(id){if(id!=='test-only')throw Error('wrong user');return{collection}}}}}};
`;

(async()=>{for(const [engine,type] of [['Chrome',chromium],['WebKit',webkit]]){
 const browser=await type.launch(engine==='Chrome'?{channel:'chrome',headless:true}:{headless:true});
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
 await page.clock.setFixedTime(new Date('2026-10-19T18:00:00Z'));
 await page.route('https://www.gstatic.com/**',r=>r.fulfill({body:'window.firebase={auth(){},firestore(){}};'}));
 await page.route('**/auth.js',r=>r.fulfill({body:mock}));
 await page.goto((process.env.MOBILE_TEST_URL||'http://localhost:8000')+'/mobile/planner.html');
 await page.waitForFunction(()=>!document.querySelector('#addTask').disabled);
 await page.evaluate(()=>{
  store.personalTasks={a:{title:'Done',date:'2026-10-20',completed:true},b:{title:'Pending',date:'2026-10-20',completed:false},c:{title:'All done',date:'2026-10-21',completed:true}};
  for(let i=0;i<12;i++)store.personalTasks['many'+i]={title:'Long task '+i,date:'2026-10-24',completed:false};
  store.personalRoutines={r:{title:'Routine',startDate:'2026-10-20',endDate:'2026-10-20',frequency:'daily'}};
  store.personalCategories={work:{name:'Work',color:'#a18ae5'},daily:{name:'일상',color:'#202127'},home:{name:'Home',color:'#53bca5'}};
  emit('personalTasks');emit('personalRoutines');emit('personalCategories');
 });
 assert.deepEqual(await page.locator('#categoryList strong').allTextContents(),['일상','Work','Home']);
 assert.deepEqual(await page.locator('#taskList .category-heading h3').allTextContents(),['일상','Work','Home']);
 await page.locator('#addTask').click();assert.equal(await page.locator('.category-group[data-category-id="daily"] .task-composer input').isVisible(),true);assert.equal(await page.locator('#taskEditor').evaluate(el=>el.open),false);
 const cell=date=>page.locator('[data-date="2026-10-'+date+'"]');
 assert.deepEqual(await cell('20').locator('.calendar-task-chip').allTextContents(),['Pending','Routine']);
 assert.equal(await cell('21').locator('.is-complete').textContent(),'✓');
 assert.equal(await cell('21').locator('.calendar-task-chip').count(),0);
 assert.equal(await cell('23').locator('.calendar-task-status,.calendar-task-chip').count(),0);
 assert.deepEqual(await cell('24').locator('.calendar-task-chip').allTextContents(),['Long task 0','Long task 1','Long task 2','Long task 3']);
 assert.match(await cell('24').getAttribute('aria-label'),/12 tasks remaining, Long task 0/);
 assert.match(await cell('20').getAttribute('aria-label'),/2 tasks remaining/);
 await cell('20').click();
 assert.equal(await page.evaluate(()=>queryLog.length),5,'selecting a day in the same month does not start queries');
 assert.equal(await cell('19').getAttribute('aria-current'),'date');assert.equal(await cell('19').getAttribute('aria-pressed'),'false');
 assert.equal(await cell('20').getAttribute('aria-pressed'),'true');assert.equal(await cell('20').getAttribute('aria-current'),null);
 assert.equal(await cell('19').locator('.calendar-date-number').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(88, 123, 56)');
 assert.notEqual(await cell('19').evaluate(n=>getComputedStyle(n).boxShadow),'none');
 await page.getByRole('button',{name:'Complete: Pending',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('[data-date="2026-10-20"] .calendar-task-chip')?.textContent==='Routine');
 assert.deepEqual(await cell('20').locator('.calendar-task-chip').allTextContents(),['Routine']);
 await page.getByRole('button',{name:'Complete: Routine',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('[data-date="2026-10-20"] .is-complete'));
 await page.getByRole('button',{name:'Mark incomplete: Pending',exact:true}).click();
 assert.deepEqual(await cell('20').locator('.calendar-task-chip').allTextContents(),['Pending']);
 for(const width of [320,390,768,960,1440]){
  await page.setViewportSize({width,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const [calendar,day,categories,routines]=await page.locator('.planner-calendar,.day-plan,.categories,.routines').evaluateAll(nodes=>nodes.map(node=>{
   const {x,y,width}=node.getBoundingClientRect();return {x,y,width};
  }));
  if(width>=960){
   assert.ok(calendar.width>500&&day.width>=300,'desktop uses the available width');
   assert.ok(day.x>calendar.x&&Math.abs(day.y-calendar.y)<1,'day list is beside the calendar');
   assert.ok(categories.y>calendar.y&&routines.x>categories.x,'settings stay below the primary workspace');
  }else{
   assert.ok(Math.abs(day.x-calendar.x)<1&&day.y>calendar.y,'mobile and tablet retain their original order');
  }
  assert.equal(await page.locator('.calendar-task-status').evaluateAll(nodes=>nodes.some(n=>n.scrollWidth>n.clientWidth+1)),false);
  assert.equal(await cell('24').locator('.calendar-task-chip:visible').count(),width<380?3:4);
  assert.equal(await cell('24').locator('.calendar-task-chip').first().evaluate(node=>getComputedStyle(node).textOverflow),'ellipsis');
 }
 await page.locator('.planner-page').screenshot({path:'/tmp/planner-desktop-'+engine+'.png'});
 await page.setViewportSize({width:390,height:844});await page.locator('.planner-calendar').screenshot({path:'/tmp/planner-counts-'+engine+'.png'});
 await page.evaluate(()=>{
  store.personalTasks.november={title:'November task',date:'2026-11-01',completed:false};
  store.personalRoutines.moved={title:'Moved in',startDate:'2026-09-30',frequency:'yearly'};
  store.personalRoutines.inside={title:'Moved within',startDate:'2026-10-01',frequency:'yearly'};
  store.personalRoutines.out={title:'Moved out',startDate:'2026-10-01',frequency:'yearly'};
  store.personalRoutineChecks={
   in:{routineId:'moved',date:'2026-09-30',movedDate:'2026-10-01',completed:true},
   inside:{routineId:'inside',date:'2026-10-01',movedDate:'2026-10-02',completed:true},
   out:{routineId:'out',date:'2026-10-01',movedDate:'2026-11-01',completed:false}
  };
  for(const name of ['personalTasks','personalRoutines','personalRoutineChecks'])emit(name);
 });
 await cell('01').click();
 assert.deepEqual(await page.locator('#taskList .task-title-label').allTextContents(),['Moved inRepeating routine']);
 assert.equal(await page.locator('#taskList .task-item.done').count(),1);
 await cell('02').click();
 assert.equal(await page.locator('#taskList .task-item.done').count(),1,'a check matching both queries is not duplicated');
 await page.locator('#nextMonth').click();
 await page.waitForFunction(()=>!document.querySelector('#addTask').disabled);
 assert.equal(await page.locator('#taskList .task-item').count(),2);
 assert.equal(await page.getByRole('button',{name:'Task options: Moved out',exact:true}).count(),1);
 const active=await page.evaluate(()=>queryLog.filter(query=>query.active&&query.filters.length));
 assert.deepEqual(active.map(({name,filters})=>[name,...filters.flat()]),[
  ['personalTasks','date','>=','2026-11-01','date','<','2026-12-01'],
  ['personalRoutineChecks','date','>=','2026-11-01','date','<','2026-12-01'],
  ['personalRoutineChecks','movedDate','>=','2026-11-01','movedDate','<','2026-12-01']
 ]);
 console.log(engine,'unfinished titles, completed badge, month ranges and responsive layout PASS');await browser.close();
}})().catch(e=>{console.error(e);process.exit(1)});
