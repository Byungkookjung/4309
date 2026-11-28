(async()=>{
    const auth=window.__ledgerAuth||{};
    const shell=document.querySelector('.sheet-container');
    shell.hidden=true;
    const section=document.createElement('section');section.className='work-setup';section.hidden=true;
    const heading=document.createElement('h1');heading.textContent='Workplace settings';
    const status=document.createElement('p');status.setAttribute('role','status');
    section.append(heading,status);document.body.prepend(section);
    let user=null,owner=null,profile=null;
    const breakVersion=value=>Number(value.breakPolicyVersion??(value.defaultBreakMode?1:0));
    function scheduleFor(job,raw={}){
        const iron=job?.id==='iron',old=['2026-07-31','2026-09-14','2026-09-28'];
        return {payFrequency:raw.payFrequency==='monthly'?'monthly':'biweekly',
            periodAnchor:iron&&(!raw.periodAnchor||!raw.payrollScheduleVersion&&old.includes(raw.periodAnchor))?'2026-10-05':raw.periodAnchor||'2026-07-31',
            payoutDelay:iron&&!raw.payrollScheduleVersion&&(raw.payoutDelay==null||Number(raw.payoutDelay)===7)?5:Number(raw.payoutDelay??(iron?5:7)),
            monthlyPayDay:raw.monthlyPayDay==='last'?'last':String(Math.max(1,Math.min(31,Number(raw.monthlyPayDay)||1))),monthlyPayMonth:Number(raw.monthlyPayMonth)===1?1:0};
    }
    function checkSchedule(item,latest){
        if(item.existing&&item.value.payrollScheduleVersion&&JSON.stringify(scheduleFor(item.job,latest))!==JSON.stringify(scheduleFor(item.job,item.expected)))throw Error('Pay period changed in another tab. Reload before saving.');
    }
    function start(){
        window.__workJobs=profile.jobs;window.__workUser=user;
        section.hidden=true;shell.hidden=false;
        const script=document.createElement('script');script.src='app.js?v=20261128-edit-pay-frequency';document.body.append(script);
        const time=document.createElement('script');time.src='mobile-time.js?v=20261128-edit-pay-frequency';script.onload=()=>document.body.append(time);
    }
    try{
        if(auth.requireAuth){user=await auth.requireAuth();owner=auth.db.collection('users').doc(user.uid);profile=await WorkProfile.load(owner);}
        else{
            const saved=localStorage.getItem('weeklyWorkProfile');
            profile=saved?WorkProfile.validate(JSON.parse(saved)):WorkProfile.legacy.some(job=>['Shifts','Payouts','Settings'].some(type=>localStorage.getItem('weeklySheet'+type+job.suffix)))?{version:1,jobs:WorkProfile.legacy}:null;
        }
    }catch(error){section.hidden=false;status.textContent='Could not load workplace settings. Reload to retry. Your records have not been changed.';return;}
    if(user&&auth.auth?.currentUser?.uid!==user.uid){section.hidden=false;status.textContent='Account changed. Reload to load the current account.';return;}
    const manage=new URLSearchParams(location.search).get('setup')==='jobs';
    if(profile&&!manage){start();return;}
    section.hidden=false;
    status.textContent=profile?'Your saved shifts, payouts and pay settings will be kept.':'Set up your workplaces to start tracking shifts and pay.';
    const savedSettings=new Map();
    try{
        for(const job of profile?.jobs||[]){
            const value=owner?(await owner.collection('weeklyWorkMeta').doc('settings'+job.suffix).get({source:'server'})).data():JSON.parse(localStorage.getItem('weeklySheetSettings'+job.suffix)||'{}');
            savedSettings.set(job.id,value||{});
        }
        if(user&&auth.auth?.currentUser?.uid!==user.uid)throw Error('Account changed');
    }catch(error){status.textContent='Could not load pay settings. Reload to retry. No records have been changed.';return;}
    const form=document.createElement('form');
    const list=document.createElement('div');
    const countLabel=document.createElement('label');countLabel.textContent='Number of workplaces';
    const count=document.createElement('input');count.type='number';count.min='1';count.max='10';count.value=String(profile?.jobs.length||1);count.required=true;countLabel.append(count);
    count.step='1';count.inputMode='numeric';
    const drafts=[];
    function field(row,label,type,value,options={}){
        const wrap=document.createElement('label');wrap.textContent=label;
        const input=document.createElement('input');input.type=type;if(type==='checkbox')input.checked=value;else input.value=value;
        Object.assign(input,options);wrap.append(input);row.append(wrap);return input;
    }
    function addRow(index){
        const job=profile?.jobs[index],row=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent='Workplace '+(index+1);row.append(legend);
        const name=field(row,'Name','text',job?.name||'',{required:true,maxLength:80});
        const tips=field(row,'Include tips','checkbox',job?.tips??false);
        const draft={row,job,name,tips};
        draft.rate=field(row,'Hourly rate (CAD)','number',String(job?(savedSettings.get(job.id)?.hourlyRate??15):15),{required:true,min:'0',max:'100000',step:'0.01',inputMode:'decimal'});
        function select(label,choices){
            const wrap=document.createElement('label');wrap.textContent=label;const input=document.createElement('select');
            for(const [value,text] of choices){const option=document.createElement('option');option.value=value;option.textContent=text;input.append(option);}
            wrap.append(input);row.append(wrap);return input;
        }
        draft.breakMode=select('기본 휴게시간',[['auto','자동 (5.5시간 이상 30분)'],['30min','30분 적용'],['none','휴게시간 없음']]);
        const savedBreak=savedSettings.get(job?.id)?.defaultBreakMode;
        draft.breakMode.value=['none','30min'].includes(savedBreak)?savedBreak:'auto';
        if(!job){
            draft.holiday=field(row,'Holiday multiplier','number','1.5',{required:true,min:'1',max:'10',step:'0.1'});
        }
        const saved=job?scheduleFor(job,savedSettings.get(job.id)):null;
        draft.anchor=field(row,'2-week period start','date',saved?.periodAnchor||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Edmonton',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),{required:true});
        draft.delay=field(row,'Payday: days after period ends','number',String(saved?.payoutDelay??7),{required:true,min:'0',max:'60',step:'1'});
        draft.frequency=select('Pay frequency',[['biweekly','2주급 · Every 2 weeks'],['monthly','월급 · Monthly']]);
        draft.payday=select('Monthly payday',[['last','Last day of month'],...Array.from({length:31},(_,i)=>[String(i+1),'Day '+(i+1)])]);
        draft.payMonth=select('Pay month',[['0','Same month as work'],['1','Following month']]);
        draft.frequency.value=saved?.payFrequency||'biweekly';draft.payday.value=saved?.monthlyPayDay||'last';draft.payMonth.value=String(saved?.monthlyPayMonth??0);
        row.insertBefore(draft.frequency.parentElement,draft.anchor.parentElement);
        const update=()=>{
            const monthly=draft.frequency.value==='monthly';
            for(const input of [draft.anchor,draft.delay]){input.disabled=monthly;input.parentElement.hidden=monthly;}
            for(const input of [draft.payday,draft.payMonth]){input.disabled=!monthly;input.parentElement.hidden=!monthly;}
        };
        draft.frequency.addEventListener('change',update);update();
        if(job){const note=document.createElement('p');note.textContent='시급·휴게시간·Pay period를 수정할 수 있습니다. 기간별 집계와 예상 급여는 다시 계산되며, 기존 근무 원본과 실제 입금 내역은 유지됩니다.';row.append(note);}
        drafts.push(draft);list.append(row);
    }
    function resize(){
        const size=Number(count.value);if(!Number.isInteger(size)||size<Number(count.min)||size>10)return;
        while(drafts.length<size)addRow(drafts.length);
        drafts.forEach((draft,index)=>{draft.row.hidden=index>=size;draft.row.disabled=index>=size;});
    }
    count.addEventListener('input',resize);resize();
    const save=document.createElement('button');save.type='submit';save.className='primary-btn';save.textContent='Save workplaces';
    form.append(countLabel,list,save);
    if(profile){const cancel=document.createElement('button');cancel.type='button';cancel.className='ghost-btn';cancel.textContent='Cancel';cancel.onclick=()=>{const url=new URL(location.href);url.searchParams.delete('setup');location.assign(url.href);};form.append(cancel);}
    section.append(form);
    form.addEventListener('submit',async event=>{
        event.preventDefault();if(!form.reportValidity())return;
        const excluded=profile?.jobs.slice(Number(count.value))||[];
        if(excluded.length&&!confirm('다음 근무지를 목록에서 제외할까요?\n'+excluded.map(job=>job.name).join(', ')+'\n기존 근무표·급여 내역·시급 설정은 삭제되지 않습니다.'))return;
        save.disabled=true;status.textContent='Saving workplaces...';
        try{
            const settings=[];
            const jobs=drafts.slice(0,Number(count.value)).map((draft,index)=>{
                if(draft.job){
                    const expected=savedSettings.get(draft.job.id)||{},rate=Number(draft.rate.value);
                    const value={};
                    const previous=scheduleFor(draft.job,expected);
                    const nextSchedule={payFrequency:draft.frequency.value,...(draft.frequency.value==='monthly'?{monthlyPayDay:draft.payday.value,monthlyPayMonth:Number(draft.payMonth.value)}:{periodAnchor:draft.anchor.value,payoutDelay:Number(draft.delay.value)})};
                    for(const [key,next] of Object.entries(nextSchedule))if(previous[key]!==next)value[key]=next;
                    if(Object.keys(value).length)value.payrollScheduleVersion=1;
                    if(rate!==Number(expected.hourlyRate??15))value.hourlyRate=rate;
                    if(draft.breakMode.value!==(expected.defaultBreakMode||'auto')){
                        value.defaultBreakMode=draft.breakMode.value;
                        value.breakPolicyVersion=breakVersion(expected)+1;
                    }
                    if(Object.keys(value).length)settings.push({job:draft.job,existing:true,expected,value});
                    return {...draft.job,name:draft.name.value,tips:draft.tips.checked};
                }
                const id='job_'+crypto.randomUUID().replaceAll('-','');
                const job={id,suffix:'Job_'+id.slice(4),name:draft.name.value,tips:draft.tips.checked,color:WorkProfile.colors[index%WorkProfile.colors.length]};
                settings.push({job,value:{hourlyRate:Number(draft.rate.value),holidayMultiplier:Number(draft.holiday.value),periodAnchor:draft.anchor.value,payoutDelay:Number(draft.delay.value),payrollScheduleVersion:1,
                    payFrequency:draft.frequency.value,monthlyPayDay:draft.payday.value,monthlyPayMonth:Number(draft.payMonth.value),defaultBreakMode:draft.breakMode.value,breakPolicyVersion:1}});
                return job;
            });
            const next=WorkProfile.validate({version:1,jobs});
            if(owner){
                if(auth.auth?.currentUser?.uid!==user.uid)throw Error('Account changed');
                const ref=owner.collection('weeklyWorkMeta').doc('jobs');
                await auth.db.runTransaction(async transaction=>{
                    const current=await transaction.get(ref);
                    if(current.exists&&JSON.stringify(WorkProfile.validate(current.data()))!==JSON.stringify(profile))throw Error('Workplaces changed in another tab. Reload before saving.');
                    if(!current.exists&&profile&&!profile.jobs.every(job=>WorkProfile.legacy.some(old=>old.id===job.id)))throw Error('Reload before saving.');
                    const pay=[];
                    for(const item of settings){
                        const ref=owner.collection('weeklyWorkMeta').doc('settings'+item.job.suffix);
                        const doc=await transaction.get(ref),latest=doc.exists?doc.data():{};
                        checkSchedule(item,latest);
                        if(item.existing&&Number(latest.hourlyRate??15)!==Number(item.expected.hourlyRate??15))throw Error('Hourly rate changed in another tab. Reload before saving.');
                        if(item.existing&&item.value.defaultBreakMode!==undefined&&((latest.defaultBreakMode||'auto')!==(item.expected.defaultBreakMode||'auto')||breakVersion(latest)!==breakVersion(item.expected)))throw Error('휴게시간 설정이 다른 창에서 변경됐습니다. 새로고침 후 다시 저장해 주세요.');
                        if(!item.existing&&doc.exists)throw Error('Workplace settings already exist. Reload before saving.');
                        pay.push({ref,value:item.existing?{...latest,...item.value}:item.value});
                    }
                    if(auth.auth?.currentUser?.uid!==user.uid)throw Error('Account changed');
                    transaction.set(ref,next);
                    for(const item of pay)transaction.set(item.ref,item.value);
                });
            }else{
                const pay=settings.map(item=>{
                    const key='weeklySheetSettings'+item.job.suffix,latest=JSON.parse(localStorage.getItem(key)||'{}');
                    checkSchedule(item,latest);
                    if(item.existing&&Number(latest.hourlyRate??15)!==Number(item.expected.hourlyRate??15))throw Error('Hourly rate changed in another tab. Reload before saving.');
                    if(item.existing&&item.value.defaultBreakMode!==undefined&&((latest.defaultBreakMode||'auto')!==(item.expected.defaultBreakMode||'auto')||breakVersion(latest)!==breakVersion(item.expected)))throw Error('휴게시간 설정이 다른 창에서 변경됐습니다. 새로고침 후 다시 저장해 주세요.');
                    return {key,value:item.existing?{...latest,...item.value}:item.value};
                });
                for(const item of pay)localStorage.setItem(item.key,JSON.stringify(item.value));
                localStorage.setItem('weeklyWorkProfile',JSON.stringify(next));
            }
            profile=next;const url=new URL(location.href);url.searchParams.delete('setup');url.searchParams.set('job',next.jobs[0].id);location.assign(url.href);
        }catch(error){status.textContent=error.code?'Could not save. Check your connection and retry.':error.message;save.disabled=false;}
    });
})();
