const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),assert=require('node:assert/strict');
(async()=>{for(const [name,engine] of [['Chrome',chromium],['WebKit',webkit]]){
const browser=await engine.launch(name==='Chrome'?{channel:'chrome',headless:true}:{headless:true});
try{
const page=await browser.newPage({viewport:{width:1440,height:1000},serviceWorkers:'block'}),errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('https://www.gstatic.com/**',r=>r.fulfill({body:''}));await page.route('**/auth.js',r=>r.fulfill({body:'window.__ledgerAuth={};'}));
await page.addInitScript(()=>{if(localStorage.breakFixture)return;localStorage.breakFixture='yes';const now=new Date(),date=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;localStorage.setItem('weeklySheetSettings',JSON.stringify({hourlyRate:20}));localStorage.setItem('weeklySheetShifts',JSON.stringify([{id:date,date,checkIn:'09:00',checkOut:'17:00'}]));});
await page.goto((process.env.MOBILE_TEST_URL||'http://localhost:8008')+'/index.html');
const date=await page.evaluate(()=>JSON.parse(localStorage.weeklySheetShifts)[0].date);
const row=page.locator('.sheet-board tr[data-date="'+date+'"]'),select=row.locator('[data-field="breakMode"]');
await select.waitFor();assert.equal(await select.inputValue(),'auto');assert.equal(await row.locator('.sheet-total-cell').textContent(),'7.50');
await select.selectOption('none');await page.waitForFunction(()=>JSON.parse(localStorage.weeklySheetShifts)[0].totalHours===8);
await page.reload();await select.waitFor();assert.equal(await select.inputValue(),'none');assert.equal(await row.locator('.sheet-total-cell').textContent(),'8.00');
await select.selectOption('30min');await page.waitForFunction(()=>JSON.parse(localStorage.weeklySheetShifts)[0].totalHours===7.5);
await page.setViewportSize({width:390,height:844});await row.locator('[data-time-field="checkIn"]').click();
await page.locator('#mobileBreakMode').selectOption('none');assert.match(await page.locator('.mobile-time-summary').textContent(),/8.00 hours \/ Break 0 min/);
await page.locator('.mobile-time-dialog [data-action="cancel"]').click();assert.equal(await select.inputValue(),'30min');
await row.locator('[data-time-field="checkIn"]').click();await page.locator('#mobileBreakMode').selectOption('none');await page.locator('.mobile-time-dialog button[type=submit]').click();await page.waitForFunction(()=>!document.querySelector('.mobile-time-dialog').open);
assert.equal(await select.inputValue(),'none');await page.reload();await select.waitFor();assert.equal(await select.inputValue(),'none');
await row.locator('[data-time-field="checkIn"]').click();await page.locator('#mobileCheckOut').fill('13:00');await page.locator('#mobileBreakMode').selectOption('30min');assert.match(await page.locator('.mobile-time-summary').textContent(),/3.50 hours/);
await page.locator('.mobile-time-dialog button[type=submit]').click();await page.waitForFunction(()=>!document.querySelector('.mobile-time-dialog').open);assert.equal(await row.locator('.sheet-total-cell').textContent(),'3.50');
assert.deepEqual(errors,[]);console.log(name,'desktop/mobile break choice, auto defaults, save/reload, cancellation and short shifts PASS');
}finally{await browser.close();}
}})().catch(e=>{console.error(e);process.exit(1)});
