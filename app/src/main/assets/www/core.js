const TB={"temp":{"T0":{"tl":24,"t":{"a":2,"c":5,"d":8,"e":11,"f":14,"h":17,"i":20,"g":17},"fh":23},"T1":{"tl":24,"t":{"c":5,"d":8,"e":11,"f":14,"h":17,"i":20,"g":17},"fh":23},"T2":{"tl":30,"t":{"c":8,"d":11,"e":14,"f":17,"h":23,"i":26,"g":20,"a":2,"b":5},"fh":29},"T3":{"tl":27,"t":{"c":5,"d":8,"e":11,"f":14,"h":20,"i":23,"g":17},"fh":26},"T4":{"tl":30,"t":{"c":8,"d":11,"e":14,"f":17,"h":23,"i":26,"g":20},"fh":29},"T5":{"tl":27,"t":{"a":2,"c":5,"d":8,"e":11,"f":14,"h":20,"i":23,"g":17},"fh":26},"T6":{"tl":21,"t":{"c":5,"d":8,"e":11,"h":14,"i":17},"fh":20},"T7":{"tl":22,"t":{"c":5,"d":8,"e":11,"f":14,"h":14,"i":17},"fh":20}},"stat":{"S0":{"sl":41,"s":{"o":21,"1":22,"2":23,"3":24,"4":25,"5":26,"6":27,"7":28,"8":29,"9":30,"F":31,"H":32,"M":33,"L":34,"P":35}},"S1":{"sl":47,"s":{"o":27,"1":28,"2":29,"3":30,"4":31,"5":32,"6":33,"7":34,"8":35,"9":36,"F":37,"H":38,"M":39,"L":40,"P":41}},"S2":{"sl":44,"s":{"o":24,"1":25,"2":26,"3":27,"4":28,"5":29,"6":30,"7":31,"8":32,"9":33,"F":34,"H":35,"M":36,"L":37,"P":38}},"S3":{"sl":36,"s":{"o":18,"1":19,"2":20,"3":21,"4":22,"5":23,"6":24,"7":25,"8":26,"F":27,"H":28,"M":29,"L":30}}},"board":{"LBL":["T0","S0"],"LFS":["T1","S0"],"PBA":["T2","S1"],"PBB":["T2","S1"],"PBC":["T3","S2"],"PBC2":["T3","S2"],"PBD":["T2","S1"],"PBE":["T4","S1"],"PBG":["T3","S2"],"PBL":["T5","S2"],"PBL2":["T5","S2"],"PBL3":["T5","S2"],"PBM":["T6","S3"],"PBM2":["T6","S3"],"PBP":["T5","S2"],"PBT":["T2","S1"],"PBV":["T3","S2"],"PBV2":["T3","S2"],"PBVA":["T7","S2"]}};
let MODELS={};
function loadModelData(){
 try{
  let raw="";
  if(typeof Native!=="undefined"&&Native.asset){raw=Native.asset("models.json");}
  else{const x=new XMLHttpRequest();x.open("GET","../models.json",false);x.send();raw=x.responseText;}
  const d=JSON.parse(raw),incs=d.incs||[],out={};
  for(const k in d.models){const a=d.models[k];out[k]=[a[0],a[1],a[2],incs[a[3]],a[4],a[5]];}
  MODELS=out;
 }catch(e){MODELS={};}
}
loadModelData();

