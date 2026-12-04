const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const core=require('../scriptable/core.js'),pair=require('../scriptable/pairing.js'),encrypt=require('../widget-connection-crypto.js');
const work=require('../widget-data.js'),planner=require('../mobile/planner-model.js'),mobile=require('../mobile/model.js');
test('Scriptable encrypted connection decrypts only with matching key, rejects tampering',async()=>{
 const a=await pair('create'),b=await pair('create');
 const url=await encrypt(a.publicKey,'test-state',{uid:'fixture',refreshToken:'never-a-real-token'});
 const payload=Object.fromEntries(new URLSearchParams(url.split('#')[1]));
 assert.deepEqual(await pair('decrypt',{...payload,privateKey:a.privateKey}),{uid:'fixture',refreshToken:'never-a-real-token'});
 await assert.rejects(pair('decrypt',{...payload,privateKey:b.privateKey}));
 const bytes=Buffer.from(payload.data,'base64');bytes[0]^=1;
 await assert.rejects(pair('decrypt',{...payload,data:bytes.toString('base64'),privateKey:a.privateKey}));
 assert.ok(!url.includes('never-a-real-token'));
});
test('Firestore decode and pagination preserve IDs and detect repeated page tokens',async()=>{
 let n=0;const get=async()=>++n===1?{documents:[{name:'x/a',fields:{title:{stringValue:'Long name'},weekdays:{arrayValue:{values:[{integerValue:'1'}]}},completed:{booleanValue:false}}}],nextPageToken:'next'}:{documents:[{name:'x/b',fields:{amount:{doubleValue:17.5}}}]};
 const rows=await core.list(get,'https://example.test','tasks');assert.equal(rows.length,2);assert.deepEqual(rows[0].weekdays,[1]);assert.equal(rows[1].amount,17.5);
 await assert.rejects(core.list(async()=>({nextPageToken:'again'}),'base','tasks'));
});
test('today summary respects pay rates, task rules, moved occurrences and completion order',()=>{
 const date='2026-10-12';const jobs=core.today(work,planner,date,{iron:{shifts:[{date,checkIn:'11:00',checkOut:'13:00'}],settings:{hourlyRate:17}},booster:{shifts:[{date,checkIn:'14:15',checkOut:'21:15'}],settings:{hourlyRate:15}}},'work');
 assert.deepEqual(jobs.map(j=>j.amount),[34,97.5]);assert.equal(jobs[0].id,'iron');
 const tasks=core.today(work,planner,date,{tasks:[{title:'done',date,completed:true},{title:'tomorrow',date:'2026-10-13'}],routines:[{id:'r',title:'Monthly',frequency:'monthly',monthDays:[11],startDate:'2026-01-01'}],checks:[{routineId:'r',date:'2026-10-11',movedDate:date}]},'todo');
 assert.equal(tasks.length,2);assert.equal(tasks[0].title,'Monthly');
});
const source=fs.readFileSync(require.resolve('../scriptable/Pocket Paws.js'),'utf8');
async function harness(kind,cache=new Map(),failure=false,family='medium',now=null,profile=null,finance=null,appChoice=null,todo=null){
 const labels=[],requests=[],queries=[],images=[],actions=[];let widget;
 class Stack{addText(v){labels.push(v);return{leftAlignText(){this.alignment="left"}}}addStack(){return new Stack()}addSpacer(){}addImage(){const image={applyFittingContentMode(){},centerAlignImage(){this.alignment='center'}};images.push(image);return image}setPadding(...padding){this.padding=padding}centerAlignContent(){}layoutVertically(){}async presentMedium(){labels.push('presentMedium')}async presentSmall(){labels.push('presentSmall')}}
 const Clock=now?class extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return +new Date(now);}}:Date;
 const today=mobile.dayKey(new Clock());
 const doc=(id,fields)=>({name:'x/'+id,fields});
 class Request{constructor(url){this.url=url;requests.push(url)}
 get headers(){return {...this.assignedHeaders}}
 set headers(value){this.assignedHeaders={...value}}
 async loadString(){
  if(failure)throw Error('offline');this.response={statusCode:200};
  if(this.url.includes('securetoken')){
   assert.equal(this.headers['Content-Type'],'application/x-www-form-urlencoded');
   return JSON.stringify({user_id:'fixture',id_token:'id-token',refresh_token:'rotated'});
  }
  if(this.url.endsWith(':runQuery')||this.url.includes('/ledgerPlanItems')){
   if(finance?.deny){this.response.statusCode=403;return '{}';}
   const encode=value=>Array.isArray(value)?{arrayValue:{values:value.map(encode)}}:value&&typeof value==='object'?{mapValue:{fields:Object.fromEntries(Object.entries(value).map(([key,value])=>[key,encode(value)]))}}:typeof value==='boolean'?{booleanValue:value}:typeof value==='number'?{doubleValue:value}:{stringValue:String(value)};
   if(this.url.endsWith(':runQuery')){
    assert.equal(this.method,'POST');assert.equal(this.headers['Content-Type'],'application/json');
    assert.equal(this.headers.Authorization,'Bearer id-token');
    if(finance?.queryStatus){this.response.statusCode=finance.queryStatus;return '{}';}
    const query=JSON.parse(this.body).structuredQuery;
    const [{collectionId}]=query.from;
    const [lower,upper]=query.where.compositeFilter.filters.map(({fieldFilter:f})=>[f.field.fieldPath,f.op,f.value.stringValue]);
    const [field,,start]=lower,end=upper[2];
    assert.deepEqual([lower[1],upper[0],upper[1]],['GREATER_THAN_OR_EQUAL',field,'LESS_THAN']);
    queries.push({collectionId,field,start,end});
    let records;
    if(collectionId==='ledgerEntries'){
     assert.deepEqual({start,end},mobile.monthRange(new Clock()));assert.equal(field,'date');
     records=finance?.entries||[];
    }else{
     assert.ok(['personalTasks','personalRoutineChecks'].includes(collectionId));
     records=todo?.[collectionId]||(collectionId==='personalTasks'&&!todo?[{title:'Today fixture task',date:today,completed:false}]:[]);
    }
    return JSON.stringify(records.map((row,i)=>[row.id||String(i),row]).filter(([,row])=>row[field]>=start&&row[field]<end).map(([id,row])=>({document:doc(id,encode(row).mapValue.fields)})));
   }
   return JSON.stringify({documents:(finance?.plans||[]).map((row,i)=>doc(row.id||String(i),encode(row).mapValue.fields))});
  }
  if(this.url.includes('/weeklyWorkMeta/jobs')){
   if(!profile){this.response.statusCode=404;return '{}';}
   const encode=value=>Array.isArray(value)?{arrayValue:{values:value.map(encode)}}:typeof value==='object'?{mapValue:{fields:Object.fromEntries(Object.entries(value).map(([key,value])=>[key,encode(value)]))}}:typeof value==='boolean'?{booleanValue:value}:typeof value==='number'?{integerValue:String(value)}:{stringValue:value};
   return JSON.stringify({fields:encode(profile).mapValue.fields});
  }
  if(this.url.includes('/weeklyWorkMeta/'))return JSON.stringify({fields:{hourlyRate:{integerValue:'15'}}});
  if(this.url.includes('/weeklyWorkShifts'))return JSON.stringify({documents:[doc('shift',{date:{stringValue:today},checkIn:{stringValue:'09:00'},checkOut:{stringValue:'17:00'}})]});
  assert.ok(!/\/personal(?:Tasks|RoutineChecks)\?/.test(this.url),'never list the entire Todo history');
  const personal=['personalRoutines','personalCategories'].find(name=>this.url.includes('/'+name+'?'));
  if(todo&&personal){
   const encode=value=>Array.isArray(value)?{arrayValue:{values:value.map(encode)}}:typeof value==='boolean'?{booleanValue:value}:typeof value==='number'?{integerValue:String(value)}:{stringValue:value};
   return JSON.stringify({documents:(todo[personal]||[]).map((row,index)=>doc(row.id||String(index),Object.fromEntries(Object.entries(row).map(([key,value])=>[key,encode(value)]))))});
  }
  return JSON.stringify({documents:[]});
 }}
 const sandbox={console,Intl,Date:Clock,URLSearchParams,TextEncoder,TextDecoder,Map,Set,Request,Alert:class{addAction(value){actions.push(value)}addDestructiveAction(value){actions.push(value)}addCancelAction(){}async presentSheet(){return appChoice}async presentAlert(){}},config:{runsInWidget:appChoice===null,widgetFamily:family},args:{widgetParameter:kind,queryParameters:{}},
 Keychain:{contains:k=>cache.has(k),get:k=>cache.get(k),set:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)},ListWidget:Stack,DrawContext:class{setTextAlignedCenter(){}setTextAlignedLeft(){}setTextColor(){}setFont(){}drawTextInRect(v){labels.push(v)}drawImageInRect(){}setFillColor(){}fillRect(){}fillEllipse(){}getImage(){return{}}},Rect:class{},Color:class{},Size:class{constructor(width,height){Object.assign(this,{width,height})}},LinearGradient:class{},Font:{systemFont(){},boldSystemFont(){}},SFSymbol:{named:()=>({image:{}})},URLScheme:{forRunningScript:()=> 'scriptable://run'},DateFormatter:class{string(){return '12:00 PM'}},Script:{setWidget:w=>widget=w,complete(){}}};
 await vm.runInNewContext('(async()=>{'+source+'})()',sandbox);
 return{labels,requests,queries,widget,cache,images,actions};
}
test('local WebView crypto bridge returns plain values and completes create/decrypt',async()=>{
 const runtime=fs.readFileSync(require.resolve('../scriptable/runtime.js'),'utf8').split('async function connect(){')[0];
 class WebView {
  async loadHTML(){}
  evaluateJavaScript(code,callback){
   if(!callback)return Promise.resolve(true);
   return new Promise((resolve,reject)=>{
    const result=vm.runInNewContext(code,{crypto:globalThis.crypto,atob,btoa,TextEncoder,TextDecoder,completion:value=>resolve(value)});
    if(result&&typeof result.then==='function')reject(Error('Unsupported WebView return type: Promise'));
   });
  }
 }
 const context=vm.createContext({WebView,pairCrypto:pair});
 vm.runInContext(runtime+'\nglobalThis.callCrypto=cryptoCall;',context);
 const keys=await context.callCrypto('create');
 const url=await encrypt(keys.publicKey,'fixture',{uid:'fixture',refreshToken:'fake-secret'});
 const params=Object.fromEntries(new URLSearchParams(url.split('#')[1]));
 const result=await context.callCrypto('decrypt',{...params,privateKey:keys.privateKey});
 assert.equal(result.uid,'fixture');assert.equal(result.refreshToken,'fake-secret');
 params.data=btoa('invalid');
 await assert.rejects(context.callCrypto('decrypt',{...params,privateKey:keys.privateKey}),/pairing/);
});
test('date query failures show a safe code without assuming the account is disconnected',async()=>{
 const now='2026-11-07T18:00:00Z';
 for(const [status,label] of [[400,'Unable to sync'],[429,'Firestore limit']]){
  const result=await harness('budget-month',financeCache(),false,'medium',now,null,{queryStatus:status});
  assert.ok(result.labels.includes(label));
  assert.ok(result.labels.includes('QUERY-'+status));
  assert.ok(!result.labels.includes('Connect your account'));
  assert.ok(!result.requests.some(url=>url.includes('/ledgerEntries?')));
 }
});

