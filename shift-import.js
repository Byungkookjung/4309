(function(root){
    function parse(text,year=Number(new Intl.DateTimeFormat('en',{timeZone:'America/Edmonton',year:'numeric'}).format(new Date()))){
        text=String(text||'').replace(/^\uFEFF/,'');
        if(text.length>100000)throw Error('TXT는 100KB 이하로 입력해 주세요.');
        const result=[],dates=new Set();
        const time=value=>{
            const match=value.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
            if(!match)return null;
            let hour=Number(match[1]);const minute=Number(match[2]||0),suffix=match[3]?.toLowerCase();
            if(minute>59||hour>(suffix?12:23)||(suffix&&hour<1))return null;
            if(suffix)hour=hour%12+(suffix==='pm'?12:0);
            return String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0');
        };
        text.split(/\r?\n/).forEach((raw,index)=>{
            const line=raw.trim();if(!line)return;
            const fail=message=>{throw Error(`${index+1}번째 줄: ${message}`);};
            const match=line.match(/^(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{4})?)[\s,]+(.+)$/);
            if(!match)fail('날짜 출근-퇴근 형식으로 입력해 주세요. 예: 11/23 09:00-17:00');
            const parts=match[1].split('/');
            const date=parts.length===1?match[1]:`${parts[2]||year}-${parts[0].padStart(2,'0')}-${parts[1].padStart(2,'0')}`;
            const value=Date.parse(date+'T12:00:00Z');
            if(!Number.isFinite(value)||new Date(value).toISOString().slice(0,10)!==date)fail('존재하지 않는 날짜입니다.');
            const range=match[2].match(/^(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:[-~\u2013\u2014,]|\s)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)$/i);
            if(!range)fail('출퇴근 시간을 확인해 주세요. 24시간제 또는 am/pm을 사용하세요.');
            const checkIn=time(range[1]),checkOut=time(range[2]);
            if(!checkIn||!checkOut||checkIn===checkOut)fail('출퇴근 시간이 올바르지 않거나 서로 같습니다.');
            if(dates.has(date))fail(`${date} 날짜가 중복됩니다.`);
            dates.add(date);result.push({date,checkIn,checkOut});
            if(result.length>200)fail('한 번에 200일까지만 가져올 수 있습니다.');
        });
        if(!result.length)throw Error('날짜와 출퇴근 시간을 입력해 주세요.');
        return result;
    }
    function ensureNew(rows,existing){
        const dates=new Set(existing.map(row=>row.date));
        const conflict=rows.find(row=>dates.has(row.date));
        if(conflict)throw Error(`${conflict.date}에는 이미 근무가 있습니다. 기존 근무는 덮어쓰지 않습니다. 해당 줄을 빼고 다시 확인해 주세요.`);
    }
    const api={parse,ensureNew};if(typeof module!=='undefined')module.exports=api;else root.ShiftImport=api;
})(globalThis);