// ---------- helpers ----------
const $=id=>document.getElementById(id);
const sl=ms=>new Promise(r=>setTimeout(r,ms));
const LSget=(k,d)=>{try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v);}catch(e){return d;}};
const LSset=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}};
const LS={get:LSget,set:LSset};
let cfg=Object.assign({ip:'',board:'PBL',model:'PB1150PS2'},LSget('pb_cfg',{}));
let A=Object.assign({reach:true,runaway:true,flameout:true,errors:true},LSget('pb_alarms',{}));
let sch=Object.assign({start:225,steps:[{on:false,temp:250,min:30},{on:false,temp:275,min:60},{on:false,temp:300,min:90},{on:false,temp:325,min:120}],running:false,startedAt:0,applied:0},LSget('pb_sch',{}));
let evLog=LSget('pb_events',[]);
function saveCfg(){LSset('pb_cfg',cfg);} function saveA(){LSset('pb_alarms',A);} function saveSch(){LSset('pb_sch',sch);} function saveEv(){LSset('pb_events',evLog.slice(0,30));}
function toast(t){const e=$('toast');e.textContent=t;e.classList.add('show');clearTimeout(toast._t);toast._t=setTimeout(()=>e.classList.remove('show'),2600);}
function d3(b,o){if(o==null||o+2>=b.length)return null;const h=b[o],t=b[o+1],u=b[o+2];if(h>9||t>9||u>9)return null;const v=h*100+t*10+u;return v===960?null:v;}
function hex(s){const a=[];for(let i=0;i+1<s.length;i+=2)a.push(parseInt(s.substr(i,2),16));return a;}
const TF={a:"p1Target",b:"p2Target",c:"p1Temp",d:"p2Temp",e:"p3Temp",f:"p4Temp",g:"smokerActTemp",h:"grillSetTemp",i:"grillTemp"};
const SF={o:"moduleIsOn","1":"err1","2":"err2","3":"err3","4":"highTempErr","5":"fanErr","6":"hotErr","7":"motorErr","8":"noPellets","9":"erL",F:"fanState",H:"hotState",M:"motorState",L:"lightState",P:"primeState"};
let TT=null,ST=null,BT=null,MN=180,MX=500,INC=[],PROBES=4;
function applyModel(){
 const m=MODELS[cfg.model]||MODELS[cfg.board]||null;
 if(MODELS[cfg.model]){MN=m[1];MX=m[2];INC=m[3].split('/').map(Number);PROBES=m[4];}
 BT=TB.board[cfg.board]||TB.board.PBL; TT=TB.temp[BT[0]]; ST=TB.stat[BT[1]];
}
function decT(x){const b=hex(x||"");if(b.length<TT.tl||b[0]!==254||b[1]!==12)return null;const o={};for(const k in TT.t)o[TF[k]]=d3(b,TT.t[k]);o.isF=b[TT.fh]===1;return o;}
function decS(x){const b=hex(x||"");if(b.length<ST.sl||b[0]!==254||b[1]!==11)return null;const o={};for(const k in ST.s)o[SF[k]]=b[ST.s[k]]===1;return o;}
function fv(v,isf){return v==null?null:(isf===false?Math.round(v*9/5+32):v);}
function txt(v,unit){return v==null?"—":Math.round(v)+(unit===false?"":"°");}

// ---------- native bridge ----------
const MOCK={on:false,prime:false,temp:78,set:180,p1:null,p2:null,p3:null,p4:null};
function enc3(v){if(v==null)return[9,6,0];v=Math.max(0,Math.round(v));return[Math.floor(v/100),Math.floor(v/10)%10,v%10];}
function mkFrame(m,st){
 if(m==='PB.GetState'){
  let b=new Array(28).fill(0);b[0]=254;b[1]=12;
  const put=(off,v)=>{const d=enc3(v);b[off]=d[0];b[off+1]=d[1];b[off+2]=d[2];};
  for(const k in TT.t){const nm=TF[k];const off=TT.t[k];if(nm==='grillTemp')put(off,MOCK.temp);else if(nm==='grillSetTemp')put(off,MOCK.on?MOCK.set:0);else if(nm==='smokerActTemp')put(off,MOCK.temp);else if(nm==='p1Target')put(off,50);else put(off,null);}
  b[TT.fh]=1;b[27]=255;
  let s=new Array(Math.max(45,ST.sl+1)).fill(0);s[0]=254;s[1]=11;
  for(const k in ST.s){const nm=SF[k];const off=ST.s[k];let v=0;if(nm==='moduleIsOn')v=MOCK.on?1:2;else if(nm==='fanState'||nm==='hotState')v=MOCK.on?1:0;else if(nm==='motorState')v=MOCK.on?1:0;else if(nm==='primeState')v=MOCK.prime?1:0;else if(nm==='err1')v=MOCK.temp>700?1:0; s[off]=v;}
  s[s.length-1]=255;
  return{sc_12:b.map(x=>('0'+x.toString(16)).slice(-2)).join('').toUpperCase(),sc_11:s.map(x=>('0'+x.toString(16)).slice(-2)).join('').toUpperCase()};
 }
 return null;
}
const NAT=(typeof Native!=='undefined')?Native:{
 rpc(ip,method,pj){ if(method==='PB.GetState')return JSON.stringify({ok:true,resp:{id:1,result:mkFrame('PB.GetState')}});
  if(method==='PB.SendMCUCommand'){const c=JSON.parse(pj).command;
   if(c==='FE0101FF'){MOCK.on=true;} else if(c==='FE0102FF'){MOCK.on=false;MOCK.prime=false;}
   else if(c==='FE0801FF'){MOCK.prime=true;} else if(c==='FE0800FF'){MOCK.prime=false;}
   else if(c.startsWith('FE0501')&&c.length>=12){const d=[c.substr(6,2),c.substr(8,2),c.substr(10,2)].map(x=>parseInt(x,16));MOCK.set=d[0]*100+d[1]*10+d[2];}
   return JSON.stringify({ok:true,resp:{id:1,result:null}});}
  if(method==='Sys.GetInfo')return JSON.stringify({ok:true,resp:{id:1,result:{id:'PBL-A4E57CEBE614',app:'Lowes',fw_version:'42.42',mg_version:'2.17.0',uptime:1234,fs_free:36897,fs_size:233681}}});
  return JSON.stringify({ok:false,error:'mock: unknown method '+method});},
 updateWeb(){return JSON.stringify({ok:false,error:'mock device: update not available in preview'});},
 beep(k){toast(k==='reach'?'♪ target reached tone':'♪ alarm tone');},
 stopSound(){},info(){return JSON.stringify({version:'1.0 (preview)',sdk:0});}
};
function rpc(method,params){
 if(!cfg.ip)throw new Error('no IP address set');
 const r=NAT.rpc(cfg.ip,method,JSON.stringify(params||{}));
 let o;try{o=JSON.parse(r);}catch(e){throw new Error('bad reply from bridge');}
 if(!o.ok)throw new Error(o.error||'device did not answer');
 const resp=o.resp||{};
 if(resp.error)throw new Error((resp.error&&resp.error.message)||'device error');
 return resp.result;
}