test('todo category colors match saved categories, default and legacy palette',()=>{
 const date='2026-10-12';
 const rows=core.today(work,planner,date,{tasks:[{title:'A',date,categoryId:'black'},{title:'B',date,categoryId:'old'},{title:'C',date,categoryId:'deleted'}],routines:[],checks:[],categories:[{id:'black',name:'Work',color:'#202127'},{id:'old',name:'Home',color:'#8050ad'},{id:'__daily__',name:'일상',color:'#53bca5'}]},'todo');
 assert.deepEqual(rows.map(r=>r.categoryColor),['#202127','#a18ae5','#53bca5']);
});
test('monthly calendar covers leap years and Monday-first four/five/six week grids',()=>{
 const data={iron:{shifts:[],settings:{}},booster:{shifts:[],settings:{}},tasks:[],routines:[],checks:[]};
 for(const [date,count,weeks,offset] of [['2021-02-01',28,4,0],['2024-02-01',29,5,3],['2026-08-01',31,6,5],['2026-10-16',31,5,3]]){
  const calendar=core.month(work,planner,date,data);
  assert.equal(calendar.days.length,count);assert.equal(calendar.weeks,weeks);assert.equal(calendar.offset,offset);
 }
 data.iron.shifts=[{date:'2026-10-16',checkIn:'11:00',checkOut:'13:00'}];
 data.booster.shifts=[{date:'2026-10-16',checkIn:'14:15',checkOut:'21:15'}];
 data.tasks=Array.from({length:12},(_,i)=>({title:'Long 한국어 '+i,date:'2026-10-16',categoryId:'pink',completed:i===0}));
 data.categories=[{id:'pink',color:'#ee8194',name:'Personal'}];
 data.routines=[{id:'r',title:'Monthly last day',frequency:'monthly',lastDay:true,startDate:'2026-01-01'}];
 const calendar=core.month(work,planner,'2026-10-16',data),day=calendar.days[15];
 assert.equal(day.total,14);assert.equal(day.entries.length,8);
 assert.deepEqual(day.entries.slice(0,2).map(e=>e.title),['11a–1p','2:15–9:15p']);
 assert.equal(day.entries[2].color,'#ee8194');assert.equal(calendar.days[30].total,1);
});
test('separate calendars fetch only their own data and use isolated caches',async()=>{
 for(const kind of ['todo-month','work-week']){
  const cache=new Map([['pocket-paws-v1-account',JSON.stringify({uid:'fixture',refreshToken:'token',connectionID:'same'})]]);
  const family=kind.endsWith('week')?'medium':'large';
  const result=await harness(kind,cache,false,family);
  const isWork=kind.startsWith('work');
  assert.equal(result.requests.some(u=>u.includes('weeklyWorkShifts')),isWork);
  assert.equal(result.queries.some(q=>q.collectionId==='personalTasks'),!isWork);
  const snapshot=JSON.parse(cache.get('pocket-paws-cache-'+kind));
  assert.ok(snapshot.calendar.days.every(d=>d.entries.every(e=>e.kind===(isWork?'work':'todo'))));
  if(kind.endsWith('week')){assert.equal(snapshot.calendar.days.length,7);assert.equal(snapshot.calendar.days[3].date,snapshot.day);}
  const offline=await harness(kind,cache,true,family);assert.ok(offline.widget);
  assert.equal(result.widget.url,'https://todo-ledger.web.app/'+(isWork?'index.html':'mobile/planner.html')+'?date=today');
 }
 const cache=new Map([['pocket-paws-v1-account',JSON.stringify({uid:'fixture',refreshToken:'token',connectionID:'same'})]]);
 await harness('month',cache,false,'large');assert.ok(cache.has('pocket-paws-cache-todo-month'));
});
test('weekly ranges cross month/year boundaries and preserve category colors',()=>{
 const data={tasks:[{date:'2026-12-31',title:'Long task 한국어',categoryId:'pink'}],routines:[],checks:[],categories:[{id:'pink',color:'#ee8194'}]};
 const calendar=core.month(work,planner,'2027-01-01',data,'todo','week');
 assert.equal(calendar.days[0].date,'2026-12-29');assert.equal(calendar.days[6].date,'2027-01-04');
 assert.equal(calendar.days[2].entries[0].color,'#ee8194');
});

