const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),importer=require('../shift-import.js');
test('minimal dates and times, year overrides, commas, AM/PM and overnight ranges',()=>{
 const rows=importer.parse('\uFEFF11/23 9-17\r\n11/24, 09:30, 17:15\n2027-01-05 9am-5pm\n11/25 22:00-06:00\n11/26/2028 12am-12pm',2026);
 assert.deepEqual(rows[0],{date:'2026-11-23',checkIn:'09:00',checkOut:'17:00'});assert.equal(rows[1].checkIn,'09:30');assert.equal(rows[2].date,'2027-01-05');assert.equal(rows[2].checkOut,'17:00');assert.equal(rows[3].checkOut,'06:00');assert.equal(rows[4].checkIn,'00:00');
});
test('malformed lines, impossible dates, duplicate days, equal times and oversize files fail atomically',()=>{
 for(const text of ['', '11/23 24:00-17:00','11/23 09:60-17:00','11/23 0am-5pm','11/23 9-9','2/29 9-17','11/31 9-17','11/23 9-17\n11/23 10-18','11/23 9-17\nwrong','x'.repeat(100001)])assert.throws(()=>importer.parse(text,2026));
 assert.throws(()=>importer.parse('11/23 9-17\nwrong',2026),/2번째 줄/);
 assert.equal(importer.parse('2/29 9-17',2028)[0].date,'2028-02-29');
});
test('at most 200 complete days and existing dates cannot be overwritten',()=>{
 const lines=Array.from({length:201},(_,i)=>new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10)+' 09:00-17:00');assert.equal(importer.parse(lines.slice(0,200).join('\n')).length,200);assert.throws(()=>importer.parse(lines.join('\n')),/200일/);
 const rows=importer.parse('11/23 9-17',2026);assert.throws(()=>importer.ensureNew(rows,[{id:'legacy',date:'2026-11-23'}]),/덮어쓰지/);assert.doesNotThrow(()=>importer.ensureNew(rows,[{date:'2026-11-24'}]));
});
test('imported shifts reuse existing break and holiday defaults',()=>{
 const source=fs.readFileSync(require.resolve('../app.js'),'utf8'),context=vm.createContext({Date});
 for(const name of ['toMinutes','computeShiftDurationHours','computeBreakHours','computeTotalHours','normalizeShift']){const start=source.indexOf('function '+name+'('),end=source.indexOf('\n}\n',start)+2;vm.runInContext(source.slice(start,end),context);}
 for(const [range,breakHours,totalHours] of [['09:00-14:00',0,5],['09:00-14:30',.5,5],['22:00-06:00',.5,7.5]]){const row=importer.parse('11/23 '+range,2026)[0];context.row=row;const shift=vm.runInContext('normalizeShift(row)',context);assert.equal(shift.breakHours,breakHours);assert.equal(shift.totalHours,totalHours);assert.equal(shift.isHoliday,false);assert.equal(shift.note,'');}
});
