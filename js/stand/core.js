
/* РельсЛаб · ядро: утилиты, кэш DOM */
/* ================================================================
   РЕЛЬСЛАБ v6.0 — Модернизированная платформа
   Архитектура: единое ядро (RL namespace) + модули симуляции.
   Модули: fx (звук/тема) → core (утилиты) → sim (движок) →
   ui (панели) → builder (конструктор).
   ================================================================ */
'use strict';

/* ---- CORE: утилиты, общие для всех модулей ---- */
window.RL = {};
const RL = window.RL;
(function core(){
  const NS='http://www.w3.org/2000/svg';
  const $=id=>document.getElementById(id);
  const svgEl=(n,a,p)=>{const e=document.createElementNS(NS,n);for(const k in a)e.setAttribute(k,a[k]);if(p)p.appendChild(e);return e};
  const mmss=t=>{const m=Math.floor(t/60),s=Math.floor(t%60);return (m<10?'0':'')+m+':'+(s<10?'0':'')+s};
  const clamp=(v,lo,hi)=>v<lo?lo:v>hi?hi:v;
  const reducedMotion=()=>window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Кэш DOM-элементов — заполняется лениво, переиспользуется в циклах
  const cache={};
  function el$(id){return cache[id]||(cache[id]=$(id))}
  // One animation clock for all panels. Inactive engines receive no frame callbacks.
  const engines=[];let active=null,raf=0;
  function schedule(){if(!raf&&!document.hidden)raf=requestAnimationFrame(step);}
  function step(ts){raf=0;const next=engines.find(e=>!e.panel.hidden)||null;
    if(next!==active){if(active)active.reset();active=next;if(active)active.reset();}
    if(active&&active.frame(ts))schedule();
  }
  const observePanels=new MutationObserver(schedule);
  function frameLoop(panel,frame,reset){
    engines.push({panel,frame,reset});
    observePanels.observe(panel,{attributes:true,attributeFilter:['hidden']});
    schedule();
  }
  observePanels.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  window.addEventListener('pageshow',schedule);
  window.addEventListener('resize',schedule,{passive:true});
  // Static and paused panels release the animation clock until a user event or state change.
  function standFrame(mode,ts,enabled,running,update,draw,ui){
    const mask=LV.wasm.frame(mode,ts,running,1,document.documentElement.dataset.theme==='light'?1:2);
    const plan=LV.out,dt=plan[0],count=plan[1],step=plan[2];
    for(let i=0;i<count;i++)update(step);
    if(enabled&&(mask&1))draw(dt);
    if(mask&2)ui();
    return enabled&&(mask&4);
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden){if(raf)cancelAnimationFrame(raf);raf=0;if(active)active.reset();active=null;}else schedule();});
  function trainControl(tr, onLength, onSpeed) {
    const row = document.createElement('li');
    const color = document.createElement('i');
    color.className = 'sw';
    color.style.background = tr.def.color;
    const info = document.createElement('div');
    const title = document.createElement('b');
    title.textContent = tr.name;
    const status = document.createElement('span');
    status.className = 's';
    info.append(title, status);

    const stepper = document.createElement('div');
    stepper.className = 'stepper';
    const length = document.createElement('span');
    length.className = 'step-num';
    const less = document.createElement('button');
    less.type = 'button';
    less.className = 'step-btn';
    less.textContent = '−';
    less.setAttribute('aria-label', tr.name + ': уменьшить длину');
    less.addEventListener('click', () => onLength(tr.len - 1));
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'step-btn';
    more.textContent = '+';
    more.setAttribute('aria-label', tr.name + ': увеличить длину');
    more.addEventListener('click', () => onLength(tr.len + 1));
    stepper.append(less, length, more);

    const speedLabel = document.createElement('label');
    speedLabel.className = 'train-speed';
    const speedValue = document.createElement('span');
    speedValue.textContent = 'Скорость (задано) · ' + tr.speed + '%';
    const speed = document.createElement('input');
    speed.type = 'range';
    speed.min = '0';
    speed.max = '100';
    speed.value = String(tr.speed);
    speed.setAttribute('aria-label', tr.name + ': скорость');
    speed.addEventListener('input', () => {
      if(tr.recovering||tr._recoveryLocked){speed.value=String(tr.speed);return;}
      tr.speed = Number(speed.value);
      speedValue.textContent = 'Скорость (задано) · ' + tr.speed + '%';
    });
    speed.addEventListener('change', () => onSpeed(tr.speed));
    speedLabel.append(speedValue, speed);
    row.append(color, info, stepper, speedLabel);

    return { row, update(state, maxLength, lockLength=false) {
      if (Number(speed.value) !== tr.speed) {
        speed.value = String(tr.speed);
        speedValue.textContent = 'Скорость (задано) · ' + tr.speed + '%';
      }
      const title=state.includes('разъезд')?'Разъезд':state.includes('ждёт')?'Ожидает':state.includes('стоит')?'Стоит':'Движется';
      const flag=title==='Стоит'?'stop':title==='Движется'?'go':'wait';
      if(status.textContent!==title)status.textContent=title;if(status.dataset.state!==flag)status.dataset.state=flag;
      const len=tr.len+' ваг.';if(length.textContent!==len){length.textContent=len;length.setAttribute('aria-label',len);}
      const lo=lockLength||tr.len<=1,hi=lockLength||tr.len>=maxLength;
      if(less.disabled!==lo)less.disabled=lo;if(more.disabled!==hi)more.disabled=hi;
    } };
  }

  function transportControls(id, live, log, stop, reset) {
    const controls = el$(id);
    const pauseButton = controls.querySelector('[data-action="pause"]');
    let paused = true, started = false;
    function setPaused(value, ready = false) {
      if (ready) started = false;
      if (!value) started = true;
      paused = value; schedule();
      const label = paused ? (started ? 'Продолжить' : 'Запуск') : 'Пауза';
      if(!pauseButton.classList.contains('icon-only'))pauseButton.textContent=label;
      pauseButton.setAttribute('aria-label',label);pauseButton.title=label;pauseButton.classList.toggle('is-paused',paused);
      live.classList.toggle('paused', paused);
      live.lastChild.textContent = paused ? (started ? 'Пауза' : 'Готов к запуску') : 'Симуляция';
    }
    pauseButton.addEventListener('click', () => {
      setPaused(!paused);
      log(paused ? 'Движение поставлено на паузу' : 'Движение продолжено');
    });
    controls.querySelector('[data-action="stop"]').addEventListener('click', stop);
    controls.querySelector('[data-action="reset"]')?.addEventListener('click', reset);
    setPaused(true, true);
    return { get paused() { return paused; }, resume: () => setPaused(false), park: () => setPaused(true, true) };
  }

  function stopTrains(trains) {
    for (const tr of trains) {
      tr.speed = 0;
      tr.v = 0;
      tr.vSm = 0;
      tr.wait = false;
    }
  }

  // CV is a screen-space overlay of the rendered cars, not a second simulation.
  // Never low-pass absolute edges: an upward-moving train would outrun its label.
  const cvAttr=(el,k,v)=>{v=String(v);if(el.getAttribute(k)!==v)el.setAttribute(k,v)};
  const cvNum=(el,k,v)=>cvAttr(el,k,v.toFixed(2));
  function paintCvCar(node,x,y,angle,precision,detect){
    const sx=x.toFixed(precision),sy=y.toFixed(precision),sa=angle.toFixed(precision);
    cvAttr(node,'transform','translate('+sx+' '+sy+') rotate('+sa+')');
    if(!detect)return null;
    x=+sx;y=+sy;const rad=+sa*Math.PI/180;
    const ex=9.5*Math.abs(Math.cos(rad))+5*Math.abs(Math.sin(rad)),ey=9.5*Math.abs(Math.sin(rad))+5*Math.abs(Math.cos(rad));
    return {l:x-ex,t:y-ey,r:x+ex,b:y+ey};
  }
  function drawCameraBox(cv,l,t,r,b,tr,dt=1/60){
    if(!Number.isFinite(l+t+r+b))return;
    // The frame is calculated from the same pose as the displayed carriage.
    // Keep the full bounds (the SVG viewport clips at the map edge naturally).
    const owner=cv.box.ownerSVGElement,vb=owner.viewBox.baseVal,W=+(owner.dataset.worldWidth||vb.width),H=+(owner.dataset.worldHeight||vb.height);
    const box={l:l-5,t:t-5,r:r+5,b:b+5};
    cv.bounds=box;cv.world={W,H};cv.actual={l:l-1,t:t-1,r:r+1,b:b+1};
    cvNum(cv.box,'x',box.l);cvNum(cv.box,'y',box.t);cvNum(cv.box,'width',box.r-box.l);cvNum(cv.box,'height',box.b-box.t);
    const warn=!!(tr.wait||tr.recovering);
    if(cv.warn!==warn){for(const el of [cv.box,cv.bg,cv.tx])el.classList.toggle('warn',warn);cv.warn=warn;}
    cv.labelTime=(cv.labelTime||0)+Math.max(0,dt);
    if(!cv.tx.textContent||cv.length!==tr.len||cv.labelTime>=.20){
      cv.labelTime=0;cv.length=tr.len;
      const text=tr.name+' · '+tr.len+' ваг · '+Math.round((tr.vSm??tr.v)*.8)+' км/ч';
      if(cv.tx.textContent!==text)cv.tx.textContent=text;
    }
  }
  function layoutCameraLabels(items,dt){
    const active=items.filter(cv=>cv.bounds&&cv.actual),placed=[];
    // Labels must belong to their own detection rectangle, not just avoid the wagons.
    const overlap=(a,b)=>a.l<b.r+2&&a.r>b.l-2&&a.t<b.b+2&&a.b>b.t-2;
    for(const cv of active){
      const {W,H}=cv.world,{l,t,r,b}=cv.bounds;
      const w=Math.min(cv.isObstacle?140:152,W-8),h=16,gap=4;
      const mid=(l+r-w)/2,cy=(t+b-h)/2;
      const blockers=active.filter(o=>o!==cv).map(o=>o.bounds).concat(placed);
      const safe=p=>!blockers.some(o=>overlap(p,o));
      // The label always overlaps its own frame's projected edge, within a short
      // tangential range. It cannot wander into another train's detection box.
      const solve=(side,desired)=>{
        const horizontal=side<2,extent=horizontal?w:h;
        const fixed=side===0?t-h-gap:side===1?b+gap:side===2?l-w-gap:r+gap;
        const fixedLimit=horizontal?H-h-4:W-w-4;
        if(fixed<4||fixed>fixedLimit)return null;
        const base=horizontal?mid:cy,limit=horizontal?24:15;
        const edgeL=horizontal?l:t,edgeR=horizontal?r:b;
        const minOverlap=Math.min(12,(edgeR-edgeL)/2,extent/2);
        const lo=Math.max(4,base-limit,edgeL+minOverlap-extent),hi=Math.min(horizontal?W-w-4:H-h-4,base+limit,edgeR-minOverlap);
        if(hi<lo)return null;
        let ranges=[[lo,hi]];
        for(const o of blockers){
          const crossL=horizontal?o.t:o.l,crossR=horizontal?o.b:o.r;
          if(fixed>=crossR+2.1||fixed+(horizontal?h:w)<=crossL-2.1)continue;
          const a=(horizontal?o.l:o.t)-extent-2.1, b=(horizontal?o.r:o.b)+2.1;
          const next=[];
          for(const [lo,hi] of ranges){if(a>=hi||b<=lo){next.push([lo,hi]);continue;}
            if(a>=lo)next.push([lo,Math.min(a,hi)]);
            if(b<=hi)next.push([Math.max(b,lo),hi]);}
          ranges=next;if(!ranges.length)return null;
        }
        let best=null,score=Infinity;
        for(const [lo,hi] of ranges){const v=clamp(desired,lo,hi);
          const x=horizontal?v:fixed,y=horizontal?fixed:v,p={l:x,t:y,r:x+w,b:y+h};
          if(!safe(p))continue;const d=Math.abs(v-desired);
          if(d<score){score=d;best={side,p,off:v-base};}}
        return best;
      };
      if(!cv.leader){cv.leader=svgEl('line',{class:'cv-leader','pointer-events':'none',visibility:'hidden'},cv.box.parentNode);cv.box.parentNode.insertBefore(cv.leader,cv.box);}
      cv.leader.classList.toggle('warn',!!cv.warn);
      let chosen=null;
      if(cv.anchor){const side=cv.anchor.side,base=side<2?mid:cy;
        chosen=solve(side,base+cv.anchor.off*Math.exp(-Math.max(0,dt||0)*5));}
      if(!chosen){let best=Infinity;
        for(const side of [0,1,2,3]){const q=solve(side,side<2?mid:cy);if(!q)continue;
          const cost=(side<2?0:12)+Math.abs(q.off)+(cv.anchor&&side!==cv.anchor.side?8:0);
          if(cost<best){best=cost;chosen=q;}}}
      if(!chosen){ // Crowded junction: keep the label visible; first look for a free nearby slot.
        let best=Infinity;for(const y of [clamp(t-h-gap,4,H-h-4),clamp(b+gap,4,H-h-4),...Array.from({length:Math.ceil(H/20)},(_,i)=>4+i*20)])for(const x of [clamp(mid,4,W-w-4),...Array.from({length:Math.ceil(W/24)},(_,i)=>4+i*24)]){
          if(x>W-w-4||y>H-h-4)continue;const p={l:x,t:y,r:x+w,b:y+h};if(!safe(p))continue;
          const side=y+h/2<(t+b)/2?0:1,cost=Math.hypot(x-mid,y-(side===0?t-h-gap:b+gap))+(cv.labelPos?Math.hypot(x-cv.labelPos.l,y-cv.labelPos.t)*.25:0);if(cost<best){best=cost;chosen={side,p,off:x-mid};}}
        if(!chosen){const x=clamp(mid,4,W-w-4),y=clamp(t-h-gap,4,H-h-4);chosen={side:0,p:{l:x,t:y,r:x+w,b:y+h},off:x-mid};}
      }
      const p=chosen.p,side=chosen.side;cv.anchor={side,off:chosen.off};cv.labelPos=p;placed.push(p);
      cvNum(cv.bg,'x',p.l);cvNum(cv.bg,'y',p.t);cvAttr(cv.bg,'width',w);cvAttr(cv.bg,'height',h);
      cvNum(cv.tx,'x',p.l+6);cvNum(cv.tx,'y',p.t+11.3);
      // A short direct connector identifies the correct rectangle even at junctions.
      const x=clamp((p.l+p.r)/2,l,r),y=clamp((p.t+p.b)/2,t,b);
      const ax=side<2?x:side===2?l:r,ay=side<2?(side===0?t:b):y;
      const bx=side<2?clamp(x,p.l,p.r):side===2?p.r:p.l,by=side<2?(side===0?p.b:p.t):clamp(y,p.t,p.b);
      cvNum(cv.leader,'x1',ax);cvNum(cv.leader,'y1',ay);cvNum(cv.leader,'x2',bx);cvNum(cv.leader,'y2',by);
      for(const el of [cv.bg,cv.tx,cv.leader])cvAttr(el,'visibility','visible');
    }
  }
  function obstacleLayer(parent,cvParent){
    // A miniature portable rail barricade, oriented along the track.
    const mark=svgEl('g',{display:'none','pointer-events':'none',class:'rail-obstacle','aria-hidden':'true'},parent);
    svgEl('rect',{x:-9,y:-13,width:18,height:26,rx:4,class:'obstacle-ground'},mark);
    svgEl('path',{d:'M-7 -10H7 M-7 10H7',class:'obstacle-feet'},mark);
    svgEl('rect',{x:-5,y:-11,width:10,height:22,rx:2,class:'obstacle-bar'},mark);
    for(let y=-9;y<=6;y+=5)svgEl('path',{d:'M-3 '+y+' L3 '+(y+3)+' L3 '+(y+5)+' L-3 '+(y+2)+'Z',class:'obstacle-stripe'},mark);
    for(const y of [-9,9])svgEl('circle',{cx:0,cy:y,r:1.6,class:'obstacle-lamp'},mark);
    const g=svgEl('g',{display:'none','pointer-events':'none'},cvParent);
    const cv={g,isObstacle:true,box:svgEl('rect',{rx:3,class:'cv-box warn'},g),bg:svgEl('rect',{rx:3,class:'cv-lbl-bg warn'},g),tx:svgEl('text',{class:'cv-lbl warn'},g)};
    function draw(o,on){
      cvAttr(mark,'display',o?'inline':'none');cvAttr(g,'display',o&&on?'inline':'none');
      if(!o){cv.bounds=cv.actual=cv.labelPos=null;cv.anchor=null;if(cv.leader)cvAttr(cv.leader,'visibility','hidden');return;}
      const a=Number.isFinite(o.a)?o.a:0;
      cvAttr(mark,'transform','translate('+o.x.toFixed(2)+' '+o.y.toFixed(2)+') rotate('+a.toFixed(2)+')');
      if(on&&!cv.bounds){const rad=a*Math.PI/180,ex=9*Math.abs(Math.cos(rad))+13*Math.abs(Math.sin(rad)),ey=9*Math.abs(Math.sin(rad))+13*Math.abs(Math.cos(rad));
        drawCameraBox(cv,o.x-ex,o.y-ey,o.x+ex,o.y+ey,{name:'',len:0,v:0,wait:true},0);cv.tx.textContent='Помеха · путь закрыт';}
    }
    return {draw,cv};
  }
  function obstacleStatus(id,o,waiting,other){
    const btn=el$(id),note=el$(id+'-note');
    const text=o?'Убрать помеху':'Создать помеху';if(btn.textContent!==text)btn.textContent=text;btn.classList.toggle('warn-btn',!!o);cvAttr(btn,'aria-pressed',String(!!o));
    const status=o?(waiting?'Поезд остановлен · путь закрыт':other?'Участок закрыт · поиск обхода':'Участок закрыт · контроль пути'):'Свободный путь · нет помех';if(note.textContent!==status)note.textContent=status;
  }
  function resetCameraBoxes(items){
    for(const cv of items){cv.bounds=cv.actual=cv.labelPos=null;cv.parts=null;cv.anchor=null;cv.warn=null;cv.labelTime=0;cv.length=null;cv.tx.textContent='';cv.bg.style.visibility='';cv.tx.style.visibility='';cvAttr(cv.bg,'visibility','hidden');cvAttr(cv.tx,'visibility','hidden');if(cv.leader)cvAttr(cv.leader,'visibility','hidden');}
  }

  function dispatcherControl(id,onToggle){
    const btn=el$(id),state=btn.querySelector('.dispatch-state'),note=el$(id+'-note');
    let enabled=false,count=0;
    function paint(){btn.setAttribute('aria-pressed',String(enabled));state.textContent=enabled?'Вкл · '+count:'Выкл';}
    btn.addEventListener('click',()=>{enabled=!enabled;count=0;paint();note.textContent=enabled?'Автоматический выбор маршрута':'Стрелки: ручное управление';onToggle(enabled);});
    return {get enabled(){return enabled},note(message){if(enabled&&note.textContent!==message)note.textContent=message},changed(message){count++;paint();this.note(message)},reset(){count=0;paint();this.note('Автоматический выбор маршрута')}};
  }

  // Recovery is a model-only manoeuvre along the recorded track, not a teleport.
  function collisionRecovery({getTrains,seed,next,restore,trailSize,log}){
    const STEP=2,GAP=10,MAX=340;let active=null,latched=false;
    function reset(tr){latched=false;tr._route=seed(tr);tr._recoverNext=null;tr.recovering=false;}
    function record(tr){if(!tr._route)reset(tr);else {tr._route.push(tr.trail[tr.trail.length-1]);if(tr._route.length>MAX)tr._route.shift();}}
    function mix(p,q,f){return {x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f,a:p.a+((q.a-p.a+540)%360-180)*f};}
    function at(path,i){i=Math.max(0,Math.min(path.length-1,i));const k=Math.floor(i);return mix(path[k],path[Math.min(k+1,path.length-1)],i-k);}
    function cars(tr,path,i){return Array.from({length:tr.len},(_,k)=>at(path,i-k*GAP))}
    function hit(a,b,pad){return LV.wasm.overlap(b.x-a.x,b.y-a.y,a.a,b.a,pad)>0}
    const contact=(a,b,pad=0)=>a.some(p=>b.some(q=>hit(p,q,pad)));
    function snapshot(tr){if(!tr._route)reset(tr);const path=tr._route.concat([next(tr)]),start=path.length-2+Math.max(0,Math.min(1,tr.acc/STEP));return {tr,path,start,base:path.length-2};}
    function setPose(m,i){const k=Math.floor(i+1e-8),tr=m.tr;tr.trail=m.path.slice(Math.max(0,k-trailSize(tr)+1),k+1);while(tr.trail.length<trailSize(tr))tr.trail.unshift(tr.trail[0]);restore(tr,m.path[k]);tr.acc=Math.max(0,(i-k)*STEP);tr._recoverNext=m.path[k+1]||m.path[k];}
    function finish(){if(!active)return;for(const m of active.items){const tr=m.tr;tr._recoveryLocked=false;if(!tr.recovering)continue;const k=Math.floor(m.pos+1e-8);tr._route=m.path.slice(0,k+1);tr._recoverNext=null;tr.recovering=false;tr.v=0;tr.vSm=0;tr.wait=false;tr.waitT=0;}active=null;}
    function cancel(){finish();latched=true;}
    function tick(dt){if(!active)return false;active.elapsed+=dt;const u=Math.min(1,active.elapsed/active.duration),e=u*u*(3-2*u);
      for(const m of active.items){if(!m.tr.recovering)continue;m.pos=m.start+(m.target-m.start)*e;setPose(m,m.pos);m.tr.v=0;m.tr.vSm=0;}
      if(u>=1){finish();log('Составы разъехались · движение можно возобновить вручную');}
      return true;
    }
    function check(requestedPair=null){const ts=getTrains();if(ts.length<2)return;
      if(!requestedPair){const boxes=ts.map(tr=>{if(!tr._route)reset(tr);const path=tr._route,n=path.length;let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
        const include=p=>{l=Math.min(l,p.x);r=Math.max(r,p.x);t=Math.min(t,p.y);b=Math.max(b,p.y)};
        for(let i=Math.max(0,n-1-(tr.len-1)*GAP);i<n;i++)include(path[i]);include(next(tr));return {l:l-12,r:r+12,t:t-12,b:b+12};});
        let possible=false;for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const a=boxes[i],b=boxes[j];if(a.l<=b.r&&a.r>=b.l&&a.t<=b.b&&a.b>=b.t)possible=true;}
        if(!possible){latched=false;return;}}
      const ms=ts.map(snapshot),cs=ms.map(m=>cars(m.tr,m.path,m.start));let pair=null;
      for(let i=0;i<ms.length;i++)for(let j=i+1;j<ms.length;j++)if(contact(cs[i],cs[j])){pair=[i,j];break;}
      const actual=!!pair;
      if(!pair&&requestedPair)pair=requestedPair;
      if(!pair){latched=false;return;}
      if(latched&&!ts.some(t=>t.speed>0))return;
      const [a,b]=pair;latched=true;let best=null,bestCost=Infinity;
      const candidates=ms.map((m,i)=>{const arr=[{idx:m.start,d:0,cs:cs[i]}];if(i!==a&&i!==b)return arr;
        const min=Math.max((m.tr.len-1)*GAP,m.base-85);for(let idx=m.base-1;idx>=min;idx-=2){const d=m.start-idx;arr.push({idx,d,cs:cars(m.tr,m.path,idx)});}return arr;});
      for(const x of candidates[a])for(const y of candidates[b]){
        const cost=x.d+y.d+0.1*Math.max(x.d,y.d);if(cost>=bestCost||(!x.d&&!y.d)||(!actual&&Math.max(x.d,y.d)<15)||contact(x.cs,y.cs,7))continue;
        let ok=true;for(let i=0;i<ms.length;i++)if(i!==a&&i!==b&&(contact(x.cs,cs[i],3)||contact(y.cs,cs[i],3))){ok=false;break;}
        if(!ok)continue;
        // Do not move through a third train during the rollback.
        for(let j=1;j<8&&ok;j++){const f=j/8;for(let i=0;i<ms.length;i++)if(i!==a&&i!==b){if(contact(cars(ms[a].tr,ms[a].path,ms[a].start+(x.idx-ms[a].start)*f),cs[i])||contact(cars(ms[b].tr,ms[b].path,ms[b].start+(y.idx-ms[b].start)*f),cs[i])){ok=false;break;}}}
        if(ok){best=[x,y];bestCost=cost;}
      }
      for(const i of [a,b]){const tr=ms[i].tr;tr.speed=0;tr.v=0;tr.vSm=0;tr.wait=false;tr._collisionStopped=true;}
      if(!best){for(const tr of ts){tr.speed=0;tr.v=0;tr.vSm=0;tr._collisionStopped=true;}log((actual?'Столкновение':'Взаимная блокировка')+': нет свободного пути для отката · проверьте схему');return;}
      [a,b].forEach((i,j)=>{const m=ms[i];m.target=best[j].idx;m.pos=m.start;m.tr.recovering=best[j].d>0;m.tr._recoveryLocked=true;});
      active={items:ms,elapsed:0,duration:Math.max(.65,Math.min(3.2,Math.max(best[0].d,best[1].d)*STEP/42))};
      log((actual?'Столкновение':'Взаимная блокировка')+' · плавное разъединение составов');
    }
    return {reset,record,tick,check,cancel,get running(){return !!active;}};
  }
  Object.assign(RL,{NS,$,el$,svgEl,mmss,clamp,frameLoop,standFrame,wake:schedule,reducedMotion,trainControl,transportControls,stopTrains,paintCvCar,drawCameraBox,layoutCameraLabels,resetCameraBoxes,dispatcherControl,collisionRecovery,obstacleLayer,obstacleStatus});
})();