test('reference calendars stay within canvas at compact and large iPhone sizes',()=>{
 const code=fs.readFileSync(require.resolve('../scriptable/calendar.js'),'utf8');
 for(const [kind,period,width,height] of [['todo','month',276,293],['todo','month',348,364],['work','week',276,128],['work','week',348,164],['todo','week',276,128],['todo','week',348,164]]){
  const rects=[],labels=[];
  class Rect{constructor(x,y,w,h){Object.assign(this,{x,y,w,h});}}
  class DrawContext{setTextAlignedCenter(){}setTextAlignedLeft(){}setTextColor(){}setFont(){}setFillColor(){}fillRect(r){rects.push(r)}fillEllipse(r){rects.push(r)}drawTextInRect(s,r){labels.push(s);rects.push(r)}getImage(){return{}}}
  const context={module:{exports:{}},DrawContext,Rect,Size:class{},Color:class{},Font:{boldSystemFont(){},systemFont(){}}};
  vm.runInNewContext(code,context);
  const count=period==='week'?7:31;
  const days=Array.from({length:count},(_,i)=>({date:'2026-08-'+String(i+1).padStart(2,'0'),total:8,entries:Array.from({length:8},()=>({title:kind==='work'?'2:15–9:15p':'아주 긴 할일 제목 LongTitleWithoutSpaces',kind,color:'#8052ae',completed:false}))}));
  context.module.exports({day:'2026-08-17',calendar:{kind,period,days,offset:5,weeks:6}},width,height);
  for(const r of rects){assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=width+.01&&r.y+r.h<=height+.01,JSON.stringify({kind,period,r,width,height}));}
  if(period==='week'){assert.ok(labels.includes('8월 17일'));assert.ok(labels.includes('월'));}assert.ok(labels.some(s=>s.startsWith('+')));
  if(period==='week'&&kind==='work'){assert.ok(labels.includes('2:15p'));assert.ok(labels.includes('9:15p'));}
 }
});


