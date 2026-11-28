const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const work=require('../widget-data.js'),mobile=require('../mobile/model.js');
const source=fs.readFileSync(require.resolve('../app.js'),'utf8'),context=vm.createContext({Date});
for(const name of ['toMinutes','computeShiftDurationHours','computeBreakHours','computeTotalHours','normalizeShift']){const start=source.indexOf('function '+name+'('),end=source.indexOf('\n}\n',start)+2;vm.runInContext(source.slice(start,end),context);}
test('optional breaks agree between work sheet, pay widget and monthly elapsed-work model',()=>{
 for(const [checkIn,checkOut,mode,hours] of [['09:00','17:00',undefined,7.5],['09:00','17:00','none',8],['09:00','13:00','30min',3.5],['09:00','13:00','auto',4],['22:00','06:00','none',8],['22:00','06:00','30min',7.5],['09:00','09:15','30min',0],['09:00','09:00','30min',0]]){
  const row={date:'2026-11-20',checkIn,checkOut,...(mode?{breakMode:mode}:{})};context.row=row;
  const shift=vm.runInContext('normalizeShift(row)',context);assert.equal(shift.totalHours,hours);
  const summary=work.summarize(work.definitions[0],row,{hourlyRate:20});assert.equal(summary.hours,hours);assert.equal(summary.amount,hours*20);
  assert.equal(mobile.summarize({entries:[],jobs:{job:{shifts:[row]}}},new Date('2026-11-22T18:00:00Z')).worked,hours*3600);
  context.row=shift;assert.equal(vm.runInContext('normalizeShift(row)',context).breakMode,mode||'auto');
 }
});
test('changed workplace policy recalculates old shifts; later per-day choices override it consistently',()=>{
 const row={date:'2026-11-20',checkIn:'09:00',checkOut:'17:00',breakMode:'none',breakPolicyVersion:1};
 const policy={hourlyRate:25,defaultBreakMode:'30min',breakPolicyVersion:2};
 context.settings=policy;
 try{
  for(const [shift,hours] of [[row,7.5],[{...row,breakPolicyVersion:2},8]]){
   context.row=shift;assert.equal(vm.runInContext('normalizeShift(row)',context).totalHours,hours);
   assert.equal(work.summarize(work.definitions[0],shift,policy).amount,hours*25);
   assert.equal(mobile.summarize({entries:[],jobs:{job:{shifts:[shift],settings:policy}}},new Date('2026-11-22T18:00:00Z')).worked,hours*3600);
  }
  policy.defaultBreakMode='none';policy.breakPolicyVersion=3;context.row=row;
  assert.equal(vm.runInContext('normalizeShift(row)',context).totalHours,8);
  assert.equal(row.breakMode,'none');assert.equal(row.breakPolicyVersion,1,'recalculation does not mutate stored raw records');
 }finally{delete context.settings;}
});
test('previously saved unversioned workplace break settings recalculate history without migration',()=>{
 const legacy={date:'2026-11-20',checkIn:'09:00',checkOut:'17:00',totalHours:7.5};
 const policy={hourlyRate:20,defaultBreakMode:'none'};context.settings=policy;context.row=legacy;
 try{
  assert.equal(vm.runInContext('normalizeShift(row)',context).totalHours,8);
  assert.equal(work.summarize(work.definitions[0],legacy,policy).amount,160);
  assert.equal(mobile.summarize({entries:[],jobs:{job:{shifts:[legacy],settings:policy}}},new Date('2026-11-22T18:00:00Z')).worked,8*3600);
  assert.deepEqual(policy,{hourlyRate:20,defaultBreakMode:'none'});assert.equal(legacy.totalHours,7.5);
 }finally{delete context.settings;}
});
