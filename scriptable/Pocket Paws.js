// Pocket Paws: install this ONE file in Scriptable.
// Small: todo-today. Medium: budget-month, work-week. Large: todo-month. Run in app to connect.
const WorkProfile=(()=>{const module={exports:{}};
(function(root){
    const legacy = [
        {id:'booster',name:'Booster Juice',tips:true,suffix:'',color:'#8052ae'},
        {id:'iron',name:'Iron peak Auto Repair',tips:false,suffix:'IronPeak',color:'#27744f'}
    ];
    const colors=['#27744f','#8052ae','#367aa0','#ae485b','#946319'];
    function validate(profile){
        if(profile?.version!==1||!Array.isArray(profile.jobs)||profile.jobs.length<1||profile.jobs.length>10)throw Error('Invalid workplace profile.');
        const ids=new Set(),suffixes=new Set();
        const jobs=profile.jobs.map((job,index)=>{
            const builtIn=legacy.find(item=>item.id===job.id);
            if(typeof job.id!=='string'||!/^job_[a-z0-9]+$/.test(job.id)&&!builtIn||ids.has(job.id)
                ||job.suffix!==(builtIn?builtIn.suffix:'Job_'+job.id.slice(4))||suffixes.has(job.suffix)
                ||typeof job.name!=='string'||!job.name.trim()||job.name.trim().length>80||typeof job.tips!=='boolean')throw Error('Invalid workplace.');
            ids.add(job.id);suffixes.add(job.suffix);
            return {id:job.id,name:job.name.trim(),tips:job.tips,suffix:job.suffix,color:/^#[0-9a-f]{6}$/i.test(job.color||'')?job.color:colors[index%colors.length]};
        });
        return {version:1,jobs};
    }
    async function load(owner){
        const doc=await owner.collection('weeklyWorkMeta').doc('jobs').get({source:'server'});
        if(doc.exists)return validate(doc.data());
        // Only remote evidence counts for a signed-in account; never import another user's local cache.
        for(const job of legacy){
            const settings=await owner.collection('weeklyWorkMeta').doc('settings'+job.suffix).get({source:'server'});
            if(settings.exists)return {version:1,jobs:legacy.map(job=>({...job}))};
            for(const name of ['weeklyWorkShifts','weeklyWorkPayouts']){
                const rows=await owner.collection(name+job.suffix).limit(1).get({source:'server'});
                if(!rows.empty&&rows.docs.length)return {version:1,jobs:legacy.map(job=>({...job}))};
            }
        }
        return null;
    }
    const api={legacy,colors,validate,load};
    if(typeof module!=='undefined')module.exports=api;else root.WorkProfile=api;
})(globalThis);

return module.exports;})();
const WorkWidgetData=(()=>{const module={exports:{}};
(function (root) {
    const definitions = [
        { id: 'booster', name: 'Booster Juice', suffix: '' },
        { id: 'iron', name: 'Iron Peak Auto Repair', suffix: 'IronPeak' }
    ];
    function minutes(value) {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value || '')) return null;
        return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
    }
    function summarize(definition, shift, settings = {}) {
        const base = { id: definition.id, name: definition.name, checkIn: shift?.checkIn || '', checkOut: shift?.checkOut || '', hours: 0, amount: 0, status: 'off' };
        if (!shift || (!base.checkIn && !base.checkOut)) return base;
        const start = minutes(base.checkIn), end = minutes(base.checkOut);
        if (start === null || end === null) return { ...base, status: 'incomplete' };
        const duration = Number((((end - start + 1440) % 1440) / 60).toFixed(2));
        const mode=Number(shift.breakPolicyVersion||0)<Number(settings.breakPolicyVersion??(settings.defaultBreakMode?1:0))?settings.defaultBreakMode:shift.breakMode;
        const breakHours=mode==='none'?0:mode==='30min'?0.5:duration>=5.5?0.5:0;
        const hours = Math.max(0, Number((duration - breakHours).toFixed(2)));
        const rate = Number(settings.hourlyRate ?? 15);
        const multiplier = shift.isHoliday ? Number(settings.holidayMultiplier ?? 1.5) : 1;
        if (!Number.isFinite(rate) || rate < 0 || !Number.isFinite(multiplier) || multiplier < 1) throw Error('Invalid pay settings. Check both jobs before exporting.');
        return { ...base, hours, amount: Number((hours * rate * multiplier).toFixed(2)), status: 'scheduled' };
    }
    function dateKey(date) {
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    }
    function buildSnapshot(records, now = new Date()) {
        const days = Array.from({ length: 32 }, (_, index) => {
            const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + index - 1);
            const key = dateKey(date);
            return { date: key, jobs: (records.workDefinitions || definitions).map(def => {
                const data = records[def.id];
                if (!data) throw Error(`Missing ${def.name} data. Please retry.`);
                return summarize(def, data.shifts.find(shift => shift.date === key), data.settings);
            }) };
        });
        return { version: 1, isSample: false, generatedAt: now.toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, days };
    }
    function displayTime(time) {
        const value = minutes(time);
        if (value === null) return time;
        const hour = Math.floor(value / 60);
        return `${hour % 12 || 12}:${String(value % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
    }
    const api = { definitions, summarize, buildSnapshot, dateKey, displayTime };
    if (typeof module !== 'undefined') module.exports = api;
    else root.WorkWidgetData = api;
})(globalThis);

return module.exports;})();
const PlannerModel=(()=>{const module={exports:{}};
(function(root){
    const dateKey = date => date.toISOString().slice(0,10);
    const make = (year,month,day) => new Date(Date.UTC(year,month-1,day,12));
    const shift = (date,days) => new Date(+date+days*86400000);
    const monday = (year,month,n) => { const d=make(year,month,1);return shift(d,(8-d.getUTCDay())%7+7*(n-1)); };
    function easter(year){
        const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
        const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
        const n=h+l-7*m+114;return make(year,Math.floor(n/31),n%31+1);
    }
    // Alberta Employment Standards general holidays, not federal/public-service substitutes.
    function holidays(year){
        const rows=[];const add=(date,name,optional=false)=>rows.push({date:dateKey(date),name,optional});
        add(make(year,1,1),"New Year's Day");add(monday(year,2,3),'Alberta Family Day');
        const spring=easter(year);add(shift(spring,-2),'Good Friday');
        const may=make(year,5,24);add(shift(may,-((may.getUTCDay()+6)%7)),'Victoria Day');
        const canada=make(year,7,1);add(shift(canada,canada.getUTCDay()===0?1:0),'Canada Day');
        add(monday(year,9,1),'Labour Day');add(monday(year,10,2),'Thanksgiving Day');
        add(make(year,11,11),'Remembrance Day');add(make(year,12,25),'Christmas Day');
        add(shift(spring,1),'Easter Monday',true);add(monday(year,8,1),'Heritage Day',true);
        add(make(year,9,30),'National Day for Truth and Reconciliation',true);add(make(year,12,26),'Boxing Day',true);
        return rows.sort((a,b)=>a.date.localeCompare(b.date));
    }
    function validDate(value){return /^\d{4}-\d{2}-\d{2}$/.test(value||'') && !isNaN(Date.parse(value)) && dateKey(new Date(value+'T12:00:00Z'))===value;}
    function occurs(routine,date){
        if(!validDate(date)||!validDate(routine.startDate)||date<routine.startDate)return false;
        if(routine.endDate&&(!validDate(routine.endDate)||date>routine.endDate))return false;
        const day=new Date(date+'T12:00:00Z'),start=new Date(routine.startDate+'T12:00:00Z');
        const frequency=routine.frequency||'weekly';
        if(frequency==='daily')return true;
        if(frequency==='yearly')return date.slice(5)===routine.startDate.slice(5);
        if(frequency==='monthly'){
            const last=new Date(Date.UTC(day.getUTCFullYear(),day.getUTCMonth()+1,0)).getUTCDate();
            return (routine.monthDays||[]).includes(day.getUTCDate()) || (routine.lastDay===true&&day.getUTCDate()===last);
        }
        if(!['weekly','biweekly'].includes(frequency)||!Array.isArray(routine.weekdays)||!routine.weekdays.includes(day.getUTCDay()))return false;
        // Two-week cycles start on the saved start date, using date-only UTC math across DST.
        return frequency==='weekly'||Math.floor((day-start)/86400000/7)%2===0;
    }
    function repeatLabel(routine){
        const frequency=routine.frequency||'weekly',names=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
        if(frequency==='daily')return 'Every day';
        if(frequency==='yearly')return 'Every year · '+routine.startDate.slice(5);
        if(frequency==='monthly')return 'Every month · '+[...(routine.monthDays||[]),...(routine.lastDay?['Last day']:[])].join(', ');
        return (frequency==='biweekly'?'Every 2 weeks':'Every week')+' · '+(routine.weekdays||[]).map(day=>names[day]).join(', ');
    }
    function scheduleKey(routine){
        const frequency=routine.frequency||'weekly';
        const values=items=>[...new Set(items||[])].sort((a,b)=>a-b);
        return JSON.stringify([routine.startDate,routine.endDate||'',frequency,
            ['weekly','biweekly'].includes(frequency)?values(routine.weekdays):[],
            frequency==='monthly'?values(routine.monthDays):[],frequency==='monthly'&&routine.lastDay===true]);
    }
    function editRoutine(previous,next,today){
        if(!validDate(today))throw Error('Invalid edit date');
        const changed=scheduleKey(previous)!==scheduleKey(next);
        return {...next,...(previous.scheduleFrom?{scheduleFrom:previous.scheduleFrom}:{}),
            scheduleVersion:Number(previous.scheduleVersion||0)+(changed?1:0),
            ...(changed?{scheduleFrom:today}:{})};
    }
    function dayItems(tasks,routines,checks,date){
        const result=tasks.filter(t=>t.date===date).map(t=>({...t,kind:'task'}));
        for(const routine of routines){
            const overrides=checks.filter(c=>c.routineId===routine.id);
            const active=check=>Number(check.scheduleVersion||0)===Number(routine.scheduleVersion||0);
            const allowed=!routine.scheduleFrom||date>=routine.scheduleFrom;
            const add=(occurrenceDate,completed)=>result.push({...routine,kind:'routine',date,occurrenceDate,completed});
            // Completed occurrences are history, independent of the current repeat rule.
            for(const check of overrides){
                if(check.completed===true&&(check.movedDate||check.date)===date)add(check.date,true);
            }
            const current=overrides.find(c=>c.date===date&&(c.completed===true||active(c)));
            if(allowed&&occurs(routine,date)&&!current?.completed&&(!current?.movedDate||current.movedDate===date))add(date,false);
            for(const check of overrides){
                if(allowed&&active(check)&&!check.completed&&check.movedDate===date&&check.date!==date)add(check.date,false);
            }
        }
        return result;
    }
    const datedCollections=[
        ['personalTasks','date'],
        ['personalRoutineChecks','date'],
        ['personalRoutineChecks','movedDate']
    ];
    // A check can match both date queries; keep one copy of each document.
    const mergeChecks=(byOriginal,byDestination)=>[...new Map([...byDestination,...byOriginal].map(check=>[check.id,check])).values()];
    const api={holidays,validDate,occurs,dayItems,repeatLabel,editRoutine,datedCollections,mergeChecks};if(typeof module!=='undefined')module.exports=api;else root.PlannerModel=api;
})(globalThis);

return module.exports;})();
const MobileModel=(()=>{const module={exports:{}};
(function (root) {
    const zone = 'America/Edmonton';
    const instants = new Map();
    function dayKey(date) {
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
        const get = key => parts.find(p => p.type === key).value;
        return `${get('year')}-${get('month')}-${get('day')}`;
    }
    function nextDay(key, offset = 1) {
        const date = new Date(key + 'T12:00:00Z'); date.setUTCDate(date.getUTCDate() + offset);
        return date.toISOString().slice(0, 10);
    }
    function monthRange(now=new Date()) {
        const start=dayKey(now).slice(0,7)+'-01';
        const end=new Date(start+'T12:00:00Z');
        end.setUTCMonth(end.getUTCMonth()+1);
        return {start,end:end.toISOString().slice(0,10)};
    }
    function instant(key, time = '00:00') {
        const cacheKey = key + ' ' + time;
        if (instants.has(cacheKey)) return instants.get(cacheKey);
        const target = Date.parse(`${key}T${time}:00Z`);
        let value = target;
        for (let i = 0; i < 3; i++) {
            const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(value);
            const get = key => parts.find(p => p.type === key).value;
            const represented = Date.parse(`${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}Z`);
            value += target - represented;
        }
        if (instants.size >= 4096) instants.clear();
        instants.set(cacheKey, value);
        return value;
    }
    function summarize(data, now = new Date()) {
        const today = dayKey(now), month = today.slice(0, 7);
        let spent = 0, earned = 0;
        for (const row of data.entries) {
            if (!row.date?.startsWith(month + '-') || row.date.length !== 10 || !Number.isFinite(row.amount) || row.amount <= 0) continue;
            if (row.type === 'income') earned += Math.round(row.amount * 100);
            else spent += Math.round(row.amount / (row.isShared ? 2 : 1) * 100);
        }
        const monthStart = instant(month + '-01');
        const monthEndDate = new Date(month + '-01T12:00:00Z'); monthEndDate.setUTCMonth(monthEndDate.getUTCMonth() + 1);
        const monthEnd = instant(monthEndDate.toISOString().slice(0, 10));
        const spans = [];
        for (const record of Object.values(data.jobs)) {
            for (const row of record.shifts) {
                if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.checkIn || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.checkOut || '')) continue;
                let start = instant(row.date, row.checkIn);
                let end = instant(row.checkOut < row.checkIn ? nextDay(row.date) : row.date, row.checkOut);
                const mode=Number(row.breakPolicyVersion||0)<Number(record.settings?.breakPolicyVersion??(record.settings?.defaultBreakMode?1:0))?record.settings.defaultBreakMode:row.breakMode;
                if (mode==='30min'||mode!=='none'&&end-start>=5.5*3600000) end-=Math.min(1800000,Math.max(0,end-start));
                start = Math.max(start, monthStart); end = Math.min(end, monthEnd);
                if (end > start) spans.push([start, end]);
            }
        }
        spans.sort((a, b) => a[0] - b[0]);
        const merged = [];
        for (const span of spans) {
            const last = merged.at(-1);
            if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
            else merged.push([...span]);
        }
        const worked = merged.reduce((sum, [start, end]) => sum + Math.max(0, Math.min(+now, end) - start) / 1000, 0);
        const required = Math.max(0, spent - earned) / 100 / 15 * 3600;
        return { today, month, spent: spent / 100, earned: earned / 100, worked, required,
            remaining: Math.max(0, required - worked), fraction: required ? Math.min(1, worked / required) : 1,
            active: merged.some(([start, end]) => start <= +now && +now < end) };
    }
    function duration(seconds) {
        const total = Math.max(0, Math.ceil(seconds));
        return `${Math.floor(total / 3600)}:${String(Math.floor(total / 60) % 60).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    }
    const api = { zone, dayKey, nextDay, monthRange, instant, summarize, duration };
    if (typeof module !== 'undefined') module.exports = api; else root.MobileModel = api;
})(globalThis);

return module.exports;})();
const ExpectedBudget=(()=>{const module={exports:{}};
(function(root){
    const definitions=[
        ['groceries','장보기',[],[['식료품·마트',350],['편의점·간식',30],['커피캡슐·음료재료',40]]],
        ['dining','외식,카페,배달',['외식'],[['외식·식당',360],['카페·디저트',80],['배달',60]]],
        ['household','생활용품',[],[['생필품·소모품',70],['주방·집안용품',50]]],
        ['shopping','개인쇼핑',['쇼핑'],[['의류·패션잡화',120],['뷰티·화장품',100],['취미·디지털',50],['반려동물·수족관',50],['일반쇼핑·기타',130]]],
        ['transport','택시,기타',['택시'],[['Uber·Lyft',200],['교통 외 기타',30]]],
        ['special','여행·특별지출',[],[['여행·숙박·관광',150],['가구·고가 구매',100],['행정·일회성 비용',30]]]
    ];
    const key=value=>String(value||'').trim().toLocaleLowerCase();
    const cents=value=>Math.round(Number(value)*100);
    const template=definitions.map(([id,label,aliases,children])=>({id:'ee_'+id,label,aliases,amount:children.reduce((sum,row)=>sum+row[1],0),subcategories:children.map(([label,amount],i)=>({id:'ee_'+id+'_'+i,label,amount,archived:false}))}));
    function canonical(label){const match=template.find(item=>[item.label,...item.aliases].some(name=>key(name)===key(label)));return key(match?.label||label);}
    const hierarchical=plan=>plan.type==='expected'&&Array.isArray(plan.subcategories);
    const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value);
    function deletionDay(now=new Date()){
        const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Edmonton',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
        const part=type=>parts.find(value=>value.type===type).value;
        return part('year')+'-'+part('month')+'-'+part('day');
    }
    // A budget remains in reports for periods that began before it was retired.
    const retired=(item,periodStart)=>!!item.deleted&&!(validDay(periodStart)&&validDay(item.deletedOn)&&periodStart<item.deletedOn);
    function children(plan){
        const seen=new Set(),names=new Set();
        if(plan.subcategories&&(!Array.isArray(plan.subcategories)||plan.subcategories.length>100))throw Error('Use at most 100 subcategories per parent.');
        return (plan.subcategories||[]).map(child=>{
            if(!child||typeof child.id!=='string'||!child.id||child.id.length>120||seen.has(child.id)||typeof child.label!=='string'||!child.label.trim()||child.label.trim().length>80||!Number.isFinite(Number(child.amount))||Number(child.amount)<0||!Number.isSafeInteger(cents(child.amount)))throw Error('Invalid EE subcategory. Reload or review the budget data.');
            if(!child.archived&&!child.deleted&&names.has(key(child.label)))throw Error('Active subcategory names must be unique within their parent.');
            if(child.id==='__unclassified__'||key(child.label)==='미분류')throw Error('미분류 is reserved for unassigned transactions and has no budget.');
            if(!child.archived&&!child.deleted)names.add(key(child.label));
            seen.add(child.id);return {id:child.id,label:child.label.trim(),amount:cents(child.amount)/100,archived:child.archived===true,...(child.deleted?{deleted:true,...(validDay(child.deletedOn)?{deletedOn:child.deletedOn}:{})}:{})};
        });
    }
    function budget(plan,periodStart){
        if(retired(plan,periodStart))return 0;
        if(hierarchical(plan))return children(plan).filter(child=>!child.archived&&!retired(child,periodStart)).reduce((sum,child)=>sum+cents(child.amount),0)/100;
        return Number((plan.deleted?plan.previousAmount:plan.amount)||0);
    }
    function normalize(plan){return hierarchical(plan)?{...plan,subcategories:children(plan),amount:budget(plan)}:{...plan};}
    function resolve(entry,plans){
        if(entry.type!=='expense'||entry.sourceType!=='expected')return null;
        const direct=plans.find(plan=>String(plan.id)===String(entry.linkedPlanItemId));
        if(direct)return direct.type==='expected'?direct:null;
        const label=entry.linkedPlanItemLabel||entry.reason;
        const matches=plans.filter(plan=>plan.type==='expected'&&canonical(plan.label)===canonical(label));
        return matches.length===1?matches[0]:null;
    }
    function effective(entry){return cents(entry.isShared?Number((Number(entry.amount)/2).toFixed(2)):Number(entry.amount));}
    function breakdown(plan,entries,plans,periodStart){
        const rows=children(plan).map(child=>({...child,deleted:retired(child,periodStart),planned:retired(plan,periodStart)||child.archived||retired(child,periodStart)?0:child.amount,actual:0}));
        const unclassified={id:'__unclassified__',label:'미분류',planned:null,actual:0};let total=0;
        for(const entry of entries){
            if(resolve(entry,plans)?.id!==plan.id)continue;
            const value=effective(entry);total+=value;
            const row=rows.find(child=>child.id===entry.subcategoryId)||unclassified;row.actual+=value;
        }
        return {id:plan.id,label:plan.label,planned:budget(plan,periodStart),actual:total/100,children:[...rows,unclassified].map(row=>({...row,actual:row.actual/100}))};
    }
    function subcategoryLabel(entry,plans){
        if(entry.type!=='expense'||entry.sourceType!=='expected')return '';
        const parent=resolve(entry,plans),child=parent&&children(parent).find(child=>child.id===entry.subcategoryId);
        if(child)return child.label+(retired(child,entry.date)||retired(parent,entry.date)?' (삭제됨)':child.archived?' (이전 분류)':'');
        return entry.subcategoryId&&entry.subcategoryLabel?entry.subcategoryLabel+' (확인 필요)':'미분류';
    }
    function deletionBlockReason(plan,entries,plans){
        if(!plan)return '';
        if(plan.type==='expected'||plan.type==='fixed')return '';
        const referenced=entries.some(entry=>String(entry.linkedPlanItemId||'')===String(plan.id)||entry.sourceType===plan.type&&key(entry.linkedPlanItemLabel||entry.reason)===key(plan.label));
        return referenced?'This budget is referenced by historical transactions and cannot be deleted.':'';
    }
    // Keep a non-selectable historical record instead of orphaning existing transaction IDs.
    function removeParent(plan,deletedOn=deletionDay()){
        return {...plan,deleted:true,deletedOn,previousAmount:budget(plan),amount:0,
            ...(Array.isArray(plan.subcategories)?{subcategories:children(plan).map(child=>child.deleted?child:{...child,deleted:true,deletedOn})}:{})};
    }
    function allocate(children,total){
        const target=cents(total),weight=children.reduce((sum,child)=>sum+cents(child.amount),0);
        const parts=children.map((child,index)=>({index,value:Math.floor(target*cents(child.amount)/weight),remainder:(target*cents(child.amount))%weight}));
        let left=target-parts.reduce((sum,part)=>sum+part.value,0);
        for(const part of [...parts].sort((a,b)=>b.remainder-a.remainder||a.index-b.index)){if(left-->0)part.value++;}
        return children.map((child,index)=>({...child,amount:parts[index].value/100}));
    }
    function preview(plans){return template.map(item=>{
        const matches=plans.filter(plan=>plan.type==='expected'&&canonical(plan.label)===canonical(item.label));
        return {template:item,existing:matches.length===1?matches[0]:null,conflict:matches.length>1};
    });}
    function applyTemplate(plans,choices={}){
        const previewRows=preview(plans);if(previewRows.some(row=>row.conflict))throw Error('Duplicate or ambiguous EE parents. Review them before applying the template.');
        return previewRows.map(({template:item,existing})=>{
            if(!existing&&plans.some(plan=>String(plan.id)===item.id))throw Error('A template ID is already used by another budget. Review it first.');
            if(existing&&hierarchical(existing))return normalize(existing);
            const keep=existing&&choices[item.id]!=='recommended';
            const subcategories=allocate(item.subcategories,keep?existing.amount:item.amount);
            return normalize({...existing,id:existing?.id||item.id,type:'expected',label:item.label,subcategories});
        });
    }
    const api={template,canonical,hierarchical,children,budget,normalize,resolve,effective,breakdown,subcategoryLabel,deletionBlockReason,removeParent,preview,applyTemplate,retired,deletionDay};
    if(typeof module!=='undefined')module.exports=api;else root.ExpectedBudget=api;
})(globalThis);

return module.exports;})();
const MobileBudget=(()=>{const module={exports:{}};
const require=id=>{if(id==='../ee-model.js')return ExpectedBudget;if(id==='./model.js')return MobileModel;throw Error('Unknown bundled dependency');};
(function(root){
    const ee=typeof module!=='undefined'?require('../ee-model.js'):root.ExpectedBudget;
    const model=typeof module!=='undefined'?require('./model.js'):root.MobileModel;
    function summarize(plans,entries,now=new Date()){
        const today=model.dayKey(now),month=today.slice(0,7);
        const groups=['fixed','expected'].map(type=>({type,budget:0,spent:0}));
        for(const plan of plans){
            if(ee.retired(plan,month+'-01'))continue;
            const group=groups.find(group=>group.type===(plan.type||'expected'));
            if(!group)continue;
            const amount=ee.budget({...plan,type:plan.type||'expected'},month+'-01');
            if(!Number.isFinite(amount)||amount<0)throw Error('Invalid budget');
            group.budget+=Math.round(amount*100);
        }
        for(const entry of entries){
            if(entry.type!=='expense'||!/^\d{4}-\d{2}-\d{2}$/.test(entry.date||'')||!entry.date.startsWith(month+'-')||entry.date>today)continue;
            const instant=Date.parse(entry.date+'T12:00:00Z');
            if(!Number.isFinite(instant)||new Date(instant).toISOString().slice(0,10)!==entry.date)continue;
            if(!Number.isFinite(entry.amount)||entry.amount<=0)continue;
            const group=groups.find(group=>group.type===(entry.sourceType||'expected'));
            // Count each transaction once, including unclassified and historical categories.
            if(group)group.spent+=ee.effective(entry);
        }
        const finish=group=>({...group,budget:group.budget/100,spent:group.spent/100,remaining:(group.budget-group.spent)/100,ratio:group.budget?Math.min(1,group.spent/group.budget):group.spent?1:0});
        return {month,groups:groups.map(finish),...finish(groups.reduce((total,group)=>({budget:total.budget+group.budget,spent:total.spent+group.spent}),{budget:0,spent:0}))};
    }
    const api={summarize};if(typeof module!=='undefined')module.exports=api;else root.MobileBudget=api;
})(globalThis);

return module.exports;})();
const Core=(()=>{const module={exports:{}};
(function(root){
    function decode(value){
        if(!value)return null;
        if('stringValue' in value)return value.stringValue;
        if('booleanValue' in value)return value.booleanValue;
        if('integerValue' in value)return Number(value.integerValue);
        if('doubleValue' in value)return Number(value.doubleValue);
        if('arrayValue' in value)return (value.arrayValue.values||[]).map(decode);
        if('mapValue' in value)return fields(value.mapValue.fields);
        return null;
    }
    function fields(value={}){return Object.fromEntries(Object.entries(value).map(([key,value])=>[key,decode(value)]));}
    async function list(get,base,collection){
        let token='',rows=[];const seen=new Set();
        do{
            const page=await get(`${base}/${collection}?pageSize=300${token?'&pageToken='+encodeURIComponent(token):''}`);
            for(const doc of page.documents||[])rows.push({...fields(doc.fields),id:decodeURIComponent(doc.name.split('/').pop())});
            token=page.nextPageToken||'';
            if(token&&seen.has(token)||rows.length>30000)throw Error('data');
            seen.add(token);
        }while(token);
        return rows;
    }
    function today(work,planner,date,data,kind){
        if(kind==='work')return [...(data.workDefinitions||work.definitions)].sort((a,b)=>Number(b.id==='iron')-Number(a.id==='iron')).map(def=>{
            const record=data[def.id];
            if(!record)throw Error('data');
            return work.summarize(def,record.shifts.find(s=>s.date===date),record.settings);
        });
        const categories=data.categories||[];
        const daily=categories.find(c=>c.id==='__daily__'||c.name==='일상');
        const legacy={'#367aa0':'#479ee8','#8050ad':'#a18ae5','#28745c':'#53bca5','#ae485b':'#ee8194','#946319':'#efa36f','#b46842':'#efa36f','#637649':'#53bca5','#5867a6':'#a18ae5'};
        return planner.dayItems(data.tasks,data.routines,data.checks,date).map(item=>{
            const category=categories.find(c=>c.id===item.categoryId)||daily;
            const raw=category?.color;
            const color=legacy[raw]||(/^#[0-9a-f]{6}$/i.test(raw||'')?raw:'#479ee8');
            return {...item,categoryName:category?.name||'일상',categoryColor:color};
        })
            .sort((a,b)=>Number(!!a.completed)-Number(!!b.completed)||a.title.localeCompare(b.title));
    }
    function compactTime(time){
        const [hour,minute]=time.split(':').map(Number);
        return String(hour%12||12)+(minute?':'+String(minute).padStart(2,'0'):'')+(hour<12?'a':'p');
    }
    function month(work,planner,date,data,kind="both",period="month"){
        const key=date.slice(0,7),[year,m]=key.split('-').map(Number);
        const offset=(new Date(Date.UTC(year,m-1,1)).getUTCDay()+6)%7;
        const count=new Date(Date.UTC(year,m,0)).getUTCDate();
        const anchor=new Date(date+'T12:00:00Z');
        anchor.setUTCDate(anchor.getUTCDate()-3);
        const days=Array.from({length:period==='week'?7:count},(_,i)=>{
            const cursor=new Date(anchor);cursor.setUTCDate(cursor.getUTCDate()+i);
            const day=period==='week'?cursor.toISOString().slice(0,10):key+'-'+String(i+1).padStart(2,'0');
            const shifts=kind==='todo'?[]:today(work,planner,day,data,'work').filter(job=>job.status!=='off').map(job=>({
                title:job.status==='incomplete'?'Time missing':(compactTime(job.checkIn).slice(-1)===compactTime(job.checkOut).slice(-1)?compactTime(job.checkIn).slice(0,-1):compactTime(job.checkIn))+'–'+compactTime(job.checkOut),
                color:(data.workDefinitions||work.definitions).find(def=>def.id===job.id)?.color||(job.id==='iron'?'#27744f':'#8052ae'),kind:'work',completed:false
            }));
            const tasks=kind==='work'?[]:today(work,planner,day,data,'todo').map(item=>({title:item.title,color:item.categoryColor,kind:'todo',completed:!!item.completed}));
            const entries=[...shifts,...tasks];
            return {date:day,entries:entries.slice(0,8),total:entries.length};
        });
        return {month:key,period,kind,offset:period==='week'?0:offset,weeks:period==='week'?1:Math.ceil((offset+count)/7),days};
    }
    function nextRefresh(model,now=new Date(),minutes=5){
        const midnight=model.instant(model.nextDay(model.dayKey(now)));
        return new Date(Math.min(+now+minutes*60000,midnight+1000));
    }
    const api={decode,fields,list,today,month,nextRefresh};if(typeof module!=='undefined')module.exports=api;else root.ScriptableCore=api;
})(globalThis);

return module.exports;})();
const pairCrypto=(()=>{const module={exports:{}};
// Runs in a local WebView only, never in the widget's network context.
async function pocketPairing(action,input){
    const from64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
    const to64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
    if(action==='create'){
        const key=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
        return {privateKey:await crypto.subtle.exportKey('jwk',key.privateKey),publicKey:to64(await crypto.subtle.exportKey('raw',key.publicKey))};
    }
    const key=await crypto.subtle.importKey('jwk',input.privateKey,{name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);
    const peer=await crypto.subtle.importKey('raw',from64(input.key),{name:'ECDH',namedCurve:'P-256'},false,[]);
    const secret=await crypto.subtle.deriveBits({name:'ECDH',public:peer},key,256);
    const hash=await crypto.subtle.digest('SHA-256',secret);
    const aes=await crypto.subtle.importKey('raw',hash,'AES-GCM',false,['decrypt']);
    const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(input.nonce)},aes,from64(input.data));
    const result=JSON.parse(new TextDecoder().decode(clear));
    if(typeof result.uid!=='string'||!result.uid||result.uid.length>128||typeof result.refreshToken!=='string'||!result.refreshToken)throw Error('credentials');
    return result;
}
if(typeof module!=='undefined')module.exports=pocketPairing;

return module.exports;})();
const drawMonthCalendar=(()=>{const module={exports:{}};
// Draw fixed calendar cells so long titles never resize adjacent dates.
function drawMonthCalendar(snapshot,width=330,canvasHeight=320){
    const ctx=new DrawContext();ctx.size=new Size(width,canvasHeight);ctx.opaque=false;ctx.respectScreenScale=true;
    const {days,offset,weeks}=snapshot.calendar;
    const cell=width/7;
    function ink(value,x,y,width,size,color,bold=false){
        ctx.setTextColor(new Color(color));ctx.setFont(bold?Font.boldSystemFont(size):Font.systemFont(size));
        ctx.drawTextInRect(value,new Rect(x,y,width,size+4));
    }
    function shorten(value,width,size){
        let used=0,out='';const chars=Array.from(String(value));
        if(chars.reduce((sum,c)=>sum+(c.codePointAt(0)>255?1:.58)*size,0)<=width)return String(value);
        const max=width-size;
        for(const c of chars){const step=(c.codePointAt(0)>255?1:.58)*size;if(used+step>max)return out+'…';used+=step;out+=c;}
        return out;
    }
    const reference=snapshot.calendar.period==='week';
    if(reference){
        const weekly=snapshot.calendar.period==='week';
        const heading=30,weekdaysY=heading+2,gridTop=heading+21;
        const rowHeight=(canvasHeight-gridTop)/(weekly?1:weeks);
        function pill(x,y,w,h,color){
            const r=Math.min(4,h/2);ctx.setFillColor(new Color(color));
            ctx.fillRect(new Rect(x+r,y,w-2*r,h));ctx.fillRect(new Rect(x,y+r,w,h-2*r));
            for(const [cx,cy] of [[x,y],[x+w-2*r,y],[x,y+h-2*r],[x+w-2*r,y+h-2*r]])ctx.fillEllipse(new Rect(cx,cy,2*r,2*r));
        }
        function centered(value,x,y,w,size,color,bold=true){
            ctx.setTextAlignedCenter();ink(value,x,y,w,size,color,bold);ctx.setTextAlignedLeft();
        }
        const monthLabel=Number(snapshot.day.slice(5,7))+'월 '+Number(snapshot.day.slice(-2))+'일';
        centered(monthLabel,0,0,width,19,'#304b32');
        // A small pond-green mark keeps the calendar tied to the frog theme.
        pill(3,5,14,12,'#b5ce82');ctx.setFillColor(new Color('#b5ce82'));
        ctx.fillEllipse(new Rect(3,2,6,6));ctx.fillEllipse(new Rect(11,2,6,6));
        ctx.setFillColor(new Color('#172019'));ctx.fillEllipse(new Rect(5,4,2,2));ctx.fillEllipse(new Rect(13,4,2,2));
        const weekday=day=>new Date(day.date+'T12:00:00Z').getUTCDay();
        const dayColor=day=>weekday(day)===6?'#368ac5':weekday(day)===0?'#c5596b':'#526a49';
        days.forEach((day,col)=>centered(['일','월','화','수','목','금','토'][weekday(day)],col*cell,weekdaysY,cell,10,dayColor(day)));
        days.forEach((day,index)=>{
            const position=weekly?index:index+offset,col=position%7,row=weekly?0:Math.floor(position/7),x=col*cell,y=gridTop+row*rowHeight;
            const active=day.date===snapshot.day;
            if(active)pill(x+1,y-2,cell-2,rowHeight+1,'#dae8bc');
            if(active)pill(x+2,y,cell-4,15,'#5d7d3e');
            centered(String(Number(day.date.slice(-2))),x,y,cell,12,active?'#ffffff':dayColor(day));
            const entryHeight=snapshot.calendar.kind==='work'?27:12,entryGap=2,start=y+18;
            const slots=Math.max(1,Math.floor((rowHeight-18+entryGap)/(entryHeight+entryGap)));
            const shown=day.entries.slice(0,day.total>slots?Math.max(0,slots-1):slots);
            shown.forEach((entry,n)=>{
                const ey=start+n*(entryHeight+entryGap),color=entry.completed?'#55575b':entry.color;
                pill(x+1,ey,cell-2,entryHeight,color);
                const hex=color.replace('#',''),rgb=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16));
                const foreground=entry.completed?'#c8c8cc':(.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]>155?'#18221b':'#ffffff');
                if(entry.kind==='work'){
                    const times=entry.title.split('–');
                    // Repeat the suffix so each time is readable on its own line.
                    if(times.length===2&&!/[ap]$/.test(times[0]))times[0]+=times[1].slice(-1);
                    times.slice(0,2).forEach((time,i)=>centered(shorten(time,cell-5,10),x+2,ey+i*12,cell-4,10,foreground));
                }else ink(shorten(entry.title,cell-6,9),x+3,ey,cell-6,9,foreground,true);
            });
            if(day.total>shown.length)ink('+'+(day.total-shown.length),x+3,start+shown.length*(entryHeight+entryGap),cell-5,9,'#69765c');
        });
        return ctx.getImage();
    }
    function monthText(value,x,y,w,size,color,bold=false){
        ctx.setTextAlignedCenter();
        ctx.setTextColor(new Color(color));ctx.setFont(bold?Font.boldSystemFont(size):Font.systemFont(size));
        ctx.drawTextInRect(value,new Rect(x,y,w,size+4));
        ctx.setTextAlignedLeft();
    }
    function titleChars(value){
        if(typeof Intl.Segmenter==='function')return Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(String(value)),part=>part.segment);
        const chars=[];
        for(const char of Array.from(String(value))){
            const last=chars.length-1;
            if(last>=0&&(char==='\u200d'||chars[last].endsWith('\u200d')||/[\u0300-\u036f\ufe00-\ufe0f\u20e3\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]/u.test(char)
                ||(/^[\u{1f1e6}-\u{1f1ff}]$/u.test(chars[last])&&/^[\u{1f1e6}-\u{1f1ff}]$/u.test(char))))chars[last]+=char;
            else chars.push(char);
        }
        return chars;
    }
    function eventInk(color){
        const olive=[34,48,30];
        return '#'+[1,3,5].map((start,i)=>Math.round(parseInt(color.slice(start,start+2),16)*.38+olive[i]*.62).toString(16).padStart(2,'0')).join('');
    }
    function titleAdvance(char,size){
        if(/^[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff]/u.test(char))return size;
        return size*(char.codePointAt(0)>255?1.12:/[MWmw@%&]/.test(char)?1.05:/[A-Z]/.test(char)?.8:.72);
    }
    function titleLines(value,w,size){
        const chars=titleChars(value);
        let used=0,line='';
        for(const char of chars){
            const advance=titleAdvance(char,size);
            if(used+advance>w)break;
            line+=char;used+=advance;
        }
        return [line];
    }
    const monthTop=18,monthHeight=(canvasHeight-monthTop)/weeks;
    ['M','T','W','T','F','S','S'].forEach((day,col)=>monthText(day,col*cell,0,cell,11,col===5?'#368ac5':col===6?'#c5596b':'#526344',true));
    for(let index=0;index<days.length;index++){
        const day=days[index],position=index+offset,col=position%7,row=Math.floor(position/7),x=col*cell,y=monthTop+row*monthHeight;
        const isToday=day.date===snapshot.day;
        if(isToday){ctx.setFillColor(new Color('#dfe8bb'));ctx.fillRect(new Rect(x,y,cell-.5,monthHeight-.5));}
        monthText(String(Number(day.date.slice(-2))),x,y,cell,11,col===5?'#368ac5':col===6?'#c5596b':'#30422a',true);
        let used=0,shown=0;
        for(const entry of day.entries){
            const size=entry.kind==='work'?7.5:9;
            const lines=titleLines(entry.title,cell-.2,size),lineHeight=13,entryHeight=lines.length*lineHeight;
            if(15+used+entryHeight+2>monthHeight)break;
            const ey=y+15+used;
            ctx.setFillColor(new Color(entry.color,entry.completed?.10:.18));ctx.fillRect(new Rect(x+.1,ey+.25,cell-.2,entryHeight-.5));
            lines.forEach((line,lineIndex)=>{
                const ly=ey+lineIndex*lineHeight;
                monthText(line,x+.1,ly,cell-.2,size,entry.completed?'#4e5944':eventInk(entry.color),true);
                if(entry.completed){
                    const lineWidth=titleChars(line).reduce((sum,c)=>sum+titleAdvance(c,size),0);
                    ctx.setFillColor(new Color('#4e5944',.45));ctx.fillRect(new Rect(x+(cell-lineWidth)/2,ly+6.5,lineWidth,.5));
                }
            });
            used+=entryHeight;shown++;
        }
        if(day.total>shown)monthText('+'+(day.total-shown),x+cell-13,y+1,13,8,'#69765c');
    }
    return ctx.getImage();
}
if(typeof module!=='undefined')module.exports=drawMonthCalendar;