test('monthly titles stay on one line at the same font size with safe edge insets',()=>{
 const code=fs.readFileSync(require.resolve('../scriptable/calendar.js'),'utf8');
 for(const [width,expectedCharacters] of [[272,4],[288,4],[318,5],[325,5],[360,5]]){
  const labels=[];let alignment='left',size=0;
  class DrawContext{
   setTextAlignedCenter(){alignment='center'}setTextAlignedLeft(){alignment='left'}
   setFont(font){size=font}setTextColor(){}setFillColor(){}fillRect(){}fillEllipse(){}
   drawTextInRect(value,rect){labels.push({value,rect,size,alignment})}getImage(){return{}}
  }
  const context={module:{exports:{}},DrawContext,Rect:class{constructor(x,y,w,h){Object.assign(this,{x,y,w,h})}},Size:class{},Color:class{},Font:{boldSystemFont:size=>size,systemFont:size=>size}};
  vm.runInNewContext(code,context);
  const title='영양제챙겨먹기';
  context.module.exports({day:'2026-06-01',calendar:{period:'month',kind:'todo',offset:0,weeks:6,
   days:[{date:'2026-06-01',total:1,entries:[{title,kind:'todo',color:'#53bca5',completed:false}]}]}},width,293);
  const lines=labels.filter(label=>label.size===9),visible=lines.map(line=>line.value).join('');
  assert.equal(visible,title.slice(0,expectedCharacters),JSON.stringify({width,visible}));
  assert.ok(labels.every(label=>label.alignment==='center'));
  for(const line of lines){
   assert.ok(line.value.length*9<=line.rect.w+.01,'full Korean glyphs fit without font scaling');
   assert.ok(Math.abs(line.rect.x-.1)<.01,'task text uses the cell width without excessive internal padding');
   assert.ok(line.rect.h>=13,'text frame does not clip full glyph height');
  }
  assert.equal(lines.length,1);
  labels.length=0;
  context.module.exports({day:'2026-06-01',calendar:{period:'month',kind:'todo',offset:0,weeks:6,
   days:[{date:'2026-06-01',total:1,entries:[{title:'PayStub확인',kind:'todo',color:'#53bca5',completed:false}]}]}},width,293);
  assert.equal(labels.filter(label=>label.size===9).map(label=>label.value).join(''),width===360?'PayStub':width>=288?'PayStu':'PaySt');
  labels.length=0;
  context.module.exports({day:'2026-06-01',calendar:{period:'month',kind:'todo',offset:0,weeks:6,
   days:[{date:'2026-06-01',total:1,entries:[{title:'abcdefghi',kind:'todo',color:'#53bca5',completed:false}]}]}},width,293);
  const fittingCount=Math.floor((width/7-.2)/(9*.72));
  assert.equal(labels.filter(label=>label.size===9).map(label=>label.value).join(''),'abcdefghi'.slice(0,fittingCount),'available width, not a six-character cap, limits the title');
 }
});

