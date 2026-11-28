// Local storage and Firestore-double fixtures only; never uses live records.
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),assert=require('node:assert/strict');
const remote=`(()=>{const read=()=>JSON.parse(localStorage.periodFixture);const snap=path=>({exists:Object.hasOwn(read(),path),data:()=>read()[path]});function ref(path){return {path,doc:id=>ref(path+'/'+id),collection:id=>ref(path+'/'+id),limit(){return this},async get(){return path.split('/').length%2===0?snap(path):{empty:true,docs:[]}},async set(value){const rows=read();rows[path]=value;localStorage.periodFixture=JSON.stringify(rows)},onSnapshot(cb){queueMicrotask(()=>cb(path.split('/').length%2===0?snap(path):{docs:[]}));return()=>{}}};}const user={uid:'fixture'};window.__ledgerAuth={auth:{currentUser:user},requireAuth:async()=>user,db:{collection:ref,waitForPendingWrites:async()=>{},runTransaction:async callback=>{const writes=[];await callback({get:r=>r.get(),set:(r,v)=>writes.push([r,v])});for(const [r,v] of writes)await r.set(v)}}};})();`;
(async()=>{for(const [name,engine] of [['Chrome',chromium],['WebKit',webkit]]){
const browser=await engine.launch(name==='Chrome'?{channel:'chrome',headless:true}:{headless:true});
try{for(const mode of ['local','remote']){
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 // Exercise delayed script loading so navigation waits for the real workplace, not HTML placeholder text.
 await page.route('**/app.js*',async route=>{await new Promise(resolve=>setTimeout(resolve,300));await route.continue();});
 await page.route('https://www.gstatic.com/**',r=>r.fulfill({body:''}));await page.route('**/auth.js',r=>r.fulfill({body:mode==='local'?'window.__ledgerAuth={};':remote}));
 await page.addInitScript(mode=>{
 if(localStorage.periodFixture)return;
 const profile={version:1,jobs:[{id:'booster',name:'Cafe',tips:true,suffix:'',color:'#8052ae'},{id:'iron',name:'Garage',tips:false,suffix:'IronPeak',color:'#27744f'}]};
 const settings={hourlyRate:28,holidayMultiplier:1.5,periodAnchor:'2026-10-05',payoutDelay:5,payrollScheduleVersion:1,metadata:'keep'};
 const rows={'users/fixture/weeklyWorkMeta/jobs':profile,'users/fixture/weeklyWorkMeta/settings':{hourlyRate:19},'users/fixture/weeklyWorkMeta/settingsIronPeak':settings,'users/fixture/weeklyWorkShiftsIronPeak/history':{date:'2026-11-01',checkIn:'09:00',checkOut:'17:00'},'users/fixture/weeklyWorkPayoutsIronPeak/history':{amount:123,note:'actual payout'}};
 localStorage.periodFixture=JSON.stringify(rows);
 if(mode==='local'){localStorage.weeklyWorkProfile=JSON.stringify(profile);localStorage.weeklySheetSettings='{"hourlyRate":19}';localStorage.weeklySheetSettingsIronPeak=JSON.stringify(settings);localStorage.weeklySheetShiftsIronPeak=JSON.stringify([rows['users/fixture/weeklyWorkShiftsIronPeak/history']]);localStorage.weeklySheetPayoutsIronPeak=JSON.stringify([rows['users/fixture/weeklyWorkPayoutsIronPeak/history']]);}
 },mode);
 const base=process.env.MOBILE_TEST_URL||'http://localhost:8008';await page.goto(base+'/index.html?setup=jobs');
 const row=page.locator('.work-setup fieldset').nth(1);await row.getByLabel('2-week period start').waitFor();
 assert.equal(await row.getByLabel('2-week period start').inputValue(),'2026-10-05');
 const before=await page.evaluate(()=>({remote:JSON.parse(localStorage.periodFixture),shifts:localStorage.weeklySheetShiftsIronPeak,payouts:localStorage.weeklySheetPayoutsIronPeak}));
 await row.getByLabel('2-week period start').fill('2026-07-31');await row.getByLabel('Payday: days after period ends').fill('4');
 await page.getByRole('button',{name:'Save workplaces',exact:true}).click();await page.locator('#currentJobName').filter({hasText:'Cafe'}).waitFor();
 const read=()=>page.evaluate(mode=>mode==='local'?JSON.parse(localStorage.weeklySheetSettingsIronPeak):JSON.parse(localStorage.periodFixture)['users/fixture/weeklyWorkMeta/settingsIronPeak'],mode);
 assert.equal((await read()).periodAnchor,'2026-07-31');assert.equal((await read()).payoutDelay,4);assert.equal((await read()).metadata,'keep');
 await page.locator('#switchJobBtn').click();await page.waitForFunction(()=>typeof settings!=='undefined'&&settings.hourlyRate===28);assert.equal(await page.evaluate(()=>settings.periodAnchor),'2026-07-31','explicit legacy-looking anchor remains editable');
 await page.locator('#manageJobsBtn').click();await row.getByLabel('Pay frequency').selectOption('monthly');await row.getByLabel('Monthly payday').selectOption('15');await row.getByLabel('Pay month').selectOption('1');
 for(const width of [320,390,768]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);}
 await page.getByRole('button',{name:'Save workplaces',exact:true}).click();await page.locator('#currentJobName').filter({hasText:'Cafe'}).waitFor();
 assert.equal((await read()).payFrequency,'monthly');assert.equal((await read()).monthlyPayDay,'15');assert.equal((await read()).monthlyPayMonth,1);
 const after=await page.evaluate(()=>({remote:JSON.parse(localStorage.periodFixture),shifts:localStorage.weeklySheetShiftsIronPeak,payouts:localStorage.weeklySheetPayoutsIronPeak}));
 if(mode==='local'){assert.equal(after.shifts,before.shifts);assert.equal(after.payouts,before.payouts);}else{for(const [key,value] of Object.entries(before.remote))if(key!=='users/fixture/weeklyWorkMeta/settingsIronPeak')assert.deepEqual(after.remote[key],value);}
 await page.locator('#manageJobsBtn').click();await row.getByLabel('Monthly payday').selectOption('16');
 await page.evaluate(mode=>{if(mode==='local'){const value=JSON.parse(localStorage.weeklySheetSettingsIronPeak);value.monthlyPayDay='17';localStorage.weeklySheetSettingsIronPeak=JSON.stringify(value);}else{const rows=JSON.parse(localStorage.periodFixture);rows['users/fixture/weeklyWorkMeta/settingsIronPeak'].monthlyPayDay='17';localStorage.periodFixture=JSON.stringify(rows);}},mode);
 await page.getByRole('button',{name:'Save workplaces',exact:true}).click();await page.getByRole('status').filter({hasText:'Pay period changed'}).waitFor();assert.equal((await read()).monthlyPayDay,'17');
 await page.getByRole('button',{name:'Cancel',exact:true}).click();await page.locator('#currentJobName').filter({hasText:'Cafe'}).waitFor();
 await page.locator('#manageJobsBtn').click();await row.getByLabel('Pay frequency').selectOption('biweekly');
 assert.equal(await row.getByLabel('2-week period start').inputValue(),'2026-07-31');
 await row.getByLabel('2-week period start').fill('2026-11-13');await row.getByLabel('Payday: days after period ends').fill('6');
 await page.getByRole('button',{name:'Save workplaces',exact:true}).click();await page.locator('#currentJobName').filter({hasText:'Cafe'}).waitFor();
 assert.equal((await read()).payFrequency,'biweekly');assert.equal((await read()).periodAnchor,'2026-11-13');assert.equal((await read()).payoutDelay,6);
 await page.locator('#switchJobBtn').click();await page.waitForFunction(()=>typeof settings!=='undefined'&&settings.hourlyRate===28);
 assert.equal(await page.evaluate(()=>getPayPeriodDates(0).length),14);
 await page.locator('#manageJobsBtn').click();await row.getByLabel('Pay frequency').selectOption('monthly');
 assert.equal(await row.getByLabel('Monthly payday').inputValue(),'17');
 await page.getByRole('button',{name:'Save workplaces',exact:true}).click();await page.locator('#currentJobName').filter({hasText:'Cafe'}).waitFor();
 await page.locator('#switchJobBtn').click();await page.waitForFunction(()=>typeof settings!=='undefined'&&settings.hourlyRate===28);
 assert.equal(await page.evaluate(()=>settings.payFrequency),'monthly');
 assert.equal(await page.evaluate(()=>getPayPeriodDates(0).length),await page.evaluate(()=>new Date(new Date().getFullYear(),new Date().getMonth()+1,0).getDate()));
 assert.deepEqual(errors,[]);await context.close();console.log(name,mode,'pay period edit/reload/monthly switch/mobile layout/stale-write protection/history preservation PASS');
}}finally{await browser.close();}
}})().catch(e=>{console.error(e);process.exit(1)});