// ---------- state ----------
let S=null,F=null,busy=false,sending=false,lastPoll=0,failCount=0,connOk=false,registered=false;
let alerts={},silenced={},lastAlarmSound=0,reached=false,lastSetSeen=null,runawayN=0,hist=[],foLow=null;
async function poll(retries){
 retries=retries||1;
 let r=null,err='';
 for(let i=0;i<retries;i++){
  try{r=rpc('PB.GetState');}catch(e){r=null;err=(e&&e.message)||'error';}
  if(r&&typeof r==='object'&&decT(r.sc_12||''))break;
  if(i<retries-1)await sl(500);
 }
 if(r&&typeof r==='object'){
  const t=decT(r.sc_12||''),s=decS(r.sc_11||'');
  if(t){S=t;if(s)F=s;connOk=true;failCount=0;lastPoll=Date.now();}
  else{err='no state frame from grill';}
 }else{
  failCount++;if(failCount>=2)connOk=false;
 }
 if(!connOk)setConn(false,err||'offline');
 else setConn(true,'');
 draw();
 if(connOk)evaluate();
}
async function cmd(frame,label){
 if(sending){toast('Wait for the last command');return false;}
 sending=true;
 try{
  if(!cfg.ip){toast('Set the grill IP address in SETUP');return false;}
  rpc('PB.SendMCUCommand',{command:frame});
  await sl(250);
  for(let i=0;i<6;i++){await poll(1);if(connOk&&S)break;await sl(400);}
  if(label)toast(label);
  return true;
 }catch(e){toast('Command failed: '+((e&&e.message)||e));return false;}
 finally{sending=false;}
}
function setTempFrame(n){
 n=Math.floor(Number(n));
 if(!isFinite(n))return null;
 n=Math.max(0,Math.min(999,n));
 return 'FE0501'+('00'+n).slice(-3).split('').map(c=>'0'+c).join('')+'FF';
}
function sendSetTemp(n,label){const f=setTempFrame(n);if(!f)return Promise.resolve(false);return cmd(f,label||('Set temperature '+n+'°F'));}

