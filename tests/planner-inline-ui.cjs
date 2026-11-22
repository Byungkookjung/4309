const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const fixture=fs.readFileSync(require.resolve('./planner-calendar-ui.cjs'),'utf8').match(/const mock=`([\s\S]*?)`;/)[1];
const mock=fixture.replace("async set(data){if(failWrites)","async set(data){await new Promise(resolve=>setTimeout(resolve,150));if(failWrites)");
(async()=>{for(const [name,engine] of [['Chrome',chromium],['WebKit',webkit]]){
 const browser=await engine.launch(name==='Chrome'?{channel:'chrome',headless:true}:{headless:true});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://www.gstatic.com/**',r=>r.fulfill({body:'window.firebase={auth(){},firestore(){}};'}));
 await page.route('**/auth.js',r=>r.fulfill({body:mock}));
 await page.goto((process.env.MOBILE_TEST_URL||'http://localhost:8000')+'/mobile/planner.html');
 await page.waitForFunction(()=>!document.querySelector('#addTask').disabled);
 await page.locator('#addTask').click();
 const input=page.locator('.task-composer input');
 assert.equal(await page.locator('#taskEditor').evaluate(el=>el.open),false);
 for(const title of ['첫 번째','두 번째','세 번째']){await input.fill(title);await input.press('Enter');}
 await page.waitForFunction(()=>Object.keys(store.personalTasks).length===3);
 assert.deepEqual(await page.evaluate(()=>Object.values(store.personalTasks).map(t=>t.title)),['첫 번째','두 번째','세 번째']);
 assert.equal(await input.evaluate(el=>el===document.activeElement),true);
 assert.equal(await input.inputValue(),'');
 await input.fill('한글 입력 중');
 await input.dispatchEvent('compositionstart');await input.press('Enter');
 assert.equal(await input.inputValue(),'한글 입력 중');
 assert.equal(await page.evaluate(()=>Object.keys(store.personalTasks).length),3);
 await input.dispatchEvent('compositionend');await input.press('Enter');
 await page.waitForFunction(()=>Object.keys(store.personalTasks).length===4);
 await page.evaluate(()=>failWrites=true);await input.fill('재시도 항목');await input.press('Enter');
 await page.waitForFunction(()=>document.querySelector('.inline-task-error'));
 await input.fill('작성 중인 다음 항목');await page.evaluate(()=>failWrites=false);
 await page.getByRole('button',{name:'다시 저장: 재시도 항목',exact:true}).click();
 await page.waitForFunction(()=>Object.keys(store.personalTasks).length===5);
 assert.equal(await input.inputValue(),'작성 중인 다음 항목');
 await page.evaluate(()=>emit('personalTasks'));assert.equal(await input.inputValue(),'작성 중인 다음 항목');
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name+' overflow '+width);
 }
 // Future tasks move to today; today's tasks still offer tomorrow.
 await page.evaluate(()=>{
  const today=MobileModel.dayKey(new Date());
  store.personalTasks.future={title:'Future task',date:MobileModel.nextDay(today),completed:false};emit('personalTasks');
 });
 await page.locator('#plannerGrid [data-date]').evaluateAll(buttons=>{
  const date=MobileModel.nextDay(MobileModel.dayKey(new Date()));
  buttons.find(button=>button.dataset.date===date).click();
 });
 await page.getByRole('button',{name:'Task options: Future task',exact:true}).click();
 assert.equal(await page.locator('#menuTomorrow').textContent(),'Do today');
 await page.locator('#menuTomorrow').click();
 await page.waitForFunction(()=>store.personalTasks.future.date===MobileModel.dayKey(new Date())&&!document.querySelector('#taskMenu').open);
 await page.getByRole('button',{name:'Task options: Future task',exact:true}).click();
 assert.equal(await page.locator('#menuTomorrow').textContent(),'Do tomorrow');
 await page.locator('#closeTaskMenu').click();
 // Queued tasks belong to the account that submitted them, never a subsequent sign-in.
 await input.fill('in flight');await input.press('Enter');await input.fill('queued');await input.press('Enter');
 await page.evaluate(()=>authCallback(null));
 await page.waitForTimeout(400);
 assert.equal(await page.evaluate(()=>Object.values(store.personalTasks).some(t=>t.title==='queued')),false);
 assert.equal(await page.locator('#addTask').isDisabled(),true);
 assert.equal(await page.locator('.inline-task-error').count(),0);
 assert.deepEqual(errors,[]);
 console.log(name,'inline Enter queue, focus, IME, retry, draft, responsive and account isolation PASS');
 }finally{await browser.close();}
}})().catch(error=>{console.error(error);process.exit(1)});