test('monthly label clipping keeps emoji sequences intact, including on older Scriptable engines',()=>{
 const code=fs.readFileSync(require.resolve('../scriptable/calendar.js'),'utf8');
 const helper=code.slice(code.indexOf('    function titleChars('),code.indexOf('    function eventInk('));
 for(const intl of [Intl,{}]){
  const parts=vm.runInNewContext(helper+';titleChars(input)',{Intl:intl,input:'🧺👩🏽‍💻🇨🇦1️⃣'});
  assert.deepEqual(Array.from(parts),['🧺','👩🏽‍💻','🇨🇦','1️⃣']);
 }
});

test('legacy modes including money-month do not fetch; existing calendar layouts are preserved',async()=>{
 for(const kind of ['money-month','work','todo','work-month','todo-week','unknown','todo-month','work-week']){
  const cache=new Map([['pocket-paws-v1-account',JSON.stringify({uid:'fixture',refreshToken:'token',connectionID:'same'})]]);
  const family=kind==='todo-month'?'large':'medium';
  const result=await harness(kind,cache,false,family);
  if(!['todo-month','work-week'].includes(kind)){
   assert.ok(result.labels.includes('Widget removed'));assert.equal(result.requests.length,0);continue;
  }
  assert.equal(result.images.at(-1).imageSize.width,kind==='todo-month'?332:326);
  assert.equal(result.images.at(-1).imageSize.height,kind==='todo-month'?323:144);
  assert.equal(result.images.at(-1).alignment,'center','spare native widget width is balanced on both sides');
  assert.equal(result.widget.padding[1],result.widget.padding[3],'calendar outer margins are balanced');
  assert.equal(result.widget.padding[1],kind==='todo-month'?3:6);
  assert.ok(Math.abs(result.widget.refreshAfterDate-core.nextRefresh(mobile))<1000);
  const offline=await harness(kind,cache,true,family);assert.ok(offline.labels.some(t=>t.includes('Offline')));
  const wrong=await harness(kind,cache,false,'small');assert.ok(wrong.labels.includes('Widget size'));
 }
});
test('work week REST sync loads every configured workplace and not the legacy collections',async()=>{
 const profile={version:1,jobs:['a','b','c'].map((id,index)=>({id:'job_'+id,suffix:'Job_'+id,name:'Workplace '+index,tips:false,color:'#367aa0'}))};
 const cache=new Map([['pocket-paws-v1-account',JSON.stringify({uid:'fixture',refreshToken:'token',connectionID:'same'})]]);
 const result=await harness('work-week',cache,false,'medium','2026-10-25T18:00:00Z',profile);
 for(const job of profile.jobs)assert.ok(result.requests.some(url=>url.includes('/weeklyWorkShifts'+job.suffix+'?')));
 assert.ok(!result.requests.some(url=>url.includes('/weeklyWorkShifts?')||url.includes('ShiftsIronPeak')));
 const snapshot=JSON.parse(cache.get('pocket-paws-cache-work-week'));
 const today=snapshot.calendar.days.find(day=>day.date==='2026-10-25');assert.equal(today.total,3);assert.ok(today.entries.every(entry=>entry.color==='#367aa0'));
});
test('rolling work week puts today in the fourth column, advancing one day at a time',()=>{
 const data={iron:{shifts:[],settings:{}},booster:{shifts:[],settings:{}}};
 for(const date of ['2026-10-17','2026-10-18','2027-01-01','2028-03-01']){
  const result=core.month(work,planner,date,data,'work','week');
  assert.equal(result.days[3].date,date);
  for(let i=1;i<7;i++)assert.equal(new Date(result.days[i].date)-new Date(result.days[i-1].date),86400000);
 }
 const result=core.month(work,planner,'2026-10-17',data,'work','week');
 assert.deepEqual(result.days.map(d=>new Date(d.date+'T12:00:00Z').getUTCDay()),[3,4,5,6,0,1,2]);
});

