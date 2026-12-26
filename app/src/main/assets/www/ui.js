// ---------- alerts ----------
function logEvent(title,text){
 evLog.unshift({t:Date.now(),title,text});if(evLog.length>30)evLog.length=30;saveEv();renderEvents();
}
function renderEvents(){
 const e=$('evLog');
 if(!evLog.length){e.innerHTML='<div>No events yet.</div>';return;}
 e.innerHTML=evLog.map(x=>'<div><b>'+new Date(x.t).toLocaleTimeString()+' · '+esc(x.title)+'</b><br>'+esc(x.text)+'</div>').join('');
}
function esc(s){return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
function sound(kind){try{NAT.beep(kind);}catch(e){}}
function setAlert(key,title,text,kind){
 const a=alerts[key];
 if(!a){
  alerts[key]={title,text,kind,t:Date.now()};
  delete silenced[key];
  logEvent(title,text);
  if(kind==='reach'){if(A.reach)sound('reach');}
  else if(!silenced[key]){sound('alarm');lastAlarmSound=Date.now();}
 }else{a.title=title;a.text=text;}
 renderAlerts();
}
function clearAlert(key){if(alerts[key]){delete alerts[key];delete silenced[key];renderAlerts();}}
function renderAlerts(){
 const keys=Object.keys(alerts);
 const bar=$('alarmBar');
 if(!keys.length){bar.className='hidden';return;}
 keys.sort((x,y)=>(alerts[x].kind==='alarm'?0:1)-(alerts[y].kind==='alarm'?0:1));
 const a=alerts[keys[0]];
 bar.className=a.kind==='reach'?'reach':'';
 $('alTitle').textContent=a.title;$('alText').textContent=a.text;
 $('alOk').classList.toggle('hidden',a.kind!=='reach');
 $('alSil').classList.toggle('hidden',a.kind==='reach');
}
const ERR={
 err1:'ERR1',err2:'ERR2',err3:'ERR3',highTempErr:'HIGH TEMPERATURE ERROR',fanErr:'FAN ERROR',
 hotErr:'IGNITER ERROR',motorErr:'AUGER MOTOR ERROR',noPellets:'OUT OF PELLETS',erL:'ERL ERROR'
};
function evaluate(){
 if(!S||!F)return;
 const now=Date.now();
 const on=F.moduleIsOn===true;
 const cur=fv(S.grillTemp,S.isF);
 const set=S.grillSetTemp||0;
 for(const k in ERR){
  const flag=F[k]===true;
  if(flag&&A.errors)setAlert('err_'+k,ERR[k],'The grill reports '+ERR[k].toLowerCase()+'. Check the grill. If the temperature keeps rising, press GRILL OFF.','alarm');
  else if(!flag)clearAlert('err_'+k);
 }
 if(!on||set<=0||cur==null){reached=false;lastSetSeen=set;clearAlert('reach');}
 else{
  if(lastSetSeen!==set){reached=false;lastSetSeen=set;}
  if(!reached&&cur>=set-10&&cur<=set+40){
   reached=true;
   if(A.reach){setAlert('reach','TARGET TEMPERATURE REACHED','Grill is at '+Math.round(cur)+'°F. Set temperature is '+set+'°F.','reach');}
  }
  if(reached&&cur<set-30)reached=false;
 }
 if(alerts.reach&&now-alerts.reach.t>60000)clearAlert('reach');
 if(A.runaway&&on&&set>0&&cur!=null){
  const bad=(cur>=set+75)||(cur>=650);
  runawayN=bad?runawayN+1:0;
  if(runawayN>=3)setAlert('runaway','RUNAWAY TEMPERATURE','Grill is '+Math.round(cur)+'°F with a set temperature of '+set+'°F. Close the lid. Press GRILL OFF if it keeps rising.','alarm');
  else if(runawayN===0)clearAlert('runaway');
 }else{runawayN=0;clearAlert('runaway');}
 if(on&&cur!=null){
  hist.push({t:now,v:cur});
  while(hist.length&&now-hist[0].t>12*60000)hist.shift();
  if(A.flameout&&set>0&&F.fanState===true&&cur<set-20){
   let ref=null;
   for(const p of hist){if(now-p.t>=5*60000){if(ref==null||p.v>ref)ref=p.v;}}
   const span=hist.length&&hist[hist.length-1].t-hist[0].t>=5*60000;
   if(span&&ref!=null&&ref-cur>=35){
    foLow=cur;
    setAlert('flameout','POSSIBLE FLAMEOUT','Grill set to '+set+'°F but the temperature fell from '+Math.round(ref)+'°F to '+Math.round(cur)+'°F in 5 minutes. Check the pellets and the fire pot.','alarm');
   }else if(alerts.flameout&&cur>(foLow==null?cur:foLow)+15){
    clearAlert('flameout');foLow=null;
   }else if(!alerts.flameout){foLow=null;}
  }else{
   clearAlert('flameout');foLow=null;
  }
 }else{hist=[];foLow=null;clearAlert('flameout');}
 if(now-lastAlarmSound>45000){
  const has=Object.keys(alerts).some(k=>alerts[k].kind==='alarm'&&!silenced[k]);
  if(has){sound('alarm');lastAlarmSound=now;}
 }
 scheduleTick(now,on);
}
function silenceAll(){
 if(!Object.keys(alerts).length)return;
 for(const k in alerts)if(alerts[k].kind==='alarm')silenced[k]=true;
 try{NAT.stopSound();}catch(e){}
}

// ---------- modal ----------
let modalCb=null;
function modal(title,text,okLabel,danger,cb){
 $('mTitle').textContent=title;$('mText').textContent=text;
 $('mOk').textContent=okLabel||'OK';
 $('mOk').className='btn wide '+(danger?'red':'primary');
 modalCb=cb;$('modal').classList.remove('hidden');
}
$('mCancel').addEventListener('click',()=>{$('modal').classList.add('hidden');modalCb=null;});
$('mOk').addEventListener('click',()=>{$('modal').classList.add('hidden');const cb=modalCb;modalCb=null;if(cb)cb();});

// ---------- schedule ----------
function renderSchedule(){
 $('schStart').value=sch.start;
 $('bSchStart').disabled=sch.running;
 $('bSchStop').disabled=!sch.running;
 const st=$('schStatus');
 if(sch.running){
  const el=Math.floor((Date.now()-sch.startedAt)/60000);
  const next=sch.steps.find((s,i)=>s.on&&i>=sch.applied);
  if(next)st.textContent='Running: '+(el)+' min in. Next change: '+next.temp+'°F after '+next.min+' min.';
  else st.textContent='Running: '+(el)+' min in. All steps applied; holding '+ (S?S.grillSetTemp:'—')+'°F.';
 }else if(!st.dataset.manual){st.textContent='Schedule is off.';}
}
function renderStages(){
 const box=$('stages');
 box.innerHTML=sch.steps.map((s,i)=>
  '<div class="stage" data-i="'+i+'">'+
   '<input type="checkbox" '+(s.on?'checked':'')+' data-f="on" title="Use this step">'+
   '<input type="number" inputmode="numeric" min="0" max="999" value="'+s.temp+'" data-f="temp" title="New temperature °F">'+
   '<input type="number" inputmode="numeric" min="1" max="1440" value="'+s.min+'" data-f="min" title="Minutes after start">'+
   '<button class="x" data-f="del" title="Clear">✕</button></div>').join('');
}
$('stages').addEventListener('input',e=>{
 const row=e.target.closest('.stage');if(!row)return;const i=Number(row.dataset.i);const f=e.target.dataset.f;
 if(f==='on')sch.steps[i].on=e.target.checked;
 else if(f==='temp')sch.steps[i].temp=Number(e.target.value)||0;
 else if(f==='min')sch.steps[i].min=Number(e.target.value)||0;
 saveSch();
});
$('stages').addEventListener('click',e=>{
 const row=e.target.closest('.stage');if(!row)return;
 if(e.target.dataset.f==='del'){const i=Number(row.dataset.i);sch.steps[i]={on:false,temp:sch.steps[i].temp,min:sch.steps[i].min};renderStages();saveSch();}
});
$('schStart').addEventListener('change',()=>{sch.start=Number($('schStart').value)||0;saveSch();});
$('bSchStart').addEventListener('click',()=>{
 if(!connOk||!F||F.moduleIsOn!==true){toast('Turn the grill on first');return;}
 sch.start=Math.floor(Number($('schStart').value));
 if(!isFinite(sch.start)||sch.start<0||sch.start>999){toast('Enter a start temperature');return;}
 const active=[];
 for(let i=0;i<sch.steps.length;i++){const s=sch.steps[i];if(!s.on)continue;if(!(s.temp>=0&&s.temp<=999)||!(s.min>0)){toast('Step '+(i+1)+': enter temperature and minutes');return;}if(active.length&&s.min<=active[active.length-1].min){toast('Step '+(i+1)+': minutes must be larger than the step before');return;}active.push(s);}
 sch.running=false;saveSch();
 const go=()=>{
  sch.running=true;sch.startedAt=Date.now();sch.applied=0;saveSch();
  $('schStatus').dataset.manual='1';$('schStatus').textContent='Starting: setting '+sch.start+'°F…';
  sendSetTemp(sch.start,'Schedule started at '+sch.start+'°F').then(()=>{renderSchedule();});
 };
 const desc=active.length?('Steps: '+active.map(s=>s.temp+'°F after '+s.min+' min').join(', ')):'No steps - only the start temperature.';
 modal('Start cook schedule?','Start at '+sch.start+'°F. '+desc,'START',false,go);
});
$('bSchStop').addEventListener('click',()=>{
 sch.running=false;saveSch();$('schStatus').dataset.manual='1';$('schStatus').textContent='Schedule stopped. The grill keeps its current set temperature.';
 renderSchedule();
});
function scheduleTick(now,on){
 if(!sch.running||!connOk)return;
 if(!on){sch.running=false;saveSch();$('schStatus').dataset.manual='1';$('schStatus').textContent='Schedule stopped because the grill is off.';$('bSchStart').disabled=false;$('bSchStop').disabled=true;return;}
 const el=(now-sch.startedAt)/60000;
 const steps=sch.steps;
 let changed=false;
 for(let i=sch.applied;i<steps.length;i++){
  const s=steps[i];if(!s.on){sch.applied=i+1;saveSch();changed=true;continue;}
  if(el>=s.min){
   sch.running=false;
   $('schStatus').dataset.manual='1';$('schStatus').textContent='Setting '+s.temp+'°F (step '+(i+1)+')…';
   saveSch();
   sendSetTemp(s.temp,'Schedule: set '+s.temp+'°F').then(ok=>{
    $('schStatus').dataset.manual='';
    if(ok){sch.applied=i+1;}
    sch.running=connOk&&F&&F.moduleIsOn===true;
    saveSch();renderSchedule();
   });
   return;
  }
  break;
 }
 if(changed)saveSch();
 renderSchedule();
}

// ---------- actions ----------
$('bGo').addEventListener('click',()=>{const n=Number($('tin').value);if(!isFinite(n)||$('tin').value===''){toast('Enter a temperature');return;}sendSetTemp(n);});
$('tin').addEventListener('keydown',e=>{if(e.key==='Enter')$('bGo').click();});
$('lad').addEventListener('click',e=>{const b=e.target.closest('button');if(b)sendSetTemp(Number(b.dataset.t));});
$('bOn').addEventListener('click',()=>{
 if(!connOk||!F){toast('Not connected to the grill');return;}
 if(F.moduleIsOn===true){toast('Grill is already on');return;}
 for(const k of ['noPellets','highTempErr','erL','fanErr','motorErr','hotErr']){
  if(F[k]===true){toast('Refused: '+ERR[k]+' is set');return;}
 }
 modal('Start the grill?','Sends the power-on command to the grill. Keep the lid open and the burn pot clear until the fire is lit.','START GRILL',false,()=>{cmd('FE0101FF','Grill is starting');});
});
$('bOff').addEventListener('click',()=>{sch.running=false;saveSch();renderSchedule();cmd('FE0102FF','Grill off sent');});
$('bPon').addEventListener('click',()=>{cmd('FE0801FF','Feeding pellets');});
$('bPoff').addEventListener('click',()=>{cmd('FE0800FF','Feed stopped');});
$('alSil').addEventListener('click',silenceAll);
$('alOk').addEventListener('click',()=>{clearAlert('reach');try{NAT.stopSound();}catch(e){}});

// ---------- alarms tab ----------
function renderAlarms(){
 document.querySelectorAll('.sw').forEach(b=>b.classList.toggle('on',!!A[b.dataset.al]));
 renderEvents();
}
document.querySelectorAll('.sw').forEach(b=>b.addEventListener('click',()=>{A[b.dataset.al]=!A[b.dataset.al];saveA();renderAlarms();if(!A[b.dataset.al]){for(const k in alerts){if(alerts[k].kind==='reach'&&b.dataset.al==='reach')clearAlert(k);}} }));
$('bTestReach').addEventListener('click',()=>sound('reach'));
$('bTestAlarm').addEventListener('click',()=>sound('alarm'));

// ---------- setup tab ----------
$('bSaveIp').addEventListener('click',()=>{
 let v=($('ipIn').value||'').trim().replace(/^https?:\/\//,'').replace(/\/.*$/,'');
 if(!/^[a-zA-Z0-9.\-]+$/.test(v)){toast('Enter a valid IP address');return;}
 cfg.ip=v;saveCfg();failCount=0;connOk=false;
 $('bSaveIp').disabled=true;
 poll(3).then(()=>{
  $('bSaveIp').disabled=false;
  if(connOk){
   toast('Connected to '+cfg.ip);
   try{const info=rpc('Sys.GetInfo');const d=$('devInfo');
    d.innerHTML='<div class="kv"><span>Unit</span><b>'+esc(info.id||'—')+'</b></div>'+
     '<div class="kv"><span>Board</span><b>'+(String(info.id||'').split('-')[0]||'—')+'</b></div>'+
     '<div class="kv"><span>App</span><b>'+esc(info.app||'—')+'</b></div>'+
     '<div class="kv"><span>Firmware</span><b>'+esc(info.mg_version||'—')+' / '+esc(info.fw_version||'—')+'</b></div>'+
     '<div class="kv"><span>Free space</span><b>'+esc(info.fs_free)+' bytes</b></div>';
   }catch(e){$('devInfo').innerHTML='<div class="hint">Connected, but unit info failed: '+esc(e.message||e)+'</div>';}
  }else toast('No answer from '+cfg.ip);
  renderSchedule();
 });
});
$('selBoard').addEventListener('change',()=>{
 cfg.board=$('selBoard').value;
 const list=Object.keys(MODELS).filter(m=>MODELS[m][0]===cfg.board).sort();
 cfg.model=list[0]||cfg.model;
 saveCfg();fillModels();applyModel();buildLadder();buildProbes();draw();renderSchedule();
});
$('selModel').addEventListener('change',()=>{
 cfg.model=$('selModel').value;cfg.board=MODELS[cfg.model][0];saveCfg();$('selBoard').value=cfg.board;applyModel();buildLadder();buildProbes();draw();
});
$('bUpd').addEventListener('click',()=>{
 if(!cfg.ip){toast('Set the grill IP address first');return;}
 if(!MODELS[cfg.model]){toast('Unknown model');return;}
 modal('Update web interface?','This installs the control page on the grill at '+cfg.ip+' ('+cfg.model+', board '+cfg.board+'). The old page is kept as a dated backup. The grill module reboots and answers again in about 30-60 seconds.','UPDATE',false,()=>{
  $('updLog').classList.remove('hidden');$('updLog').textContent='Working… do not close the app.';
  $('bUpd').disabled=true;
  setTimeout(()=>{
   let out='';
   try{out=NAT.updateWeb(cfg.ip,cfg.board,cfg.model);}catch(e){out=JSON.stringify({ok:false,error:String(e)});}
   let o;try{o=JSON.parse(out);}catch(e){o={ok:false,error:'bad reply'};}
   $('updLog').textContent=(o.log||o.error||out);
   $('bUpd').disabled=false;
   if(o.ok){toast('Web page installed');logEvent('Web page installed','Backup '+o.backup+' · SHA-256 '+o.sha.slice(0,12)+'…');}
   else toast('Update failed: '+(o.error||'see log'));
   failCount=0;poll(3);
  },60);
 });
});

// ---------- tabs ----------
document.querySelectorAll('nav.tabs button').forEach(b=>b.addEventListener('click',()=>{
 document.querySelectorAll('nav.tabs button').forEach(x=>x.classList.remove('active'));
 document.querySelectorAll('section.tab').forEach(x=>x.classList.remove('active'));
 b.classList.add('active');$('tab-'+b.dataset.tab).classList.add('active');
 if(b.dataset.tab==='schedule')renderSchedule();
}));

// ---------- boot ----------
function boot(){
 loadModelData();
 applyModel();buildSetupSelects();buildLadder();buildProbes();buildProbesFix();renderStages();renderAlarms();renderSchedule();
 try{const inf=JSON.parse(NAT.info());$('abVer').textContent='v'+inf.version;}catch(e){}
 $('hdrSub').textContent=(cfg.model||'Grill')+' · '+(cfg.board||'');
 $('ipIn').value=cfg.ip||'';
 draw();
 poll(1).then(()=>{if(connOk){try{const info=rpc('Sys.GetInfo');const d=$('devInfo');d.innerHTML='<div class="kv"><span>Unit</span><b>'+esc(info.id||'—')+'</b></div><div class="kv"><span>Firmware</span><b>'+esc(info.mg_version||'—')+' / '+esc(info.fw_version||'—')+'</b></div><div class="kv"><span>Free space</span><b>'+esc(info.fs_free)+' bytes</b></div>';}catch(e){}}});
 setInterval(()=>{if(window.__paused||busy)return;busy=true;poll(1).catch(()=>{}).then(()=>{busy=false;});},3000);
}
function buildProbesFix(){/* table may show fewer probes */ if(PROBES<4){for(let i=PROBES+1;i<=4;i++){const e=$('pv'+i);if(e&&e.parentElement)e.parentElement.style.display='none';}}else{for(let i=1;i<=4;i++){const e=$('pv'+i);if(e&&e.parentElement)e.parentElement.style.display='';}}}
boot();
