
/* РельсЛаб · симуляция готового макета */
/* ---- SIM: движок готового макета (preset) ---- */
(function sim(){
  const RL = window.RL;
  const {NS,$,el$,svgEl,mmss,clamp}=RL;

  const MAX_CARS=8;
  const LOOK=120,STEP=2,GAP=10;
  const {wasm}=LV;
  const ids=['O','I','C1','C2'];
  const indices={O:0,I:1,C1:2,C2:3};
  const blockName=k=>k<0?null:ids[k>>4]+':'+(k&15);
  function blockId(k){if(!k)return -1;const [t,n]=k.split(':');return indices[t]*16+Number(n)}
  const effDec=tr=>wasm.brake(tr.len);

  /* ---- геометрия путей ---- */
  const T={};
  // интерполяция угла по кратчайшей дуге (в градусах)
  const wrapA=a=>{while(a>180)a-=360;while(a<-180)a+=360;return a};
  // Путь разбивается в таблицу один раз при старте. Дальше все позиции —
  // чтение из массива, без дорогих getPointAtLength() на каждый кадр.
  const TS=2;
  function mk(id,path,n){
    const len=path.getTotalLength();
    const m=Math.max(1,Math.ceil(len/TS)+1);
    const xs=new Float32Array(m),ys=new Float32Array(m);
    const loop=(id==='O'||id==='I');
    wasm.preset_track(indices[id],len,n);
    let angle=0,p=path.getPointAtLength(0);
    for(let i=0;i<m;i++){
      const next=(i+1)*TS;
      const q=path.getPointAtLength(loop?next%len:Math.min(len,next));
      const dx=q.x-p.x,dy=q.y-p.y;
      if(dx!==0||dy!==0)angle=Math.atan2(dy,dx)*180/Math.PI;
      xs[i]=p.x;ys[i]=p.y;
      wasm.preset_point(indices[id],xs[i],ys[i],Math.fround(angle));
      p=loop&&next>len?path.getPointAtLength(len):q;
    }
    T[id]={id,el:path,len,n,bl:len/n,loop,xs,ys,ts:TS};
  }
  mk('O',$('p-outer'),8);mk('I',$('p-inner'),6);mk('C1',$('p-c1'),1);mk('C2',$('p-c2'),1);
  function nearest(tr,x,y){
    const N=Math.floor(tr.len/tr.ts)+1;let best=0,bd=1e12;
    for(let i=0;i<N;i++){
      const dx=tr.xs[i]-x,dy=tr.ys[i]-y,d=dx*dx+dy*dy;
      if(d<bd){bd=d;best=i}
    }
    return best*tr.ts;
  }
  const S={sA:nearest(T.O,330,40),sB:nearest(T.I,470,130),sC:nearest(T.I,470,290),sD:nearest(T.O,330,380)};
  wasm.preset_joins(S.sA,S.sB,S.sC,S.sD);
  const SW={1:{div:false,x:330,y:40},2:{div:false,x:470,y:290}};

  const key=st=>{const tr=T[st.t];const s=(st.s%tr.len+tr.len)%tr.len;return st.t+':'+Math.min(tr.n-1,Math.floor(s/tr.bl))};
  const lab=k=>{const a=k.split(':');if(a[0]==='O')return 'О'+(+a[1]+1);if(a[0]==='I')return 'В'+(+a[1]+1);return 'перемычка '+a[0].charAt(1)};

  const flags=()=>Number(SW[1].div)+2*Number(SW[2].div);
  function adv(st,ds){
    wasm.preset_next(indices[st.t],st.s,ds,flags());
    const p=LV.out;st.t=ids[p[0]];st.s=p[1];return st;
  }
  function sample(t,s){
    wasm.preset_pose(indices[t],s);
    const p=LV.out;
    return {x:p[0],y:p[1],a:p[2],s:p[3],k:blockName(p[4]),t};
  }
  /* ---- слои (создаются один раз) ---- */
  const gTies=$('g-ties'),gBlk=$('g-blk'),gRoute=$('g-route'),gLamp=$('g-lamp'),gObs=$('g-obs'),gTr=$('g-trains'),gCv=$('g-cv');
  ids.forEach(id=>{const d=T[id].el.getAttribute('d');svgEl('path',{d,'class':'tie'},gTies);svgEl('path',{d,'class':'cl'},gTies)});
  const blkEls=[];
  ids.forEach(id=>{
    const tr=T[id],d=tr.el.getAttribute('d');
    for(let i=0;i<tr.n;i++){
      const p=svgEl('path',{d,'class':'blk'},gBlk);
      if(tr.n>1){p.setAttribute('stroke-dasharray',(tr.bl-4)+' '+tr.len);p.setAttribute('stroke-dashoffset',String(-(i*tr.bl+2)))}
      blkEls.push({k:id+':'+i,el:p});
    }
  });
  const route1=svgEl('path',{d:T.C1.el.getAttribute('d'),'class':'route'},gRoute);
  const route2=svgEl('path',{d:T.C2.el.getAttribute('d'),'class':'route'},gRoute);
  const lamps=[];
  ['O','I'].forEach(id=>{
    const tr=T[id],c={x:400,y:210};
    for(let i=0;i<tr.n;i++){
      const s=i*tr.bl,p=tr.el.getPointAtLength(s),q=tr.el.getPointAtLength((s+1)%tr.len);
      let tx=q.x-p.x,ty=q.y-p.y;const l=Math.hypot(tx,ty)||1;tx/=l;ty/=l;
      let nx=-ty,ny=tx;const dot=(p.x-c.x)*nx+(p.y-c.y)*ny;
      const out=id==='O';if((out&&dot<0)||(!out&&dot>0)){nx=-nx;ny=-ny}
      const bkKey=id+':'+i;
      const lm=svgEl('circle',{cx:(p.x+nx*14).toFixed(1),cy:(p.y+ny*14).toFixed(1),r:4.8,'class':'lamp go'},gLamp);
      const tt=svgEl('title',{},lm);tt.textContent='Светофор блока '+lab(bkKey);
      lamps.push({k:bkKey,el:lm});
    }
  });

  /* ---- поезда ---- */
  const DEFS=[
    {id:'A',name:'Поезд А',auto:false,vmax:120,color:'var(--train-a)',t:'O',s:700,len:3},
    {id:'B',name:'Поезд Б',auto:true,vmax:90,color:'var(--t-a)',t:'O',s:1500,len:4},
    {id:'C',name:'Поезд В',auto:true,vmax:75,color:'var(--t-b)',t:'I',s:300,len:2},
    {id:'D',name:'Поезд Г',auto:true,vmax:85,color:'#ad8df2',t:'I',s:650,len:3},
    {id:'E',name:'Поезд Д',auto:true,vmax:95,color:'#e8b85d',t:'O',s:220,len:3},
    {id:'F',name:'Поезд Е',auto:true,vmax:80,color:'#e286ad',t:'O',s:1100,len:3}
  ];
  const trains=[],pool=[];
  DEFS.forEach(d=>{
    const tr={def:d,name:d.name,vmax:d.vmax,len:d.len,speed:RL.reducedMotion()?0:(d.auto?100:55),cars:[]};
    const g=svgEl('g',{'class':'train-g'},gTr);
    tr.beam=svgEl('use',{href:'#beam-shape','class':'headlight'},g);
    for(let k=0;k<MAX_CARS;k++){
      const cg=svgEl('g',{},g);
      svgEl('rect',{x:-9,y:-4.5,width:18,height:9,rx:2,'class':'car',style:'fill:'+d.color+(k===0?'':';fill-opacity:.72')},cg);
      if(k===0)svgEl('rect',{x:2,y:-3,width:5,height:6,rx:1,'class':'cab'},cg);
      else svgEl('rect',{x:-5,y:-2.5,width:10,height:5,rx:1,'class':'cargo-stripe'},cg);
      if(k>=tr.len)cg.setAttribute('display','none');
      tr.cars.push(cg);
    }
    tr.tailLamp1=svgEl('circle',{r:1.5,'class':'taillight'},g);
    tr.tailLamp2=svgEl('circle',{r:1.5,'class':'taillight'},g);
    const tg=svgEl('g',{},g);
    tr.tagBg=svgEl('rect',{x:-8,y:-9,width:16,height:15,rx:3,'class':'tagbg'},tg);
    const tx=svgEl('text',{y:2,'class':'tag'},tg);tx.textContent=d.id;
    tr.tag=tg;tr.g=g;
    pool.push(tr);
  });

  /* ---- CV layer ---- */
  let cvOn=false;const cvItems=[];
  svgEl('text',{x:16,y:24,'class':'cv-hud'},gCv).textContent='CAM_01 · YOLOv8-RAIL · ДЕТЕКЦИЯ СОСТАВОВ';
  pool.forEach(()=>{
    const group=svgEl('g',{},gCv);
    const box=svgEl('rect',{x:0,y:0,width:20,height:20,rx:3,'class':'cv-box'},group);
    const bg=svgEl('rect',{x:0,y:0,width:118,height:15,rx:2,'class':'cv-lbl-bg'},group);
    const tx=svgEl('text',{x:0,y:0,'class':'cv-lbl'},group);
    cvItems.push({box,bg,tx,g:group});
  });
  /* Persistent simulated obstruction, until the visitor clears it. */
  let obstacle=null;
  const obsLayer=RL.obstacleLayer(gObs,gCv);
  function obsStatus(){RL.obstacleStatus('obs-btn',obstacle,trains.some(t=>t.wait&&obstacle&&t.bk===obstacle.k),autoP.enabled);}

  let simT=0;
  const logs=[];
  const logEl=el$('log'),cntEl=el$('cnt');

  function log(msg){
    logs.unshift(mmss(simT)+'  '+msg);
    if(logs.length>5)logs.pop();
    // rebuild log list
    logEl.textContent='';
    for(const l of logs){const li=document.createElement('li');li.textContent=l;logEl.appendChild(li)}
  }
  const needTrailLen=tr=>(tr.len-1)*GAP+6;
  function syncTrailLen(tr){
    // Reuse the actual travelled route when adding carriages. Extrapolating
    // backwards from the current ring can put a new carriage on the wrong
    // branch after a switch, stretching the CV rectangle across the map.
    const need=needTrailLen(tr);
    if(tr.trail.length<need&&tr._route&&tr._route.at(-1)===tr.trail.at(-1)){
      tr.trail=tr._route.slice(-need);
    }
    while(tr.trail.length<need){
      const tp=tr.trail[0];let t=tp.t,s=tp.s-STEP;
      if(s<0){
        if(t==='O')s+=T.O.len;
        else if(t==='I')s+=T.I.len;
        else if(t==='C1'){t='O';s=S.sA+s}
        else{t='I';s=S.sC+s}
      }
      tr.trail.unshift(sample(t,s));
    }
    while(tr.trail.length>need)tr.trail.shift();
  }
  function setTrainLen(idx,newLen){
    if(recovery.running||obstacle)return;const tr=trains[idx];newLen=clamp(newLen,1,MAX_CARS);
    if(tr.len===newLen)return;
    tr.len=newLen;
    if(tr.trail&&tr.trail.length)syncTrailLen(tr);
    for(let k=0;k<MAX_CARS;k++)tr.cars[k].setAttribute('display',k<newLen?'inline':'none');
    log(tr.name+': длина состава '+newLen+' ваг.');
    ui();draw();
  }

  const recovery=RL.collisionRecovery({getTrains:()=>trains,seed(tr){
    const path=tr.trail.slice(),first=path[0];let t=first.t,pos=first.s;
    for(let i=0;i<175;i++){pos-=STEP;if(pos<0){if(t==='C1'){t='O';pos=S.sA+pos;}else if(t==='C2'){t='I';pos=S.sC+pos;}else pos+=T[t].len;}path.unshift(sample(t,pos));}return path;
  },next:nextHead,restore(tr,p){tr.st={t:p.t,s:p.s};},trailSize:needTrailLen,log});
  function place(){
    recovery.cancel();
    trains.forEach(tr=>{
      const d=tr.def,need=needTrailLen(tr);
      tr.st={t:d.t,s:d.s};tr.trail=[];
      for(let i=need-1;i>=0;i--)tr.trail.push(sample(d.t,d.s-i*STEP));
      tr.v=0;tr.vSm=0;
      tr.acc=0;tr.wait=false;tr.bk=null;tr._nx=null;tr._collisionStopped=false;recovery.reset(tr);
    });
  }
  function pushTrailFwd(tr){const need=needTrailLen(tr);tr.trail.push(sample(tr.st.t,tr.st.s));while(tr.trail.length>need)tr.trail.shift();recovery.record(tr)}
  const occ=tr=>{const o={};for(const p of tr.trail)o[p.k]=1;return o};

  /* ---- плавная интерполяция состава между дискретными точками trail ---- */
  function lerpInto(out,p,q,f){
    out.x=p.x+(q.x-p.x)*f;out.y=p.y+(q.y-p.y)*f;
    out.a=wrapA(p.a+wrapA(q.a-p.a)*f);
    out.k=f<0.5?p.k:q.k;out.t=p.t;out.s=p.s+(q.s-p.s)*f;
    return out;
  }
  const _vp=[];for(let i=0;i<64;i++)_vp.push({x:0,y:0,a:0,k:'',t:'',s:0});
  let _vpi=0;
  // позиция по «индексу» в trail с дробной частью; idx>n-1 — экстраполяция вперёд
  function vpos(tr,idx){
    const t=tr.trail,n=t.length;
    if(!n)return _vp[0];
    if(idx<=0)return t[0];
    if(idx>=n-1){
      const f=idx-(n-1);
      if(f>0&&tr._nx)return lerpInto(_vp[_vpi++&63],t[n-1],tr._nx,Math.min(1,f));
      return t[n-1];
    }
    const i=Math.floor(idx);
    return lerpInto(_vp[_vpi++&63],t[i],t[i+1],idx-i);
  }
  // головная точка на следующий шаг пути (для дробного хода вперёд)
  function nextHead(tr){
    const st={t:tr.st.t,s:tr.st.s};adv(st,STEP);return sample(st.t,st.s);
  }

  /* ---- safety / blocks ---- */
  function buildNearCache(){
    wasm.preset_begin(blockId(obstacle?.k),obstacle?.x||0,obstacle?.y||0);
    for(let i=0;i<trains.length;i++){
      const tr=trains[i],a=tr.trail,n=a.length,first=Math.max(0,n-1-(tr.len-1)*GAP);
      for(let j=first;j<n;j+=2)wasm.preset_occupy(i,a[j].x,a[j].y);
      if((n-1-first)%2)wasm.preset_occupy(i,a[n-1].x,a[n-1].y);
    }
  }
  const MERGE_HOLD=76,MERGE_EXIT=34;
  const merges=[{branch:'C1',ring:'I',pos:S.sB,owner:null},{branch:'C2',ring:'O',pos:S.sD,owner:null}];
  const forwardDistance=(s,p,len)=>(p-s+len)%len;
  function mergeDistance(st,m){
    if(st.t===m.branch)return Math.max(0,T[m.branch].len-st.s);
    if(st.t===m.ring)return forwardDistance(st.s,m.pos,T[m.ring].len);
    return Infinity;
  }
  function inMerge(p,m){
    if(p.t===m.branch)return T[m.branch].len-p.s<MERGE_HOLD+10;
    if(p.t!==m.ring)return false;
    return forwardDistance(p.s,m.pos,T[m.ring].len)<MERGE_HOLD+10||forwardDistance(m.pos,p.s,T[m.ring].len)<MERGE_EXIT;
  }
  function occupiedMerge(tr,m){return tr.trail.slice(-((tr.len-1)*GAP+1)).some(p=>inMerge(p,m));}
  function updateMerges(){
    for(const m of merges){
      if(m.owner&&!trains.includes(m.owner))m.owner=null;
      if(m.owner&&!occupiedMerge(m.owner,m)&&mergeDistance(m.owner.st,m)>MERGE_HOLD+100)m.owner=null;
      if(m.owner&&m.owner.speed<=0&&!occupiedMerge(m.owner,m))m.owner=null;
      if(m.owner)continue;
      const inside=trains.filter(t=>occupiedMerge(t,m));
      if(inside.length){m.owner=inside.sort((a,b)=>mergeDistance(a.st,m)-mergeDistance(b.st,m))[0];continue;}
      const candidates=trains.filter(t=>t.speed>0&&mergeDistance(t.st,m)<=MERGE_HOLD+95);
      candidates.sort((a,b)=>mergeDistance(a.st,m)-mergeDistance(b.st,m));
      m.owner=candidates[0]||null;
    }
  }
  function plan(i){
    const tr=trains[i],st=tr.st;
    const locked=Number(merges[0].owner!==tr)+2*Number(merges[1].owner!==tr);
    const db=wasm.preset_plan(i,indices[st.t],st.s,LOOK+(tr.len-1)*10,flags(),locked);
    return {db,bk:blockName(LV.out[0])};
  }

  function swLocked(n){const s=SW[n],origin=n===1?'O':'I',branch=n===1?'C1':'C2';return trains.some(tr=>tr.trail.slice(-((tr.len-1)*GAP+1)).some(p=>(p.t===origin||p.t===branch)&&Math.hypot(p.x-s.x,p.y-s.y)<28));}
  const sw1m=el$('sw1m'),sw2m=el$('sw2m');
  function paintSw(){
    sw1m.classList.toggle('on',SW[1].div);sw2m.classList.toggle('on',SW[2].div);
    route1.classList.toggle('on',SW[1].div);route2.classList.toggle('on',SW[2].div);
  }
  const autoP=RL.dispatcherControl('auto-preset',on=>{
    autoClockP=0;autoApproachP.clear();
    [sw1m,sw2m].forEach(m=>m.setAttribute('aria-disabled',String(on)));
    log('Автодиспетчер: '+(on?'включён':'выключен'));
  });
  let autoClockP=0;const autoApproachP=new Map();
  // Score the actual available path, not a timer-based random switch.
  function clearanceP(i,d){
    const st=trains[i].st,max=d+230;
    return Math.min(max,wasm.preset_plan(i,indices[st.t],st.s,max,flags(),0));
  }
  function autoDispatchP(dt){
    if(!autoP.enabled)return;
    autoClockP-=dt;if(autoClockP>0)return;autoClockP=.22;
    const population={O:0,I:0};for(const t of trains){population[t.st.t==='C1'?'I':t.st.t==='C2'?'O':t.st.t]++;}
    for(const n of [1,2]){
      const origin=n===1?'O':'I',dest=n===1?'I':'O',pos=n===1?S.sA:S.sC;
      const options=trains.map((t,i)=>({t,i,d:t.st.t===origin?(pos-t.st.s+T[origin].len)%T[origin].len:Infinity})).filter(x=>x.t.speed>0&&x.d<=185).sort((a,b)=>a.d-b.d);
      const candidate=options[0];if(!candidate){autoApproachP.delete(n);continue;}
      if(swLocked(n))continue;
      const {i,d}=candidate,old=SW[n].div;
      SW[n].div=false;const straight=clearanceP(i,d);
      SW[n].div=true;const branch=clearanceP(i,d);
      SW[n].div=old;
      const next=!!wasm.choose_switch(old,autoApproachP.get(n)!==i,d,straight,branch,
        T[n===1?'C1':'C2'].len,population[dest]<population[origin]);
      autoApproachP.set(n,i);
      if(next!==old){SW[n].div=next;paintSw();const msg='Стрелка '+n+' · '+(next?(n===1?'на внутреннее кольцо':'на внешнее кольцо'):'прямо');autoP.changed(msg);log('Авто: '+msg);}
    }
  }
  function userSw(n){
    if(autoP.enabled||recovery.running)return;
    if(swLocked(n)){log('Стрелка '+n+' занята составом, переключить нельзя');return}
    SW[n].div=!SW[n].div;paintSw();
    log('Стрелка '+n+': '+(SW[n].div?(n===1?'на внутреннее кольцо':'на внешнее кольцо'):'прямо'));if(transport.paused)draw();
  }

  function clearObstacle(writeLog=true){
    if(!obstacle)return;
    const k=obstacle.k;obstacle=null;obsLayer.draw(null,false);obsStatus();
    if(writeLog)log('Помеха на блоке '+lab(k)+' устранена');
  }
  function spawnObstacle(){
    if(obstacle){clearObstacle();draw();return}
    if(recovery.running){el$('obs-btn-note').textContent='Дождитесь завершения разъезда';return;}
    const occs=trains.map(occ),allOcc=Object.assign({},...occs);
    const unsafe=new Set();
    for(const tr of trains){const st={...tr.st};const dmax=tr.v*tr.v/(2*effDec(tr)*.7)+55;
      for(let d=0;d<=dmax;d+=STEP){unsafe.add(key(st));adv(st,STEP);}}
    let found=null;
    for(const m of trains){const st={...m.st};for(let d=STEP;d<=650;d+=STEP){adv(st,STEP);if(d<145)continue;
      const k=key(st),pt=sample(st.t,st.s);
      if(!allOcc[k]&&!unsafe.has(k)&&Math.hypot(pt.x-SW[1].x,pt.y-SW[1].y)>60&&Math.hypot(pt.x-SW[2].x,pt.y-SW[2].y)>60&&!trains.some(t=>t.trail.some(p=>Math.hypot(p.x-pt.x,p.y-pt.y)<30))){found={k,x:pt.x,y:pt.y,a:pt.a};break;}}
      if(found)break;}
    if(!found){el$('obs-btn-note').textContent='Нет свободного участка с запасом торможения';return;}
    obstacle=found;obsStatus();draw();log('Помеха установлена на блоке '+lab(found.k));
  }

  function update(dt){
    simT+=dt;
    if(recovery.tick(dt))return;
    const plans=[];
    buildNearCache();
    autoDispatchP(dt);
    updateMerges();
    for(let i=0;i<trains.length;i++)plans[i]=plan(i);
    trains.forEach((tr,i)=>{
      const pl=plans[i];
      const wait=!!wasm.drive(tr.len,tr.v,tr.vmax,tr.speed,pl.db,dt,false);
      tr.v=LV.out[0];tr.acc+=LV.out[1];
      if(wait&&!tr.wait){
        const reason=obstacle&&pl.bk===obstacle.k?'помеха на пути':'блок '+lab(pl.bk)+' занят';
        log(tr.name+' остановлен: '+reason);
      }
      if(!wait&&tr.wait&&tr.speed>0)log(tr.name+' продолжил движение');
      tr.wait=wait;tr.bk=pl.bk;

      while(tr.acc>=STEP){tr.acc-=STEP;adv(tr.st,STEP);pushTrailFwd(tr)}
    });
    if(!obstacle)recovery.check();
  }

  /* ---- render ---- */
  const isDay=()=>document.documentElement.getAttribute('data-theme')==='light';
  const paintAttr=(node,k,v)=>{v=String(v);if(node.getAttribute(k)!==v)node.setAttribute(k,v);};
  function draw(dt){
    dt=dt||1/60;
    const all={};let cnt=0;
    if(obstacle)all[obstacle.k]=1;
    const day=isDay();
    trains.forEach((tr,ti)=>{
      const n=tr.trail.length;
      const phi=clamp(tr.acc/STEP,0,1);            // недойденная доля шага
      // сглаженная скорость — показания приборов и подписи CV не «прыгают»
      tr.vSm=(tr.vSm===undefined)?tr.v:tr.vSm+(tr.v-tr.vSm)*(1-Math.exp(-dt*6));
      const headIdx=n-1+phi;                // непрерывная позиция головы
      tr._nx=tr._recoverNext||nextHead(tr); // следующая точка головы (для дробного хода)
      const carPt=k=>vpos(tr,Math.max(0,headIdx-k*GAP));
      const pHead=vpos(tr,headIdx);
      const pTail=carPt((tr.len-1));
      let minX=1e9,minY=1e9,maxX=-1e9,maxY=-1e9;const parts=[];
      for(let k=0;k<tr.len;k++){
        const p=carPt(k);
        const q=RL.paintCvCar(tr.cars[k],p.x,p.y,p.a,2,cvOn);
        if(q){minX=Math.min(minX,q.l);maxX=Math.max(maxX,q.r);minY=Math.min(minY,q.t);maxY=Math.max(maxY,q.b);parts.push(q);}
      }
      const frontPt=pHead;
      const frontAng=pHead.a;
      const rearPt=pTail;
      const rearRad=pTail.a*Math.PI/180;

      paintAttr(tr.beam,'transform','translate('+frontPt.x.toFixed(2)+' '+frontPt.y.toFixed(2)+') rotate('+frontAng.toFixed(2)+')');
      paintAttr(tr.beam,'visibility',(!day&&tr.v>1)?'visible':'hidden');

      const rx=rearPt.x-Math.cos(rearRad)*9,ry=rearPt.y-Math.sin(rearRad)*9;
      const nx=-Math.sin(rearRad)*2.6,ny=Math.cos(rearRad)*2.6;
      paintAttr(tr.tailLamp1,'cx',(rx+nx).toFixed(2));paintAttr(tr.tailLamp1,'cy',(ry+ny).toFixed(2));
      paintAttr(tr.tailLamp2,'cx',(rx-nx).toFixed(2));paintAttr(tr.tailLamp2,'cy',(ry-ny).toFixed(2));

      paintAttr(tr.tag,'transform','translate('+pHead.x.toFixed(2)+' '+(pHead.y-17).toFixed(2)+')');
      if(cvOn){cvItems[ti].parts=parts;RL.drawCameraBox(cvItems[ti],minX,minY,maxX,maxY,tr,dt);}
      const o=occ(tr);for(const k in o)all[k]=1;
    });
    obsLayer.draw(obstacle,cvOn);
    if(cvOn)RL.layoutCameraLabels(cvItems.slice(0,trains.length).concat(obstacle?[obsLayer.cv]:[]),dt);
    for(const k in all)cnt++;
    for(let i=0;i<blkEls.length;i++){
      const b=blkEls[i];
      if(b.el.classList.contains('on')!==!!all[b.k])b.el.classList.toggle('on',!!all[b.k]);
    }
    for(let i=0;i<lamps.length;i++){
      const lk=lamps[i].k;
      paintAttr(lamps[i].el,'class',(all[lk]?'lamp stop':'lamp go'));
    }
    if(cntEl.textContent!==String(cnt))cntEl.textContent=String(cnt);
    if(obstacle)obsStatus();
  }

  /* ---- UI refresh (throttled) ---- */
  const tstateEl=el$('tstate');
  let rows=[];
  function rebuildPresetRows(){tstateEl.replaceChildren();rows=trains.map((tr,idx)=>{
    const controls=RL.trainControl(tr, len=>setTrainLen(idx,len), speed=>log(tr.name+': задана скорость '+speed+'%'));
    tstateEl.appendChild(controls.row);
    return controls;
  });}
  function configurePreset(n){
    trains.splice(0,trains.length,...pool.slice(0,n));
    pool.forEach((tr,i)=>{tr.g.setAttribute('display',i<n?'inline':'none');cvItems[i].g.setAttribute('display',i<n?'inline':'none');});
    rebuildPresetRows();
  }
  function ui(){
    trains.forEach((tr,idx)=>{
      const v=tr.vSm??tr.v;
      const state=tr.recovering?'разъезд':tr.wait?'ждёт ('+lab(tr.bk)+')':(v<2?'стоит':'идёт');
      rows[idx].update(Math.round(v/tr.vmax*100)+'% · '+state,MAX_CARS,!!obstacle);
    });
  }

  /* ---- animation loop ---- */
  const simPanel=el$('sim-preset');
  function resetClock(){wasm.reset_clock(0)}
  function frame(ts){
    const enabled=true;
    return RL.standFrame(0,ts,enabled,enabled&&!transport.paused,update,draw,ui);
  }

  /* ---- controls wiring ---- */
  function resetScene(){
    merges.forEach(m=>m.owner=null);SW[1].div=false;SW[2].div=false;paintSw();autoClockP=0;autoApproachP.clear();autoP.reset();
    trains.forEach(tr=>{
      tr.len=tr.def.len;
      tr.speed=RL.reducedMotion()?0:(tr.def.auto?100:55);
      tr.vSm=undefined;
      tr.cars.forEach((car,idx)=>car.setAttribute('display',idx<tr.len?'inline':'none'));
    });
    clearObstacle(false);
    place();
    transport.resume();
    resetClock();simT=0;logs.length=0;
    RL.resetCameraBoxes(cvItems);
    log('Готовый макет сброшен');
    ui();draw();
  }
  const transport=RL.transportControls('preset-transport',el$('live-preset'),log,()=>{
    recovery.cancel();transport.park();
    trains.forEach(tr=>{tr.v=tr.vSm=0;tr.wait=false;tr._collisionStopped=false;});
    log('Все составы остановлены');
    ui();draw();
  },resetScene);
  const cvBtn=el$('cv-btn');
  cvBtn.addEventListener('click',()=>{
    cvOn=!cvOn;
    if(cvOn){RL.resetCameraBoxes(cvItems);gCv.removeAttribute('hidden');draw()}
    else gCv.setAttribute('hidden','true');
    cvBtn.classList.toggle('active-cv',cvOn);cvBtn.setAttribute('aria-pressed',String(cvOn));cvBtn.textContent=cvOn?'Камера ИИ: вкл':'Камера ИИ: выкл';
    RL.setStatus('cv',cvOn,cvOn?'вкл':'выкл');
    log(cvOn?'Камера ИИ (CV): распознавание составов и габаритов включено':'Камера ИИ (CV) выключена');
  });
  el$('obs-btn').addEventListener('click',spawnObstacle);
  [['sw1m',1],['sw2m',2]].forEach(([id,n])=>{
    const e=$(id);
    e.addEventListener('click',()=>userSw(n));
    e.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();userSw(n)}});
  });

  const countP=el$('preset-count');
  countP.addEventListener('input',()=>{el$('preset-count-v').textContent=countP.value;});
  countP.addEventListener('change',()=>{configurePreset(+countP.value);resetScene()});
  /* ---- boot ---- */
  configurePreset(3);place();paintSw();
  transport.resume();
  ui();draw();
  RL.frameLoop(simPanel,frame,resetClock);
})();