test('refresh requests respect Edmonton midnight and summer/winter time',()=>{
 for(const [before,after] of [
  ['2026-10-18T05:59:50Z','2026-10-18T06:00:01Z'],
  ['2026-12-18T06:59:50Z','2026-12-18T07:00:01Z'],
  ['2026-03-09T05:59:50Z','2026-03-09T06:00:01Z'],
  ['2026-11-02T06:59:50Z','2026-11-02T07:00:01Z']
 ])assert.equal(core.nextRefresh(mobile,new Date(before)).toISOString(),new Date(after).toISOString());
 assert.equal(core.nextRefresh(mobile,new Date('2026-10-18T06:01:00Z')).toISOString(),'2026-10-18T06:06:00.000Z');
});
test('generated work widget changes the centered date after Edmonton midnight',async()=>{
 const cache=new Map([['pocket-paws-v1-account',JSON.stringify({uid:'fixture',refreshToken:'token',connectionID:'same'})]]);
 await harness('work-week',cache,false,'medium','2026-10-18T05:59:50Z');
 const previous=JSON.parse(cache.get('pocket-paws-cache-work-week'));
 assert.equal(previous.day,'2026-10-17');assert.equal(previous.calendar.days[3].date,'2026-10-17');
 const offline=await harness('work-week',cache,true,'medium','2026-10-18T06:00:10Z');
 assert.ok(offline.labels.includes('Unable to sync'));assert.ok(!offline.labels.includes('10월 17일'));
 const fresh=await harness('work-week',cache,false,'medium','2026-10-18T06:00:10Z');
 const next=JSON.parse(cache.get('pocket-paws-cache-work-week'));
 assert.equal(next.day,'2026-10-18');assert.equal(next.calendar.days[3].date,'2026-10-18');
 assert.ok(fresh.labels.includes('10월 18일'));
});