// ---------- draw ----------
function setConn(ok,err){
 connOk=ok;
 $('connDot').className='dot '+(ok?'on':'err');
 $('connTxt').textContent=ok?'LIVE':'OFFLINE';
 $('connStatus').textContent=ok?('Connected to '+cfg.ip):('Not connected'+(err?': '+err:''));
 if(!ok){$('gState').textContent='—';}
}
function draw(){
 const on=!!(F&&F.moduleIsOn===true);
 const cur=S?fv(S.grillTemp,S.isF):null;
 const set=S?S.grillSetTemp:null;
 $('gCur').textContent=cur==null?'—':Math.round(cur);
 $('gSet').textContent=set==null?'—':(set===0?'OFF':set+'°F');
 $('sSet').textContent=set==null?'—':(set===0?'OFF':set);
 $('gState').textContent=on?'ON':'OFF';$('gState').className='gstate'+(on?' on':'');
 const setPill=(id,onv,warn)=>{const e=$(id);e.className='pill'+(warn?' warn':(onv?' on':''));};
 setPill('p-on',on,false);setPill('p-fan',!!(F&&F.fanState),false);setPill('p-aug',!!(F&&F.motorState),false);
 setPill('p-hot',!!(F&&F.hotState),false);setPill('p-prm',!!(F&&F.primeState),false);
 for(let i=1;i<=4;i++){
  const e=$('pv'+i);if(!e)continue;
  const v=S?fv(S['p'+i+'Temp'],S.isF):null;e.textContent=txt(v);
 }
 const R=82,C=2*Math.PI*R,ARC=0.75*C,maxT=Math.max(MX||500,650,set||0);
 const tr=$('gTrack'),vl=$('gVal'),tk=$('gTick');
 tr.setAttribute('stroke-dasharray',ARC+' '+C);tr.setAttribute('transform','rotate(135 100 100)');
 const frac=cur==null?0:Math.max(0,Math.min(1,cur/maxT));
 vl.setAttribute('stroke-dasharray',(frac*ARC)+' '+C);vl.setAttribute('transform','rotate(135 100 100)');
 const tg=135+Math.max(0,Math.min(1,(set||0)/maxT))*270, a=tg*Math.PI/180;
 tk.setAttribute('x1',100+68*Math.cos(a));tk.setAttribute('y1',100+68*Math.sin(a));
 tk.setAttribute('x2',100+95*Math.cos(a));tk.setAttribute('y2',100+95*Math.sin(a));
 document.querySelectorAll('#lad button').forEach(b=>{b.classList.toggle('sel',set!=null&&Number(b.dataset.t)===set);});
 $('hdrSub').textContent=(cfg.model||'Grill')+' · '+(cfg.board||'');
 $('foot').textContent=S?('Updated '+new Date(lastPoll).toLocaleTimeString()+(F?(' · fan '+(F.fanState?'on':'off')+' · auger '+(F.motorState?'on':'off')+' · igniter '+(F.hotState?'on':'off')):'')):'No data from grill';
}
function buildProbes(){
 let h='';for(let i=1;i<=4;i++)h+='<div class="probe"><div class="lbl">PROBE '+i+'</div><div class="v" id="pv'+i+'">—</div></div>';
 $('probes').innerHTML=h;
 $('probes').style.gridTemplateColumns='repeat('+Math.max(1,Math.min(4,PROBES||4))+',1fr)';
}
function buildLadder(){
 let h='';
 const solid=new Set(INC);
 for(let t=MN;t<=MX;t+=5)h+='<button class="'+(solid.has(t)?'v':'d')+'" data-t="'+t+'">'+t+'</button>';
 $('lad').innerHTML=h;
}
function buildSetupSelects(){
 const boards=Object.keys(TB.board);
 const mods=Object.keys(MODELS);
 const curModel=MODELS[cfg.model]?cfg.model:(mods.find(m=>MODELS[m][0]===cfg.board)||mods[0]);
 if(!cfg.model||!MODELS[cfg.model])cfg.model=curModel;
 cfg.board=MODELS[cfg.model][0];
 $('selBoard').innerHTML=boards.map(b=>'<option value="'+b+'">'+b+'</option>').join('');
 $('selBoard').value=cfg.board;
 fillModels();
 $('ipIn').value=cfg.ip||'';
}
function fillModels(){
 const list=Object.keys(MODELS).filter(m=>MODELS[m][0]===cfg.board).sort();
 $('selModel').innerHTML=list.map(m=>'<option value="'+m+'">'+m+'</option>').join('');
 $('selModel').value=list.indexOf(cfg.model)>=0?cfg.model:list[0];
}