return module.exports;})();
const frogStamp=(()=>{const module={exports:{}};
// Small vector stamp based on the wide-smiling green frog mascot.
function frogStamp(tint='#a8c66a'){
    const c=new DrawContext();c.size=new Size(40,36);c.opaque=false;c.respectScreenScale=true;
    c.setFillColor(new Color(tint));
    c.fillEllipse(new Rect(2,9,36,26));c.fillEllipse(new Rect(3,1,12,17));c.fillEllipse(new Rect(25,1,12,17));
    c.setFillColor(new Color('#293721'));
    c.fillEllipse(new Rect(7,6,4,5));c.fillEllipse(new Rect(29,6,4,5));
    c.fillEllipse(new Rect(16,16,2.5,2.5));c.fillEllipse(new Rect(22,16,2.5,2.5));
    for(let i=0;i<=24;i++){const x=7+i,y=20+7*Math.sin(i/24*Math.PI);c.fillEllipse(new Rect(x,y,2,2));}
    return c.getImage();
}
if(typeof module!=='undefined')module.exports=frogStamp;

return module.exports;})();
const drawMoneyWidget=(()=>{const module={exports:{}};
// Fixed drawing bounds keep the expense budget widget readable at the Medium size.
function drawMoneyWidget(kind,snapshot,width,height,error){
    const ctx=new DrawContext();ctx.size=new Size(width,height);ctx.opaque=false;ctx.respectScreenScale=true;
    const sx=width/318,sy=height/138,scale=Math.min(sx,sy),state=snapshot.finance;
    const rect=(x,y,w,h)=>new Rect(x*sx,y*sy,w*sx,h*sy);
    const money=value=>new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD',currencyDisplay:'narrowSymbol'}).format(value);
    function label(value,x,y,w,size,color='#30422a',bold=false){
        value=String(value);
        const fitted=Math.min(size,w/Math.max(1,Array.from(value).reduce((sum,c)=>sum+(c.codePointAt(0)>255?1:.66),0)));
        ctx.setTextAlignedLeft();ctx.setTextColor(new Color(color));ctx.setFont(bold?Font.boldSystemFont(fitted*scale):Font.systemFont(fitted*scale));
        ctx.drawTextInRect(value,rect(x,y,w,size+4));
    }
    function tile(x,y,w,h,color){
        const r=7;ctx.setFillColor(new Color(color));
        ctx.fillRect(rect(x+r,y,w-2*r,h));ctx.fillRect(rect(x,y+r,w,h-2*r));
        for(const [a,b] of [[x,y],[x+w-2*r,y],[x,y+h-2*r],[x+w-2*r,y+h-2*r]])ctx.fillEllipse(rect(a,b,2*r,2*r));
    }
    label('고정 + 예상 지출',0,0,260,14,'#405d2d',true);
    label(state.month+' · CAD',0,21,260,9,'#69765c');
    ctx.drawImageInRect(frogStamp(),rect(293,0,24,22));
    const ink=state.remaining<0?'#ae4e50':'#405d2d';
    label(state.remaining<0?'이번 달 초과 지출':'이번 달 남은 예산',0,40,132,10,'#69765c',true);
    label(money(Math.abs(state.remaining)),0,59,132,28,ink,true);
    label('사용 '+money(state.spent),0,99,132,9,'#69765c');
    label('예산 '+money(state.budget),0,113,132,9,'#69765c');
    state.groups.forEach((group,index)=>{
        const y=37+index*45,x=145,w=173,color=group.remaining<0?'#ae4e50':'#587b38';
        tile(x,y,w,40,'#ffffff');
        label(group.type==='fixed'?'고정':'예상',x+9,y+5,33,10,'#30422a',true);
        label('사용 '+money(group.spent),x+46,y+4,w-55,12,'#30422a',true);
        label(money(Math.abs(group.remaining))+(group.remaining<0?' 초과':' 남음'),x+9,y+21,w-18,9,color);
        ctx.setFillColor(new Color('#e3ead5'));ctx.fillRect(rect(x+9,y+35,w-18,3));
        if(group.ratio>0){ctx.setFillColor(new Color(color));ctx.fillRect(rect(x+9,y+35,(w-18)*group.ratio,3));}
    });
    const updated=new Intl.DateTimeFormat('en-CA',{timeZone:MobileModel.zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(snapshot.updated));
    label(error?'오프라인 · '+updated+' 기준':updated+' 업데이트 · 월예산 기준',0,125,318,8,error?'#946319':'#69765c');
    return ctx.getImage();
}
if(typeof module!=='undefined')module.exports=drawMoneyWidget;

return module.exports;})();
const BASE='https://todo-ledger.web.app';
const API_KEY='AIzaSyC4i32hyIRXhib_keTTr9zSj3AOolasYLc';
const CREDENTIALS='pocket-paws-v1-account',PENDING='pocket-paws-v1-pairing';
const MODES=['todo-month','work-week','budget-month','todo-today'];
const isFinance=kind=>kind==='budget-month';
const isCalendar=kind=>['todo-month','work-week'].includes(kind);
const allowedSizes=kind=>kind==='todo-today'?['small']:isFinance(kind)?['medium']:kind.endsWith('-month')?['large']:kind.endsWith('-week')?['medium']:['small','medium'];
const contentKind=kind=>kind.split('-')[0];
function clearCaches(){for(const kind of [...MODES,'money-month','month','work','todo','work-month','todo-week'])forget('pocket-paws-cache-'+kind);}
function widgetDimensions(family){
    const width=typeof Device!=='undefined'?Device.screenSize().width:390;
    const sizes=width>=430?[364,382,170]:width>=414?[360,379,169]:width>=390?[338,354,158]:width>=375?[329,345,155]:[292,311,141];
    return {width:family==='small'?sizes[2]:sizes[0],height:family==='large'?sizes[1]:sizes[2]};
}
let stage='startup';
const read=key=>Keychain.contains(key)?JSON.parse(Keychain.get(key)):null;
const save=(key,value)=>Keychain.set(key,JSON.stringify(value));
const forget=key=>{if(Keychain.contains(key))Keychain.remove(key);};
async function cryptoCall(action,input={}){
    stage='crypto-'+action+'-load';
    const view=new WebView();
    await view.loadHTML('<!doctype html><meta charset="utf-8"><title>Local secure connection</title>','https://localhost/');
    // No website or third-party scripts ever receive the private key.
    view.shouldAllowRequest=()=>false;
    stage='crypto-'+action+'-support';
    const supported=await view.evaluateJavaScript('typeof crypto !== "undefined" && !!crypto.subtle',false);
    if(!supported)throw Error('WebCrypto unavailable');
    stage='crypto-'+action+'-evaluate';
    // WKWebView cannot bridge a Promise as the immediate evaluation result.
    // Send only JSON through completion and leave a plain null result behind.
    const result=await view.evaluateJavaScript(`(${pairCrypto.toString()})(${JSON.stringify(action)},${JSON.stringify(input)}).then(value=>completion(JSON.stringify({value})),error=>completion(JSON.stringify({error:['NotSupportedError','OperationError','SecurityError','DataError','TypeError','ReferenceError'].includes(error.name)?error.name:'CryptoError'}))); null;`,true);
    stage='crypto-'+action+'-decode';
    const answer=JSON.parse(result);
    if(answer.error){stage='crypto-'+action+'-'+answer.error;throw Error('pairing');}
    return answer.value;
}
async function connect(){
    const pair=await cryptoCall('create'),state=UUID.string();
    stage='save-pairing';
    save(PENDING,{...pair,state,created:Date.now()});
    const fragment='mode=scriptable&script='+encodeURIComponent(Script.name())+'&state='+encodeURIComponent(state)+'&key='+encodeURIComponent(pair.publicKey);
    stage='open-browser';
    await Safari.open(BASE+'/widget-connect.html#'+fragment);
}
async function acceptConnection(){
    stage='validate-callback';
    const pending=read(PENDING),q=args.queryParameters||{};
    if(!pending||q.state!==pending.state||Date.now()-pending.created>600000)throw Error('pairing');
    const account=await cryptoCall('decrypt',{privateKey:pending.privateKey,key:q.key,nonce:q.nonce,data:q.data});
    forget(PENDING);clearCaches();
    save(CREDENTIALS,{...account,connectionID:UUID.string()});
}
function requestError(scope,status){
    const auth=status===401||status===403||(scope==='TOKEN'&&status===400);
    return Object.assign(Error(auth?'auth':'network'),{diagnostic:scope+'-'+status});
}
async function requestJSON(url,token,body,contentType='application/x-www-form-urlencoded'){
    const scope=contentType==='application/json'?'QUERY':body?'TOKEN':'READ';
    const request=new Request(url);request.timeoutInterval=12;
    const headers={Accept:'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    if(body){request.method='POST';headers['Content-Type']=contentType;request.body=body;}
    // Assign the finished headers once rather than mutating the native property getter.
    request.headers=headers;
    let response;
    try{response=await request.loadString();}
    catch(_){
        const status=request.response?.statusCode;
        throw requestError(scope,status>=400?status:'NETWORK');
    }
    const status=request.response.statusCode;
    if(status<200||status>=300)throw requestError(scope,status);
    try{return JSON.parse(response);}catch(_){throw requestError(scope,'RESPONSE');}
}
async function sync(kind){
    const account=read(CREDENTIALS);if(!account)throw Error('auth');
    const token=await requestJSON('https://securetoken.googleapis.com/v1/token?key='+API_KEY,null,'grant_type=refresh_token&refresh_token='+encodeURIComponent(account.refreshToken));
    if(token.user_id!==account.uid||!token.id_token||!token.refresh_token||read(CREDENTIALS)?.connectionID!==account.connectionID)throw Error('auth');
    save(CREDENTIALS,{...account,refreshToken:token.refresh_token});
    const base='https://firestore.googleapis.com/v1/projects/todo-ledger/databases/(default)/documents/users/'+encodeURIComponent(account.uid);
    const get=url=>requestJSON(url,token.id_token);
    const rangeNow=isFinance(kind)||contentKind(kind)==='todo'?new Date():null;
    const listByDate=async(collectionId,fieldPath,start,end)=>{
        const filter=(op,stringValue)=>({fieldFilter:{field:{fieldPath},op,value:{stringValue}}});
        const query={structuredQuery:{from:[{collectionId}],where:{compositeFilter:{op:'AND',filters:[filter('GREATER_THAN_OR_EQUAL',start),filter('LESS_THAN',end)]}}}};
        const rows=await requestJSON(base+':runQuery',token.id_token,JSON.stringify(query),'application/json');
        if(!Array.isArray(rows)||rows.some(row=>!row||row.error))throw requestError('QUERY','RESPONSE');
        return rows.filter(row=>row.document).map(({document})=>({...Core.fields(document.fields),id:decodeURIComponent(document.name.split('/').pop())}));
    };
    let data={};
    if(isFinance(kind)){
        const {start,end}=MobileModel.monthRange(rangeNow);
        [data.entries,data.budgets]=await Promise.all([
            listByDate('ledgerEntries','date',start,end),
            Core.list(get,base,'ledgerPlanItems')
        ]);
        if(MobileModel.monthRange().start!==start)throw Error('network');
    }
    if(contentKind(kind)==='work'){
        const profileRequest=new Request(base+'/weeklyWorkMeta/jobs');profileRequest.timeoutInterval=12;profileRequest.headers={Authorization:'Bearer '+token.id_token};
        const profileText=await profileRequest.loadString();
        if(profileRequest.response.statusCode===200)data.workDefinitions=WorkProfile.validate(Core.fields(JSON.parse(profileText).fields)).jobs;
        else if(profileRequest.response.statusCode===404)data.workDefinitions=WorkProfile.legacy;
        else throw Error([401,403].includes(profileRequest.response.statusCode)?'auth':'network');
        for(const def of data.workDefinitions){
            const shifts=await Core.list(get,base,'weeklyWorkShifts'+def.suffix);
            // A missing settings document is a valid new-account default; other errors must surface.
            const request=new Request(base+'/weeklyWorkMeta/settings'+def.suffix);request.timeoutInterval=12;request.headers={Authorization:'Bearer '+token.id_token};
            const text=await request.loadString();let settings={};
            if(request.response.statusCode===200)settings=Core.fields(JSON.parse(text).fields);
            else if(request.response.statusCode!==404)throw Error([401,403].includes(request.response.statusCode)?'auth':'network');
            data[def.id]={shifts,settings};
        }
    }
    if(contentKind(kind)==='todo'){
        const day=MobileModel.dayKey(rangeNow);
        const {start,end}=kind==='todo-today'?{start:day,end:MobileModel.nextDay(day)}:MobileModel.monthRange(rangeNow);
        const [tasks,byOriginal,byDestination,routines,categories]=await Promise.all([
            ...PlannerModel.datedCollections.map(([name,field])=>listByDate(name,field,start,end)),
            Core.list(get,base,'personalRoutines'),
            Core.list(get,base,'personalCategories')
        ]);
        if(MobileModel.dayKey(new Date())!==day)throw Error('network');
        data={tasks,routines,categories,checks:PlannerModel.mergeChecks(byOriginal,byDestination)};
    }
    if(read(CREDENTIALS)?.connectionID!==account.connectionID)throw Error('auth');
    const now=rangeNow||new Date(),day=MobileModel.dayKey(now),rows=isCalendar(kind)||isFinance(kind)?[]:Core.today(WorkWidgetData,PlannerModel,day,data,kind);
    const finance=isFinance(kind)?MobileBudget.summarize(data.budgets,data.entries,now):null;
    const snapshot={layoutVersion:2,uid:account.uid,day,rows:rows.slice(0,50),total:rows.length,updated:Date.now(),...(finance?{finance}:{}),...(isCalendar(kind)?{calendar:Core.month(WorkWidgetData,PlannerModel,day,data,contentKind(kind),kind.split('-')[1])}:{})};
    if(kind==='todo-today'){
        snapshot.remaining=rows.filter(item=>!item.completed).length;
        // Preserve a completed item even when the cache limit is filled by pending tasks.
        const completed=rows.find(item=>item.completed);
        if(completed&&!snapshot.rows.some(item=>item.completed))snapshot.rows=[...snapshot.rows.slice(0,49),completed];
    }
    save('pocket-paws-cache-'+kind,snapshot);return snapshot;
}
function text(parent,value,size=14,color='#30422a',bold=false){
    const label=parent.addText(String(value));label.font=bold?Font.boldSystemFont(size):Font.systemFont(size);label.textColor=new Color(color);label.lineLimit=1;label.minimumScaleFactor=.85;return label;
}
function widget(kind,snapshot,error,family=config.widgetFamily||'medium',diagnostic){
    const small=family==='small',large=family==='large';
    const dimensions=widgetDimensions(family),contentWidth=dimensions.width-(small?20:28);
    const w=new ListWidget();w.setPadding(small?10:14,small?10:14,small?8:12,small?10:14);
    const gradient=new LinearGradient();gradient.colors=[new Color('#fffef6'),new Color('#edf1d9')];gradient.locations=[0,1];w.backgroundGradient=gradient;
    w.url=isFinance(kind)?BASE+'/ledger.html':BASE+(contentKind(kind)==='work'?'/index.html':'/mobile/planner.html')+'?date=today';
    // Request a refresh just after Edmonton midnight even if the normal interval crosses it.
    w.refreshAfterDate=Core.nextRefresh(MobileModel,new Date(),isFinance(kind)?30:5);
    if(!MODES.includes(kind)){text(w,'Widget removed',16,'#30422a',true);w.addSpacer(8);text(w,'Use todo-today (Small), budget-month or work-week (Medium), or todo-month (Large).',13,'#69765c').lineLimit=3;return w;}
    if(!allowedSizes(kind).includes(family)){
        text(w,'Widget size',16,'#30422a',true);w.addSpacer(8);
        text(w,'Choose '+allowedSizes(kind).join(' or ')+'.',14,'#69765c').lineLimit=3;
        return w;
    }
    if(isFinance(kind)&&snapshot){
        w.setPadding(10,10,10,10);
        const width=dimensions.width-20,height=dimensions.height-20;
        const image=w.addImage(drawMoneyWidget(kind,snapshot,width,height,error));
        image.imageSize=new Size(width,height);image.resizable=true;image.applyFittingContentMode();image.centerAlignImage();
        return w;
    }
    if(isCalendar(kind)&&snapshot){
        const weekly=kind.endsWith('-week');
        if(weekly){gradient.colors=[new Color('#fffef2'),new Color('#eaf2da')];}
        w.setPadding(weekly?8:6,weekly?6:3,weekly?6:5,weekly?6:3);
        const width=dimensions.width-(weekly?12:6);
        let headerHeight=0;
        if(!weekly){
            const header=w.addStack();header.centerAlignContent();
            header.addSpacer(16);header.addSpacer();
            text(header,snapshot.calendar.month+' · '+(contentKind(kind)==='work'?'WORK':'TO DO'),13,'#587b38',true);
            header.addSpacer();const mark=header.addImage(frogStamp());mark.imageSize=new Size(16,16);
            w.addSpacer(4);headerHeight=20;
        }
        const height=dimensions.height-(weekly?14:11)-headerHeight-(error?14:0);
        const image=w.addImage(drawMonthCalendar(snapshot,width,height));
        image.imageSize=new Size(width,height);image.resizable=true;image.applyFittingContentMode();
        // Split any spare width equally when the native widget differs from our size estimate.
        image.centerAlignImage();
        if(error)text(w,'Offline · Open to sync',10,'#69765c');
        return w;
    }
    if(kind==='todo-today'&&snapshot){
        w.setPadding(10,10,10,10);
        const header=w.addStack();header.centerAlignContent();
        text(header,'오늘 할 일',12,'#69765c',true).leftAlignText();header.addSpacer();
        const mark=header.addImage(frogStamp());mark.imageSize=new Size(17,17);mark.tintColor=new Color('#789847');
        w.addSpacer(8);
        const slots=Math.max(1,Math.floor((dimensions.height-20-25-(error?14:0)+3)/23));
        const rows=snapshot.rows,shown=rows.slice(0,slots),completed=rows.find(item=>item.completed);
        if(completed&&!shown.some(item=>item.completed))shown[shown.length-1]=completed;
        if(!rows.length){
            text(w,'오늘은 할 일이 없어요',14,'#405d2d',true).lineLimit=2;
        }
        for(const [index,item] of shown.entries()){
            const row=w.addStack();row.centerAlignContent();row.size=new Size(dimensions.width-20,20);
            text(row,item.completed?'✓':'○',14,item.categoryColor,true);row.addSpacer(5);
            const label=text(row,item.title,14,item.completed?'#69765c':'#30422a',true);
            label.minimumScaleFactor=1;label.leftAlignText();row.addSpacer();
            if(index<shown.length-1)w.addSpacer(3);
        }
        w.addSpacer();
        if(error)text(w,'오프라인',9,'#69765c');
        return w;
    }
    const title=w.addStack();title.centerAlignContent();text(title,kind==='todo-today'?'오늘 할 일':isFinance(kind)?'고정 + 예상 지출':isCalendar(kind)?((kind.endsWith('week')?'WEEK':snapshot?.calendar?.month||'MONTH')+' · '+(contentKind(kind)==='work'?'WORK':'TO DO')):kind==='work'?'TODAY · WORK':'TODAY · TO DO',12,'#69765c',true);title.addSpacer();
    const paw=title.addImage(frogStamp());paw.imageSize=new Size(17,17);paw.tintColor=new Color('#789847');
    w.addSpacer(8);
    if(!snapshot){
        text(w,error==='auth'?'Connect your account':diagnostic?.endsWith('-429')?'Firestore limit':'Unable to sync',16,'#30422a',true).lineLimit=2;
        w.addSpacer(6);text(w,diagnostic||'Run Pocket Paws in Scriptable.',12,'#69765c').lineLimit=2;
        w.url=URLScheme.forRunningScript();return w;
    }
    return w;
}
async function run(){
    let family=config.widgetFamily||'medium';
    let kind=String(args.widgetParameter||'todo-month').trim().toLowerCase();if(kind==='month')kind='todo-month';
    if(!config.runsInWidget){
        if(args.queryParameters?.state){await acceptConnection();}
        stage='menu';
        const menu=new Alert();menu.title='Pocket Pond';menu.message='Refresh data and preview';
        menu.addAction('Refresh monthly to do');menu.addAction('Refresh work week');menu.addAction('고정 + 예상 지출 · Medium');menu.addAction('오늘 할 일 · Small');menu.addAction('Connect / switch account');menu.addDestructiveAction('Disconnect');menu.addCancelAction('Cancel');
        const choice=await menu.presentSheet();
        if(choice<0)return;
        if(choice===MODES.length){await connect();return;}
        if(choice===MODES.length+1){forget(CREDENTIALS);forget(PENDING);clearCaches();return;}
        kind=MODES[choice];family=allowedSizes(kind)[0];
    }
    if(!MODES.includes(kind)){Script.setWidget(widget(kind,null,null,family));return;}
    if(!allowedSizes(kind).includes(family)){Script.setWidget(widget(kind,null,null,family));return;}
    let snapshot,error,diagnostic;
    try{snapshot=await sync(kind);}catch(e){
        error=e.message==='auth'?'auth':'network';const cached=read('pocket-paws-cache-'+kind),account=read(CREDENTIALS);
        diagnostic=/^(QUERY|READ|TOKEN)-(?:[1-5][0-9]{2}|NETWORK|RESPONSE)$/.test(e.diagnostic||'')?e.diagnostic:undefined;
        if(error!=='auth'&&cached?.layoutVersion===2&&cached?.uid===account?.uid&&cached?.day===MobileModel.dayKey(new Date()))snapshot=cached;
    }
    stage='render-'+kind;
    const w=widget(kind,snapshot,error,family,diagnostic);Script.setWidget(w);
    if(!config.runsInWidget){
        if(snapshot&&diagnostic){
            const alert=new Alert();alert.title='Showing last sync';alert.message=diagnostic;alert.addAction('OK');await alert.presentAlert();
        }
        if(family==='small')await w.presentSmall();
        else if(family==='large')await w.presentLarge();
        else await w.presentMedium();
    }
}
try{await run();}catch(e){
    // Never show raw exception messages: they can contain URLs or account credentials.
    const type=['TypeError','ReferenceError','SyntaxError','Error'].includes(e?.name)?e.name:'Error';
    const hint=e?.message==='WebCrypto unavailable'?'Local WebCrypto is unavailable.':'Please share this error code, not your account credentials.';
    if(!config.runsInWidget){const alert=new Alert();alert.title='Pocket Pond could not finish';alert.message='Build 3 · '+stage+' · '+type+'\n'+hint;alert.addAction('OK');await alert.presentAlert();}
    else Script.setWidget(widget('todo-month',null,'auth'));
}
Script.complete();