const financeFixtures={plans:[{id:'rent',type:'fixed',label:'Rent',amount:900},{id:'food',type:'expected',label:'Food',amount:999,subcategories:[{id:'a',label:'Groceries',amount:500},{id:'old',label:'Old',amount:90,archived:true}]},{id:'deleted',type:'expected',amount:800,deleted:true}],entries:[
 {date:'2026-11-07',type:'expense',sourceType:'fixed',amount:900},
 {date:'2026-11-07',type:'expense',sourceType:'expected',amount:200,isShared:true,subcategoryId:'a'},
 {date:'2026-11-07',type:'expense',sourceType:'expected',amount:10},
 {date:'2026-11-07',type:'expense',sourceType:'custom',amount:20},
 {date:'2026-11-07',type:'income',sourceType:'income',amount:1500}
]};
const financeCache=()=>new Map([['pocket-paws-v1-account',JSON.stringify({uid:'fixture',refreshToken:'token',connectionID:'same'})]]);
test('Medium finance widgets match the mobile calculation modules and only read ledger collections',async()=>{
 for(const kind of ['budget-month']){
  const cache=financeCache(),result=await harness(kind,cache,false,'medium','2026-11-07T18:00:00Z',null,financeFixtures);
  const snapshot=JSON.parse(cache.get('pocket-paws-cache-'+kind));
  assert.equal(snapshot.finance.month,'2026-11');assert.equal(snapshot.calendar,undefined);
  assert.equal(result.widget.url,'https://todo-ledger.web.app/ledger.html');
  assert.equal(result.images.at(-1).imageSize.height,138);assert.ok(!result.labels.includes('Widget size'));
  assert.ok(result.requests.some(url=>url.endsWith(':runQuery')));
  assert.ok(!result.requests.some(url=>url.includes('/ledgerEntries?')));
  assert.equal(+result.widget.refreshAfterDate,Date.parse('2026-11-07T18:30:00Z'));
  assert.equal(result.requests.some(url=>url.includes('/ledgerPlanItems?')),kind==='budget-month');
  assert.ok(!result.requests.some(url=>/weeklyWork|personal/.test(url)));
  if(kind==='budget-month'){
   assert.equal(snapshot.finance.budget,1400);assert.equal(snapshot.finance.spent,1010);assert.equal(snapshot.finance.remaining,390);
   assert.ok(result.labels.includes('$390.00'));assert.ok(result.labels.includes('고정 + 예상 지출'));
  }
 }
});
test('finance modes reject every size except Medium without fetching private data',async()=>{
 for(const kind of ['budget-month'])for(const size of ['small','large','extraLarge','accessoryRectangular']){
  const result=await harness(kind,financeCache(),false,size,'2026-11-07T18:00:00Z',null,financeFixtures);
  assert.ok(result.labels.includes('Widget size'));assert.equal(result.requests.length,0);
 }
});
test('finance caches are account/day isolated; offline data is marked and permission errors never use it',async()=>{
 const cache=financeCache();await harness('budget-month',cache,false,'medium','2026-11-07T18:00:00Z',null,financeFixtures);
 const offline=await harness('budget-month',cache,true,'medium','2026-11-07T19:00:00Z');
 assert.ok(offline.labels.some(value=>value.includes('오프라인')));assert.ok(offline.labels.includes('$390.00'));
 const denied=await harness('budget-month',cache,false,'medium','2026-11-07T19:00:00Z',null,{deny:true});
 assert.ok(denied.labels.includes('Connect your account'));assert.ok(!denied.labels.includes('$390.00'));
 const nextDay=await harness('budget-month',cache,true,'medium','2026-11-08T18:00:00Z');assert.ok(nextDay.labels.includes('Unable to sync'));
 const removed=await harness('money-month',cache,false,'medium','2026-11-07T19:00:00Z');assert.ok(removed.labels.includes('Widget removed'));assert.equal(removed.requests.length,0);
 const stored=JSON.parse(cache.get('pocket-paws-cache-budget-month'));stored.uid='other';cache.set('pocket-paws-cache-budget-month',JSON.stringify(stored));
 const other=await harness('budget-month',cache,true,'medium','2026-11-07T19:00:00Z');assert.ok(other.labels.includes('Unable to sync'));
});
test('finance drawings stay within Medium canvas bounds, including zero budgets, overages and long amounts',()=>{
 class Rect{constructor(x,y,width,height){Object.assign(this,{x,y,width,height});}}
 class Drawing{constructor(){this.rects=[];}setTextAlignedLeft(){}setTextColor(){}setFont(){}drawTextInRect(value,rect){this.rects.push(rect);}drawImageInRect(value,rect){this.rects.push(rect);}setFillColor(){}fillRect(rect){this.rects.push(rect);}fillEllipse(rect){this.rects.push(rect);}getImage(){return this;}}
 const renderer=fs.readFileSync(require.resolve('../scriptable/money.js'),'utf8');
 const draw=vm.runInNewContext(renderer+';drawMoneyWidget',{module:{exports:{}},DrawContext:Drawing,Rect,Size:class{constructor(width,height){Object.assign(this,{width,height});}},Color:class{},Font:{systemFont(){},boldSystemFont(){}},MobileModel:mobile,Intl,Date,frogStamp:()=>({})});
 const model=require('../mobile/budget-summary.js');
 for(const [width,height] of [[272,121],[309,135],[318,138],[344,150]])for(const amount of [0,1500,999999999999.99]){
  const finance=model.summarize([{type:'fixed',amount:1000},{type:'expected',amount:400}],[{date:'2026-11-07',type:'expense',sourceType:'expected',amount}],new Date('2026-11-07T18:00:00Z'));finance.earned=500;
  for(const kind of ['budget-month']){
   const image=draw(kind,{finance,updated:Date.parse('2026-11-07T18:00:00Z')},width,height,'network');
   for(const rect of image.rects){assert.ok(rect.x>=0&&rect.y>=0&&rect.width>=0&&rect.height>=0);assert.ok(rect.x+rect.width<=width+.001);assert.ok(rect.y+rect.height<=height+.001);}
  }
 }
});
test('app menu previews the Medium budget widget and keeps disconnect indices correct after money removal',async()=>{
 const cache=financeCache(),preview=await harness('budget-month',cache,false,'medium','2026-11-07T18:00:00Z',null,financeFixtures,2);
 assert.deepEqual(preview.actions,['Refresh monthly to do','Refresh work week','고정 + 예상 지출 · Medium','오늘 할 일 · Small','Connect / switch account','Disconnect']);
 assert.ok(preview.labels.includes('고정 + 예상 지출'));assert.ok(preview.labels.includes('presentMedium'));
 cache.set('pocket-paws-cache-money-month','old');
 const disconnected=await harness('budget-month',cache,false,'medium','2026-11-07T18:00:00Z',null,financeFixtures,5);
 assert.equal(disconnected.requests.length,0);assert.equal(cache.has('pocket-paws-v1-account'),false);assert.equal(cache.has('pocket-paws-cache-budget-month'),false);assert.equal(cache.has('pocket-paws-cache-money-month'),false);
});
test('Small today Todo reads only today, includes moved routines and sorts unfinished first',async()=>{
 const now='2026-11-22T18:00:00Z',cache=financeCache();
 const todo={personalTasks:[
  {id:'done',title:'Finished task',date:'2026-11-22',completed:true},
  {id:'pending',title:'Pending task',date:'2026-11-22',completed:false},
  {id:'past',title:'Yesterday task',date:'2026-11-21',completed:false},
  {id:'future',title:'Tomorrow task',date:'2026-11-23',completed:false}
 ],personalRoutines:[{id:'routine',title:'Moved routine',startDate:'2026-11-21',frequency:'yearly'}],
 personalRoutineChecks:[{routineId:'routine',date:'2026-11-21',movedDate:'2026-11-22',completed:false}]};
 const result=await harness('todo-today',cache,false,'small',now,null,null,null,todo);
 const snapshot=JSON.parse(cache.get('pocket-paws-cache-todo-today'));
 assert.deepEqual(snapshot.rows.map(row=>row.title),['Moved routine','Pending task','Finished task']);
 assert.equal(snapshot.remaining,2);assert.ok(result.labels.includes('Finished task'));assert.ok(result.labels.includes('✓'));assert.ok(!result.labels.some(label=>/남음|더 보기/.test(label)));
 assert.ok(!result.labels.includes('Tomorrow task'));assert.ok(!result.labels.includes('Yesterday task'));
 assert.equal(result.widget.url,'https://todo-ledger.web.app/mobile/planner.html?date=today');
 assert.equal(result.requests.filter(url=>url.includes('/personal')).length,2);
 assert.deepEqual(result.queries,[
  {collectionId:'personalTasks',field:'date',start:'2026-11-22',end:'2026-11-23'},
  {collectionId:'personalRoutineChecks',field:'date',start:'2026-11-22',end:'2026-11-23'},
  {collectionId:'personalRoutineChecks',field:'movedDate',start:'2026-11-22',end:'2026-11-23'}
 ]);
 const offline=await harness('todo-today',cache,true,'small',now);
 assert.ok(offline.labels.some(label=>label.includes('오프라인')));
 const stale=await harness('todo-today',cache,true,'small','2026-11-23T18:00:00Z');
 assert.ok(!stale.labels.includes('Pending task'));assert.ok(stale.labels.includes('Unable to sync'));
 for(const family of ['medium','large']){
  const wrongSize=await harness('todo-today',financeCache(),false,family,now);
  assert.ok(wrongSize.labels.includes('Widget size'));assert.equal(wrongSize.requests.length,0);
 }
});
test('today Todo handles empty days, overflow beyond cache limit, and the app preview menu',async()=>{
 const now='2026-11-22T18:00:00Z';
 const empty=await harness('todo-today',financeCache(),false,'small',now,null,null,null,{});
 assert.ok(empty.labels.includes('오늘은 할 일이 없어요'));
 const tasks=Array.from({length:60},(_,index)=>({id:String(index),title:'Task '+String(index).padStart(2,'0'),date:'2026-11-22',completed:index>=55}));
 const result=await harness('todo-today',financeCache(),false,'small',now,null,null,null,{personalTasks:tasks});
 assert.equal(result.labels.filter(label=>/^Task /.test(label)).length,5);
 assert.ok(result.labels.includes('오늘 할 일'));assert.equal(result.images.length,1);assert.ok(result.labels.includes('Task 55'));assert.ok(result.labels.includes('✓'));
 assert.ok(!result.labels.some(label=>/남음|더 보기/.test(label)));
 assert.deepEqual(Array.from(result.widget.padding),[10,10,10,10]);
 const preview=await harness('todo-today',financeCache(),false,'small',now,null,null,3);
 assert.ok(preview.labels.includes('presentSmall'));assert.ok(preview.labels.includes('Today fixture task'));
});
test('monthly Todo queries one Edmonton month and preserves moved and completed checks at year rollover',async()=>{
 const todo={
  personalTasks:[{id:'end',date:'2026-12-31',title:'December last day'},{id:'next',date:'2027-01-01',title:'January task'}],
  personalRoutines:[
   {id:'i',title:'Moved from November',startDate:'2026-11-30',frequency:'yearly'},
   {id:'o',title:'Moved to January',startDate:'2026-12-01',frequency:'yearly'},
   {id:'d',title:'Matched twice',startDate:'2026-12-01',frequency:'yearly'}
  ],
  personalRoutineChecks:[
   {id:'in',routineId:'i',date:'2026-11-30',movedDate:'2026-12-01',completed:true},
   {id:'out',routineId:'o',date:'2026-12-01',movedDate:'2027-01-01',completed:false},
   {id:'both',routineId:'d',date:'2026-12-01',movedDate:'2026-12-02',completed:true}
  ]
 };
 const cache=financeCache(),result=await harness('todo-month',cache,false,'large','2027-01-01T06:30:00Z',null,null,null,todo);
 assert.equal(result.queries.length,3);
 assert.ok(result.queries.every(({start,end})=>start==='2026-12-01'&&end==='2027-01-01'));
 const {calendar}=JSON.parse(cache.get('pocket-paws-cache-todo-month'));
 assert.deepEqual(calendar.days[0].entries.map(({title,completed})=>[title,completed]),[['Moved from November',true]]);
 assert.deepEqual(calendar.days[1].entries.map(({title,completed})=>[title,completed]),[['Matched twice',true]]);
 assert.deepEqual(calendar.days.at(-1).entries.map(row=>row.title),['December last day']);
});
