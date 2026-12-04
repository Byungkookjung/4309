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
