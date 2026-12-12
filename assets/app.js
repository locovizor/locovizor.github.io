// The same Rust module runs over HTTP and offline. Only the loader changes.
(function installEngine(){
  'use strict';
  const wasm = window.LVCore;
  let memory, out, geometry, state;
  function refresh() {
    if (memory === wasm.memory.buffer) return;
    memory = wasm.memory.buffer;
    out = new Float64Array(memory, wasm.output_ptr(), 16);
    state = new Float64Array(memory, wasm.sites_ptr(), 32 * 13);
    geometry = new Float64Array(memory, wasm.shapes_ptr(), 512 * 128);
  }
  refresh();

  // Two consecutive lookups may use adjacent slots. Protect the first argument on eviction.
  const shapes = new WeakMap(), slots = [];
  let cursor = 0;
  function shape(pts, protect = -1) {
    const saved = shapes.get(pts);
    if (saved !== undefined && slots[saved] === pts) return saved;
    if (pts.length > 64) throw new RangeError('Слишком много точек контура');
    if ((cursor & 511) === protect) ++cursor;
    const slot = cursor++ & 511;
    refresh();
    let i = slot * 128;
    for (const [x, y] of pts) { geometry[i++] = x; geometry[i++] = y; }
    slots[slot] = pts;
    shapes.set(pts, slot);
    return slot;
  }
  function contours(seed, zones) {
    const types = ['grove','rock','meadow'];
    wasm.clear_zones();
    for (const z of zones) wasm.add_zone(types.indexOf(z.kind), shape(z.pts), z.pts.length);
    wasm.terrain(seed);
    const layers = [[2,.24,.42],[0,.24,.35],[1,.24,.28],[2,.62,.22],[0,.65,.25],[1,.65,.22]];
    return layers.map(([k, threshold, opacity]) => {
      const n = wasm.contours(k, threshold);
      const points = new Int32Array(wasm.memory.buffer, wasm.contours_ptr(), 2*n);
      let d = '', begin = true;
      for (let i=0; i<points.length; i+=2) {
        if (points[i]===-2147483648) { d+='Z '; begin=true; continue; }
        d += (begin?'M':'L')+(points[i]/100)+' '+(points[i+1]/100);
        begin=false;
      }
      return {kind:types[k],opacity,d:d.trim()};
    });
  }
  const fields = ['stock','processed','incoming','production','lastJob','lastReceive','demand',
                  'demandClock','born','overload','received','tier','shipped'];
  const siteAccess = Object.fromEntries(fields.map((name,index) => [name, {
    enumerable: true,
    get() {refresh();return state[this.index*fields.length+index]},
    set(value) {refresh();state[this.index*fields.length+index]=value}
  }]));
  function attachSite(site,index,recipe,kind,accepts,now){
    site.index=index;
    wasm.site_add(index,node(site.k),!!recipe.in,recipe.sec||0,kind,accepts,now);
    Object.defineProperties(site,siteAccess);
  }
  const ids = new Map(), keys = [];
  function node(key){
    if (!key) return 0;
    let id=ids.get(key);
    if (id===undefined){
      const comma=key.indexOf(',');
      id=(Number(key.slice(comma+1))+10)*64+Number(key.slice(0,comma))+16;
      keys[id]=key;ids.set(key,id);
    }
    return id;
  }
  function route(from,to,ignore){
    const len=wasm.route(node(from),node(to),ignore);
    if (!len) return null;
    const view=new Uint16Array(wasm.memory.buffer,wasm.route_ptr(),len);
    const result=new Array(len);
    for(let i=0;i<len;i++)result[i]=keys[view[i]];
    return result;
  }
  window.LV = {install:installEngine,wasm,shape,contours,node,route,attachSite,siteFields:fields,get out(){refresh();return out}};
})();

;
(() => {
  'use strict';
  const saveKey = 'lv-logistics-save';
  const storeName = 'saves';
  let database;

  function read(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage can be restricted for private or local-file sessions.
    }
  }

  function open() {
    database ??= new Promise(resolve => {
      const request = indexedDB.open('locovizor', 1);
      const timeout = setTimeout(() => resolve(null), 1000);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          database = undefined;
        };
        clearTimeout(timeout);
        resolve(db);
      };
      request.onerror = request.onblocked = () => {
        clearTimeout(timeout);
        resolve(null);
      };
    }).catch(() => null);
    return database;
  }

  async function loadGame(accept) {
    const local = read(saveKey);
    const backup = accept(local) ? local : null;
    try {
      const db = await open();
      if (!db) return backup;
      const primary = await new Promise(resolve => {
        const request = db.transaction(storeName).objectStore(storeName).get(saveKey);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
      });
      return accept(primary) && primary.savedAt >= (backup?.savedAt ?? 0) ? primary : backup;
    } catch {
      return backup;
    }
  }

  function saveGame(data) {
    const backup = read(saveKey);
    if (!(backup?.savedAt > data.savedAt)) write(saveKey, data);
    // The synchronous backup also covers a tab closed before the IDB transaction commits.
    void open().then(db => {
      if (!db) return;
      const store = db.transaction(storeName, 'readwrite').objectStore(storeName);
      const request = store.get(saveKey);
      request.onsuccess = () => {
        if (!(request.result?.savedAt > data.savedAt)) store.put(data, saveKey);
      };
    }).catch(() => {});
  }

  window.LVStorage = {read, write, loadGame, saveGame};
})();

;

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


;

/* РельсЛаб · звук, тема, UI-хром */
/* ---- FX: Web Audio синтезатор + тема пульта ---- */
(function fx(){
  const RL = window.RL;
  const {el$} = RL;
  const thmBtn=el$('thm-btn');
  let dark=LVStorage.read('lv-theme')!=='light';
  function applyTheme(isDark){
    document.documentElement.setAttribute('data-theme',isDark?'dark':'light');
    thmBtn.setAttribute('aria-pressed', String(!isDark));
  }
  applyTheme(dark);
  thmBtn.addEventListener('click',()=>{
    dark=!dark;
    applyTheme(dark);
    LVStorage.write('lv-theme', dark?'dark':'light');
  });

  /* ---- UI-хром: часы реального времени ---- */
  const clock=el$('clock');
  if(clock){
    const pad=n=>String(n).padStart(2,'0');
    const tick=()=>{
      const d=new Date();
      clock.textContent=pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());
    };
    tick();
    setInterval(()=>{if(!document.hidden)tick()},1000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});
  }

  /* ---- Статус систем в шапке (СЦБ / АТП / CV) ---- */
  const sysMap={};
  document.querySelectorAll('.sys').forEach(node=>{
    sysMap[node.getAttribute('data-sys')]=node;
  });
  RL.setStatus=function(key,on,label){
    const node=sysMap[key];
    if(!node)return;
    node.classList.toggle('on',!!on);
    const b=node.querySelector('b');
    if(b&&label)b.textContent=label;
    node.title=(node.firstChild.nextSibling?.textContent||key)+' — '+(label||'');
  };
  RL.setStatus('scb',true,'активна');

  /* ---- Вкладки пульта: Тяга / Путь / Сенсоры / Журнал ---- */
  document.querySelectorAll('.console > .panel').forEach(panel=>{
    const tabs=[...panel.querySelectorAll('.ptab[data-ptab]')];
    const panes=[...panel.querySelectorAll('.pane[data-pane]')];
    tabs.forEach(btn=>btn.addEventListener('click',()=>{
      const id=btn.dataset.ptab;
      tabs.forEach(t=>{
        const on=t===btn;
        t.classList.toggle('on',on);
        t.setAttribute('aria-selected',String(on));
      });
      panes.forEach(p=>p.classList.toggle('on',p.dataset.pane===id));
    }));
  });
})();


;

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


;
(() => {
  'use strict';
  const square = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const parity = y => ((y % 2) + 2) % 2;

  function neighbors(x, y, hex) {
    const offsets = hex ? [...square, [parity(y) ? 1 : -1, 1], [parity(y) ? 1 : -1, -1]] : square;
    return offsets.map(([dx, dy]) => [x + dx, y + dy]);
  }

  function point(x, y, hex) {
    return [x + (hex ? parity(y) / 2 : 0), y];
  }

  function nearest(x, y, hex) {
    if (!hex) return [Math.round(x), Math.round(y)];
    let best, distance = Infinity;
    for (const row of [Math.floor(y), Math.ceil(y)]) {
      const column = Math.round(x - parity(row) / 2);
      const [px, py] = point(column, row, true);
      const score = (px - x) ** 2 + (py - y) ** 2;
      if (score < distance) { best = [column, row]; distance = score; }
    }
    return best;
  }

  function canTurn([ax, ay], [bx, by], [cx, cy]) {
    return (bx - ax) * (cx - bx) + (by - ay) * (cy - by) >= 0;
  }

  window.LGLattice = {neighbors, point, nearest, canTurn};
})();

;
(() => {
  'use strict';
  const side = 36, height = side * Math.sqrt(3) / 2;
  const dx = [0, 1, 0, -1, 1, -1];
  const dy = [-1, 0, 1, 0, -1, 1];
  const originX = -230, originY = 8;
  const point = (r, c) => [originX + side * (c + r / 2), originY + height * r];
  const corners = [[0,-side/Math.sqrt(3)], [side/2,-side/Math.sqrt(3)/2], [side/2,side/Math.sqrt(3)/2],
    [0,side/Math.sqrt(3)], [-side/2,side/Math.sqrt(3)/2], [-side/2,-side/Math.sqrt(3)/2]];
  const polygon = (x, y) => corners.map(([u,v]) => [x+u,y+v].join(' ')).join(' ');
  const port = dir => dir < 0 ? [0,0] : [side * (dx[dir] + dy[dir]/2)/2,height * dy[dir]/2];
  const canTurn = (from, to) => LGLattice.canTurn(port(from), [0,0], port(to));
  function cellAt(x,y,rows,cols) {
    const row=(y-originY)/height;
    let best, distance=Infinity;
    for(const r of [Math.floor(row),Math.ceil(row)]) {
      const c=Math.round((x-originX)/side-r/2);
      if(r<0||c<0||r>=rows||c>=cols)continue;
      const [u,v]=point(r,c), d=Math.hypot(x-u,y-v);
      if(d<=side/Math.sqrt(3)&&d<distance){best={r,c};distance=d}
    }
    return best;
  }

  window.LVBuilderGrid={dx,dy,point,polygon,port,cellAt,canTurn};
})();

;

/* РельсЛаб · конструктор путей */
/* ---- BUILDER: конструктор путей на сетке ---- */
(function builder(){
  const RL = window.RL;
  const {NS,$,el$,svgEl,mmss,clamp}=RL;

  const MAX_CARS=8;
  const CS=50,W=800,H=450;
  let COLS=16,ROWS=9;
  const hexGrid=LVBuilderGrid;
  let DX=[0,1,0,-1],DY=[-1,0,1,0], hex=false;
  const opposite=dir=>[2,3,0,1,5,4][dir];
  const dirs=()=>DX.keys();
  const center=(r,c)=>hex?hexGrid.point(r,c):[c*CS+25,r*CS+25];
  const inside=(r,c)=>{
    if(r<0||c<0||r>=ROWS||c>=COLS)return false;
    if(!hex)return true;
    const [x,y]=center(r,c);
    return x>=0&&x<=W&&y>=0&&y<=H;
  };
  const MX=[25,50,25,0],MY=[0,25,50,25];
  const NAMES=['С','В','Ю','З','СВ','ЮЗ'];
  const {wasm}=LV;
  const LOOK=120,STEP=2,GAP=10,TRAILN=MAX_CARS*GAP+16;
  const tailLen=tr=>(tr.len-1)*GAP+12;
  const effDec=tr=>wasm.brake(tr.len);

  const DEFS=[
    {id:'А',name:'Поезд А',auto:false,vmax:120,color:'var(--train-a)'},
    {id:'Б',name:'Поезд Б',auto:true,vmax:90,color:'var(--t-a)'},
    {id:'В',name:'Поезд В',auto:true,vmax:75,color:'var(--t-b)'},
    {id:'Г',name:'Поезд Г',auto:true,vmax:85,color:'#ad8df2'},
    {id:'Д',name:'Поезд Д',auto:true,vmax:95,color:'#e8b85d'},
    {id:'Е',name:'Поезд Е',auto:true,vmax:80,color:'#e286ad'}
  ];

  /* ---- tabs ---- */
  const tabP=el$('tab-preset'),tabB=el$('tab-build'),simP=el$('sim-preset'),simB=el$('sim-build'),txtP=el$('sim-text-p'),txtB=el$('sim-text-b');
  function showTab(b){
    simP.hidden=b;simB.hidden=!b;txtP.hidden=b;txtB.hidden=!b;
    tabP.classList.toggle('on',!b);tabB.classList.toggle('on',b);
    tabP.setAttribute('aria-selected',String(!b));tabB.setAttribute('aria-selected',String(b));
  }
  tabP.addEventListener('click',()=>showTab(false));
  tabB.addEventListener('click',()=>showTab(true));

  /* ---- track data ---- */
  let track=new Set(),doubleEdges=new Set(),swSt={};
  const layouts=new Map();
  let cells=[],swList=[],total=0,blkEls=[];
  const edgeId=(r,c,u,v)=>{
    const a=r*COLS+c,b=u*COLS+v;
    return a<b?a+'|'+b:b+'|'+a;
  };
  function has(r,c,s){
    const u=r+DY[s],v=c+DX[s];
    return inside(u,v)&&track.has(edgeId(r,c,u,v));
  }
  function setEdge(r,c,u,v,value){
    const id=edgeId(r,c,u,v);
    if(!value){doubleEdges.delete(id);return track.delete(id)}
    if(track.has(id))return false;
    track.add(id);
    return true;
  }
  function eraseCell(r,c){
    let changed=false;
    for(const dir of dirs())if(has(r,c,dir))changed=setEdge(r,c,r+DY[dir],c+DX[dir],0)||changed;
    return changed;
  }
  function clearAll(){track.clear();doubleEdges.clear();for(const k in swSt)delete swSt[k]}
  function switchPorts(open){
    const first=open.find(d=>open.includes(opposite(d)))??open[0];
    const second=open.includes(opposite(first))?opposite(first):open[1];
    return [Math.min(first,second),Math.max(first,second),open.find(d=>d!==first&&d!==second)];
  }
  function trackPairs(open){
    if(hex)return open.flatMap((from,i)=>open.slice(i+1)
      .filter(to=>hexGrid.canTurn(from,to)).map(to=>[from,to]));
    if(open.length===2)return [open];
    if(open.length===3){
      const [a,b,c]=switchPorts(open);
      return [[a,b],[c,a],[c,b]];
    }
    return open.length===4?[[0,2],[1,3]]:[];
  }
  function isSwitch(open,pairs){return hex?pairs.length>1:open.length===3}
  function line(r1,c1,r2,c2){
    const dr=r2>r1?1:(r2<r1?-1:0),dc=c2>c1?1:(c2<c1?-1:0);let r=r1,c=c1;
    while(r!==r2||c!==c2){setEdge(r,c,r+dr,c+dc,1);r+=dr;c+=dc}
  }
  // Layouts are drawn as real connected routes on the 16 × 9 editor grid.
  // The first polyline of each example is a continuous initial running circuit.
  const examples=[
    {name:'Два кольца с переходами',hint:'Наружное и внутреннее кольца, два перехода между ними.',paths:[
      [[1,1],[1,14],[7,14],[7,1],[1,1]],
      [[3,4],[3,11],[5,11],[5,4],[3,4]],[[1,6],[3,6]],[[7,9],[5,9]]]},
    {name:'Станция с обгонными путями',hint:'Два длинных обгонных пути для пропуска более быстрых составов.',paths:[
      [[3,1],[3,14],[5,14],[5,1],[3,1]],
      [[3,4],[1,4],[1,11],[3,11]],[[5,3],[7,3],[7,12],[5,12]]]},
    {name:'Две станции',hint:'Два станционных кольца и двухпутный перегон между ними.',paths:[
      [[3,5],[3,10],[1,10],[1,14],[7,14],[7,10],[5,10],[5,5],[7,5],[7,1],[1,1],[1,5],[3,5]],
      [[3,5],[5,5]],[[3,10],[5,10]]]},
    {name:'Грузовой парк',hint:'Три сквозных маршрута внутри внешнего кольца для манёвров.',paths:[
      [[1,1],[1,14],[7,14],[7,1],[1,1]],
      [[4,1],[4,14]],[[4,3],[2,3],[2,10],[4,10]],[[4,6],[6,6],[6,12],[4,12]]]},
    {name:'Восьмёрка с пересечением',hint:'Пересечение в одном уровне и два обходных пути. Контроль занятости особенно важен.',paths:[
      [[4,8],[4,13],[1,13],[1,8],[7,8],[7,2],[4,2],[4,8]],
      [[1,10],[3,10],[3,13]],[[7,5],[5,5],[5,2]]]},
    {name:'Извилистая магистраль',hint:'Длинный маршрут с поворотами и внутренними переходами для смены маршрута.',paths:[
      [[1,1],[1,5],[2,5],[2,10],[1,10],[1,14],[4,14],[4,12],[7,12],[7,8],[6,8],[6,4],[7,4],[7,1],[1,1]],
      [[3,1],[3,3],[4,3],[4,7],[2,7]],[[4,7],[4,10],[6,10],[6,12]]]}
  ];
  const hexExamples=[
    {name:'Гексагональное кольцо',hint:'Плавный поворот на каждой вершине.',paths:[
      [[1,4],[1,12],[3,12],[7,8],[7,0],[5,0],[1,4]]]},
    {name:'Гексагональный обход',hint:'Кольцо с обходным перегоном и стрелками.',paths:[
      [[2,4],[2,13],[4,13],[7,10],[7,1],[5,1],[2,4]],
      [[4,13],[6,13],[7,12],[7,10]]]}
  ];
  let exampleBag=[],lastExample=-1,activeExample=null;
  function markCustom(){activeExample=null;el$('c-example-name').textContent='Своя схема';}
  function expandPath(path){
    const out=[path[0]];
    for(let i=1;i<path.length;i++){
      let [r,c]=out.at(-1);const [rr,cc]=path[i];
      if(r!==rr&&c!==cc&&(!hex||rr-r!==c-cc))throw new Error('Invalid sample segment');
      while(r!==rr||c!==cc){r+=Math.sign(rr-r);c+=Math.sign(cc-c);out.push([r,c]);}
    }return out;
  }
  function exampleDir(a,b){return DY.findIndex((dy,i)=>dy===b[0]-a[0]&&DX[i]===b[1]-a[1]);}
  function loadSample(){
    const samples=hex?hexExamples:examples;
    if(!exampleBag.length){
      exampleBag=samples.map((_,i)=>i);
      for(let i=exampleBag.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[exampleBag[i],exampleBag[j]]=[exampleBag[j],exampleBag[i]];}
      if(exampleBag[exampleBag.length-1]===lastExample){const n=exampleBag.length-1;[exampleBag[0],exampleBag[n]]=[exampleBag[n],exampleBag[0]];}
    }
    lastExample=exampleBag.pop();
    const sample=samples[lastExample];
    const ex=hex?{...sample,paths:sample.paths.map(path=>path.map(([r,c])=>[r+2,c+7]))}:sample;
    clearAll();
    for(const path of ex.paths)for(let i=1;i<path.length;i++)line(...path[i-1],...path[i]);
    const circuit=expandPath(ex.paths[0]).slice(0,-1);activeExample={circuit};
    // Align every junction on the initial circuit to its actual approach/exit,
    // including curved junctions. Other switches keep their straight route.
    for(let i=0;i<circuit.length;i++){
      const p=circuit[i], [r,c]=p,open=[...dirs()].filter(d=>has(r,c,d));
      const pairs=trackPairs(open);
      if(!isSwitch(open,pairs))continue;
      const f=exampleDir(p,circuit[(i+circuit.length-1)%circuit.length]),t=exampleDir(p,circuit[(i+1)%circuit.length]);
      const state=pairs.findIndex(pair=>pair.includes(f)&&pair.includes(t));
      if(state>=0)swSt[r*COLS+c]=state;
    }
    const label=el$('c-example-name');label.textContent='';
    const name=document.createElement('strong');name.textContent='Схема '+(lastExample+1)+' / '+samples.length+' · '+ex.name;
    label.append(name,document.createElement('br'),document.createTextNode(ex.hint));
  }

  /* routing */
  const route=(cell,f)=>wasm.grid_exit(cell.k,f);
  const plen=wasm.grid_length;
  const pairId=pair=>pair?pair[0]*8+pair[1]:-1;
  function bindCell(ce){
    const ports=ce.op.reduce((mask,open,d)=>open?mask|(1<<d):mask,0);
    const used=ce.pairs.reduce((mask,[a,b])=>mask|(1<<a)|(1<<b),0);
    const sync=()=>wasm.grid_cell(ce.k,ports,used,pairId(ce.pairs[ce.st]),ce.switchable?-1:pairId(ce.pairs[1]));
    if(ce.switchable){
      let active=ce.st;
      Object.defineProperty(ce,'st',{get(){return active},set(v){if(v!==active){active=v;sync()}}});
    }
    sync();
  }
  function lpt(f,t,u){
    wasm.grid_pose(f,t,u);
    const p=LV.out;return {x:p[0],y:p[1],a:p[2]};
  }
  function gsample(st){
    const q=trackPoint(st.r,st.c,st.f,st.t,st.u);
    return{x:q.x+q.nx*q.offset,y:q.y+q.ny*q.offset,a:q.a,k:st.r*COLS+st.c,s:{r:st.r,c:st.c,f:st.f,t:st.t,u:st.u}};
  }
  function trackPoint(r,c,from,to,d){
    const q=lpt(from,to,d),[x,y]=center(r,c),angle=q.a*Math.PI/180;
    const wide=dir=>doubleEdges.has(edgeId(r,c,r+DY[dir],c+DX[dir]));
    const start=wide(from<0?to:from)?6:0,end=wide(to<0?from:to)?6:0;
    const mix=clamp(d/plen(from,to),0,1);
    return {x:x+q.x-25,y:y+q.y-25,a:q.a,nx:-Math.sin(angle),ny:Math.cos(angle),offset:start+(end-start)*mix};
  }
  // The sampled geometry only depends on the ports, grid and two lane widths.
  // Keep the last version per cell/port pair instead of retessellating the layout.
  const sections=new Map();
  function trackDetails(r,c,from,to){
    const isWide=d=>doubleEdges.has(edgeId(r,c,r+DY[d],c+DX[d]));
    const id=((r*COLS+c)*8+from)*8+to+1;
    const lanes=Number(isWide(from))+(to>=0&&isWide(to)?2:0);
    const cached=sections.get(id);
    if(cached&&cached.lanes===lanes)return cached;
    const length=plen(from,to),count=Math.max(1,Math.round(length/6));
    const start=trackPoint(r,c,from,to,0),end=trackPoint(r,c,from,to,length);
    const double=start.offset>0||end.offset>0;
    const xy=(p,side)=>`${(p.x+p.nx*side).toFixed(2)} ${(p.y+p.ny*side).toFixed(2)}`;
    let ties='',rails='';
    for(let i=0;i<count;i++){
      const p=trackPoint(r,c,from,to,(i+.5)*length/count);
      const lanes=p.offset>4?[-p.offset,p.offset]:[0];
      for(const lane of lanes){
        const span=lanes.length===2?4.5:5.5+p.offset;
        ties+=`M${xy(p,lane-span)}L${xy(p,lane+span)}`;
      }
    }
    const steps=Math.max(2,Math.ceil(length/2));
    for(const side of (double?[-1,1]:[1])){
      for(const rail of [-2.4,2.4])for(let i=0;i<=steps;i++){
        const p=trackPoint(r,c,from,to,i*length/steps);
        rails+=(i===0?'M':'L')+xy(p,side*p.offset+rail);
      }
    }
    const section={ties,rails,double,lanes};
    sections.set(id,section);
    return section;
  }
  function segD(r,c,f,t){
    const [x,y]=center(r,c),ox=x-25,oy=y-25;
    if(hex){
      const [u,v]=hexGrid.port(f),[p,q]=hexGrid.port(t);
      return 'M'+(x+u)+' '+(y+v)+(t<0?'L':'Q'+x+' '+y+' ')+(x+p)+' '+(y+q);
    }
    if(t<0)return 'M'+(ox+MX[f])+' '+(oy+MY[f])+'L'+(ox+25)+' '+(oy+25);
    if(t===opposite(f))return 'M'+(ox+MX[f])+' '+(oy+MY[f])+'L'+(ox+MX[t])+' '+(oy+MY[t]);
    const cx=(f===1||t===1)?CS:0,cy=(f===2||t===2)?CS:0;
    const a0=Math.atan2(MY[f]-cy,MX[f]-cx),a1=Math.atan2(MY[t]-cy,MX[t]-cx);let d=a1-a0;
    while(d>Math.PI)d-=2*Math.PI;
    while(d<=-Math.PI)d+=2*Math.PI;
    return 'M'+(ox+MX[f])+' '+(oy+MY[f])+'A25 25 0 0 '+(d>0?1:0)+' '+(ox+MX[t])+' '+(oy+MY[t]);
  }
  function conns(ce){
    const connected=new Set(ce.pairs.flat());
    return [...ce.pairs,...[...dirs()].filter(dir=>ce.op[dir]&&!connected.has(dir)).map(dir=>[dir,-1])];
  }

  /* ---- SVG layers ---- */
  const svg=el$('cstage');
  const gGrid=svgEl('g',{},svg);
  function drawGrid(){
    let d='';
    if(hex){
      for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++)d+='M'+hexGrid.polygon(...center(r,c))+'Z';
    }else{
      for(let i=0;i<=COLS;i++)d+='M'+(i*CS)+' 0V'+H;
      for(let i=0;i<=ROWS;i++)d+='M0 '+(i*CS)+'H'+W;
    }
    gridPath.setAttribute('d',d);
  }
  const gridPath=svgEl('path',{'class':'gridl'},gGrid);
  const bedP=svgEl('path',{'class':'bed','stroke-linecap':'round'},svg);
  const doubleBed=svgEl('path',{'class':'bed builder-double-bed','stroke-linecap':'round'},svg);
  const tieP=svgEl('path',{'class':'builder-ties'},svg);
  const doubleP=svgEl('path',{'class':'builder-double-rails'},svg);
  const clP=svgEl('path',{'class':'cl'},svg);
  const bufP=svgEl('path',{'class':'buf'},svg);
  const gBlk=svgEl('g',{},svg);
  const routeP=svgEl('path',{'class':'route on'},svg);
  const invalidTurn=svgEl('path',{class:'invalid-track',visibility:'hidden'},svg);
  const hov=svgEl('polygon',{'class':'hov',visibility:'hidden'},svg);
  const gTr=svgEl('g',{},svg);
  const gCv=svgEl('g',{id:'c-camera-overlay',hidden:'true'},svg);
  const gSw=svgEl('g',{},svg);
  const obsBLayer=RL.obstacleLayer(gTr,gCv);

  svgEl('text',{x:16,y:24,'class':'cv-hud'},gCv).textContent='CAM_GRID · YOLOv8-RAIL · ДЕТЕКЦИЯ СОСТАВОВ';
  const tgs=[],cvItems=[];
  DEFS.forEach(d=>{
    const g=svgEl('g',{},gTr),cars=[];
    const beam=svgEl('use',{href:'#c-beam-shape','class':'headlight'},g);
    for(let k=0;k<MAX_CARS;k++){
      const cg=svgEl('g',{},g);
      svgEl('rect',{x:-9,y:-4.5,width:18,height:9,rx:2,'class':'car',style:'fill:'+d.color+(k===0?'':';fill-opacity:.72')},cg);
      if(k===0)svgEl('rect',{x:2,y:-3,width:5,height:6,rx:1,'class':'cab'},cg);
      else svgEl('rect',{x:-5,y:-2.5,width:10,height:5,rx:1,'class':'cargo-stripe'},cg);
      cars.push(cg);
    }
    const tg=svgEl('g',{},g);
    svgEl('rect',{x:-8,y:-9,width:16,height:15,rx:3,'class':'tagbg'},tg);
    const tx=svgEl('text',{y:2,'class':'tag'},tg);tx.textContent=d.id;
    g.setAttribute('display','none');
    tgs.push({g,cars,tag:tg,beam});
    const cg2=svgEl('g',{display:'none'},gCv);
    cvItems.push({g:cg2,box:svgEl('rect',{x:0,y:0,width:20,height:20,rx:3,'class':'cv-box'},cg2),bg:svgEl('rect',{x:0,y:0,width:118,height:15,rx:2,'class':'cv-lbl-bg'},cg2),tx:svgEl('text',{x:0,y:0,'class':'cv-lbl'},cg2)});
  });

  /* ---- state ---- */
  let trains=[],mode='build',tool='draw',drawing=false,lastC=null,initLen=3,requestedCount=3,cvOn=false;
  let obstacleB=null;
  let simT=0,stuckT=0,dlShown=false;
  const logs=[];
  const initLenEl=el$('c-init-len');
  const cLog=el$('c-log'),cAlert=el$('c-alert'),cStatus=el$('c-status'),liveBuild=el$('live-build');
  let autoClockB=0;const autoApproachB=new Map();
  const autoB=RL.dispatcherControl('auto-builder',on=>{autoClockB=0;autoApproachB.clear();paintSw();log('Автодиспетчер: '+(on?'включён':'выключен'));});

  function log(msg){
    logs.unshift(mmss(simT)+'  '+msg);
    if(logs.length>5)logs.pop();
    cLog.textContent='';
    for(const l of logs){const li=document.createElement('li');li.textContent=l;cLog.appendChild(li)}
  }
  function showAlert(t){cAlert.textContent=t;cAlert.hidden=false}
  function hideAlert(){cAlert.hidden=true}
  function lab(k){return 'блок '+(Math.floor(k/COLS)+1)+'·'+(k%COLS+1)}

  function obsStatusB(){RL.obstacleStatus('c-obs-btn',obstacleB,trains.some(t=>t.wait&&t.why==='помеха на пути'),autoB.enabled);}
  function clearObstacleB(){if(!obstacleB)return;obstacleB=null;obsBLayer.draw(null,false);obsStatusB();escapeWait=0;log('Помеха устранена');}
  function spawnObstacleB(){
    if(mode!=='run')return;
    if(obstacleB){clearObstacleB();draw();return;}
    const note=el$('c-obs-btn-note');
    if(escapeB||recovery.running){note.textContent='Дождитесь завершения разъезда';return;}
    const occupied=unionOcc(),unsafe=new Set();
    for(const tr of trains){const st={...tr.st},dmax=tr.v*tr.v/(2*effDec(tr)*.7)+55;
      for(let d=0;d<=dmax;d+=STEP){unsafe.add(st.r*COLS+st.c);if(adv(st,STEP))break;}}
    let found=null;
    for(const tr of trains){const st={...tr.st};for(let d=STEP;d<=650;d+=STEP){if(adv(st,STEP))break;if(d<145)continue;
      const k=st.r*COLS+st.c,ce=cells[k];if(occupied[k]||unsafe.has(k)||ce.deg!==2||st.t<0)continue;
      const pt=gsample({...st,u:plen(st.f,st.t)/2});
      if(trains.some(t=>t.trail.slice(-tailLen(t)).some(p=>Math.hypot(p.x-pt.x,p.y-pt.y)<30)))continue;
      found={k,x:pt.x,y:pt.y,a:pt.a};break;}
      if(found)break;}
    if(!found){note.textContent='Нет свободного участка с запасом торможения';return;}
    obstacleB=found;escapeWait=0;obsStatusB();draw();log('Помеха установлена: '+lab(found.k));
  }
  el$('c-obs-btn').addEventListener('click',spawnObstacleB);
  function setTrainLen(idx,newLen){
    const tr=trains[idx];if(!tr||recovery.running||escapeB||obstacleB)return;
    newLen=clamp(newLen,1,MAX_CARS);if(tr.len===newLen)return;
    tr.len=newLen;
    const tg=tgs[idx];
    for(let k=0;k<MAX_CARS;k++)tg.cars[k].setAttribute('display',k<newLen?'inline':'none');
    log(tr.name+': длина состава '+newLen+' ваг.');
    ui();draw();
  }

  /* ---- rebuild grid ---- */
  function rebuild(){
    cells=[];swList=[];wasm.grid_init(COLS,ROWS,hex);
    for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){
      const k=r*COLS+c;
      const op=[...dirs()].map(s=>has(r,c,s)),open=[...dirs()].filter(s=>op[s]),deg=open.length;
      const pairs=trackPairs(open),switchable=isSwitch(open,pairs);
      const ce={r,c,k,op,deg,pairs,switchable,st:0,num:0,mk:null,btn:null};
      if(switchable){
        ce.st=(swSt[k]||0)%pairs.length;ce.num=swList.length+1;swList.push(ce);
      }
      cells[k]=ce;bindCell(ce);
    }
    drawTrack();
  }
  function swText(ce){const pr=ce.pairs[ce.st];return NAMES[pr[0]]+'–'+NAMES[pr[1]]}
  function drawTrack(){
    let dAll='',dBuf='',ties='',single='',parallel='',wide='';
    const previous=new Map(blkEls.map(b=>[b.k,b]));
    blkEls=[];total=0;
    for(let i=0;i<cells.length;i++){
      const ce=cells[i];if(ce.deg<1)continue;
      total++;
      let dd='';const cs=conns(ce);
      for(const [from,to] of cs){
        const section=segD(ce.r,ce.c,from,to);
        dd+=section;
        const detail=trackDetails(ce.r,ce.c,from,to);
        ties+=detail.ties;
        if(detail.double){wide+=section;parallel+=detail.rails}else single+=detail.rails;
      }
      dAll+=dd;
      for(const [port,to] of cs){
        if(to>=0)continue;
        const [cx,cy]=center(ce.r,ce.c);
        const [dx,dy]=hex?hexGrid.port(port):[DX[port],DY[port]];
        const scale=8/Math.hypot(dx,dy),x=dy*scale,y=-dx*scale;
        dBuf+=`M${cx-x} ${cy-y}L${cx+x} ${cy+y}`;
      }
      const old=previous.get(ce.k);
      if(old){previous.delete(ce.k);attr(old.el,'d',dd);blkEls.push(old)}
      else blkEls.push({k:ce.k,el:svgEl('path',{d:dd,'class':'blk'},gBlk)});
    }
    for(const obsolete of previous.values())obsolete.el.remove();
    attr(bedP,'d',dAll);attr(doubleBed,'d',wide);attr(tieP,'d',ties);attr(clP,'d',single);attr(doubleP,'d',parallel);attr(bufP,'d',dBuf);
    gSw.textContent='';
    const list=el$('c-swl');list.textContent='';
    swList.forEach(ce=>{
      const g=svgEl('g',{'class':'swm',role:'button',tabindex:'0','aria-label':'Стрелка '+ce.num},gSw);
      const tt=svgEl('title',{},g);tt.textContent='Стрелка '+ce.num+': переключить';
      const [x,y]=center(ce.r,ce.c);
      svgEl('circle',{cx:x,cy:y,r:11},g);
      const tx=svgEl('text',{x,y:y+4},g);tx.textContent=String(ce.num);
      g.addEventListener('click',ev=>{if(mode==='run'||ev.detail===0)userSw(ce)});
      g.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();userSw(ce)}});
      ce.mk=g;
      const b=document.createElement('button');b.type='button';b.className='btn';
      b.addEventListener('click',()=>userSw(ce));
      list.appendChild(b);ce.btn=b;
    });
    if(!swList.length){
      const p=document.createElement('p');p.className='hint';
      p.textContent='Стрелок пока нет. Подведите ответвление к любому пути, и на развилке появится стрелка.';
      list.appendChild(p);
    }
    paintSw();
  }
  function paintSw(){
    let d='';
    swList.forEach(ce=>{
      const pr=ce.pairs[ce.st];
      d+=segD(ce.r,ce.c,pr[0],pr[1]);
      ce.mk.classList.toggle('on',ce.st!==0);
      ce.btn.classList.toggle('diverging',ce.st!==0); ce.btn.setAttribute('aria-label','Стрелка '+ce.num);
      ce.btn.textContent='Стрелка '+ce.num+' · '+NAMES[pr[0]]+'–'+NAMES[pr[1]];
      const locked=mode==='run'&&(autoB.enabled||!!escapeB);ce.btn.disabled=locked;ce.mk.setAttribute('aria-disabled',String(locked));
    });
    routeP.setAttribute('d',d);
  }
  function setSw(ce,s){
    ce.st=s;swSt[ce.k]=s;paintSw();
    if(mode==='run'){
      log('Стрелка '+ce.num+': '+swText(ce));
    }
  }
  function unionOcc(){const o={};trains.forEach(t=>{const x=occ(t);for(const k in x)o[k]=1});return o}
  function userSw(ce){
    if(mode==='run'){
      if(autoB.enabled||recovery.running||escapeB)return;
      if(unionOcc()[ce.k]){log('Стрелка '+ce.num+' занята составом, переключить нельзя');return}
    }
    setSw(ce,(ce.st+1)%ce.pairs.length);if(mode==='run'&&transport.paused)draw();
  }
  /* ---- movement ---- */
  function adv(st,ds){
    const status=wasm.grid_step(st.r*COLS+st.c,st.f,st.t,st.u,ds);
    const p=LV.out;
    st.r=Math.floor(p[0]/COLS);st.c=p[0]%COLS;st.f=p[1];st.t=p[2];st.u=p[3];
    return status;
  }
  const back=(st,ds)=>adv(st,-ds)===0;
  const occ=tr=>{const o={},a=tr.trail,n=a.length,tl=tailLen(tr);for(let i=Math.max(0,n-tl);i<n;i++)o[a[i].k]=1;return o};
  function pushTrail(tr){const p=gsample(tr.st),last=tr.trail[tr.trail.length-1];
    if(last&&Math.hypot(p.x-last.x,p.y-last.y)<1e-6)return false;
    tr.trail.push(p);if(tr.trail.length>TRAILN)tr.trail.shift();recovery.record(tr);return true;
  }
  function plan(i){
    const tr=trains[i],s=tr.st;
    wasm.grid_plan(i,s.r*COLS+s.c,s.f,s.t,s.u,LOOK+(tr.len-1)*10,tr.acc||0);
    const p=LV.out;
    return {db:p[0],bk:p[1],dt:p[2],why:p[3]===1?'тупик':p[3]===2?'стрелка':''};
  }

  // Find the next facing junction even if its present setting blocks entry.
  function nextJunctionB(tr){
    let st={...tr.st},d=0;const seen=new Set();
    while(d<175&&st.t>=0){
      const k=st.r*COLS+st.c,tag=k+':'+st.f;if(seen.has(tag))break;seen.add(tag);
      d+=Math.max(0,plen(st.f,st.t)-st.u);
      if(d>175)break;
      const r=st.r+DY[st.t],c=st.c+DX[st.t],f=opposite(st.t);
      if(r<0||c<0||r>=ROWS||c>=COLS)break;
      const ce=cells[r*COLS+c];if(ce.switchable)return {ce,f,d};
      const t=route(ce,f);if(t<0)break;st={r,c,f,t,u:0};
    }
    return null;
  }
  function clearanceB(i,d){
    const st=trains[i].st;
    const result=wasm.grid_clearance(i,st.r*COLS+st.c,st.f,st.t,st.u,d+220);
    return {distance:Math.abs(result),dead:result<0};
  }
  function autoDispatchB(dt,occs){
    if(!autoB.enabled)return;
    autoClockB-=dt;if(autoClockB>0)return;autoClockB=.22;
    const requests=new Map();
    trains.forEach((tr,i)=>{if(tr.speed<=0)return;const req=nextJunctionB(tr);if(!req)return;const old=requests.get(req.ce.k);if(!old||req.d<old.d)requests.set(req.ce.k,{...req,i});});
    for(const k of autoApproachB.keys())if(!requests.has(k))autoApproachB.delete(k);
    for(const [k,req] of requests){
      const {ce,f,d,i}=req;if(occs.some(o=>o[k]))continue;
      const old=ce.st,candidates=[];
      for(let state=0;state<ce.pairs.length;state++){
        ce.st=state;if(route(ce,f)<0)continue;
        const p=clearanceB(i,d);candidates.push({state,score:p.distance-(p.dead?70:0),distance:p.distance,dead:p.dead});
      }
      ce.st=old;
      if(!candidates.length)continue;
      const safe=candidates.filter(p=>p.distance>=d+45&&!p.dead);
      const ordered=(safe.length?safe:candidates).sort((a,b)=>b.score-a.score);
      const best=ordered[0],current=ordered.find(p=>p.state===old);
      const fresh=autoApproachB.get(k)!==i;let next=old;
      if(!current)next=best.state;
      else if(best.score>current.score+22)next=best.state;
      else if(fresh&&safe.length>1){const alternate=ordered.find(p=>p.state!==old&&p.score>=best.score-12);if(alternate)next=alternate.state;}
      autoApproachB.set(k,i);
      if(next!==old){setSw(ce,next);const msg='Стрелка '+ce.num+' · '+swText(ce);autoB.changed(msg);log('Авто: '+msg);}
    }
  }
  /* ---- spawn ---- */
  function pickStarts(){
    const seen=new Set(),runs=[];
    for(let k=0;k<cells.length;k++){
      if(cells[k].deg<1||seen.has(k))continue;
      const queue=[k];seen.add(k);
      for(let i=0;i<queue.length;i++){
        const ce=cells[queue[i]];
        for(const dir of dirs())if(ce.op[dir]){
          const next=(ce.r+DY[dir])*COLS+ce.c+DX[dir];
          if(!seen.has(next)){seen.add(next);queue.push(next)}
        }
      }
      if(runs.length%2)queue.reverse();
      let best=[];
      for(const index of queue){
        const {r,c,op,deg,pairs}=cells[index];
        if(deg!==2||!pairs.length)continue;
        const ports=[...dirs()].filter(d=>op[d]);
        for(const [f,t] of [ports,[...ports].reverse()]){
          const path=trace({r,c,f,t});
          if(path.length>best.length)best=path;
        }
      }
      if(best.length>=4)runs.push(best);
    }
    return runs;
  }
  function trace(start){
    const out=[],seen={};let st={r:start.r,c:start.c,f:start.f,t:start.t},g=0;
    while(g++<400){
      const key=st.r+','+st.c+','+st.f;
      if(seen[key])break;
      seen[key]=1;out.push({r:st.r,c:st.c,f:st.f,t:st.t,u:plen(st.f,st.t)/2});
      if(st.t<0)break;
      const nr=st.r+DY[st.t],nc=st.c+DX[st.t];
      if(nr<0||nc<0||nr>=ROWS||nc>=COLS)break;
      const nf=opposite(st.t),nt=route(cells[nr*COLS+nc],nf);
      if(nt===-2)break;
      st={r:nr,c:nc,f:nf,t:nt};
    }
    return out;
  }
  const eligible=s=>{const d=cells[s.r*COLS+s.c].deg;return d===2||d===4};
  function pickIndex(tr,want,used){
    const offs=[0,1,-1,2,-2,3,-3];
    for(const o of offs){
      const idx=want+o;
      if(idx<0||idx>=tr.length||!eligible(tr[idx]))continue;
      if(used.every(u=>Math.abs(u-idx)>=3))return idx;
    }
    return clamp(want,0,tr.length-1);
  }
  function mkTrail(st0){
    const s={r:st0.r,c:st0.c,f:st0.f,t:st0.t,u:st0.u};
    const arr=[gsample(s)];
    for(let i=1;i<TRAILN;i++){if(!back(s,STEP))break;arr.unshift(gsample(s))}
    while(arr.length<TRAILN)arr.unshift(arr[0]);
    return arr;
  }
  const recovery=RL.collisionRecovery({getTrains:()=>trains,seed(tr){
    const path=tr.trail.slice();
    // mkTrail pads a short dead-end with identical points. Those are not travelled rail.
    while(path.length>1&&Math.hypot(path[0].x-path[1].x,path[0].y-path[1].y)<1e-6)path.shift();
    let st={...path[0].s};for(let i=0;i<175;i++){const prev={...st};if(!back(prev,STEP))break;st=prev;path.unshift(gsample(st));}return path;
  },next(tr){const st={...tr.st};adv(st,STEP);return gsample(st);},restore(tr,p){tr.st={...p.s};},trailSize:()=>TRAILN,log});
    // Coordinated shunting for the model only. Search one moving consist at a time;
  // never change an occupied switch, never introduce a new vehicle contact.
  let escapeB=null, escapeWait=0, escapeCooldown=0, escapeRequested=false;
  const escapeButton=el$('c-unlock');
  function escapeCars(path,tr){return Array.from({length:tr.len},(_,k)=>path[Math.max(0,path.length-1-k*GAP)]);}
  function escapeOverlap(p,q){return wasm.overlap(q.x-p.x,q.y-p.y,p.a,q.a,0)}
  function escapeContact(a,b){let s=0;for(const p of a)for(const q of b)s+=escapeOverlap(p,q);return s;}
  function escapeOccupied(paths,k){return paths.some(p=>p.some(v=>v.k===k));}
  function escapeState(){return {paths:trains.map(t=>t.trail.slice(-((t.len-1)*GAP+1))),sw:swList.map(c=>c.st),moves:[],cost:0};}
  function escapeApplySwitches(sw,paint=false){swList.forEach((c,i)=>{c.st=sw[i];if(paint)swSt[c.k]=c.st;});if(paint)paintSw();}
  // Advance the head or extend the tail along the grid, selecting a free turnout if needed.
  function escapeStep(node,i,dir,pref){
    const path=node.paths[i],end=dir>0?path[path.length-1]:path[0],st={...end.s};
    const sw=node.sw.slice();let target=null;
    if(dir>0&&st.t>=0&&st.u+STEP>=plen(st.f,st.t))target=cells[(st.r+DY[st.t])*COLS+st.c+DX[st.t]];
    if(dir<0&&st.f>=0&&st.u<STEP)target=cells[(st.r+DY[st.f])*COLS+st.c+DX[st.f]];
    if(target?.switchable){
      const j=swList.indexOf(target),port=dir>0?opposite(st.t):opposite(st.f);
      const prev=sw[j],choices=[pref,prev,...target.pairs.keys()].filter((s,k,a)=>s>=0&&s<target.pairs.length&&a.indexOf(s)===k);
      let chosen=-1;
      for(const s of choices){if(s!==prev&&escapeOccupied(node.paths,target.k))continue;target.st=s;if(route(target,port)>=0){chosen=s;break;}}
      target.st=prev;if(chosen<0)return null;sw[j]=chosen;
    }
    escapeApplySwitches(sw);
    let ok;if(dir>0){const rc=adv(st,STEP);ok=rc===0||Math.hypot(gsample(st).x-end.x,gsample(st).y-end.y)>0.1;}else ok=back(st,STEP);
    escapeApplySwitches(node.sw);
    if(!ok)return null;
    const p=gsample(st);if(obstacleB&&p.k===obstacleB.k)return null;if(Math.hypot(p.x-end.x,p.y-end.y)<.1)return null;
    const next=dir>0?path.slice(1).concat([p]):[p].concat(path.slice(0,-1));
    const before=escapeCars(path,trains[i]),after=escapeCars(next,trains[i]);
    for(let j=0;j<trains.length;j++)if(j!==i){
      const other=escapeCars(node.paths[j],trains[j]);
      if(escapeContact(after,other)>escapeContact(before,other)+.05)return null;
    }
    // Reject a self-overlapping consist on very short loops.
    for(let a=0;a<after.length;a++)for(let b=a+2;b<after.length;b++)if(escapeOverlap(after[a],after[b])>0)return null;
    const paths=node.paths.slice();paths[i]=next;return {paths,sw};
  }
  function findEscape(wanted){
    const root=escapeState(),original=root.sw.slice();let best=null;
    const rootCars=root.paths.map((p,i)=>escapeCars(p,trains[i]));
    const contactWith=(i,cars)=>rootCars.reduce((sum,other,j)=>sum+(i===j?0:escapeContact(cars,other)),0);
    const contacts=rootCars.map((c,i)=>contactWith(i,c));
    const hasContact=contacts.some(x=>x>.01);
    const waiting=trains.map((t,i)=>t.speed>0&&t.wait&&t.v<3?i:-1).filter(i=>i>=0);
    try{
      for(let i=0;i<trains.length;i++){
        if(hasContact&&contacts[i]<=.01)continue;
        if(!hasContact&&waiting.length>=2&&!waiting.includes(i))continue;
        // Try each approach to a free turnout. Move only one train while others are held.
        for(const pref of [-1,0,1,2]){
          let state=root,frames=[],choices=[];
          for(let n=1;n<=105;n++){
            const step=escapeStep(state,i,-1,pref);if(!step)break;
            frames.push({path:step.paths[i],sw:step.sw});state=step;
            if(n<4)continue;
            const cars=escapeCars(state.paths[i],trains[i]);
            const overlap=contactWith(i,cars);
            if(hasContact&&overlap>=contacts[i]-.01)continue;
            const minGap=Math.min(...cars.flatMap(p=>rootCars.flatMap((q,j)=>j===i?[]:q.map(v=>Math.hypot(p.x-v.x,p.y-v.y)))));
            // Prefer an end of the queue, a clear reverse path, and no remaining contact.
            const score=(contacts[i]-overlap)*1600-overlap*800+Math.min(n,65)*4+Math.min(minGap,90)*2;
            choices.push({n,score,overlap,sw:state.sw});
          }
          for(const c of choices){
            // Leave space ahead of the new leading end; avoid stopping at a buffer if possible.
            const score=c.score+Math.min(25,frames.length-c.n)*3+(wanted[i]>0?4:0);
            if(!best||score>best.score)best={score,i,frames:frames.slice(0,c.n),complete:c.overlap<.01};
          }
        }
      }
    }finally{escapeApplySwitches(original);}
    return best?{node:{moves:[{i:best.i,dir:-1,frames:best.frames}]},complete:best.complete,reverse:best.i}:null;
  }
  function escapePose(tr,path,f=0,next=null){
    tr.trail=path.slice();while(tr.trail.length<TRAILN)tr.trail.unshift(tr.trail[0]);
    tr.st={...path.at(-1).s};tr.acc=f*STEP;tr._recoverNext=next;
  }
  function escapeCancel(){
    if(escapeB){for(const tr of trains){tr._recoveryLocked=false;tr.recovering=false;tr._recoverNext=null;tr.acc=0;recovery.reset(tr);}escapeB=null;}
    escapeWait=0;escapeCooldown=0;escapeRequested=false;escapeButton.disabled=false;paintSw();
  }
  function escapeStart(manual=false){
    if(escapeB||recovery.running||trains.length<2)return false;
    const wanted=trains.map(t=>t.speed>0?t.speed:(manual||t._collisionStopped?40:0));
    if(!wanted.some(Boolean))return false;
    // Freeze all consists during search; explicit Stop still cancels all shunting.
    trains.forEach(t=>{t.v=t.vSm=0;});
    const plan=findEscape(wanted);
    if(!plan){trains.forEach(t=>{t.v=t.vSm=0;});showAlert('Нет свободного пути для движения назад. Проверьте стрелки.');log('Разблокировка: нет места для движения назад');escapeCooldown=4;return false;}
    if(!plan.node.moves.length){trains.forEach((t,i)=>{t.speed=wanted[i];t._collisionStopped=false;});hideAlert();escapeCooldown=3;return true;}
    const start=escapeState();
    escapeB={moves:plan.node.moves,wanted,complete:plan.complete,reverse:plan.reverse,move:0,frame:0,f:0,paths:start.paths,sw:start.sw};
    trains.forEach((t,i)=>{t._recoveryLocked=true;t.recovering=i===plan.reverse;t.wait=false;t.speed=0;t.acc=0;});
    escapeButton.disabled=true;paintSw();hideAlert();log(trains[plan.reverse].name+' · движение в обратном направлении');autoB.note('Реверс: '+trains[plan.reverse].name);return true;
  }
  function escapeTick(dt){
    if(!escapeB)return false;
    const e=escapeB,m=e.moves[e.move],tr=trains[m.i];let frame=m.frames[e.frame];
    if(e.f===0&&frame.sw.some((v,i)=>v!==e.sw[i])){escapeApplySwitches(frame.sw,true);e.sw=frame.sw;}
    // Smooth acceleration and braking across the whole shunting move.
    const progress=(e.frame+e.f)/m.frames.length,rate=18+25*Math.sin(Math.PI*progress);
    const used=Math.min(dt,(1-e.f)*STEP/rate);
    e.f=Math.min(1,e.f+used*rate/STEP);if(e.f>1-1e-9)e.f=1;
    const old=e.paths[m.i];
    if(m.dir>0)escapePose(tr,old,e.f,frame.path.at(-1));else escapePose(tr,frame.path,1-e.f,old.at(-1));
    tr.v=rate;tr.vSm=rate;
    if(e.f>=1){escapePose(tr,frame.path);e.paths[m.i]=frame.path;e.f=0;e.frame++;
      if(e.frame>=m.frames.length){tr.v=tr.vSm=0;e.frame=0;e.move++;
        if(e.move>=e.moves.length){
          trains.forEach((t,i)=>{escapePose(t,e.paths[i]);t._recoveryLocked=false;t.recovering=false;t.wait=false;t.waitT=0;t._collisionStopped=false;t.v=t.vSm=0;if(i===e.reverse){reverseTrain(t);t.speed=e.wanted[i]||40;}else{recovery.reset(t);t.speed=e.wanted[i];}});
          escapeB=null;escapeButton.disabled=false;paintSw();escapeCooldown=.8;escapeWait=0;stuckT=0;dlShown=false;hideAlert();log(trains[e.reverse].name+' продолжает движение в обратном направлении');autoB.note('Направление изменено');
        }
      }
    }if(escapeB&&dt-used>1e-6)escapeTick(dt-used);return true;
  }
  escapeButton.addEventListener('click',()=>{if(mode!=='run'||escapeB||recovery.running)return;transport.resume();escapeRequested=true;});

  function spawnAll(){
    escapeCancel();recovery.cancel();
    // For an unchanged example, start on its planned main circuit rather
    // than on an arbitrary bypass near the upper-left corner of the grid.
    let st0=null;
    if(activeExample){
      const ring=activeExample.circuit;
      for(let i=0;i<ring.length;i++){
        const p=ring[i], [r,c]=p,ce=cells[r*COLS+c];
        if(ce.deg!==2||!ce.pairs.length)continue;
        const f=exampleDir(p,ring[(i+ring.length-1)%ring.length]),t=exampleDir(p,ring[(i+1)%ring.length]);
        const candidate={r,c,f,t,u:plen(f,t)/2},path=trace(candidate);
        if(path.length===ring.length){
          const end=path.at(-1);if(end.t>=0&&end.r+DY[end.t]===r&&end.c+DX[end.t]===c&&opposite(end.t)===f){st0=candidate;break;}
        }
      }
    }
    const runs=st0?[trace(st0)]:pickStarts();
    const candidates=runs.flatMap((run,group)=>run.filter(eligible).map(s=>{const trail=mkTrail(s);let len=initLen;
      let available=0;for(let k=trail.length-1;k>0;k--){if(Math.hypot(trail[k].x-trail[k-1].x,trail[k].y-trail[k-1].y)<.001)break;available++;}
      len=Math.min(len,1+Math.floor(available/GAP));
      const cars=Array.from({length:len},(_,k)=>trail[trail.length-1-k*GAP]);return {s,trail,len,cars,group};}));
    const chosen=[];
    for(let j=0;j<requestedCount;j++){
      let best=null,bestScore=-1;
      for(const c of candidates){if(chosen.includes(c))continue;
        // Keep both vehicles and their initial blocks apart; never spawn on top of another consist.
        let gap=Infinity;for(const other of chosen)for(const a of c.cars)for(const b of other.cars)gap=Math.min(gap,Math.hypot(a.x-b.x,a.y-b.y));
        if(gap<34)continue;
        const separate=!chosen.some(other=>other.group===c.group);
        const score=chosen.length?gap+(separate?10000:0):1;if(score>bestScore){bestScore=score;best=c;}}
      if(!best)break;chosen.push(best);
    }
    if(!chosen.length)return false;
    trains=chosen.map((c,j)=>{const s=c.s,d=DEFS[j];return {def:d,name:d.name,auto:d.auto,vmax:d.vmax,len:c.len,
      st:{...s},trail:c.trail,
      speed:d.auto?100:55,v:0,vSm:0,acc:0,wait:false,why:'',by:-1,waitT:0};});
    trains.forEach(tr=>{
      recovery.reset(tr);
      const available=tr._route.length-1;
      if(available<(tr.len-1)*GAP)tr.len=Math.max(1,Math.floor(available/GAP)+1);
    });
    tgs.forEach((t,i)=>{
      const active=i<trains.length;
      t.g.setAttribute('display',active?'inline':'none');
      cvItems[i].g.setAttribute('display',active?'inline':'none');
      if(active)for(let k=0;k<MAX_CARS;k++)t.cars[k].setAttribute('display',k<trains[i].len?'inline':'none');
    });
    return true;
  }
  function reverseTrain(tr){
    // Reverse only the occupied length, not the entire trail history.
    const occupied=tr.trail.slice(-((tr.len-1)*GAP+1));
    const out=occupied.reverse().map(p=>{const q=p.s;return gsample({r:q.r,c:q.c,f:q.t,t:q.f,u:plen(q.f,q.t)-q.u});});
    tr.trail=out;while(tr.trail.length<TRAILN)tr.trail.unshift(tr.trail[0]);
    tr.st={...out.at(-1).s};tr._backwards=!tr._backwards;tr.v=tr.vSm=0;tr.acc=0;tr.waitT=0;tr.wait=false;recovery.reset(tr);return true;
  }
  /* ---- update ---- */
  function update(dt){
    simT+=dt;
    if(escapeTick(dt))return;
    if(recovery.tick(dt))return;
    escapeCooldown=Math.max(0,escapeCooldown-dt);
    if(escapeRequested){escapeRequested=false;escapeStart(true);return;}
    const demand=trains.some(t=>t.speed>0||t._collisionStopped);
    const touching=()=>{const c=trains.map(t=>escapeCars(t.trail,t));
      for(let i=0;i<c.length;i++)for(let j=i+1;j<c.length;j++){let sum=0;for(const p of c[i])for(const q of c[j]){sum+=escapeOverlap(p,q);if(sum>.01)return true;}}return false;};
    if(demand&&trains.length>1&&touching()){
      trains.forEach(t=>{t.v=t.vSm=0;});
      if(escapeCooldown===0)escapeStart();return;
    }
    const n=trains.length,occs=trains.map(occ),plans=[];
    wasm.grid_begin(obstacleB?.k??-1);
    for(let i=0;i<n;i++)for(const key in occs[i])wasm.grid_occupy(i,Number(key));
    autoDispatchB(dt,occs);
    for(let i=0;i<n;i++)plans[i]=plan(i);
    for(let i=0;i<n;i++){
      const tr=trains[i],pl=plans[i],lim=Math.min(pl.db,pl.dt);
      const wait=!!wasm.drive(tr.len,tr.v,tr.vmax,tr.speed,lim,dt,true);
      tr.v=LV.out[0];tr.acc+=LV.out[1];
      let why='';
      if(wait)why=(lim===pl.dt)?(pl.why==='тупик'?'впереди тупик':'стрелка закрыта'):(obstacleB&&pl.bk===obstacleB.k?'помеха на пути':lab(pl.bk)+' занят');
      if(wait&&!tr.wait)log(tr.name+' остановлен: '+why);
      if(!wait&&tr.wait)log(tr.name+' продолжил движение');
      tr.wait=wait;tr.why=why;tr.by=-1;
      if(wait&&lim!==pl.dt&&pl.bk>=0)for(let jj=0;jj<n;jj++)if(jj!==i&&occs[jj][pl.bk]){tr.by=jj;break}

      while(tr.acc>=STEP){tr.acc-=STEP;const rc=adv(tr.st,STEP);pushTrail(tr);if(rc){tr.acc=0;tr.v=0;break;}}
    }
    if(demand&&trains.length>1&&touching()){
      trains.forEach(t=>{t.v=t.vSm=0;});if(escapeCooldown===0)escapeStart();return;
    }
    const waiting=trains.map((t,i)=>t.speed>0&&t.wait&&t.v<3?i:-1).filter(i=>i>=0);
    const cycle=waiting.some(i=>{const seen=new Set();let j=i;while(waiting.includes(j)){if(seen.has(j))return true;seen.add(j);j=trains[j].by;}return false;});
    const stalled=!obstacleB&&trains.length>1&&demand&&(cycle||trains.filter(t=>t.speed>0).every(t=>t.v<3));
    escapeWait=stalled?escapeWait+dt:0;
    if(escapeWait>1.5&&escapeCooldown===0){escapeWait=0;escapeStart();return;}
    const allWait=n>1&&trains.every(t=>t.wait);
    stuckT=allWait?stuckT+dt:0;
    if(!obstacleB&&stuckT>5&&!dlShown){dlShown=true;showAlert('Все поезда стоят. Проверьте стрелки и тупики или вернитесь к редактированию пути.')}
    if(stuckT===0&&dlShown){dlShown=false;hideAlert()}
  }

  /* ---- draw ---- */
  const attr=(node,k,v)=>{v=String(v);if(node.getAttribute(k)!==v)node.setAttribute(k,v);};
  const angleMix=(a,b,f)=>a+((b-a+540)%360-180)*f;
  const lerp=(a,b,f)=>a+(b-a)*f;
  function railPose(tr,idx){
    const path=tr.trail,last=path.length-1;
    if(idx>last&&!tr._recoverNext){const st={...tr.st};adv(st,(idx-last)*STEP);return gsample(st);}
    const i=Math.max(0,Math.min(last+1,idx)),k=Math.min(last,Math.floor(i)),f=i-k;
    const p=path[k];if(f<1e-7)return p;
    const q=path[k+1]||tr._recoverNext;
    if(k===last&&!q){const st={...tr.st};adv(st,f*STEP);return gsample(st);}
    if(!q)return p;
    // Sample the original circular arc, including across a cell boundary.
    if(p.s&&q.s&&p.s.r===q.s.r&&p.s.c===q.s.c&&p.s.f===q.s.f&&p.s.t===q.s.t){
      return gsample({...p.s,u:lerp(p.s.u,q.s.u,f)});
    }
    if(p.s&&q.s&&p.s.t>=0&&q.s.r===p.s.r+DY[p.s.t]&&q.s.c===p.s.c+DX[p.s.t]&&q.s.f===opposite(p.s.t)){
      const left=Math.max(0,plen(p.s.f,p.s.t)-p.s.u),d=(left+q.s.u)*f;
      return d<=left?gsample({...p.s,u:p.s.u+d}):gsample({...q.s,u:d-left});
    }
    return {x:lerp(p.x,q.x,f),y:lerp(p.y,q.y,f),a:angleMix(p.a,q.a,f)};
  }
  function cameraB(cv,l,t,r,b,tr,dt){RL.drawCameraBox(cv,l,t,r,b,tr,dt);}
  function labelsB(dt){RL.layoutCameraLabels(cvItems.slice(0,trains.length),dt);}
  let lastBlocks=new Set();
  function draw(dt=1/60){
    const all=new Set(),day=document.documentElement.getAttribute('data-theme')==='light';
    trains.forEach((tr,ti)=>{
      const g=tgs[ti];let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;const parts=[];
      const head=tr.trail.length-1+clamp(tr.acc/STEP,0,1);
      const h=railPose(tr,head);
      tr.vSm=tr.vSm==null?tr.v:lerp(tr.vSm,tr.v,1-Math.exp(-dt*7));
      for(let k=0;k<tr.len;k++){
        const pos=head-k*GAP,p=railPose(tr,pos);
        // A short wheelbase gives the carriage a continuous orientation at transitions.
        const behind=railPose(tr,pos-2),ahead=railPose(tr,pos+2);
        const dx=ahead.x-behind.x,dy=ahead.y-behind.y;
        const angle=dx*dx+dy*dy>.1?angleMix(p.a,Math.atan2(dy,dx)*180/Math.PI,.65):p.a;
        const q=RL.paintCvCar(g.cars[tr._backwards?tr.len-1-k:k],p.x,p.y,angle+(tr._backwards?180:0),3,cvOn);
        if(q){minX=Math.min(minX,q.l);maxX=Math.max(maxX,q.r);minY=Math.min(minY,q.t);maxY=Math.max(maxY,q.b);parts.push(q);}
      }
      attr(g.beam,'transform','translate('+h.x.toFixed(3)+' '+h.y.toFixed(3)+') rotate('+h.a.toFixed(3)+')');
      attr(g.beam,'visibility',(!day&&tr.v>1)?'visible':'hidden');
      attr(g.tag,'transform','translate('+h.x.toFixed(3)+' '+(h.y-17).toFixed(3)+')');
      if(cvOn){cvItems[ti].parts=parts;cameraB(cvItems[ti],minX,minY,maxX,maxY,tr,dt);}
      const o=occ(tr);for(const k in o)all.add(+k);
    });
    obsBLayer.draw(obstacleB,cvOn);
    if(cvOn)RL.layoutCameraLabels(cvItems.slice(0,trains.length).concat(obstacleB?[obsBLayer.cv]:[]),dt);
    if(obstacleB){all.add(obstacleB.k);obsStatusB();}
    if(all.size!==lastBlocks.size||[...all].some(k=>!lastBlocks.has(k))){
      for(const b of blkEls){if(all.has(b.k)!==lastBlocks.has(b.k))b.el.classList.toggle('on',all.has(b.k));}lastBlocks=all;
    }
  }
  function clearBlk(){for(const b of blkEls)b.el.classList.remove('on');lastBlocks.clear();}

  /* ---- ui ---- */
  const cTstate=el$('c-tstate');
  let cRows=[];
  function rebuildRows(){
    cTstate.textContent='';cRows=[];
    trains.forEach((tr,idx)=>{
      const controls=RL.trainControl(tr, len=>setTrainLen(idx,len), speed=>log(tr.name+': задана скорость '+speed+'%'));
      cTstate.appendChild(controls.row);
      cRows.push(controls);
    });
  }
  function ui(){
    if(cRows.length!==trains.length)rebuildRows();
    trains.forEach((tr,idx)=>{
      const pct=Math.round(tr.v/tr.vmax*100);
      const state=(tr.recovering||tr._recoveryLocked)?'разъезд':tr.wait?('ждёт: '+tr.why):(tr.v<2?'стоит':'идёт');
      cRows[idx].update(pct+'% · '+state,MAX_CARS,!!obstacleB);
    });
    let cnt=0;const o=unionOcc();for(const k in o)cnt++;
    const label=mode==='run'?('Блоков занято: '+cnt+' из '+total+' · стрелок: '+swList.length):('Клеток пути: '+total+' · стрелок: '+swList.length);
    if(cStatus.textContent!==label)cStatus.textContent=label;
  }

  /* ---- modes ---- */
  const cModeBtn=el$('c-mode');
  let initialSwitches=[];
  function setMode(m){
    endDraw();
    const changed=mode!==m;
    mode=m;
    const run=m==='run';
    el$('c-edit').hidden=run;el$('c-run').hidden=!run;el$('c-run2').hidden=!run;
    el$('builder-trains').hidden=!run;el$('builder-unlock').hidden=!run;el$('builder-obs').hidden=!run;
    const driveTab=el$('builder-drive-tab');
    driveTab.textContent=run?'Составы':'Построение';
    driveTab.setAttribute('aria-label',driveTab.textContent);
    if(changed)driveTab.click();
    cModeBtn.classList.toggle('is-running',run); cModeBtn.textContent=run?'Править путь':'Запустить поезда';
    svg.style.touchAction=run?'auto':'none';
    svg.style.cursor=run?'default':'crosshair';
    hov.setAttribute('visibility','hidden');
    gGrid.setAttribute('opacity',run?'0.3':'0.9');
    liveBuild.hidden=!run;
    if(!run){
      clearObstacleB();escapeCancel();recovery.cancel();trains=[];
      tgs.forEach((t,idx)=>{t.g.setAttribute('display','none');cvItems[idx].g.setAttribute('display','none')});
      clearBlk();stuckT=0;dlShown=false;
    }
    paintSw();hideAlert();ui();
  }
  function tryRun(reset=false){
    clearObstacleB();
    if(!spawnAll()){showAlert('Нужен путь минимум из четырёх клеток без развилки на старте. Лучше всего замкнуть его в кольцо.');return}
    if(!reset)initialSwitches=swList.map(ce=>ce.st);
    simT=0;logs.length=0;cLog.textContent='';stuckT=0;dlShown=false;autoClockB=0;autoApproachB.clear();autoB.reset();
    resetClock();
    if(reset)transport.park();else transport.resume();
    RL.resetCameraBoxes(cvItems);cvItems.forEach(cv=>{cv.anchor=null;cv.warn=null;});
    rebuildRows();
    setMode('run');
    log(reset?'Движение сброшено. Схема пути сохранена':'Диспетчерская запущена. Составы по '+initLen+' ваг.');
    draw();
  }
  const transport=RL.transportControls('builder-transport',liveBuild,log,()=>{
    escapeCancel();recovery.cancel();transport.park();
    trains.forEach(t=>{t.v=t.vSm=0;t.wait=false;t._collisionStopped=false;});
    log('Все составы остановлены');
    ui();draw();
  },()=>{
    if(mode!=='run')return;
    swList.forEach((ce,idx)=>{ce.st=initialSwitches[idx];swSt[ce.k]=ce.st});
    paintSw();
    tryRun(true);
  });
  function setTool(t){
    tool=t;
    for(const kind of ['draw','double','erase']){
      const button=el$('c-'+kind);
      button.classList.toggle('pri',t===kind);button.setAttribute('aria-pressed',String(t===kind));
    }
  }

  /* ---- pointer drawing ---- */
  let activePointer=null,strokeTool='draw',strokeButton=0,strokeMoved=false,startSwitch=null,strokeFrom=null,invalidTimer;
  function cellAt(ev){
    const matrix=svg.getScreenCTM();if(!matrix)return null;
    const p=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(matrix.inverse());
    if(hex){const cell=hexGrid.cellAt(p.x,p.y,ROWS,COLS);return cell&&inside(cell.r,cell.c)?cell:null}
    const c=Math.floor(p.x/CS),r=Math.floor(p.y/CS);
    if(c<0||r<0||c>=COLS||r>=ROWS)return null;
    return{r,c};
  }
  function showHover(p){
    if(!p||mode!=='build'){hov.setAttribute('visibility','hidden');return}
    const [x,y]=center(p.r,p.c);
    const points=hex?hexGrid.polygon(x,y):[[x-25,y-25],[x+25,y-25],[x+25,y+25],[x-25,y+25]].map(p=>p.join(' ')).join(' ');
    hov.setAttribute('points',points);hov.setAttribute('visibility','visible');
  }
  let pendingEdit=0;
  function flushEdit(){
    if(!pendingEdit)return;
    cancelAnimationFrame(pendingEdit);pendingEdit=0;
    rebuild();ui();
  }
  function refreshEdit(){
    if(activeExample!==null||el$('c-example-name').textContent!=='Своя схема')markCustom();
    hideAlert();
    if(!pendingEdit)pendingEdit=requestAnimationFrame(flushEdit);
  }
  function canExtend(from,to){
    const dir=exampleDir([from.r,from.c],[to.r,to.c]);
    const open=[...dirs()].filter(d=>has(from.r,from.c,d));
    return !open.length||open.some(d=>hexGrid.canTurn(d,dir));
  }
  function canAddEdge(a,b){
    return !hex||track.has(edgeId(a.r,a.c,b.r,b.c))||canExtend(a,b)&&canExtend(b,a);
  }
  function drawDouble(a,b){
    const built=setEdge(a.r,a.c,b.r,b.c,1);
    const id=edgeId(a.r,a.c,b.r,b.c);
    if(doubleEdges.has(id))return built;
    doubleEdges.add(id);
    return true;
  }
  function rejectTurn(a,b){
    invalidTurn.setAttribute('d',`M${center(a.r,a.c).join(' ')}L${center(b.r,b.c).join(' ')}`);
    invalidTurn.setAttribute('visibility','visible');
    clearTimeout(invalidTimer);
    invalidTimer=setTimeout(()=>invalidTurn.setAttribute('visibility','hidden'),700);
  }
  function walkTo(p){
    if(!lastC){lastC=p;if(strokeTool==='erase'){eraseCell(p.r,p.c);refreshEdit();}return;}
    let ch=false,blockedTurn=false,guard=0;
    while((lastC.r!==p.r||lastC.c!==p.c)&&guard++<ROWS+COLS){
      const distance=({r,c})=>{
        const dr=p.r-r,dc=p.c-c;
        return hex?Math.max(Math.abs(dr),Math.abs(dc),Math.abs(dr+dc)):Math.abs(dr)+Math.abs(dc);
      };
      const next=[...dirs()].map(d=>({r:lastC.r+DY[d],c:lastC.c+DX[d]}))
        .filter(({r,c})=>inside(r,c)).sort((a,b)=>distance(a)-distance(b))[0];
      if(strokeTool==='erase')ch=eraseCell(next.r,next.c)||ch;
      else{
        const from=strokeFrom&&exampleDir([lastC.r,lastC.c],[strokeFrom.r,strokeFrom.c]);
        const to=exampleDir([lastC.r,lastC.c],[next.r,next.c]);
        if(hex&&((strokeFrom&&!hexGrid.canTurn(from,to))||!canAddEdge(lastC,next))){rejectTurn(lastC,next);blockedTurn=true;break}
        const changed=strokeTool==='double'?drawDouble(lastC,next):setEdge(lastC.r,lastC.c,next.r,next.c,1);
        invalidTurn.setAttribute('visibility','hidden');
        ch=changed||ch;
        strokeFrom=lastC;
      }
      lastC=next;strokeMoved=true;
    }
    if(ch)refreshEdit();
    if(blockedTurn)showAlert('На гексах проложите обход. За один поворот можно изменить направление только на 60°.');
  }
  svg.addEventListener('contextmenu',ev=>{if(mode==='build')ev.preventDefault()});
  svg.addEventListener('pointerdown',ev=>{
    if(mode!=='build'||drawing||![0,2].includes(ev.button))return;
    const p=cellAt(ev);if(!p)return;
    strokeTool=ev.button===2?'erase':tool;
    strokeFrom=null;invalidTurn.setAttribute('visibility','hidden');
    strokeButton=ev.button===2?2:1;activePointer=ev.pointerId;strokeMoved=false;
    startSwitch=strokeTool==='draw'&&ev.target.closest?.('.swm')?cells[p.r*COLS+p.c]:null;
    drawing=true;lastC=p;
    try{svg.setPointerCapture(ev.pointerId)}catch(e){}
    ev.preventDefault();
    if(strokeTool==='erase'&&eraseCell(p.r,p.c))refreshEdit();
  });
  svg.addEventListener('pointermove',ev=>{
    const p=cellAt(ev);showHover(p);
    if(!drawing||activePointer!==ev.pointerId)return;
    if(ev.pointerType==='mouse'&&!(ev.buttons&strokeButton)){endDraw();return;}
    if(p)walkTo(p);else{lastC=null;strokeFrom=null;strokeMoved=true;}
  });
  function endDraw(ev){
    if(ev&&ev.pointerId!==activePointer)return;
    flushEdit();
    const ce=startSwitch,click=ev?.type==='pointerup'&&!strokeMoved&&strokeTool==='draw'&&ce;
    const pointer=activePointer;drawing=false;activePointer=null;lastC=null;startSwitch=null;
    if(pointer!==null&&svg.hasPointerCapture(pointer))svg.releasePointerCapture(pointer);
    if(click&&mode==='build')userSw(ce);
  }
  svg.addEventListener('pointerup',endDraw);
  svg.addEventListener('pointercancel',endDraw);
  svg.addEventListener('lostpointercapture',endDraw);
  svg.addEventListener('pointerleave',()=>hov.setAttribute('visibility','hidden'));
  window.addEventListener('blur',()=>{endDraw();hov.setAttribute('visibility','hidden')});
  tabP.addEventListener('click',()=>endDraw());el$('tab-logistics').addEventListener('click',()=>endDraw());

  /* ---- controls ---- */
  el$('c-grid').addEventListener('change',event=>{
    if(mode!=='build')return;
    endDraw();
    const label=el$('c-example-name');
    layouts.set(hex,{track,doubleEdges,swSt,activeExample,label:label.textContent});
    sections.clear();
    hex=event.target.value==='hex';
    COLS=hex?33:16;ROWS=hex?15:9;
    exampleBag=[];lastExample=-1;
    DX=hex?hexGrid.dx:[0,1,0,-1];DY=hex?hexGrid.dy:[-1,0,1,0];
    svg.dataset.grid=hex?'hex':'square';
    const saved=layouts.get(hex);
    if(saved)({track,doubleEdges,swSt,activeExample,label:label.textContent}=saved);
    else{track=new Set();doubleEdges=new Set();swSt={};loadSample()}
    hov.setAttribute('visibility','hidden');
    drawGrid();rebuild();hideAlert();ui();
  });
  el$('c-draw').addEventListener('click',()=>setTool('draw'));
  el$('c-double').addEventListener('click',()=>setTool('double'));
  el$('c-erase').addEventListener('click',()=>setTool('erase'));
  el$('c-sample').addEventListener('click',()=>{if(mode!=='build')return;endDraw();loadSample();rebuild();hideAlert();ui()});
  el$('c-clear').addEventListener('click',()=>{if(mode!=='build')return;endDraw();clearAll();markCustom();rebuild();hideAlert();ui()});
  cModeBtn.addEventListener('click',()=>{if(mode==='build'){endDraw();tryRun()}else setMode('build')});
  initLenEl.addEventListener('input',()=>{initLen=+initLenEl.value;el$('c-init-lenv').textContent=initLen+' ваг.'});
  const cCvBtn=el$('c-cv-btn');
  cCvBtn.addEventListener('click',()=>{
    cvOn=!cvOn;
    if(cvOn){RL.resetCameraBoxes(cvItems);cvItems.forEach(cv=>{cv.anchor=null;cv.warn=null;});gCv.removeAttribute('hidden');draw()}
    else gCv.setAttribute('hidden','true');
    cCvBtn.classList.toggle('active-cv',cvOn);cCvBtn.setAttribute('aria-pressed',String(cvOn));cCvBtn.textContent=cvOn?'Камера ИИ: вкл':'Камера ИИ: выкл';
    log(cvOn?'Камера ИИ (CV) включена':'Камера ИИ (CV) выключена');
  });
  /* ---- loop (skips when hidden) ---- */
  function resetClock(){wasm.reset_clock(1)}
  function frame(ts){
    const enabled=mode==='run';
    return RL.standFrame(1,ts,enabled,enabled&&!transport.paused,update,draw,ui);
  }

  drawGrid();loadSample();rebuild();setTool('draw');setMode('build');cCvBtn.click();
  RL.frameLoop(simB,frame,resetClock);
})();


;

(function(){
 // Begin with the simulated machine-vision overlay enabled.
 document.getElementById('cv-btn').click();
 // Remove dynamically generated native SVG tooltips, but keep their controls accessible.
 const strip=()=>document.querySelectorAll('.stage svg title').forEach(t=>t.remove()); strip();
 const observer=new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes){if(n.nodeType!==1)continue;if(n.localName==='title')n.remove();else n.querySelectorAll('title').forEach(t=>t.remove());}});observer.observe(document.getElementById('cstage'),{childList:true,subtree:true});
})();

;
(function installScenarios(){
  'use strict';
  const scenarios = {
    plain: {name: 'Равнина', bridges: 0, expressAt: 2, doubleAt: 4},
    river: {name: 'Излучина', bridges: 5, expressAt: 1, doubleAt: 3},
    delta: {name: 'Развилка рек', bridges: 8, expressAt: 0, doubleAt: 2},
    hex: {name: 'Гексагональный регион', bridges: 6, expressAt: 0, doubleAt: 1},
    legacy: {name: 'Классический регион', bridges: 5, expressAt: 0, doubleAt: 0}
  };

  function water(seed, scenario, random) {
    if (scenario === 'plain') return [];
    const angle = [0, Math.PI / 4, Math.PI / 2, -Math.PI / 4][(seed >>> 0) % 4] + (random() - .5) * .24;
    const coast = random() * Math.PI * 2, bend = random() * Math.PI * 2;
    const center = 12 + (random() - .5) * 6;
    const amplitude = 3 + random() * 4, width = .65 + random() * .38;
    const turn = (u, v) => [center + u * Math.cos(angle) - v * Math.sin(angle), 9 + u * Math.sin(angle) + v * Math.cos(angle)];
    const channel = u => amplitude * Math.sin(u / 6.5 + coast) + 1.6 * Math.sin(u / 3.5 + bend);
    const sample = (a, b, fn) => {
      const steps = Math.ceil((b - a) / 2.6);
      return Array.from({length: steps + 1}, (_, i) => fn(a + (b - a) * i / steps));
    };
    const rivers = [{pts: sample(-52, 52, u => turn(u, channel(u))), w: width}];
    if (scenario === 'delta' || (scenario === 'hex' && random() < .22)) {
      const start = -12 + random() * 8, sign = random() < .5 ? -1 : 1;
      const island = random() < .55, length = island ? 15 + random() * 9 : 60;
      const spread = 4 + random() * 4;
      const branch = sample(0, length, distance => {
        const offset = island
          ? spread * Math.sin(Math.PI * distance / length)
          : spread * (1 - Math.exp(-distance / 7)) + distance * .34;
        const u = start + distance;
        return turn(u, channel(u) + sign * offset);
      });
      rivers.push({pts: branch, w: width * .67});
    }
    return rivers;
  }

  function industry(seed, legacy) {
    if (legacy) return {mine:['factory'], factory:['port'], forest:['mill'], mill:['town'], farm:['food'], food:['market']};
    return {
      mine: seed % 7 === 0 ? ['factory','port'] : ['factory'],
      factory: seed % 3 === 0 ? ['port','town'] : ['port'],
      forest: seed % 5 === 0 ? ['mill','port'] : ['mill'], mill:['town','port'],
      farm:['food'], food: seed % 2 === 0 ? ['market','port'] : ['market']
    };
  }

  window.LGScenarios = {install:installScenarios,scenarios, water, industry};
})();

;
/* Детерминированная карта: геометрия воды общая для рендера, мостов и зданий. */
(function installWorld(){'use strict';
const MAX=4,S=40, bounds=l=>l>=4?{x0:-14,y0:-9,x1:41,y1:27}:({x0:3-4*l,y0:2-Math.floor(8*l/3),x1:23+4*l,y1:16+Math.ceil(8*l/3)});
function rng(seed){
 let a=seed>>>0;
 const random=()=>{a=(a+0x6D2B79F5)>>>0;let t=Math.imul(a^(a>>>15),1|a);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296};
 random.state=()=>a;
 random.restore=value=>{a=value>>>0;};
 return random;
}
function segmentDistance(x,y,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy)}
const {shape,wasm}=LV;
const lineDistance=(x,y,p)=>wasm.distance(x,y,shape(p),p.length,false);
const polygonDistance=(x,y,p)=>wasm.distance(x,y,shape(p),p.length,true);
function polygonGap(a,b){
 const slot=shape(a);
 return wasm.polygon_gap(slot,a.length,shape(b,slot),b.length);
}
function riverXAt(pts,y){for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];if(y>=a[1]&&y<=b[1])return a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1])}return pts[pts.length-1][0]}
const BIOMES=[{id:'forest',name:'Лесной край',width:.88,lake:true},{id:'river',name:'Речная долина',width:1.28,lake:true},{id:'industrial',name:'Каменистая равнина',width:.94,lake:false}];
function create(seed,scenario='legacy',prepared=null){
 const random=rng(seed), ri=(a,b)=>a+Math.floor(random()*(b-a+1)), whole=bounds(MAX), biome=BIOMES[ri(0,2)], mirror=random()<.5?-1:1;
 // Authored river profiles, with small seeded changes and no drift outside the central corridor.
 const profiles={forest:[[0,0,-1.5,-1.5,1,1,0,0,-2,-2,0],[1,1,0,-2,-2,0,0,2,2,0,0],[-2,-2,0,0,2,1,-1,-1,0,1,1]],river:[[-1,-1,1.5,1.5,-.5,-.5,2,2,0,0,-1],[1,1,-1.5,-1.5,0,2,2,0,-1,-1,0],[0,-2,-2,0,1.5,1.5,0,-2,-2,0,1]],industrial:[[1,1,-1,-1,1,1,-.5,-.5,1.5,1.5,0],[0,0,2,2,0,0,-2,-2,0,0,1],[-1,-1,1,1,0,-1,-1,1,1,0,0]]};
 const riverRandom=rng((seed^0x72ca31)>>>0), drift=(riverRandom()-.5)*.65, profile=Math.floor(riverRandom()*3);
 const main=profiles[biome.id][profile].map((v,i)=>[13+mirror*(v+drift)+(riverRandom()-.5)*.25,-12+i*5]);
 const rivers=prepared?.rivers??(scenario==='legacy'?[{pts:main,w:biome.width}]:LGScenarios.water(seed,scenario,riverRandom)),lakes=prepared?.lakes??[];
 const riverDistance=(x,y)=>{let d=Infinity;for(const r of rivers)d=Math.min(d,lineDistance(x,y,r.pts)-r.w);return d};
 function hash(x,y){let n=Math.imul(x+101,374761393)^Math.imul(y+103,668265263)^seed;n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296}
 const sideX=x=>13+mirror*(x-13);
 if(!prepared&&biome.lake&&scenario!=='plain'){
  const rx=biome.id==='river'?3.15:2.85,ry=biome.id==='river'?2.45:2.15;
  const lakeRandom=rng((seed^0xa51c2e)>>>0), bay=.48+lakeRandom()*.18;
  const shape=(biome.id==='forest'?[[-1,-.1],[-.85,-.65],[-.35,-.94],[.24,-1],[.70,-.76],[1,-.3],[.83,.08],[.98,.46],[.60,.87],[.02,1],[-.45,.85],[-.85,.52]]:[[-1,-.34],[-.82,-.69],[-.46,-.96],[-.06,-1],[.48,-.94],[.90,-.62],[1,-.13],[bay,.09],[.88,.43],[.67,.82],[.25,1],[-.34,.91],[-.77,.66],[-.99,.22]]).map(([u,v])=>[u*(.94+lakeRandom()*.10),v*(.94+lakeRandom()*.10)]);
  const options=[];
  for(let y=12;y<=17;y+=.5)for(let x=-4.5;x<=-1;x+=.4){const cx=sideX(x),cy=y,pts=shape.map(([u,v])=>[cx+mirror*u*rx,cy+v*ry]);if(pts.some((a,i)=>{const b=pts[(i+1)%pts.length];return Array.from({length:25},(_,j)=>j/24).some(t=>riverDistance(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t)<3.0)}))continue;options.push({x:cx,y:cy,pts,score:Math.abs(x+2.8)*1.8+Math.abs(y-14.5)+hash(Math.round(x*10),Math.round(y*10))*.35})}
  if(!options.length){const cx=sideX(-5),cy=19;const pts=shape.map(([u,v])=>[cx+mirror*u*rx,cy+v*ry]);if(pts.every(p=>riverDistance(...p)>=3.4))options.push({x:cx,y:cy,pts,score:100})}
  options.sort((a,b)=>a.score-b.score);if(options.length)lakes.push(options[0]);
 }
 const distance=(x,y)=>lakes.length?Math.min(riverDistance(x,y),polygonDistance(x,y,lakes[0].pts)):riverDistance(x,y);
 const water=(x,y)=>distance(x,y)<=0;
 // A polygon is dry only if its full boundary AND interior avoid every water body.
 function dryParcel(pts,margin){
  const i=shape(pts);
  for(const r of rivers)if(!wasm.dry(i,pts.length,shape(r.pts,i),r.pts.length,r.w+margin))return false;
  return lakes.every(l=>polygonGap(pts,l.pts)>=margin);
 }
 // Test the entire visible site, not merely its grid anchor.
 const landCache=prepared?.land??new Map();
 const landSite=(x,y)=>{const k=x+","+y;if(landCache.has(k))return landCache.get(k);const ok=dryParcel([[x-.9,y-1.8],[x+.9,y-1.8],[x+.9,y+.6],[x-.9,y+.6]],.18);landCache.set(k,ok);return ok};
 const coastal=(x,y)=>{const d=distance(x,y);return d<2.8&&d>.15};
 const zones=prepared?.zones??[],transitions=prepared?.transitions??[],scenery=prepared?.scenery??[];
 function zoneAt(x,y){return zones.find(z=>Math.abs(x-z.x)<=z.rx*1.1&&Math.abs(y-z.y)<=z.ry*1.1&&polygonDistance(x,y,z.pts)<=0)||null}
 if(!prepared){
 // Stable composition of named natural areas. Coordinates are full-world coordinates.
 // Three functional biomes coexist. Core parcels reserve usable land for the
 // first raw-material sites; the dominant profile only changes outer scenery.
 const core=[['rock',7,6,3.2,2.8],['grove',7,12.1,3.25,2.55],['meadow',19.8,11.6,3.1,3.0],['meadow',20.1,5,2.6,2.15]];
 const production=[['rock',-4,3,4.2,3.1],['grove',-6,9,4.1,3.1],['meadow',-6,23,4.5,3.1],['rock',29,3,4.2,3.0],['grove',29,10,4.4,3.5],['meadow',29,21,4.7,3.5],['rock',5,22,4.2,3.1],['grove',22,22,3.8,3.2],['meadow',4,-4,4.2,2.8],['rock',22,-4,4.0,2.8],['grove',-9,-4,3.3,2.6],['meadow',34,-3,4.0,2.7]];
 const dominant=biome.id==='forest'?'grove':biome.id==='industrial'?'rock':'meadow';
 const outskirts=[[dominant,-9,17,3.0,3.4],[dominant,35,14,3.6,4.2],[dominant,35,24,3.1,2.4],[dominant,10,26,2.7,1.8]];
 for(const [id,[kind,ax,ay,rx,ry]] of [...core,...production,...outskirts].entries()){
  const angle=(hash(id+121,42)-.5)*(id<4?.55:1.4), co=Math.cos(angle),si=Math.sin(angle),phase=hash(id+88,15)*Math.PI*2;
  const jitter=id<4?.65:2.5,offsetX=(hash(id+91,3)-.5)*jitter,offsetY=(hash(id+91,4)-.5)*jitter;
  const ratioX=.91+hash(id+51,6)*.18,ratioY=.91+hash(id+51,7)*.18;
  let best=null;
  for(const scale of [1,.86,.72,.58]){
   for(const dx of [0,-1,1,-2,2])for(const dy of [0,-1,1,-2,2]){
    const x=sideX(ax)+dx+offsetX,y=ay+dy+offsetY,rx0=rx*scale*ratioX,ry0=ry*scale*ratioY;
    const pts=Array.from({length:24},(_,i)=>{const a=i*Math.PI/12,k=.94+.12*Math.cos(3*a+phase)+.065*Math.sin(5*a-phase);const u=Math.cos(a)*rx0*k,v=Math.sin(a)*ry0*k;return [x+u*co-v*si,y+u*si+v*co]});
    const RX=Math.max(...pts.map(p=>Math.abs(p[0]-x))),RY=Math.max(...pts.map(p=>Math.abs(p[1]-y)));
    if(x-RX<whole.x0+.1||x+RX>whole.x1-.1||y-RY<whole.y0+.1||y+RY>whole.y1-.1)continue;
    if(distance(x,y)<.6||!dryParcel(pts,.45))continue;
    if(zones.some(z=>Math.abs(z.x-x)<z.rx+RX+.65&&Math.abs(z.y-y)<z.ry+RY+.65&&polygonGap(pts,z.pts)<.55))continue;
    const score=(1-scale)*10+Math.hypot(dx,dy)+hash(id+77,dx*11+dy)*.08;
    if(!best||score<best.score)best={kind,x,y,rx:RX,ry:RY,id,pts,score};
   }
   if(best)break;
  }
  if(best)zones.push(best);
 }
 // Ecotones: low-density transitional landscape, not new resource biomes.
 // Create a seeded mosaic of small elongated parcels in the gaps between the core zones.
 // Keep this random stream separate so the industrial placement and original zones stay stable.
 const tr=rng((seed^0x6c139bf5)>>>0), start=bounds(0);
 const coreZones=zones.slice();
 const candidates=[];
 for(const [area,stepX,stepY,small] of [[start,1.75,1.75,true],[whole,3.2,2.9,false]])for(let y=area.y0+1.1;y<area.y1-.8;y+=stepY)for(let x=area.x0+1.1;x<area.x1-.8;x+=stepX){
  const X=x+(tr()-.5)*(small?.45:1.0),Y=y+(tr()-.5)*(small?.45:.9);
  if(distance(X,Y)<(small?1.0:1.35))continue;
  const near=coreZones.map(z=>({z,d:polygonDistance(X,Y,z.pts)})).sort((a,b)=>a.d-b.d);
  if(!near.length||near[0].d<(small?.75:.85))continue;
  const kind=near[0].z.kind, second=near[1]?.z.kind, mix=near[1]&&near[1].d-near[0].d<2.3;
  const style=kind==='rock'?(mix&&second==='grove'?'scrub':'heath'):kind==='grove'?'scrub':'grass';
  // Orient the transitional strip along the nearest natural boundary, not arbitrarily.
  const z=near[0].z;let bestEdge=null;for(let i=0;i<z.pts.length;i++){const a=z.pts[i],b=z.pts[(i+1)%z.pts.length],d=segmentDistance(X,Y,a,b);if(!bestEdge||d<bestEdge.d)bestEdge={d,angle:Math.atan2(b[1]-a[1],b[0]-a[0])};}
  const nearScore=2.5-Math.abs(near[0].d-2.1)*.72;
  candidates.push({x:X,y:Y,style,rank:nearScore+(mix?.45:0)+tr()*.8,angle:bestEdge.angle+(tr()-.5)*.65,phase:tr()*Math.PI*2,rx:small?1.15+tr()*.65:1.75+tr()*.9,ry:small?.65+tr()*.40:.80+tr()*.6,small});
 }
 // Prefer the largest unfilled gaps, independently of map expansion.
 candidates.sort((a,b)=>Number(b.small)-Number(a.small)||b.rank-a.rank);
 for(const c of candidates){
  if(transitions.length>=58)break;
  if(c.small&&transitions.filter(z=>z.x>start.x0&&z.x<start.x1&&z.y>start.y0&&z.y<start.y1).length>=9)continue;
  if(transitions.some(z=>Math.hypot(c.x-z.x,c.y-z.y)<(c.small?1.75:2.4)))continue;
  let best=null;
  for(const scale of [1,.8,.62]){
   const {x,y,angle,phase}=c,co=Math.cos(angle),si=Math.sin(angle);
   const pts=Array.from({length:16},(_,i)=>{const a=i*Math.PI/8,k=.95+.10*Math.cos(3*a+phase)+.04*Math.sin(5*a-phase),u=Math.cos(a)*c.rx*scale*k,v=Math.sin(a)*c.ry*scale*k;return [x+u*co-v*si,y+u*si+v*co]});
   const rx=Math.max(...pts.map(p=>Math.abs(p[0]-x))),ry=Math.max(...pts.map(p=>Math.abs(p[1]-y)));
   if(x-rx<whole.x0+.15||x+rx>whole.x1-.15||y-ry<whole.y0+.15||y+ry>whole.y1-.15)continue;
   if(distance(x,y)<.6||!dryParcel(pts,.48))continue;
   if([...coreZones,...transitions].some(z=>Math.abs(z.x-x)<z.rx+rx+.55&&Math.abs(z.y-y)<z.ry+ry+.55&&polygonGap(z.pts,pts)<.55))continue;
   best={kind:'transition',style:c.style,x,y,rx,ry,pts,id:100+transitions.length,angle};break;
  }
  if(best)transitions.push(best);
 }
 // Transitional parcels are decorative only: zoneAt and resourceZone still read core zones.
 // Groups have their own deterministic layout and spacing. Objects never float outside their parcel.
 let groupId=0;const bins=new Map(),cellSize=1.5;
 const binKey=(x,y)=>Math.floor(x/cellSize)+','+Math.floor(y/cellSize);
 function nearObjects(o){const result=[],ix=Math.floor(o.x/cellSize),iy=Math.floor(o.y/cellSize);for(let y=iy-1;y<=iy+1;y++)for(let x=ix-1;x<=ix+1;x++)result.push(...(bins.get(x+','+y)||[]));return result}
 function register(o){const k=binKey(o.x,o.y);if(!bins.has(k))bins.set(k,[]);bins.get(k).push(o)}
 const radius={pine:.40,broad:.34,rock:.48,bush:.36,flower:.23,reed:.24,wave:.28,grass:.24,heath:.30};
 function addGroup(items,minCount,zone=null,transition=null){
  const accepted=[];
  for(const o of items){const r=radius[o.kind];const parcel=zone||transition;if(parcel&&polygonDistance(o.x,o.y,parcel.pts)>-r-.08)continue;
   const d=distance(o.x,o.y);if(o.kind==='wave'?d> -r-.12:d<r+.17)continue;
   if([...nearObjects(o),...accepted].some(v=>Math.hypot(v.x-o.x,v.y-o.y)<v.radius+r+.10))continue;
   accepted.push({...o,radius:r,zone:zone?.id??null,transition:transition?.id??null,group:groupId});
  }
  // Reject isolated symbols during generation only. Never do this after construction.
  const connected=accepted.filter(o=>accepted.some(v=>v!==o&&Math.hypot(v.x-o.x,v.y-o.y)<(['pine','broad','rock'].includes(o.kind)?2.1:1.45)));
  if(connected.length>=minCount){const objects=connected.map((o,i)=>({...o,id:scenery.length+i}));scenery.push(...objects);objects.forEach(register);groupId++}
 }
 for(const z of zones){
  if(z.kind==='grove'||z.kind==='rock'){
   // Seeded best-candidate scattering: no lattice rows, with a local clearing and
   // naturally spaced clusters. The footprint is checked before acceptance.
   const items=[], rand=rng((seed^Math.imul(z.id+1,0x45d9f3b))>>>0), grove=z.kind==='grove';
   const area=Math.abs(z.pts.reduce((sum,p,i)=>{const q=z.pts[(i+1)%z.pts.length];return sum+p[0]*q[1]-p[1]*q[0]},0))/2;
   const target=Math.max(3,Math.round(area*(grove?1.42:1.02)));
   const cx=z.x+(rand()-.5)*z.rx*.5,cy=z.y+(rand()-.5)*z.ry*.5;
   for(let n=0;n<target;n++){
    let best=null;
    for(let attempt=0;attempt<45;attempt++){
     const x=z.x+(rand()*2-1)*z.rx,y=z.y+(rand()*2-1)*z.ry,r=rand(),kind=grove?(r<.67?'pine':'broad'):'rock',size=radius[kind];
     if(polygonDistance(x,y,z.pts)>-size-.10||distance(x,y)<size+.20)continue;
     if(grove&&z.rx>2.8&&Math.hypot((x-cx)/1.10,(y-cy)/.8)<1)continue;
     let nearest=2.4;for(const v of items)nearest=Math.min(nearest,Math.hypot(v.x-x,v.y-y)-size-radius[v.kind]);
     if(nearest<.13)continue;
     const depth=-polygonDistance(x,y,z.pts), interior=Math.min(1,Math.max(0,(depth-.5)/1.7));
     const ideal=grove?.25+.18*(1-interior):.31+.17*(1-interior), score=(items.length?1-Math.abs(nearest-ideal)*.88:1)+rand()*.42+interior*.17;if(!best||score>best.score)best={x,y,kind,r,score};
    }
    if(!best)break;items.push(best);
   }
   addGroup(items,z.kind==='grove'?3:3,z);
  }else{
   // Meadow flowers in small, legible clusters, with broad open grass between them.
   for(const [i,dx,dy] of [[0,-.40,-.25],[1,.37,.28],[2,.38,-.35]]){
    const x=z.x+(dx+(hash(z.id+101,i)-.5)*.26)*z.rx,y=z.y+(dy+(hash(z.id+102,i)-.5)*.20)*z.ry,kind='flower';
    addGroup([[0,0],[-.61,.36],[.66,.24],[.15,-.67]].map(([u,v],j)=>({x:x+u,y:y+v,kind,r:hash(z.id+i,j)})),3,z);
    const gx=z.x-dx*z.rx*.8,gy=z.y+dy*z.ry*.65;
    addGroup([[-.66,0],[0,.18],[.65,-.10]].map(([u,v],j)=>({x:gx+u,y:gy+v,kind:'grass',r:hash(z.id+177+i,j)})),2,z);
    if(z.rx>2.6){const hx=z.x+dx*z.rx*.25,hy=z.y-dy*z.ry*1.25;addGroup([[-.60,-.13],[0,.22],[.61,-.15]].map(([u,v],j)=>({x:hx+u,y:hy+v,kind:'grass',r:hash(z.id+277+i,j)})),2,z);}
   }
  }
 }
 // River reeds follow a short, continuous bank segment; waves are arranged in pairs/triples.
 if(scenario==='legacy')for(let y=whole.y0+3;y<whole.y1-2;y+=5){
  const side=hash(y,19)<.5?-1:1;
  {
   const items=[];for(let i=-1;i<=1;i++){const Y=y+i*.64;let X=riverXAt(main,Y)+side*(biome.width+.55);for(let j=0;j<10&&riverDistance(X,Y)<.51;j++)X+=side*.1;items.push({x:X,y:Y,kind:'reed',r:hash(y,i)})}addGroup(items,3);
  }
  if(biome.id==='river'||y%2===0)addGroup([-1,0,1].map(i=>({x:riverXAt(main,y+i*.72),y:y+i*.72,kind:'wave',r:hash(y,i+4)})),2);
 }
 if(scenario!=='legacy')for(const [index,river] of rivers.entries()){
  for(let i=2;i<river.pts.length-1;i+=2){
   const a=river.pts[i],b=river.pts[i+1],dx=b[0]-a[0],dy=b[1]-a[1];
   const length=Math.hypot(dx,dy),side=hash(i,index)<.5?-1:1;
   for(const kind of ['reed','wave']){
    const offset=kind==='reed'?side*(river.w+.5):0;
    addGroup([.15,.45,.75].map(t=>({x:a[0]+dx*t-dy/length*offset,y:a[1]+dy*t+dx/length*offset,kind,r:hash(i,t*100)})),2);
   }
  }
 }
 for(const l of lakes){for(const dy of [-.72,.63])addGroup([-1,0,1].map(i=>({x:l.x+i*.74+(dy<0?-.35:.35),y:l.y+dy,kind:'wave',r:.5})),2);}
 // Small connected groups along the margins: no random single sprites in open land.
 for(const z of transitions){
  const rand=rng((seed^Math.imul(z.id+31,0x45d9f3b))>>>0),items=[];
  const types=z.style==='scrub'?['bush','broad','grass']:z.style==='heath'?['heath','rock','grass']:['grass','flower','grass'];
  for(let attempt=0;attempt<90&&items.length<5;attempt++){
   const x=z.x+(rand()*2-1)*z.rx,y=z.y+(rand()*2-1)*z.ry,kind=types[Math.floor(rand()*types.length)],r=radius[kind];
   if(polygonDistance(x,y,z.pts)>-r-.10||distance(x,y)<r+.19)continue;
   if(items.some(v=>Math.hypot(v.x-x,v.y-y)<radius[v.kind]+r+.11))continue;
   if(items.length&&!items.some(v=>Math.hypot(v.x-x,v.y-y)<1.15))continue;
   items.push({x,y,kind,r:rand()});
  }
  addGroup(items,2,null,z);
 }
 // Edge vegetation extends the character of the core parcel into its immediate surroundings.
 for(const z of coreZones){
  const rand=rng((seed^Math.imul(z.id+211,0x6c139bf5))>>>0),offset=Math.floor(rand()*8);
  for(let j=0;j<3;j++){
   const i=(offset+j*8)%z.pts.length,a=z.pts[i],b=z.pts[(i+1)%z.pts.length];
   const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],dx=mid[0]-z.x,dy=mid[1]-z.y,len=Math.hypot(dx,dy),nx=dx/len,ny=dy/len;
   const items=[];
   for(const k of [-1,0,1]){const x=mid[0]+nx*.62-ny*k*.69,y=mid[1]+ny*.62+nx*k*.69;
    const kind=z.kind==='grove'?(k===0?'bush':'grass'):z.kind==='rock'?(k===0?'heath':'grass'):k===0?'flower':'grass',r=radius[kind];
    if(x-r<whole.x0||x+r>whole.x1||y-r<whole.y0||y+r>whole.y1)continue;
    if(polygonDistance(x,y,z.pts)>.95||[...coreZones,...transitions].some(q=>polygonDistance(x,y,q.pts)<r+.10))continue;
    items.push({x,y,kind,r:rand(),fringe:z.id});
   }
   addGroup(items,2);
  }
 }
 }
 // Continuous terrain tint: one world-space field, independent of viewport or construction.
 // A piecewise-linear contour mesh keeps the result vector, cheap to redraw and export.
 let terrainCache=prepared?.contours??null;
 function terrainContours(){return terrainCache??=LV.contours(seed,zones)}
 const resourceKind={mine:'rock',forest:'grove',farm:'meadow'};
 const zoneNames={rock:'Каменистая равнина',grove:'Лесной край',meadow:'Речная долина'};
 // Anchor and body centre must both belong to the same resource parcel.
 // A building may clear the parcel margin, but never jump to an unrelated biome.
 function resourceZone(type,x,y){const kind=resourceKind[type];if(!kind)return null;return zones.find(z=>z.kind===kind&&Math.abs(x-z.x)<=z.rx&&Math.abs(y-z.y)<=z.ry&&polygonDistance(x,y,z.pts)<=-.12&&polygonDistance(x,y-.75,z.pts)<=-.35)||null}
 function siteAllowed(type,x,y){return landSite(x,y)&&(!resourceKind[type]||!!resourceZone(type,x,y))&&(type!=='port'||scenario==='plain'||coastal(x,y))}
 function siteBiome(type,x,y){const z=resourceZone(type,x,y)||zoneAt(x,y-.75);return type==='port'&&scenario!=='plain'?'Берег водоёма':z?zoneNames[z.kind]:'Открытая площадка'}
 return {landCache,resourceKind,resourceZone,siteAllowed,siteBiome,zoneNames,seed,biome,mirror,random,rivers,lakes,water,distance,landSite,coastal,hash,riverDistance,zones,transitions,zoneAt,scenery,sideX,terrainContours};
}
window.LGWorld={install:installWorld,MAX,S,bounds,create,lineDistance,polygonDistance,polygonGap};})();

;
/* Единая геометрия для отрисовки рельсов и движения поездов. */
(function(){'use strict';const S=40,R=14, key=(x,y)=>`${x},${y}`,pos=k=>k.split(',').map(Number),px=k=>pos(k).map(n=>n*S), edge=(a,b)=>[a,b].sort().join('|');
const f=p=>p.map(n=>+n.toFixed(3)).join(' '), towards=(a,b,r=R)=>{const d=Math.hypot(b[0]-a[0],b[1]-a[1]);return [a[0]+(b[0]-a[0])*r/d,a[1]+(b[1]-a[1])*r/d]};
function graph(edges){const g=new Map;for(const e of edges){const [a,b]=e.split('|');if(!g.has(a))g.set(a,[]);if(!g.has(b))g.set(b,[]);g.get(a).push(b);g.get(b).push(a)}return g}
function corner(a,b,c){return [towards(b,a),b,towards(b,c)]}
function track(edges,stations,point=px,canTurn=null,g=graph(edges)){const parts=[];for(const e of edges){const [a,b]=e.split('|'),A=point(a),B=point(b),u=g.get(a).length>1?towards(A,B):A,v=g.get(b).length>1?towards(B,A):B;parts.push(`M${f(u)}L${f(v)}`)}for(const [k,ns] of g){if(ns.length<2)continue;const B=point(k);for(let i=0;i<ns.length;i++){const A=point(ns[i]);if(stations.has(k))parts.push(`M${f(towards(B,A))}L${f(B)}`);for(let j=i+1;j<ns.length;j++){if(canTurn&&!canTurn(ns[i],k,ns[j]))continue;const [u,v,w]=corner(A,B,point(ns[j]));parts.push(`M${f(u)}Q${f(v)} ${f(w)}`)}}}return parts.join(' ')}
// Overlay follows the FULL network, not the topology of the selected edges.
// Join consecutive pieces to avoid restarting the dash pattern at every cell.
// The dashed line must remain continuous through turns. Retain the pieces
// owned by each node and edge, then rejoin their endpoints without resampling
// the whole network as the pointer moves.
function ink(point=px,canTurn=null){
 const links=new Map(),owners=new Map(),ends=new Map();
 let initialized=false;
 const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
 function remove(owner){
  const paths=owners.get(owner);
  if(!paths)return;
  for(const p of paths)for(const k of [p.a,p.b]){
   const list=ends.get(k);
   list.delete(p);
   if(!list.size)ends.delete(k);
  }
  owners.delete(owner);
 }
 function add(owner,a,b,control){
  const p={a:f(a),b:f(b),cmd:control?'Q'+f(control)+' ':'L',used:false};
  if(!owners.has(owner))owners.set(owner,[]);
  owners.get(owner).push(p);
  for(const k of [p.a,p.b]){
   if(!ends.has(k))ends.set(k,new Set());
   ends.get(k).add(p);
  }
 }
 function update(edges,selected,stations,changes){
  const nodes=new Set(),sections=new Set();
  for(const e of initialized?changes:edges){
   const [a,b]=e.split('|');
   if(!links.has(a))links.set(a,new Set());
   if(!links.has(b))links.set(b,new Set());
   if(edges.has(e)){
    links.get(a).add(b);links.get(b).add(a);
   }else{
    links.get(a).delete(b);links.get(b).delete(a);
   }
   nodes.add(a);nodes.add(b);sections.add(e);
  }
  initialized=true;
  // A degree change can shorten the tracks touching either endpoint.
  for(const k of nodes)for(const n of links.get(k))sections.add(edge(k,n));
  for(const e of sections){
   remove(e);
   if(!selected.has(e)||!edges.has(e))continue;
   const [a,b]=e.split('|'),A=point(a),B=point(b);
   add(e,links.get(a).size>1?towards(A,B):A,links.get(b).size>1?towards(B,A):B);
  }
  for(const k of nodes){
   remove(k);
   const adjacent=links.get(k);
   if(adjacent.size<2)continue;
   const ns=[...adjacent],v=point(k);
   for(let i=0;i<ns.length;i++){
    const a=ns[i],on=selected.has(edge(k,a));
    if(on&&stations.has(k))add(k,towards(v,point(a)),v);
    for(let j=i+1;j<ns.length;j++){
     const b=ns[j],other=selected.has(edge(k,b));
     if((!on&&!other)||(canTurn&&!canTurn(a,k,b)))continue;
     const [u,,w]=corner(point(a),v,point(b));
     if(on&&other)add(k,u,w,v);
     else if(ns.length===2&&!stations.has(k)){
      const l=mid(u,v),r=mid(v,w),m=mid(l,r);
      if(on)add(k,u,m,l);else add(k,m,w,r);
     }
    }
   }
  }
  return join();
 }
 let epoch=0;
 function join(){
  const out=[];
  epoch++;
  function walk(k,p){
   let d='M'+k;
   while(p&&p.used!==epoch){
    p.used=epoch;
    k=p.a===k?p.b:p.a;
    d+=p.cmd+k;
    const adjacent=ends.get(k);
    if(adjacent.size!==2)break;
    const previous=p;
    for(const next of adjacent)if(next!==previous){p=next;break}
   }
   out.push(d);
  }
  for(const [k,list] of ends)if(list.size!==2)for(const p of list)if(p.used!==epoch)walk(k,p);
  for(const parts of owners.values())for(const p of parts)if(p.used!==epoch)walk(p.a,p);
  return out.join(' ');
 }
 return {update};
}

function overlay(edges,selected,stations=new Set(),point=px,canTurn=null){
  return ink(point,canTurn).update(edges,selected,stations,edges);
}
const {wasm}=LV;
function motion(keys,point=px,parallel=null){
 const links=[];
 for(let i=0;i<keys.length;i++){
  const [x,y]=point(keys[i]);
  if(i+1<keys.length)links.push(edge(keys[i],keys[i+1]));
  wasm.motion_point(x,y,!!parallel?.has(links[i]));
 }
 const id=wasm.motion_new();
 return {id,length:LV.out[0],sampleCount:LV.out[1],links};
}
function edgeAt(m,d){return m.links[wasm.motion_edge(m.id,d)]??null}
function lanePose(m,d){wasm.motion_pose(m.id,d,true);return LV.out.subarray(0,3)}
function junctionClear(k,from,to,other,parallel,point=px){
 if(from===other.from||to===other.to)return false;
 const a=from===other.to&&parallel.has(edge(from,k)),b=to===other.from&&parallel.has(edge(to,k));
 if(a&&b)return true;
 if(!a&&!b)return false;
 const u=motion([from,k,to],point,parallel),v=motion([other.from,k,other.to],point,parallel);
 const clear=wasm.motion_clear(u.id,v.id);
 wasm.motion_free(u.id);wasm.motion_free(v.id);
 return !!clear;
}
window.LGRail={track,overlay,ink,motion,edgeAt,lanePose,junctionClear,graph,key,pos,edge};})();

;
/* Geometry shared by nature rendering and clearance. Units: SVG pixels. */
(function installNature(){'use strict';
const S=40, CELL=40, cache=new WeakMap();
const segDist=(p,a,b)=>{const x=b[0]-a[0],y=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y||1)));return Math.hypot(p[0]-a[0]-t*x,p[1]-a[1]-t*y)};
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
function gap(a,b,c,d){if(cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)return 0;return Math.min(segDist(a,c,d),segDist(b,c,d),segDist(c,a,b),segDist(d,a,b))}
function inside(p,poly){let v=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])v=!v}return v}
function bounds(pts,pad=0){return [Math.min(...pts.map(p=>p[0]))-pad,Math.min(...pts.map(p=>p[1]))-pad,Math.max(...pts.map(p=>p[0]))+pad,Math.max(...pts.map(p=>p[1]))+pad]}
function overlap(a,b){return a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1]}
function quad(a,b,c,n=16){return Array.from({length:n},(_,i)=>{const t=(i+1)/n,u=1-t;return [u*u*a[0]+2*u*t*b[0]+t*t*c[0],u*u*a[1]+2*u*t*b[1]+t*t*c[1]]})}
function circle(x,y,r){return Array.from({length:36},(_,i)=>[x+r*Math.cos(i*Math.PI/18),y+r*Math.sin(i*Math.PI/18)])}
function path(p,closed){return 'M'+p.map(q=>q.map(v=>+v.toFixed(3)).join(' ')).join('L')+(closed?'Z':'')}
function pieces(o){if(cache.has(o))return cache.get(o);const k=.85+.15*o.r, x=o.x*S,y=o.y*S, conv=p=>p.map(([u,v])=>[x+u*k,y+v*k]);const out=[];
 const add=(p,detail=null,stroke=0,closed=true)=>{const pts=conv(p);out.push({pts,closed,stroke,box:bounds(pts,stroke/2),d:path(pts,closed),detail:detail?path(conv(detail),true):'',id:out.length})};
 const line=(p,w)=>add(p,null,w,false);
 switch(o.kind){
 case 'pine':add([[0,-12],[-7,0],[-3,0],[-10,9],[10,9],[3,0],[7,0]],[[0,-12],[-7,0],[0,0],[-10,9],[0,9]]);break;
 case 'broad':add(circle(0,0,8),circle(-.5,-2,4.5));break;
 case 'rock':add([[-10,3],[-4,-8],[6,-6],[11,2],[1,7]],[[-10,3],[-4,-8],[6,-6],[1,-1]]);add([[8,-4],[12,-8],[17,-4],[15,1]],[[8,-4],[12,-8],[13,-3]]);break;
 case 'flower':for(const p of [[-5,0],[0,-4],[5,2]])line([p,[p[0]+.1,p[1]]],2.5);break;
 case 'bush':{const a=[-8,1],b=[0,-4],c=[9,-3],d=[5,7],e=[-2,7];add([a,...quad(a,[-6,-6],b),...quad(b,[4,-8],c),...quad(c,[13,4],d),e,...quad(e,[-10,6],a)]);break}
 case 'grass':for(const [a,b,c] of [[[-5,4],[-5,-1],[-7,-3]],[[0,4],[1,-3],[0,-5]],[[5,4],[5,0],[8,-2]]])line([a,...quad(a,b,c)],1.45);break;
 case 'heath':add([[-9,4],[-4,-3],[2,-4],[6,2],[1,5]]);add([[5,-3],[9,-6],[12,-1],[9,1]]);break;
 case 'reed':for(const [a,b] of [[[-4,6],[-4,-1]],[[0,6],[0,-3]],[[4,6],[4,0]]])line([a,b],1.4);break;
 case 'wave':line([[-8,0],[8,0]],1.2);line([[-2,5],[8,5]],1.2);break;
 }
 cache.set(o,out);return out;
}
// Only M/L/Q are emitted by the rail renderer. Never connect separate subpaths.
function railSegments(d){const tokens=d.match(/[MLQ]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi)||[];const out=[];let p=null,i=0;const pt=()=>[Number(tokens[i++]),Number(tokens[i++])];while(i<tokens.length){const cmd=tokens[i++];if(cmd==='M')p=pt();else if(cmd==='L'){const q=pt();out.push([p,q]);p=q}else if(cmd==='Q'){const b=pt(),q=pt();if(Math.abs(cross(p,b,q))<1e-8&&(b[0]-p[0])*(b[0]-q[0])+(b[1]-p[1])*(b[1]-q[1])<=0){out.push([p,q]);p=q}else{for(const v of quad(p,b,q,24)){out.push([p,v]);p=v}}}else throw Error('Unknown rail command: '+cmd)}return out}
function index(d,wide=''){
 const buckets=new Map();
 for(const [path,dry,wet] of [[d,8.08,11.08],[wide,12.08,14.08]]){
  for(const [a,b] of railSegments(path)){
   const box=[Math.min(a[0],b[0])-wet,Math.min(a[1],b[1])-wet,Math.max(a[0],b[0])+wet,Math.max(a[1],b[1])+wet],item={a,b,box,dry,wet};
   for(let y=Math.floor(box[1]/CELL);y<=Math.floor(box[3]/CELL);y++)for(let x=Math.floor(box[0]/CELL);x<=Math.floor(box[2]/CELL);x++){
    const k=x+','+y;if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(item);
   }
  }
 }
 return buckets;
}
function hits(p,a,b,width){const r=width+p.stroke/2;if(!overlap(p.box,bounds([a,b],width)))return false;if(p.closed&&(inside(a,p.pts)||inside(b,p.pts)))return true;for(let i=1;i<p.pts.length;i++)if(gap(a,b,p.pts[i-1],p.pts[i])<=r)return true;return p.closed&&gap(a,b,p.pts.at(-1),p.pts[0])<=r}
// Bridge shoulders are clipped by the same water mask used for rendering.
// Sample only the small additional 3 px band when ordinary ballast does not intersect.
function bridgeContact(p,e,waterDistance){
 // Signed distance to water cannot change faster than distance travelled.
 // Reject a dry box before sampling its perimeter or the bridge shoulder.
 const [x0,y0,x1,y1]=p.box;
 const d=waterDistance((x0+x1)/(2*S),(y0+y1)/(2*S));
 if(d>.175+Math.hypot(x1-x0,y1-y0)/(2*S))return false;
 const pad=p.stroke/2, left=Math.max(p.box[0],e.box[0]),right=Math.min(p.box[2],e.box[2]),top=Math.max(p.box[1],e.box[1]),bottom=Math.min(p.box[3],e.box[3]);
 const check=q=>{if(segDist(q,e.a,e.b)>e.wet-.04||waterDistance(q[0]/S,q[1]/S)>.175)return false;if(p.closed&&inside(q,p.pts))return true;for(let i=1;i<p.pts.length;i++)if(segDist(q,p.pts[i-1],p.pts[i])<=pad+.035)return true;return p.closed&&segDist(q,p.pts.at(-1),p.pts[0])<=.035};
 // Explicit perimeter samples include thin strokes and tiny fragments.
 for(let i=0;i<p.pts.length-(p.closed?0:1);i++){const a=p.pts[i],b=p.pts[(i+1)%p.pts.length],n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.45));for(let j=0;j<=n;j++){const t=j/n,q=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];if(check(q))return true;}}
 for(let y=top;y<=bottom+.001;y+=.65)for(let x=left;x<=right+.001;x+=.65)if(check([x,y]))return true;return false;
}
function blocked(p,buckets,waterDistance){if(!buckets.size)return false;let seen;
 for(let y=Math.floor(p.box[1]/CELL);y<=Math.floor(p.box[3]/CELL);y++)for(let x=Math.floor(p.box[0]/CELL);x<=Math.floor(p.box[2]/CELL);x++)for(const e of buckets.get(x+','+y)||[]){if(!overlap(p.box,e.box))continue;seen??=new Set();if(seen.has(e))continue;seen.add(e);if(hits(p,e.a,e.b,e.dry))return true;if(hits(p,e.a,e.b,e.wet)&&bridgeContact(p,e,waterDistance))return true}return false}
// Building art is translated by -9px. Separate the yard, access apron, and status strip.
function siteHit(p,s){const X=(s.mapX??s.x)*S,Y=s.y*S,rects=[[-33,-66,33,-13],[-18,-15,18,-2],[-7,-7,7,7],[-27,6,27, s.type==='factory'||s.type==='mill'||s.type==='food'?23:15]];
 for(const [l,t,r,b] of rects){const rect=[X+l,Y+t,X+r,Y+b];if(!overlap(rect,p.box))continue;const a=[rect[0],rect[1]],b0=[rect[2],rect[1]],c=[rect[2],rect[3]],d=[rect[0],rect[3]];if(p.pts.some(v=>v[0]>=rect[0]&&v[0]<=rect[2]&&v[1]>=rect[1]&&v[1]<=rect[3])||[[a,b0],[b0,c],[c,d],[d,a]].some(([u,v])=>hits(p,u,v,0)))return true;
 }return false}

window.LGNature={adopt:(o,p)=>cache.set(o,p),install:installNature,pieces,index,blocked,siteHit,railSegments,hits};})();

;
/* A dedicated WebAssembly instance builds the map while the UI keeps painting.
   Its module is shared, but its memory and the live train state stay isolated. */
(() => {
  'use strict';
  function build({data:{module,seed,scenario}}){
    self.LVCore=new WebAssembly.Instance(module).exports;
    installEngine();
    installScenarios();
    installWorld();
    installNature();
    const w=LGWorld.create(seed,scenario),bounds=LGWorld.bounds(LGWorld.MAX);
    for(let y=bounds.y0+2;y<=bounds.y1-2;y++){
      const offset=scenario==='hex'&&y%2?.5:0;
      for(let x=bounds.x0+2;x<=bounds.x1-2;x++)w.landSite(x+offset,y);
    }
    const {zones,rivers,lakes,transitions,scenery}=w;
    self.postMessage({zones,rivers,lakes,transitions,scenery,land:w.landCache,
      contours:w.terrainContours(),pieces:scenery.map(LGNature.pieces)});
  }
  let source;
  window.LGPrepare=async(seed,scenario)=>{
    let url,worker,timer;
    if(!window.Worker||!window.LVModule)return null;
    try{
      // The offline build cannot fetch scripts from file://. Reuse the same
      // pure module definitions without an external file or an eval call.
      source??=new Blob(["'use strict';const window=self;\n",
        LV.install.toString(),'\n',LGScenarios.install.toString(),'\n',
        LGWorld.install.toString(),'\n',LGNature.install.toString(),'\n',
        'self.onmessage=',build.toString(),';'],{type:'text/javascript'});
      url=URL.createObjectURL(source);
      worker=new Worker(url,{name:'LocoVizor map'});
      const data=await new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(new Error('Map worker timeout')),15000);
        worker.onmessage=e=>resolve(e.data);
        worker.onmessageerror=reject;
        worker.onerror=e=>{e.preventDefault();reject(new Error(e.message||'Map worker unavailable'))};
        worker.postMessage({module:window.LVModule,seed,scenario});
      });
      data.scenery.forEach((o,i)=>LGNature.adopt(o,data.pieces[i]));
      delete data.pieces;
      return data;
    }catch(error){
      // A restrictive browser policy can block blob workers. Use the same
      // deterministic synchronous generator on this device.
      console.warn('Local map generation:',error);
      return null;
    }finally{
      clearTimeout(timer);
      worker?.terminate();
      if(url)URL.revokeObjectURL(url);
    }
  };
})();

;
/* The terrain is immutable for a given region/theme. The track canvas also
   holds scenery, so removing rails restores the exact sprites underneath. */
(() => {
  'use strict';
  const ns='http://www.w3.org/2000/svg';
  function surface(source){
    const host=document.createElementNS(ns,'foreignObject');
    host.setAttribute('pointer-events','none');
    host.setAttribute('data-lg-cache','');
    host.setAttribute('display','none');
    host.style.overflow='hidden';
    source.after(host);
    const canvas=document.createElement('canvas');
    canvas.style.cssText='display:block;width:100%;height:100%;pointer-events:none';
    host.append(canvas);
    const ctx=canvas.getContext('2d');
    let revision=0;
    function open([x,y,w,h],scale){
      for(const [k,v] of Object.entries({x,y,width:w,height:h}))host.setAttribute(k,v);
      const width=Math.round(w*scale),height=Math.round(h*scale);
      if(canvas.width!==width||canvas.height!==height){
        canvas.width=width;canvas.height=height;
      }else{
        ctx.resetTransform();ctx.clearRect(0,0,width,height);
      }
      ctx.setTransform(scale,0,0,scale,-x*scale,-y*scale);
      ctx.lineCap=ctx.lineJoin='round';
    }
    function show(){
      host.dataset.cacheVersion=String(++revision);
      host.removeAttribute('display');
      source.setAttribute('display','none');
    }
    return {host,ctx,open,show};
  }
  // Both layers have an integer number of pixels per tile, even on a phone.
  // Limit memory on low-memory devices, independently of monitor pixel ratio.
  function resolution(){
    if(navigator.deviceMemory<=2||innerWidth<600)return 1;
    return innerWidth>=1800&&navigator.deviceMemory>=8?1.75:1.5;
  }
  function create(map,source){
    const output=surface(source),ctx=output.ctx;
    let box,dirty=false;
    function resume(){
      if(!dirty||document.hidden||map.closest('#sim-logistics').hidden)return;
      output.open(box,resolution());
      for(const el of source.querySelectorAll('path')){
        const css=getComputedStyle(el),path=new Path2D(el.getAttribute('d'));
        ctx.globalAlpha=Number(css.opacity);
        if(css.fill!=='none'){ctx.fillStyle=css.fill;ctx.fill(path)}
        if(css.stroke!=='none'&&parseFloat(css.strokeWidth)>0){
          ctx.strokeStyle=css.stroke;ctx.lineWidth=parseFloat(css.strokeWidth);ctx.stroke(path);
        }
      }
      ctx.globalAlpha=1;
      output.show();dirty=false;
    }
    return {invalidate(b){box=b;dirty=true;resume()},resume};
  }
  const styles=[
    ['pine','forest'],['broad','green'],['rock','stone'],['bush','green'],['heath','stone'],
    ['pine','land',0,.22,true],['broad','land',0,.22,true],['rock','roof',0,.29,true],
    ['grass','grass-stroke',1.45,.8],['reed','forest',1.4,.8],['flower','flower',2.5,.8],['wave','wave',1.2,.3]
  ];
  const palette=['bridge-2','bridge','bed','sleeper','track','double',...styles.map(s=>s[1])];
  // Local tiles include neighbours for the true curve at every boundary. The
  // extra margin also covers the widest bridge and a whole scenery sprite.
  const SIDE=160, MARGIN=64;
  function trackLayer(map,source){
    const output=surface(source), ctx=output.ctx;
    const overlay=document.createElementNS(ns,'g');
    overlay.setAttribute('pointer-events','none');
    output.host.after(overlay);
    const scratch=()=>document.createElement('canvas').getContext('2d');
    const deck=scratch(),mask=scratch();
    let scale,world,area,columns,rows,tiles,water,colors,siteCount=0,revision=0;
    const dirty=new Set(),pending=new Set(),extents=new Map();
    function visit(left,top,right,bottom,fn){
      const x0=Math.max(0,Math.floor((left-area[0])/SIDE)),x1=Math.min(columns-1,Math.floor((right-area[0])/SIDE));
      const y0=Math.max(0,Math.floor((top-area[1])/SIDE)),y1=Math.min(rows-1,Math.floor((bottom-area[1])/SIDE));
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)fn(tiles[x+y*columns]);
    }
    function link(e,exists,point){
      const [a,b]=e.split('|'),[x,y]=point(a),[u,v]=point(b);
      if(exists)extents.set(e,[Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v)]);
      else extents.delete(e);
      visit(Math.min(x,u)-MARGIN,Math.min(y,v)-MARGIN,Math.max(x,u)+MARGIN,Math.max(y,v)+MARGIN,t=>{
        if(exists)t.edges.add(e);else t.edges.delete(e);
        dirty.add(t);
      });
    }
    function theme(){
      revision++;
      const css=getComputedStyle(map);
      colors=Object.fromEntries(palette.map(name=>[name,css.getPropertyValue('--lg-'+name).trim()]));
      if(tiles)for(const t of tiles)dirty.add(t);
    }
    function start(region,box,edges,point){
      world=region;area=box;scale=resolution();siteCount=0;
      const [x,y,w,h]=box;
      output.open(box,scale);
      columns=Math.ceil(w/SIDE);rows=Math.ceil(h/SIDE);
      tiles=Array.from({length:columns*rows},(_,i)=>({
        x:x+i%columns*SIDE,y:y+Math.floor(i/columns)*SIDE,edges:new Set(),pieces:[]
      }));
      pending.clear();dirty.clear();extents.clear();theme();
      for(const e of edges)link(e,true,point);
      const lim=LGWorld.bounds(LGWorld.MAX),s=LGWorld.S;
      for(const o of world.scenery)for(const p of LGNature.pieces(o)){
        const [l,t,r,b]=p.box;
        if(l<lim.x0*s||r>lim.x1*s||t<lim.y0*s||b>lim.y1*s)continue;
        // Precompile paths once per new world. A piece can overlap several tiles.
        const item={o,p,body:new Path2D(p.d),detail:p.detail?new Path2D(p.detail):null};
        visit(l-1,t-1,r+1,b+1,tile=>tile.pieces.push(item));
      }
      water=Array.from(document.getElementById('lg-bridge-mask').children,el=>({
        path:new Path2D(el.getAttribute('d')),width:Number(el.getAttribute('stroke-width')),fill:el.getAttribute('fill')!=='none'
      }));
      for(const c of [deck,mask]){
        c.canvas.width=c.canvas.height=SIDE*scale;
        c.lineCap=c.lineJoin='round';
      }
    }
    function scenery(t,sites,d,wide){
      if(!t.pieces.length)return;
      const index=LGNature.index(d,wide),kinds={};
      for(const item of t.pieces){
        const {o,p}=item;
        if(sites.some(s=>Math.abs(s.mapX-o.x)<1.5&&Math.abs(s.y-o.y)<2.25&&LGNature.siteHit(p,s)))continue;
        if(LGNature.blocked(p,index,world.distance))continue;
        (kinds[o.kind]??=[]).push(item);
      }
      for(const [kind,color,width,alpha=.83,detail] of styles){
        if(!kinds[kind])continue;
        ctx.globalAlpha=alpha;
        if(width){ctx.lineWidth=width;ctx.strokeStyle=colors[color]}
        else ctx.fillStyle=colors[color];
        for(const v of kinds[kind]){
          if(width)ctx.stroke(v.body);
          else ctx.fill(detail?v.detail:v.body);
        }
      }
      ctx.globalAlpha=1;
    }
    function stroke(c,path,name,width){
      c.strokeStyle=colors[name];c.lineWidth=width;c.stroke(path);
    }
    function bridges(t,line,wide){
      // Composite in two reusable tile-sized buffers. No world-sized mask or
      // texture allocation on a pointer event.
      for(const c of [deck,mask]){
        c.setTransform(scale,0,0,scale,-t.x*scale,-t.y*scale);
        c.clearRect(t.x,t.y,SIDE,SIDE);
      }
      for(const shape of water){
        if(shape.fill)mask.fill(shape.path);
        if(shape.width>0){mask.lineWidth=shape.width;mask.stroke(shape.path)}
      }
      stroke(deck,line,'bridge-2',22);stroke(deck,line,'bridge',19);stroke(deck,line,'bed',13);
      if(wide){stroke(deck,wide,'bridge-2',28);stroke(deck,wide,'bridge',26)}
      deck.resetTransform();
      deck.globalCompositeOperation='destination-in';deck.drawImage(mask.canvas,0,0);
      deck.globalCompositeOperation='source-over';
      ctx.drawImage(deck.canvas,t.x,t.y,SIDE,SIDE);
    }
    function paint(t,sites,geometry){
      const [d,w,wet]=geometry(t.edges);
      ctx.save();
      ctx.beginPath();ctx.rect(t.x,t.y,SIDE,SIDE);ctx.clip();
      ctx.clearRect(t.x,t.y,SIDE,SIDE);
      scenery(t,sites,d,w);
      if(d){
        const line=new Path2D(d),wide=w?new Path2D(w):null;
        stroke(ctx,line,'bed',16);
        if(wet)bridges(t,line,wide);
        ctx.setLineDash([1.4,5.8]);ctx.lineCap='butt';stroke(ctx,line,'sleeper',11);
        ctx.setLineDash([]);ctx.lineCap='round';
        stroke(ctx,line,'track',7.4);stroke(ctx,line,'bed',4.4);
        if(wide)for(const [color,width] of [['bed',25],['double',20],['bed',17.5],['double',7],['bed',4.5]])stroke(ctx,wide,color,width);
      }
      ctx.restore();
    }
    // A single changed edge fits in one patch, even when it touches four
    // fixed tiles. Query a halo for neighbouring curves but only repaint the patch.
    function patch(x,y){
      x=4*Math.floor((x-SIDE/2)/4);y=4*Math.floor((y-SIDE/2)/4);
      const edges=new Set(),pieces=new Set();
      visit(x,y,x+SIDE,y+SIDE,t=>{
        for(const e of t.edges){
          const [l,u,r,b]=extents.get(e);
          if(r>=x-MARGIN&&l<=x+SIDE+MARGIN&&b>=y-MARGIN&&u<=y+SIDE+MARGIN)edges.add(e);
        }
        for(const item of t.pieces){
          const [l,u,r,b]=item.p.box;
          if(r>=x-1&&l<=x+SIDE+1&&b>=y-1&&u<=y+SIDE+1)pieces.add(item);
        }
      });
      return {x,y,edges,pieces:[...pieces]};
    }
    let finish=Promise.resolve();
    function render(region,box,edges,sites,point,geometry,loading){
      if(world!==region)start(region,box,edges,point);
      const small=!dirty.size&&pending.size+sites.length-siteCount===1;
      let center;
      for(const e of pending){
        link(e,edges.has(e),point);
        if(small){
          const [a,b]=e.split('|'),[x,y]=point(a),[u,v]=point(b);
          center=[(x+u)/2,(y+v)/2];
        }
      }
      pending.clear();
      for(;siteCount<sites.length;siteCount++){
        const s=sites[siteCount],x=s.mapX*40,y=s.y*40;
        if(small)center=[x,y-22];
        visit(x-70,y-100,x+70,y+56,t=>dirty.add(t));
      }
      if(!dirty.size)return;
      const queue=small?[patch(...center)]:[...dirty];
      dirty.clear();
      if(loading){
        const token=revision;
        // Yield regularly when restoring a large saved network. Only reveal
        // the finished canvas once the simulation and its display agree.
        finish=(async()=>{
          await new Promise(resolve=>requestAnimationFrame(resolve));
          let start=performance.now();
          for(const t of queue){
            if(revision!==token||world!==region)return;
            paint(t,sites,geometry);
            if(performance.now()-start>6){
              await new Promise(resolve=>requestAnimationFrame(resolve));
              start=performance.now();
            }
          }
          if(revision===token)output.show();
        })();
      }else{
        for(const t of queue)paint(t,sites,geometry);
        output.show();
      }
    }
    return {changed:e=>pending.add(e),render,theme,overlay,ready:()=>finish};
  }
  window.LGCache={create,trackLayer};
})();

;
(() => {
  'use strict';
  const map = document.getElementById('lg-map');
  const initial = map.viewBox.baseVal;
  let base = [initial.x, initial.y, initial.width, initial.height], reference = base;
  let zoom = 1, centerX = base[0] + base[2] / 2, centerY = base[1] + base[3] / 2;
  let mouseDrag, touchGesture;
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

  // Read layout on resize only. During expansion the SVG viewBox changes every
  // frame, while the actual screen dimensions stay constant.
  let pixelWidth=0,pixelHeight=0;
  function size(){
    pixelWidth=map.clientWidth;
    pixelHeight=map.clientHeight;
  }
  function fit(box) {
    if (!pixelWidth || !pixelHeight) return 1;
    const widthScale = pixelWidth / box[2];
    const heightScale = pixelHeight / box[3];
    return Math.min(widthScale, heightScale);
  }

  function maxZoom() {
    return Math.max(3, 3 * fit(reference) / fit(base));
  }

  function apply() {
    if (!pixelWidth || !pixelHeight) return;
    const [x, y, width, height] = base;
    zoom = clamp(zoom, 1, maxZoom());
    LV.wasm.viewport(x,y,width,height,centerX,centerY,pixelWidth,pixelHeight,zoom);
    const values=LV.out;
    centerX=values[0];centerY=values[1];
    const view=values.subarray(2,6);
    map.setAttribute('viewBox',view.join(' '));
    for(const [i,name] of ['x','y','width','height'].entries())document.getElementById('lg-land').setAttribute(name,view[i]);
  }

  function scale(value, anchor, destination = anchor) {
    const matrix = anchor && map.getScreenCTM();
    zoom = clamp(value, 1, maxZoom());
    if (matrix) {
      const inverse = matrix.inverse();
      const target = new DOMPoint(anchor.x, anchor.y).matrixTransform(inverse);
      const next = new DOMPoint(destination.x, destination.y).matrixTransform(inverse);
      const ratio = Math.hypot(matrix.a, matrix.b) / (fit(base) * zoom);
      centerX = target.x - (next.x - centerX) * ratio;
      centerY = target.y - (next.y - centerY) * ratio;
    }
    apply();
  }

  map.addEventListener('wheel', event => {
    event.preventDefault();
    scale(zoom * Math.exp(-clamp(event.deltaY, -250, 250) * .002), {x: event.clientX, y: event.clientY});
  }, {passive: false});
  map.addEventListener('pointerdown', event => {
    if (event.button !== 1) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    mouseDrag = {id: event.pointerId, x: event.clientX, y: event.clientY};
    map.setPointerCapture(event.pointerId);
    map.classList.add('lv-panning');
  }, true);
  map.addEventListener('pointermove', event => {
    if (mouseDrag?.id !== event.pointerId) return;
    event.stopImmediatePropagation();
    const destination = {x: event.clientX, y: event.clientY};
    scale(zoom, mouseDrag, destination);
    Object.assign(mouseDrag, destination);
  }, true);
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    map.addEventListener(name, event => {
      if (mouseDrag?.id !== event.pointerId) return;
      mouseDrag = null;
      map.classList.remove('lv-panning');
      event.stopImmediatePropagation();
    }, true);
  }
  map.addEventListener('auxclick', event => { if (event.button === 1) event.preventDefault(); });

  function touchPosition(touches) {
    const [a, b] = touches;
    return {
      x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2,
      spread: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
    };
  }
  map.addEventListener('touchstart', event => {
    if (event.touches.length !== 2) return;
    touchGesture = touchPosition(event.touches);
    map.dispatchEvent(new Event('lg-camerastart'));
  });
  map.addEventListener('touchmove', event => {
    if (!touchGesture || event.touches.length !== 2) return;
    const destination = touchPosition(event.touches);
    scale(zoom * destination.spread / touchGesture.spread, touchGesture, destination);
    touchGesture = destination;
  });
  for (const name of ['touchend', 'touchcancel']) {
    map.addEventListener(name, () => { touchGesture = null; });
  }
  new ResizeObserver(()=>{size();apply()}).observe(map);

  window.LVMapZoom = {
    base(_map, box) {
      const absolute = zoom * fit(base);
      base = box;
      if (zoom > 1 + 1e-5) zoom = absolute / fit(base);
      else {
        centerX = base[0] + base[2] / 2;
        centerY = base[1] + base[3] / 2;
      }
      apply();
    },
    reset(_map, box) {
      size();
      base = reference = box;
      zoom = 1;
      centerX = base[0] + base[2] / 2;
      centerY = base[1] + base[3] / 2;
      apply();
    }
  };
})();

;
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const pane = $('sim-logistics');
  const tools = {draw: 'lg-draw', express: 'lg-express', double: 'lg-double', erase: 'lg-erase'};
  const speedButtons = [...pane.querySelectorAll('[data-lg-speed]')];
  const setText = (el, value) => {
    const text = String(value);
    if (el.textContent !== text) el.textContent = text;
  };
  const setAttr = (el, name, value) => {
    const text = String(value);
    if (el.getAttribute(name) !== text) el.setAttribute(name, text);
  };
  let chainSignature;

  function updateChains(destinations, sites, names, colors) {
    const counts = new Map();
    for (const {type} of sites) counts.set(type, (counts.get(type) ?? 0) + 1);
    const signature = JSON.stringify([destinations, [...counts]]);
    if (signature === chainSignature) return;
    chainSignature = signature;

    const rows = [];
    const listed = new Set();
    function render(source, targets) {
      const row = document.createElement('li');
      row.className = 'lg-chain';
      row.dataset.chainTypes = [source, ...targets].join(' ');
      function label(type) {
        listed.add(type);
        const item = document.createElement('span');
        item.className = 'lg-chain-site';
        item.style.setProperty('--industry-color', colors[type]);
        item.textContent = names[type];
        if (counts.get(type) > 1) item.textContent += ' ×' + counts.get(type);
        return item;
      }
      row.append(label(source));
      if (targets.length) {
        const arrow = document.createElement('span');
        arrow.className = 'lg-chain-arrow';
        arrow.textContent = '→';
        row.append(arrow);
        const branches = document.createElement('span');
        branches.className = 'lg-branches';
        branches.append(...targets.map(label));
        row.append(branches);
      }
      rows.push(row);
    }
    for (const [source, targets] of Object.entries(destinations)) {
      const visible = targets.filter(type => counts.has(type));
      if (counts.has(source) && visible.length) render(source, visible);
    }
    for (const type of counts.keys()) if (!listed.has(type)) render(type, []);
    $('lg-chains').replaceChildren(...rows);
  }

  function bind({toggle, openModes, setTool, setSpeed, openGuide}) {
    const menu = $('lg-menu');
    $('lg-play').addEventListener('click', toggle);
    $('lg-reset').addEventListener('click', () => { menu.open = false; openModes(); });
    $('lg-help').addEventListener('click', () => { menu.open = false; openGuide(); });
    for (const button of pane.querySelectorAll('[data-lg-proxy]')) {
      button.addEventListener('click', () => { menu.open = false; $(button.dataset.lgProxy).click(); });
    }
    for (const [tool, id] of Object.entries(tools)) {
      const button = $(id);
      let touchStart;
      button.addEventListener('click', () => setTool(tool));
      button.addEventListener('pointerdown', event => {
        if (event.pointerType === 'touch') touchStart = event;
      });
      button.addEventListener('pointerup', event => {
        if (touchStart?.pointerId === event.pointerId &&
            Math.hypot(event.clientX - touchStart.clientX, event.clientY - touchStart.clientY) < 12) setTool(tool);
        touchStart = undefined;
      });
      button.addEventListener('pointercancel', () => { touchStart = undefined; });
    }
    for (const button of speedButtons) button.addEventListener('click', () => setSpeed(Number(button.dataset.lgSpeed)));

    document.addEventListener('pointerdown', event => {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    });
    document.addEventListener('keydown', event => {
      if(event.code==='F9'&&!pane.hidden&&!$('lg-stage').inert&&!$('lg-guide').open&&!$('lg-modes').open){
        event.preventDefault();
        if(!event.repeat){menu.open=false;openModes()}
        return;
      }
      if (pane.hidden || $('lg-stage').inert || $('lg-guide').open || $('lg-modes').open || !$('lg-notice').hidden) return;
      if (event.key === 'Escape' && menu.open) {
        menu.open = false;
        menu.querySelector('summary').focus();
      }
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const interactive = event.target.closest?.('button, input, select, textarea, a, summary, [contenteditable]');
      if (interactive && interactive.id !== 'tab-logistics' && !pane.contains(interactive)) return;
      if (interactive?.matches('input, select, textarea, [contenteditable]')) return;
      const number = Number(event.code.match(/^(?:Digit|Numpad)([1-4])$/)?.[1]);
      if (number) {
        event.preventDefault();
        if (!event.repeat) {
          if (event.shiftKey && number < 4) setSpeed(number);
          if (!event.shiftKey) setTool(Object.keys(tools)[number - 1]);
        }
      } else if (event.code === 'Space' && !interactive?.matches('a, summary')) {
        event.preventDefault();
        if (!event.repeat) toggle();
      }
    });
  }

  function tool(value) {
    for (const [name, id] of Object.entries(tools)) setAttr($(id), 'aria-pressed', name === value);
  }

  function speed(value) {
    for (const button of speedButtons) setAttr(button, 'aria-pressed', Number(button.dataset.lgSpeed) === value);
  }

  function transport(running, notice, failed) {
    const button = $('lg-play');
    button.disabled = !!notice || failed;
    button.classList.toggle('lg-playing', running);
    setAttr(button, 'aria-label', running ? 'Пауза' : 'Запустить');
  }

  window.LGHud = {bind, setText, setAttr, tool, speed, transport, updateChains};
})();

;
(() => {
  'use strict';
  const version = 1;
  const siteFields = LV.siteFields;
  const trainFields = ['path', 'distance', 'velocity', 'returning', 'amount', 'dwell', 'wait', 'phase'];
  const counters = [
    'next', 'time', 'nextWeek', 'week', 'fleet', 'railBudget', 'bridgeBudget',
    'expressBudget', 'delivered', 'totalOre', 'totalGoods'
  ];
  const pick = (source, fields) => Object.fromEntries(fields
    .filter(field => source[field] !== undefined)
    .map(field => [field, source[field]]));

  function create(state) {
    return {
      ...state,
      version,
      sites: state.sites.map(site => pick(site, ['type', 'x', 'y', ...siteFields])),
      trains: state.trains.map(train => ({a: train.a.k, b: train.b.k, ...pick(train, trainFields)}))
    };
  }

  function valid(data, recipes) {
    if (data?.version !== version || !Number.isSafeInteger(data.savedAt) ||
        !Number.isSafeInteger(data.seed) || typeof data.free !== 'boolean' ||
        !Number.isInteger(data.randomState) || ![0, 1, 2, 3].includes(data.placementSalt) ||
        !Number.isInteger(data.level) || data.level < 0 || data.level > LGWorld.MAX ||
        !Number.isInteger(data.event) || data.event < 0 || data.event > 23 ||
        !counters.every(field => Number.isFinite(data[field]) && data[field] >= 0)) return false;
    const bounds = LGWorld.bounds(data.level);
    const scenario = data.scenario ?? 'legacy';
    if (!Object.hasOwn(LGScenarios.scenarios, scenario)) return false;
    const destinations = LGScenarios.industry(data.seed, scenario === 'legacy');
    const coordinate = (x, y) => Number.isInteger(x) && Number.isInteger(y) &&
      x > bounds.x0 && x < bounds.x1 && y > bounds.y0 && y < bounds.y1;
    if (!Array.isArray(data.sites) || data.sites.length > 30 || data.sites.length < (scenario === 'legacy' ? 3 : 2) || !data.sites.every(site =>
      site && Object.hasOwn(recipes, site.type) && coordinate(site.x, site.y) &&
      [1, 2, 3, 4].includes(site.tier) &&
      siteFields.every(field => Number.isFinite(site[field] ?? (field === 'shipped' ? 0 : NaN))))) return false;
    const byKey = new Map(data.sites.map(site => [LGRail.key(site.x, site.y), site]));
    if (byKey.size !== data.sites.length || ![null, 'upgrade', 'end'].includes(data.notice) ||
        data.notice === 'end' && !byKey.has(data.failedSite)) return false;

    if (!Array.isArray(data.edges) || data.edges.length>6000 || !data.edges.every(segment => {
      if (typeof segment !== 'string') return false;
      const [a, b, extra] = segment.split('|');
      if (!a || !b || extra !== undefined || a >= b) return false;
      const [x, y] = LGRail.pos(a), [u, v] = LGRail.pos(b);
      return a === LGRail.key(x, y) && b === LGRail.key(u, v) && coordinate(x, y) &&
        coordinate(u, v) && LGLattice.neighbors(x, y, scenario === 'hex').some(([nx, ny]) => nx === u && ny === v);
    })) return false;
    const segments = new Set(data.edges);
    for (const field of ['express', 'doubleTrack', 'pendingErase']) {
      if (!Array.isArray(data[field]) || !data[field].every(segment => segments.has(segment))) return false;
    }

    return Array.isArray(data.trains) && data.trains.length<=12 && data.trains.every(train => {
      const a = byKey.get(train?.a), b = byKey.get(train?.b);
      if (!a || !b || !destinations[a.type]?.includes(b.type) || ![1, 2].includes(train.amount) ||
          !Number.isFinite(train.distance) || !['moving', 'unload', 'return-wait'].includes(train.phase)) return false;
      if (train.phase !== 'moving') return true;
      const [from, to] = train.returning ? [train.b, train.a] : [train.a, train.b];
      const path = train.path;
      return Array.isArray(path) && path.length >= 2 && path.length<=14000 && path[0] === from && path.at(-1) === to &&
        path.slice(1).every((node, i) => segments.has(LGRail.edge(path[i], node)));
    });
  }

  window.LGSnapshot = {create, valid};
})();

;

(()=>{
'use strict';
const $=id=>document.getElementById(id), map=$('lg-map'), pane=$('sim-logistics'), tabs=['tab-preset','tab-build','tab-logistics'].map($), layers={terrain:$('lg-terrain'),rails:$('lg-rails'),reserved:$('lg-reserved'),sites:$('lg-sites'),trains:$('lg-trains')};
const NS='http://www.w3.org/2000/svg', S=LGWorld.S, MAX=LGWorld.MAX, interval=30, LAST_EVENT=23, colors={mine:'var(--lg-ore)',factory:'var(--lg-goods)',port:'var(--lg-port)',forest:'var(--lg-wood)',mill:'var(--lg-planks)',town:'var(--lg-town)',farm:'var(--lg-grain)',food:'var(--lg-food)',market:'var(--lg-market)'}, names={mine:'Шахта',factory:'Металлозавод',port:'Порт',forest:'Лесозаготовка',mill:'Лесопилка',town:'Стройбаза',farm:'Ферма',food:'Пищекомбинат',market:'Рынок'}, recipes={mine:{out:'ore',sec:4},factory:{in:'ore',out:'goods',sec:2.5},port:{in:'goods'},forest:{out:'wood',sec:4.5},mill:{in:'wood',out:'planks',sec:3},town:{in:'planks'},farm:{out:'grain',sec:5},food:{in:'grain',out:'food',sec:3.2},market:{in:'food'}}, cargoNames={ore:'руда',goods:'металлопродукция',wood:'древесина',planks:'стройматериалы',grain:'зерно',food:'продукты'};
const {wasm,node}=LV;
const typeBits=Object.fromEntries(Object.keys(recipes).map((t,i)=>[t,1<<i]));
const E=(tag,attrs={},parent)=>{const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(parent)parent.append(e);return e};
const key=(x,y)=>`${x},${y}`, pos=k=>k.split(',').map(Number), edge=(a,b)=>[a,b].sort().join('|'), clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
let level=0, event=0, bounds, camera, target, sites=[], edges=new Set(), trains=[], reservations=new Map(), reservedNodes=new Map(), time=0, next=interval, delivered=0, totalOre=0, totalGoods=0, running=false, tool='draw', drag=null, lastCell=null, status='', world=null, fleet=4;
const WEEK=60, OVERLOAD=28, START_RAIL=28, START_BRIDGE=5, START_EXPRESS=4;
const pendingErase=new Set(), express=new Set(), doubleTrack=new Set();
const preferences=LVStorage.read('lv-logistics-settings');
let scenario='legacy', destinations=LGScenarios.industry(0,true);
const accepts=(a,b)=>destinations[a]?.includes(b)??false;
const hex=()=>scenario==='hex';
const gridPoint=(x,y)=>LGLattice.point(x,y,hex());
const pointCaches=[new Map(),new Map()];
function railPoint(k){
 const cache=pointCaches[hex()?1:0];
 let point=cache.get(k);
 if(!point){point=gridPoint(...pos(k)).map(v=>v*S);cache.set(k,point)}
 return point;
}
const canRailTurn=(from,at,to)=>!hex()||LGLattice.canTurn(railPoint(from),railPoint(at),railPoint(to));
const turnHint='На гексах проложите обход. За один поворот можно изменить направление только на 60°.';
const neighbors=(x,y)=>LGLattice.neighbors(x,y,hex());
const buildingCells=(x,y)=>neighbors(x,y).filter(([,row])=>row<y).map(([column,row])=>key(column,row));
const tierNames=['','I','II','III','IV'];
const capacity=site=>12+(site.tier-1)*4;
let expressBudget=START_EXPRESS, free=preferences?.free===true, railBudget=START_RAIL, bridgeBudget=START_BRIDGE;
let week=1, nextWeek=WEEK, speedFactor=[1,2,3].includes(preferences?.speed)?preferences.speed:1;
let notice=null, failed=false, failedSite=null, best=Number(LVStorage.read('lv-logistics-best'))||0;
const dockLocks=new Map();
const {setText,setAttr}=LGHud;
const terrainBitmap=LGCache.create(map,layers.terrain), railBitmap=LGCache.trackLayer(map,layers.rails);
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
function say(t){status=t;$('lg-event').textContent=t}
const rectFor=LGWorld.bounds;
function viewport(b){return [b.x0*S-12,b.y0*S-12,(b.x1-b.x0)*S+24,(b.y1-b.y0)*S+24]}
const terrainBounds=viewport(rectFor(MAX));
function sizeRect(element,[x,y,width,height]){
 for(const [name,value] of Object.entries({x,y,width,height}))element.setAttribute(name,value);
}
function setBounds(){
 bounds=rectFor(level);target=viewport(bounds);
 sizeRect($('lg-gridfill'),target);
 $('lg-gridfill').setAttribute('fill',hex()?'url(#lg-hex-grid)':'url(#lg-grid)');
}
function valid(x,y){return x>=bounds.x0+1&&x<=bounds.x1-1&&y>=bounds.y0+1&&y<=bounds.y1-1}
function clearLayers(){Object.values(layers).forEach(n=>n.replaceChildren())}
const bridgeCache=new Map();function bridge(a,b){if(scenario==='plain')return false;const k=edge(key(...a),key(...b));if(bridgeCache.has(k))return bridgeCache.get(k);const [x,y]=gridPoint(...a),[u,v]=gridPoint(...b);let wet=false;for(let i=0;i<=16;i++){const t=i/16;if(world.distance(x+(u-x)*t,y+(v-y)*t)<.14){wet=true;break}}bridgeCache.set(k,wet);return wet}
const xy=p=>p.map(n=>Math.round(n*S*100)/100).join(' '), path=(pts,close=false)=>'M'+pts.map(xy).join('L')+(close?'Z':'');
function waterShapes(parent,fill,extra=0){for(const r of world.rivers)E('path',{d:path(r.pts),stroke:fill,'stroke-width':2*r.w*S+extra*2,fill:'none','stroke-linejoin':'round','stroke-linecap':'round'},parent);for(const l of world.lakes)E('path',{d:path(l.pts,true),fill,stroke:fill,'stroke-width':extra*2,'stroke-linejoin':'round'},parent)}
function drawTerrain(){
 sizeRect($('lg-region-land'),terrainBounds);
 let parcels='',plants='';
 for(let y=0;y<3;y++)for(let x=0;x<4;x++){
  const a=x*120+world.hash(x,y)*45,b=y*120+world.hash(y,x)*45;
  parcels+=`M${a} ${b}q50 -28 77 15t-40 56q-55 4 -37 -71Z`;
  for(let i=0;i<9;i++){
   const u=x*120+8+world.hash(x*11+i,y)*103,v=y*120+10+world.hash(x,y*11+i)*99;
   plants+=`M${u} ${v}l-4 9h8z`;
  }
 }
 $('lg-periphery-land').setAttribute('d',parcels);$('lg-periphery-plants').setAttribute('d',plants);
 const g=layers.terrain;g.replaceChildren();const land=E('g',{},g),waterG=E('g',{},g);
 const P=(parent,d,attrs)=>{if(d)E('path',{d,...attrs},parent)};
 // Continuous low-contrast terrain replaces repeated concentric halos.
 for(const t of world.terrainContours()){const fill=t.kind==='grove'?'var(--lg-fringe)':t.kind==='rock'?'var(--lg-foothill)':'var(--lg-grassland)';P(land,t.d,{fill,opacity:t.opacity,'data-terrain-field':t.kind});}
 for(const z of world.transitions){const fill=z.style==='scrub'?'var(--lg-fringe)':z.style==='heath'?'var(--lg-foothill)':'var(--lg-grassland)';P(land,path(z.pts,true),{fill,opacity:.24,'data-transition':z.style});}
 for(const z of world.zones){const pts=z.pts;P(land,path(pts,true),{fill:z.kind==='grove'?'var(--lg-grove)':z.kind==='rock'?'var(--lg-rockland)':'var(--lg-meadow)',opacity:z.kind==='rock'?.31:z.kind==='grove'?.38:.26});}
 for(const r of world.rivers)P(land,path(r.pts),{fill:'none',stroke:'var(--lg-grassland)','stroke-width':(r.w*2+1.5)*S,'stroke-linejoin':'round','stroke-linecap':'round',opacity:.46});
 waterShapes(waterG,'var(--lg-shore)',6);waterShapes(waterG,'var(--lg-bank)',2);waterShapes(waterG,'var(--lg-water)');
 for(const r of world.rivers)P(waterG,path(r.pts),{fill:'none',stroke:'var(--lg-water-2)','stroke-width':r.w*S*.96,'stroke-linecap':'round','stroke-linejoin':'round',opacity:.13});
 for(const l of world.lakes){for(const [scale,opacity] of [[.83,.24],[.61,.26]]){const inner=l.pts.map(([x,y])=>[l.x+(x-l.x)*scale,l.y+(y-l.y)*scale]);P(waterG,path(inner,true),{fill:'var(--lg-water-2)',opacity});}}
 const mask=$('lg-bridge-mask');mask.replaceChildren();const v=viewport(rectFor(MAX));for(const [k,val] of Object.entries({x:v[0]-100,y:v[1]-100,width:v[2]+200,height:v[3]+200}))mask.setAttribute(k,val);waterShapes(mask,'white',7);terrainBitmap.invalidate(terrainBounds);
}
// Every sprite component uses its real rendered contour. No group-wide culling.
function visiblePieces(d=railPath(),area=bounds,wide=doublePath()){
 const index=LGNature.index(d,wide),out=[];
 for(const o of world.scenery){
  if(o.x<area.x0-.5||o.x>area.x1+.5||o.y<area.y0-.5||o.y>area.y1+.5)continue;
  for(const p of LGNature.pieces(o)){
   if(p.box[0]<area.x0*S||p.box[2]>area.x1*S||p.box[1]<area.y0*S||p.box[3]>area.y1*S)continue;
   if(sites.some(s=>Math.abs(s.mapX-o.x)<1.5&&Math.abs(s.y-o.y)<2.25&&LGNature.siteHit(p,s)))continue;
   if(LGNature.blocked(p,index,world.distance))continue;
   out.push({o,p});
  }
 }
 return out;
}
function visibleNature(){return [...new Set(visiblePieces().map(v=>v.o))]}
function icon(g,type,c){
 const R=(x,y,w,h,fill,extra={})=>E('rect',{x,y,width:w,height:h,rx:2,fill,...extra},g), P=(d,fill,stroke='none',sw=1,extra={})=>E('path',{d,fill,stroke,'stroke-width':sw,'stroke-linejoin':'round','stroke-linecap':'round',...extra},g), C=(cx,cy,r,fill,extra={})=>E('circle',{cx,cy,r,fill,...extra},g);
 const shade='var(--lg-shadow)',roofLight='var(--lg-roof)',yard='var(--lg-lot)',line='var(--lg-lot-line)';
 const roof=(x,y,w,h)=>{R(x+1.5,y+2,w,h,shade,{opacity:.32});R(x,y,w,h,c);R(x+2,y+2,w-4,h-4,roofLight,{opacity:.24});P(`M${x+2} ${y+h/2}h${w-4}`,'none',shade,.85)};
 const tank=(x,y,r)=>{C(x+1,y+2,r,shade,{opacity:.35});C(x,y,r,c);C(x,y,r-2,roofLight,{opacity:.38});C(x,y,r*.26,shade,{opacity:.5})};
 const crate=(x,y,w,h,fill=c)=>{R(x,y,w,h,fill,{rx:.8});P(`M${x+1} ${y+h/2}h${w-2}`,'none',shade,.7)};
 // Each yard has a distinct silhouette, an identical rail connection and a solid roof over the dock.
 if(type==='mine'){
   P('M-31 -49L-19 -57L10 -55L30 -46L31 -11L18 -4H-29L-33 -25Z',yard,c,.8);
   P('M-29 -48L-18 -53L-9 -45L-15 -25L-28 -19L-30 -32Z',c);P('M-26 -43L-18 -47L-14 -43L-19 -31L-26 -27Z',shade);P('M-23 -40L-18 -43L-21 -35Z',roofLight);roof(16,-49,12,21);P('M19 -23h9m-5 -5v13','none',c,2);C(-22,-12,2,c);C(-27,-13,2.8,c);
 }else if(type==='factory'){
   R(-32,-55,64,52,yard,{rx:4,stroke:c,'stroke-width':.8});roof(-30,-51,16,36);for(let y=-48;y<-17;y+=9)R(-28,y,12,5,roofLight,{opacity:.55,rx:.5});roof(15,-53,15,22);tank(21,-22,6);tank(26,-12,3.6);
 }else if(type==='port'){
   P('M-32 -55H32V-5H22V-10H-22V-5H-32Z',yard,c,.8);R(-30,-53,60,5,c,{rx:1});for(const x of [-29,-21,16,24])for(const y of [-45,-36,-27])crate(x,y,6,7, y===-36?roofLight:c);P('M-30 -17h15m-12 -8v17m42 -9h15m-3 -8v17','none',c,2);C(-27,-17,2.5,roofLight);C(27,-17,2.5,roofLight);
 }else if(type==='forest'){
   P('M-31 -51Q-30 -57 -22 -57H27L32 -46V-8L22 -4H-31Z',yard,c,.8);for(const [x,y,r] of [[-24,-47,7],[-18,-35,6],[-25,-24,6],[-21,-13,5]]){C(x+1,y+2,r,shade,{opacity:.3});C(x,y,r,c);C(x-1,y-1,r*.64,'var(--lg-forest)')}for(let y=-48;y<-8;y+=7){R(16,y,13,4,'var(--lg-planks)',{rx:2});C(17,y+2,1.6,roofLight,{opacity:.65})}
 }else if(type==='mill'){
   R(-32,-55,64,51,yard,{rx:5,stroke:c,'stroke-width':.8});roof(-30,-51,16,35);P('M-28 -47l11 10-11 10','none',roofLight,1.8);for(let y=-50;y<-12;y+=7)crate(16,y,14,4,'var(--lg-wood)');C(-22,-10,4,c);
 }else if(type==='town'){
   P('M-32 -53H32V-5H-32Z',yard,c,.8);for(let y=-49;y<-11;y+=9){crate(-29,y,14,6,c);crate(15,y,14,6,'var(--lg-planks)')}P('M-30 -10h13m34 0h13','none',roofLight,2);roof(-28,-54,12,7);
 }else if(type==='farm'){
   R(-32,-55,64,51,yard,{rx:5,stroke:c,'stroke-width':.8});R(-30,-52,15,40,c,{opacity:.32});for(let x=-28;x<=-18;x+=4)P(`M${x} -49v34`,'none',c,2);tank(22,-43,8);tank(22,-24,6);roof(16,-14,13,8);
 }else if(type==='food'){
   R(-32,-55,64,51,yard,{rx:9,stroke:c,'stroke-width':.8});roof(-29,-51,15,35);tank(23,-45,7);tank(23,-28,6);P('M15 -45h-4m12 23v10h-7','none',c,2);R(16,-14,13,8,c);
 }else if(type==='market'){
   P('M-32 -55H32V-4H-32Z',yard,c,.8);roof(-30,-51,15,39);roof(15,-51,15,39);for(let y=-49;y<-13;y+=8){R(-29,y,13,3,roofLight,{opacity:.72});R(16,y,13,3,roofLight,{opacity:.72})}P('M-29 -7h12m34 0h12','none',c,2);
 }
 R(-13,-54,26,49,c,{rx:3,class:'lg-station-roof'});R(-10,-51,20,43,roofLight,{rx:2,opacity:.23});P('M0 -50V-8','none',shade,1);R(-11,-9,22,7,shade,{rx:1.5});
 R(-18,-6,36,13,line,{rx:3});R(-10,-3,20,5,yard,{rx:2});P('M0 2v7','none',c,1.7);C(0,9,6,c);C(0,9,3.1,yard);
}
let hoverSite=null;
function setHover(site){
 if(site===hoverSite)return;hoverSite=site;
 for(const v of sites){v.g.classList.toggle('lg-related',!!site&&(v.type===site.type||accepts(v.type,site.type)||accepts(site.type,v.type)));v.g.classList.toggle('lg-inspected',v===site)}
 updateInspect();
}
function updateInspect(){const el=$('lg-inspect');el.hidden=!hoverSite||!!notice;if(el.hidden)return;const v=hoverSite,r=recipes[v.type];
 $('lg-inspect-name').textContent=v.name+' · '+tierNames[v.tier];$('lg-inspect-name').style.color=colors[v.type];
 const incoming=Object.keys(destinations).filter(type=>accepts(type,v.type)).map(type=>cargoNames[recipes[type].out]);
 $('lg-inspect-flow').textContent=[world.siteBiome(v.type,v.mapX,v.y),r.in?'Приём: '+incoming.join(', '):null,r.out?'Отправка: '+cargoNames[r.out]:null].filter(Boolean).join(' · ');
 $('lg-inspect-values').textContent=[r.in?'Заявки '+v.demand:null,r.out?'Запас '+v.stock:null,r.in?'В пути '+v.incoming:null,r.in&&r.out?'Сырьё '+v.processed:null].filter(Boolean).join(' · ');
 $('lg-inspect-state').textContent=v.overload>0&&!free?'Перегрузка: '+Math.max(0,Math.ceil(OVERLOAD-v.overload))+' с':dockLocks.has(v.k)?'Терминал занят':(neighbors(v.x,v.y).some(p=>edges.has(edge(v.k,key(...p))))?'Подключено к пути':'Нет подключения');
}
function addSite(type,x,y){const id=sites.filter(s=>s.type===type).length+1;const r=recipes[type],[mapX]=gridPoint(x,y),s={type,x,y,mapX,k:key(x,y),name:`${type==='port'&&scenario==='plain'?'Сухой порт':names[type]} ${id}`,};
 const mask=(destinations[type]||[]).reduce((m,t)=>m|typeBits[t],0);
 LV.attachSite(s,sites.length,r,typeBits[type],mask,time);
 const g=E('g',{transform:`translate(${mapX*S} ${y*S-9})`,class:'lg-site',tabindex:0,role:'group','aria-label':s.name+' · '+world.siteBiome(type,mapX,y),'data-site-type':type,'data-site-biome':world.siteBiome(type,mapX,y)},layers.sites);s.g=g;const art=E('g',{class:'lg-site-new'},g);icon(art,type,colors[type]);
 s.focus=E('rect',{class:'lg-site-focus',x:-35,y:-59,width:70,height:58,rx:8,fill:'none',stroke:colors[type],'stroke-width':1.4},art);
 // One row of squares for stock, one row of circles for requests. No persistent labels.
 const status=E('g',{class:'lg-status-mini'},art);s.gauge=E('rect',{x:-27,y:15,width:54,height:r.in&&r.out?17:9,rx:4,fill:'var(--lg-mini-bg)',opacity:.92},status);
 s.pins=[];s.stockPins=[];
 if(r.in)for(let i=0;i<14;i++)s.pins.push(E('circle',{cx:-23.4+i*3.6,cy:19.5,r:1.55,fill:colors[type]},status));
 if(r.out)for(let i=0;i<12;i++)s.stockPins.push(E('rect',{x:-23.5+i*4,y:r.in?25:17.6,width:3.3,height:3.8,rx:.7,fill:colors[type]},status));
 s.tierBadge=E('text',{class:'lg-tier-mark',x:25,y:-59,fill:colors[type],'text-anchor':'middle',visibility:'hidden'},art);
 s.modules=[-26,0,26].map(x=>E('rect',{class:'lg-tier-module',x,y:-48,width:10,height:19,rx:2,fill:colors[type],visibility:'hidden'},art));
 s.risk=E('rect',{class:'lg-risk',x:-36,y:-60,width:72,height:60,rx:8,visibility:'hidden','pathLength':100},art);
 s.alert=E('g',{class:'lg-alert-mini',visibility:'hidden'},art);E('rect',{x:-13,y:-69,width:26,height:12,rx:4,fill:'#38292a',stroke:'var(--lg-alert)','stroke-width':.8},s.alert);s.count=E('text',{class:'lg-risk-text lg-mini-timer',x:0,y:-60},s.alert);
 g.addEventListener('pointerenter',()=>{if(!drag&&!notice)setHover(s)});g.addEventListener('pointerleave',()=>{if(hoverSite===s)setHover(null)});g.addEventListener('focus',()=>{if(!drag&&!notice)setHover(s)});g.addEventListener('blur',()=>{if(hoverSite===s)setHover(null)});
 sites.push(s);return s}
function railPath(links=edges,stations=new Set(sites.map(s=>s.k))){
 const g=LGRail.graph(links);
 let d=LGRail.track(links,stations,railPoint,hex()?canRailTurn:null,g);
 for(const site of sites){if(!g.has(site.k))continue;const [X,Y]=railPoint(site.k);for(const n of g.get(site.k)||[]){const [nx,ny]=gridPoint(...pos(n));if(ny<site.y)continue;const dx=nx-site.mapX,dy=ny-site.y;d+=` M${X} ${Y-16}L${X} ${Y-14}Q${X} ${Y} ${X+dx*14} ${Y+dy*14}`;}}return d;}
function doublePath(){return doubleTrack.size?LGRail.overlay(edges,doubleTrack,new Set(sites.map(s=>s.k)),railPoint,hex()?canRailTurn:null):''}
const stripes=new Map(),changedEdges=new Set();
let overlayWorld;
function drawRails(batch=false){
 const stations=new Set(sites.map(s=>s.k));
 const turn=hex()?canRailTurn:null;
 railBitmap.render(world,terrainBounds,edges,sites,railPoint,links=>{
  if(!links.size)return ['','',false];
  const wide=new Set();
  let wet=false;
  for(const e of links){
   if(doubleTrack.has(e))wide.add(e);
   if(!wet&&scenario!=='plain')wet=bridgeCache.get(e)??bridge(...e.split('|').map(pos));
  }
  return [railPath(links,stations),wide.size?LGRail.overlay(links,wide,stations,railPoint,turn):'',wet];
 },generating||batch);
 // Keep the continuous dash phase on an express route across tile boundaries.
 const fresh=overlayWorld!==world;
 if(fresh){stripes.clear();overlayWorld=world;railBitmap.overlay.replaceChildren()}
 if(fresh||changedEdges.size){
  for(const [set,cls] of [[express,'lg-express-track'],[pendingErase,'lg-removal-track']]){
   let entry=stripes.get(set);
   if(!set.size){entry?.path.remove();stripes.delete(set);continue}
   if(!entry){
    const path=E('path',{class:cls,fill:'none','stroke-linecap':'round','stroke-linejoin':'round'},railBitmap.overlay);
    entry={path,ink:LGRail.ink(railPoint,turn)};
    stripes.set(set,entry);
   }
   setAttr(entry.path,'d',entry.ink.update(edges,set,stations,changedEdges));
  }
  changedEdges.clear();
 }
 refreshResources();updateInspect();drawReserved();
}
function refresh(){
 setText($('lg-score'),delivered);setText($('lg-fleet'),`${trains.length} / ${fleet}`);
 $('lg-progress').hidden=free;if(!free)$('lg-progress').value=clamp(WEEK-(nextWeek-time),0,WEEK);setText($('lg-site-total'),sites.length);
 LGHud.transport(running,notice,failed);
 LGHud.updateChains(destinations,sites,names,colors);
 refreshResources();setText($('lg-week'),free?'Свободная игра':`Неделя ${week}`);setText($('lg-week-clock'),free?'':`${Math.max(0,Math.ceil(nextWeek-time))} с`);
 for(const s of sites){
  const danger=!free&&s.overload>0,secs=Math.max(0,Math.ceil(OVERLOAD-s.overload));
  const sig=[s.demand,s.stock,s.tier,danger,danger?secs:0].join('|');
  if(s.uiSig!==sig){
   s.uiSig=sig;setText(s.count,secs+'с');setAttr(s.alert,'visibility',danger?'visible':'hidden');s.g.classList.toggle('lg-in-danger',danger);
   setAttr(s.tierBadge,'visibility',s.tier>1?'visible':'hidden');setText(s.tierBadge,tierNames[s.tier]);s.modules.forEach((module,i)=>setAttr(module,'visibility',i<s.tier-1?'visible':'hidden'));setAttr(s.risk,'visibility',danger?'visible':'hidden');
   s.pins.forEach((pin,i)=>{setAttr(pin,'opacity',i<Math.ceil(s.demand*14/(14+(s.tier-1)*4))?1:.16);setAttr(pin,'fill',danger?'var(--lg-alert)':colors[s.type])});
   s.stockPins.forEach((pin,i)=>setAttr(pin,'opacity',i<Math.ceil(s.stock*12/capacity(s))?1:.16));
  }
  if(danger)setAttr(s.risk,'stroke-dasharray',`${Math.round(100*clamp(1-s.overload/OVERLOAD,0,1))} 100`);
 }
 updateInspect();
}
let placementSalt=0, mapPlacementSalt=0;
const anchors={mine:[7,5],factory:[15,6],port:[17,10],forest:[6,8],mill:[8,11],town:[16,12],farm:[20,6],food:[21,9],market:[22,13]};
const typeList=Object.keys(recipes);
let distances=null,distancesDirty=true;
function nearestTrack(){
 if(!edges.size)return null;
 if(distancesDirty||distances?.buffer!==wasm.memory.buffer){
  distances=new Uint8Array(wasm.memory.buffer,wasm.proximity_ptr(),64*40);
  distances.fill(12);
  for(const e of edges){const [a,b]=e.split('|');distances[node(a)]=distances[node(b)]=0}
  wasm.proximity_update();
  distancesDirty=false;
 }
 return distances;
}
function bestLot(type,b,old,zone){
 const distances=nearestTrack(),related=sites.filter(s=>accepts(type,s.type)||accepts(s.type,type));
 const [ax,ay]=anchors[type],anchorX=world.sideX(ax),typeSalt=typeList.indexOf(type)*17;
 let best=null;
 for(let y=b.y0+2;y<=b.y1-2;y++)for(let x=b.x0+2;x<=b.x1-2;x++){
  if(old&&x>old.x0&&x<old.x1&&y>old.y0&&y<old.y1)continue;
  if(zone&&(x<zone[0]||y<zone[1]||x>zone[2]||y>zone[3]))continue;
  const id=(y+10)*64+x+16;
  if(distances&&(distances[id]===0||distances[id-64]===0||
    hex()&&distances[id-64+(y%2?1:-1)]===0))continue;
  const mapX=hex()&&y%2?x+.5:x;
  if(!world.siteAllowed(type,mapX,y))continue;
  let blocked=false;
  for(const s of sites){
   const dx=s.mapX-mapX,dy=s.y-y;
   if(dx*dx+dy*dy<12.96){blocked=true;break}
  }
  if(blocked)continue;
  let nearest=Infinity;
  for(const s of related)nearest=Math.min(nearest,Math.abs(s.x-x)+Math.abs(s.y-y));
  const z=world.zoneAt(mapX,y-.75),nature=world.resourceZone(type,mapX,y);
  const penalty=nature?Math.abs(LGWorld.polygonDistance(mapX,y-.75,nature.pts)+.8)*.65:(z?.kind==='grove'||z?.kind==='rock'?5.5:z?.kind==='meadow'?2.5:0);
  const anchor=Math.hypot(x-anchorX,y-ay);
  const score=(!related.length?anchor*.95:Math.abs(nearest-(old?8:5.5))*.95+anchor*.15)+penalty+
    (type==='port'&&scenario!=='plain'?Math.abs(world.distance(mapX,y)-1.7)*1.7:0)+
    (distances?distances[id]:0)*.22+world.hash(x+placementSalt*31,y+typeSalt)*1.8;
  // Row-major traversal preserves the previous y/x tie-break without sorting.
  if(!best||score<best.score)best={x,y,score};
 }
 return best;
}
function place(type,old=null,zone=null){
 const p=bestLot(type,bounds,old,zone)||(zone&&bestLot(type,bounds,old,null))||(old&&bestLot(type,bounds,null,null));
 return p?addSite(type,p.x,p.y):null;
}
function starterPlan(){
 const [a,b,c]=['mine','factory','port'].map(t=>sites.find(v=>v.type===t));if(!a||!b||scenario==='legacy'&&!c)return null;
 const blocked=new Set(sites.flatMap(v=>buildingCells(v.x,v.y))), used=new Set();let wet=0;
 function find(from,to){
  const q=[{k:from,w:0,d:0,prev:null}],seen=new Set([from+'|0']);
  for(let i=0;i<q.length;i++){
   const cur=q[i];
   if(cur.k===to){
    for(let t=cur;t.prev;t=t.prev){
     const e=edge(t.k,t.prev.k);
     if(!used.has(e)&&bridge(pos(t.k),pos(t.prev.k)))wet++;
     used.add(e);
    }
    return true;
   }
   if(cur.d>=START_RAIL)continue;
   const [x,y]=pos(cur.k);
   for(const [X,Y] of neighbors(x,y)){
    const k=key(X,Y),e=edge(cur.k,k);
    if(!valid(X,Y)||blocked.has(k)||cur.prev&&!canRailTurn(cur.prev.k,cur.k,k))continue;
    const w=cur.w+(!used.has(e)&&bridge([x,y],[X,Y])?1:0);
    const arrival=(hex()?cur.k+'>':'')+k+'|'+w;
    if(w+wet>LGScenarios.scenarios[scenario].bridges||seen.has(arrival))continue;
    seen.add(arrival);q.push({k,w,d:cur.d+1,prev:cur});
   }
  }
  return false;
 }
 return find(a.k,b.k)&&(!c||find(b.k,c.k))&&used.size<=START_RAIL-3?used:null;
}
function reset(seed,preferredSalt=0,prepared=null){
 end();setTool('draw');setHover(null);running=false;notice=null;failed=false;failedSite=null;
 railBudget=START_RAIL;bridgeBudget=LGScenarios.scenarios[scenario].bridges;expressBudget=START_EXPRESS;week=1;nextWeek=WEEK;
 dockLocks.clear();pendingErase.clear();express.clear();doubleTrack.clear();
 $('lg-notice').hidden=true;level=0;event=0;fleet=4;time=0;next=interval;delivered=totalOre=totalGoods=0;
 wasm.motion_reset();sites=[];edges.clear();invalidateNetwork();trains=[];reservations.clear();reservedNodes.clear();clearLayers();
 let chosen=Number.isInteger(seed)?seed:Math.floor(Math.random()*2147483647);let plan=null;
 for(let attempt=0;attempt<32&&!plan;attempt++){
   if(attempt%4===0){world=LGWorld.create(chosen+Math.floor(attempt/4),scenario,attempt===0?prepared:null);destinations=LGScenarios.industry(world.seed,scenario==='legacy');bridgeCache.clear();bounds=rectFor(0)}
   sites=[];layers.sites.replaceChildren();placementSalt=(preferredSalt+attempt)%4;
   const slots=[['mine',[5,4,10,9]],['factory',[14,4,20,9]],['port',[13,5,21,14]]];for(const [type,z] of slots){if(type==='port'&&scenario!=='legacy')continue;const a=world.sideX(z[0]),b=world.sideX(z[2]);place(type,null,[Math.min(a,b),z[1],Math.max(a,b),z[3]])}
   plan=starterPlan();
 }
 if(!plan&&chosen!==1123)return reset(1123);
 mapPlacementSalt=placementSalt;
 displayRegion();
 say(scenario==='legacy'?'Соедините шахту, завод и порт.':'Доставьте руду с шахты на металлозавод.');
 refresh();
 saveNow();
}
function displayRegion(){
 pane.dataset.biome='mixed';pane.dataset.scenario=scenario;setText($('lg-biome'),'3 природные зоны');$('lg-biome').title='Профиль региона: '+world.biome.name;
 setBounds();drawTerrain();camera=target.slice();window.LVMapZoom.reset(map,viewport(rectFor(0)));window.LVMapZoom.base(map,camera);
 setText($('lg-seed'),world.seed);drawRails();drag=null;lastCell=null;wasm.restore_time(time);resetClock();
}
function expand(){
 if(event>=LAST_EVENT)return;
 const growing=wasm.expand_region(event,level,fleet,free,next);
 const old=growing?{...bounds}:null;
 [event,level,fleet,next]=LV.out;
 if(growing)setBounds();
 const added=[];for(let i=0;i<(growing?2:1);i++){
   const types=Object.keys(recipes).filter(t=>!added.some(s=>s.type===t));
   const counts=t=>sites.filter(s=>s.type===t).length;
   const unlock=scenario==='legacy'?['mine','factory','port','forest','mill','town','farm','food','market']:world.seed%2===0?['mine','factory','forest','mill','port','farm','food','town','market']:['mine','factory','farm','food','port','forest','mill','market','town'];
   const available=types.filter(t=>(t!=='port'||scenario==='legacy'||event>=3)&&(!recipes[t].in||sites.some(s=>accepts(s.type,t))));
   const ranked=available.map(t=>({t,score:counts(t)===0?unlock.indexOf(t)-100:counts(t)+world.random()*.45})).sort((a,b)=>a.score-b.score);
   for(const {t} of ranked){const p=place(t,old);if(p){added.push(p);break}}
 }
 drawRails();say(added.length?`${growing?'Новый район':'Новое предприятие'}: ${added.map(s=>s.name).join(' и ')}.`:growing?'Регион расширен.':'Нет свободной площадки для строительства.');refresh()
}
let netDirty=true,locksDirty=true;
function invalidateNetwork(e){
 netDirty=true;distancesDirty=true;
 if(e)changedEdges.add(e);else changedEdges.clear();
}
function syncNetwork(){
 if(netDirty){
  wasm.net_reset(hex());
  for(const e of edges){
   if(pendingErase.has(e))continue;
   const [a,b]=e.split('|');
   wasm.net_link(node(a),node(b),doubleTrack.has(e));
  }
  wasm.net_commit();netDirty=false;locksDirty=true;
 }
 if(locksDirty){
  wasm.net_unlock();
  for(const [k,moves] of reservedNodes){
   if(!(moves instanceof Map)){wasm.net_lock(node(k),0,0);continue}
   for(const {from,to} of moves.values())wasm.net_lock(node(k),node(from),node(to));
  }
  locksDirty=false;
 }
}
function route(from,to,ignore=false){
 if(!ignore&&(reservedNodes.has(from)||reservedNodes.has(to)))return null;
 syncNetwork();return LV.route(from,to,ignore);
}
function isConnected(from,to){return !!route(from,to,true)}
const CAR_GAP=21;
function siteMotion(path,a,b){
 const from=key(a.x,a.y-2.05),to=key(b.x,b.y-2.05);
 return LGRail.motion([from,...path,to],k=>k===from?[a.mapX*S,(a.y-2.05)*S]:k===to?[b.mapX*S,(b.y-2.05)*S]:railPoint(k),doubleTrack);
}
function drawReserved(){const g=layers.reserved,keep=new Set();for(const t of trains){if(t.phase!=='moving'||!t.segments.length)continue;
  if(!t.reservedArt||t.reservedArt.leg!==t.segments){const d=LGRail.track(new Set(t.segments),new Set([t.a.k,t.b.k]),railPoint);t.reservedArt={leg:t.segments,el:E('path',{d,fill:'none',stroke:t.color,'stroke-width':13,'stroke-opacity':.27,'stroke-linecap':'round','stroke-linejoin':'round'},g)};}
  keep.add(t.reservedArt.el);if(t.reservedArt.el.parentNode!==g)g.append(t.reservedArt.el);
 }for(const node of [...g.children])if(!keep.has(node))node.remove();}
function reserveLeg(t,path){
 locksDirty=true;
 t.path=path;t.segments=[];t.locks=[];
 function lock(map,key,lane,value){
  if(!map.has(key))map.set(key,new Map());
  map.get(key).set(lane,value);
  t.locks.push([map,key,lane]);
 }
 for(let i=0;i<path.length;i++){
  const k=path[i],from=path[i-1],to=path[i+1];
  lock(reservedNodes,k,from&&to?from+'>'+to:'*',{from,to});
  if(!from)continue;
  const e=edge(from,k);
  lock(reservations,e,doubleTrack.has(e)?from:'*',t);
  t.segments.push(e);
 }
}
function applyCost(oldKind,newKind,wet){
 if(free)return true;
 const code=wasm.construction(oldKind,newKind,wet,railBudget,bridgeBudget,expressBudget);
 if(code<0){
  say(['','Недостаточно рельсов для этого участка.','Мостовые участки закончились. Найдите обход или выберите улучшение.','Скоростные участки закончились. Выберите улучшение на следующей неделе.'][-code]);
  return false;
 }
 [railBudget,bridgeBudget,expressBudget]=LV.out;
 return true;
}
function removeEdge(e){
 if(!edges.delete(e))return false;
 railBitmap.changed(e);
 invalidateNetwork(e);pendingErase.delete(e);
 const fast=express.delete(e),wide=doubleTrack.delete(e);
 if(!free)applyCost(wide?3:fast?2:1,0,bridge(...e.split('|').map(pos)));
 return true;
}
function releaseLeg(t){
 locksDirty=true;wasm.motion_free(t.motion.id);t.motion=null;
 for(const [map,key,lane] of t.locks){
  const lanes=map.get(key);
  lanes?.delete(lane);
  if(!lanes?.size)map.delete(key);
 }
 t.locks=[];t.segments=[];
 if(finishPendingErase())drawRails();
}
function finishPendingErase(){
 let changed=false;
 for(const e of pendingErase)if(!reservations.has(e)&&!e.split('|').some(k=>reservedNodes.has(k)))changed=removeEdge(e)||changed;
 return changed;
}
function startReturn(t){const path=route(t.b.k,t.a.k);if(!path||reservedNodes.has(t.b.k))return false;reserveLeg(t,path);t.motion=siteMotion(path,t.b,t.a);t.distance=0;t.velocity=0;t.returning=true;t.phase='moving';t.wait=0;drawReserved();return true}
function createTrain(a,b,path){
 const cargo=recipes[a.type].out,color=colors[a.type],motion=siteMotion(path,a,b),amount=wasm.depart(a.index,b.index,motion.length,time);
 if(!amount){wasm.motion_free(motion.id);return}
 const t={a,b,path,motion,distance:0,span:CAR_GAP*amount,returning:false,cargo,color,amount,segments:[],cars:[],loads:[],dwell:0,phase:'moving'};

 reserveLeg(t,path);dockLocks.set(a.k,t);dockLocks.set(b.k,t);

 mountTrain(t);
 drawReserved();
}
function mountTrain(t){
 t.cars=[];t.loads=[];
 t.g=E('g',{class:'lg-consist'},layers.trains);
 for(let i=0;i<=t.amount;i++){
  const cg=E('g',{},t.g);t.cars.push(cg);
   E('rect',{x:-9.6,y:-4.7,width:19.2,height:9.4,rx:2.6,fill:t.color,'fill-opacity':i?.78:1,stroke:'var(--lg-bed)','stroke-width':.9},cg);
  E('rect',{x:-7.8,y:-3.1,width:15.6,height:6.2,rx:1.9,fill:'rgba(255,255,255,.12)'},cg);
  if(!i){E('rect',{x:2.2,y:-3.2,width:5.6,height:6.4,rx:1.2,fill:'var(--lg-cab)'},cg);E('rect',{x:-6.8,y:-2,width:4.2,height:4,rx:1,fill:'rgba(255,255,255,.16)'},cg);E('circle',{cx:8.3,cy:0,r:1.2,fill:'#ffe8b0'},cg)}
   else {t.loads.push(E('rect',{x:-5.4,y:-2.6,width:10.8,height:5.2,rx:1.2,fill:'var(--lg-cab)',opacity:t.returning||t.phase!=='moving'?.12:.82},cg));}
 }
 trains.push(t);renderTrain(t);
}
function dispatch(){
 for(const t of trains)if(t.phase==='return-wait')startReturn(t);
 if(trains.length>=fleet)return;
 syncNetwork();
 let busy=0;
 for(const s of sites)if(dockLocks.has(s.k))busy|=1<<s.index;
 const count=wasm.dispatch(time,busy);
 for(let i=0;i<count&&trains.length<fleet;i++){
  const job=wasm.job(i),a=sites[job>>8],b=sites[job&255];
  if(dockLocks.has(a.k)||dockLocks.has(b.k))continue;
  const path=route(a.k,b.k);
  if(path)createTrain(a,b,path);
 }
}
function renderTrain(t){
 for(let i=0;i<t.cars.length;i++){
  const d=t.distance-i*CAR_GAP,c=t.cars[i];
  if(t.phase!=='moving'||d<27||d>t.motion.length-27){setAttr(c,'visibility','hidden');continue}
  wasm.motion_pose(t.motion.id,d,true);const view=LV.out,x=view[0],y=view[1],ang=view[2];
  setAttr(c,'visibility','visible');setAttr(c,'transform',`translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${ang.toFixed(2)})`);
 }
}
function expressAt(t){return express.size>0&&express.has(LGRail.edgeAt(t.motion,t.distance))}
function announceUpgrades(){
 let mask=wasm.changed_sites();
 while(mask){
  const i=31-Math.clz32(mask&-mask),s=sites[i];
  say(s.name+' · '+tierNames[s.tier]);
  mask&=mask-1;
 }
}
function unloadTrain(train){
 const {a,b,amount,cargo}=train;
 const points=wasm.unload(a.index,b.index,amount,time,scenario==='legacy');
 if(recipes[b.type].out)totalOre+=amount;else totalGoods+=amount;
 delivered+=points;
 if(!free&&delivered>best){best=delivered;LVStorage.write('lv-logistics-best',best)}
 say(`${a.name} → ${b.name}: ${cargoNames[cargo]} ×${amount}${points?' · +'+points:''}`);
 announceUpgrades();
 train.phase='unload';train.dwell=.9;
 for(const load of train.loads)load.setAttribute('opacity','.12');
 renderTrain(train);
}
function retireTrain(train,index){
 dockLocks.delete(train.a.k);dockLocks.delete(train.b.k);train.g.remove();trains.splice(index,1);
}
function move(dt){
 for(let index=trains.length-1;index>=0;index--){
  const t=trains[index];
  if(t.phase==='return-wait'){
   t.wait=(t.wait||0)+dt;
   if(t.wait>6&&!isConnected(t.b.k,t.a.k)){retireTrain(t,index);say('Порожний состав вернулся в резерв. Обратный путь разобран.')}
   continue;
  }
  if(t.phase==='unload'){t.dwell-=dt;if(t.dwell<=0)t.phase='return-wait';continue}
  const arrived=wasm.freight_step(t.distance,t.velocity??22,t.motion.length+t.span,dt,expressAt(t));
  t.distance=LV.out[0];t.velocity=LV.out[1];
  if(arrived){
   releaseLeg(t);drawReserved();
   if(t.returning)retireTrain(t,index);else unloadTrain(t);
  }
 }
}
function tick(dt){
 const events=wasm.tick(dt,event,next,free,nextWeek);
 time=LV.out[0];
 if(events&1)expand();
 const lost=wasm.produce(dt,time,week,free);
 announceUpgrades();
 if(lost>=0){finish(sites[lost]);return}
 move(dt);
 if(events&2)dispatch();
 if(events&4)offerUpgrade();
}
function available(tool){
 const unlock=LGScenarios.scenarios[scenario][tool+'At'];
 return free||unlock===undefined||event>=unlock;
}
function refreshResources(){
 const vals=[['lg-budget-rail',railBudget],['lg-budget-bridge',bridgeBudget],['lg-budget-express',expressBudget],['lg-budget-double',Math.floor(railBudget/2)]];
 for(const [id,v] of vals){
  setText($(id),free?'∞':v);$(id).classList.toggle('lg-empty',!free&&v===0);
 }
 for(const [kind,name,shortcut] of [['express','Скоростная',2],['double','Двухпутная',3]]){
  const button=$('lg-'+kind),locked=!available(kind),unlock=LGScenarios.scenarios[scenario][kind+'At'];
  button.disabled=locked;
  button.title=locked?`${name} · откроется на этапе ${unlock}`:`${name} · ${shortcut}`;
 }
}
function showNotice(kind,title,desc,choices){setHover(null);notice=kind;running=false;end();$('lg-notice-kicker').textContent=kind==='upgrade'?'РАЗВИТИЕ РЕГИОНА':'ИТОГ ПАРТИИ';$('lg-notice-title').textContent=title;$('lg-notice-text').textContent=desc;const actions=$('lg-notice-actions');actions.replaceChildren();for(const c of choices){const b=document.createElement('button'),name=document.createElement('strong'),detail=document.createElement('span'),symbol=document.createElement('i'),copy=document.createElement('div');symbol.className='lg-upgrade-icon';symbol.setAttribute('aria-hidden','true');
 const icon=E('svg',{viewBox:'0 0 24 24'},symbol);
 E('use',{href:'#ui-'+c.icon},icon);name.textContent=c.name;detail.textContent=c.detail;copy.append(name,detail);b.append(symbol,copy);b.onclick=c.apply;actions.append(b)}$('lg-notice').hidden=false;refresh();if(!pane.hidden)$('lg-notice-title').focus()}
function closeNotice(){notice=null;$('lg-notice').hidden=true;refresh()}
function grant(choice){
 wasm.reward(choice,railBudget,bridgeBudget,expressBudget,fleet);
 [railBudget,bridgeBudget,expressBudget,fleet]=LV.out;
}
function offerUpgrade(){week++;nextWeek+=WEEK;grant(0);showUpgrade();saveNow()}
function showUpgrade(){
 const choices=[
  {icon:'single',name:'Развитие путей',detail:'+10 рельсов · +2 мостовых участка'},
  {icon:'freight',name:'Подвижной состав',detail:fleet<12?'+1 поезд · +2 рельса · +1 мост':'+6 рельсов · +2 моста'},
  {icon:'fast',name:'Скоростная магистраль',detail:'+6 скоростных участков · +3 рельса · +1 мост'}
 ];
 choices.forEach((choice,i)=>choice.apply=()=>{
  grant(i+1);closeNotice();running=true;resetClock();refresh();
  say('Ресурсы получены. Продолжайте развитие сети.');saveNow();
 });
 showNotice('upgrade',`Неделя ${week}`, 'Вы получили 10 рельсов. Выберите одно дополнительное улучшение сети.',choices);
}
function finish(s){failed=true;failedSite=s.k;showEnd(s);saveNow()}
function showEnd(s){
 showNotice('end','Сеть перегружена',`${s.name} не справляется со спросом. Доставлено ${delivered} ед. · неделя ${week}.`,[
  {icon:'new',name:'Новая партия',detail:'Новый случайный регион',apply:()=>{newGame(scenario,false)}},
  {icon:'layout',name:'Продолжить свободно',detail:'Продолжить на той же карте',apply:()=>{
   free=true;failed=false;failedSite=null;for(const site of sites)site.overload=0;
   closeNotice();running=true;resetClock();refresh();savePreferences();saveNow();
  }}
 ]);
}
function savePreferences(){LVStorage.write('lv-logistics-settings',{free,speed:speedFactor})}
function canExtend(from,to){
 const links=neighbors(...pos(from)).map(p=>key(...p)).filter(k=>{
  const segment=edge(from,k);
  return edges.has(segment)&&!pendingErase.has(segment);
 });
 return !links.length||links.some(previous=>canRailTurn(previous,from,to));
}
function buildEdge(a,b,kind='draw'){
 const A=pos(a),B=pos(b);
 if(!valid(...A)||!valid(...B)||!A.every(Number.isInteger)||!B.every(Number.isInteger)||!neighbors(...A).some(([x,y])=>x===B[0]&&y===B[1]))return false;
 const e=edge(a,b),exists=edges.has(e);
 const same=kind==='draw'||kind==='express'&&express.has(e)||kind==='double'&&doubleTrack.has(e);
 if(exists&&(same||pendingErase.has(e))){
  const changed=pendingErase.delete(e);if(changed)invalidateNetwork(e);return changed;
 }
 if(reservedNodes.has(a)||reservedNodes.has(b)){say('Участок занят составом. Дождитесь его освобождения.');return false}
 if(hex()&&!exists&&(!canExtend(a,b)||!canExtend(b,a))){rejectTurn(a,b);return false}
 if(!exists&&sites.some(s=>buildingCells(s.x,s.y).some(k=>k===a||k===b))){
  say('Зона здания. Подключите путь сбоку или снизу к круглому входу.');return false;
 }
 const wet=!exists&&bridge(A,B);
 const old=!exists?0:doubleTrack.has(e)?3:express.has(e)?2:1;
 if(!applyCost(old,kind==='double'?3:kind==='express'?2:1,wet))return false;
 edges.add(e);railBitmap.changed(e);
 if(kind==='express')express.add(e);else express.delete(e);
 if(kind==='double')doubleTrack.add(e);else doubleTrack.delete(e);
 invalidateNetwork(e);
 return true;
}

function resetClock(){wasm.reset_clock(2);RL.wake()}
function frame(ts){
 if(!world||generating)return false;
 const active=running&&!notice&&!failed;
 const flags=wasm.frame(2,ts,active,speedFactor,0);
 const frameData=LV.out,dt=frameData[0],steps=frameData[1],step=frameData[2],ease=reduced?1:frameData[3];
 if(active){
  for(let i=0;i<steps&&!notice&&!failed;i++)tick(step);
  for(const t of trains)renderTrain(t);
  if(running&&dt>0)queueSave();
 }
 let changed=false;
 for(let i=0;i<4;i++){
  if(camera[i]===target[i])continue;
  if(Math.abs(camera[i]-target[i])>.02)camera[i]+=(target[i]-camera[i])*ease;
  else camera[i]=target[i];
  changed=true;
 }
 if(changed)LVMapZoom.base(map,camera);
 if(flags&2)refresh();
 return running||changed;
}
function cell(ev){const m=map.getScreenCTM();if(!m)return null;const p=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(m.inverse()),[x,y]=LGLattice.nearest(p.x/S,p.y/S,hex());return valid(x,y)?[x,y]:null}
function eraseAt(p){const k=key(...p);let blocked=false,changed=false;for(const neighbor of neighbors(...p)){const e=edge(k,key(...neighbor));if(!edges.has(e))continue;if(reservations.has(e)||e.split('|').some(k=>reservedNodes.has(k))){if(!pendingErase.has(e)){pendingErase.add(e);invalidateNetwork(e);changed=true}blocked=true;continue}changed=removeEdge(e)||changed}if(blocked)say('Демонтаж запланирован. Поезд освободит путь, затем ресурсы вернутся.');return changed}
function upgradeEdge(a,b){return edges.has(edge(a,b))&&buildEdge(a,b,'express')}
let editFrame=0,edited=false;
function flushEdit(){if(editFrame){cancelAnimationFrame(editFrame);editFrame=0;drawRails()}}
function scheduleEdit(){
 edited=true;queueSave();
 if(!editFrame)editFrame=requestAnimationFrame(()=>{editFrame=0;drawRails()});
}
let strokeFrom=null,turnFeedback;
function rejectTurn(a,b){
 const path=$('lg-invalid-turn');
 path.setAttribute('d',`M${railPoint(a).join(' ')}L${railPoint(b).join(' ')}`);
 path.setAttribute('visibility','visible');say(turnHint);
 clearTimeout(turnFeedback);
 turnFeedback=setTimeout(()=>path.setAttribute('visibility','hidden'),700);
}
function strokeTo(p){
 if(!p){lastCell=null;strokeFrom=null;return}
 if(!lastCell){lastCell=p;if(drag==='erase'&&eraseAt(p))scheduleEdit();return}
 let [x,y]=lastCell,changed=false;
 while(x!==p[0]||y!==p[1]){
  const a=key(x,y);
  if(hex()){
   const [px,py]=gridPoint(...p);
   const distance=([nx,ny])=>{const [u,v]=gridPoint(nx,ny);return Math.abs(u-px)+Math.abs(v-py)};
   [x,y]=neighbors(x,y).filter(([nx,ny])=>valid(nx,ny)).sort((a,b)=>distance(a)-distance(b))[0];
  }else if(Math.abs(p[0]-x)>=Math.abs(p[1]-y)&&x!==p[0])x+=Math.sign(p[0]-x);else y+=Math.sign(p[1]-y);
  const b=key(x,y);
  if(drag==='erase'){changed=eraseAt([x,y])||changed;continue}
  if(strokeFrom&&!canRailTurn(strokeFrom,a,b)){
   rejectTurn(a,b);lastCell=pos(a);if(changed)scheduleEdit();return;
  }
  const existed=edges.has(edge(a,b));
  if((drag==='express'&&existed?upgradeEdge(a,b):buildEdge(a,b,drag)))changed=true;
  else if(!existed){lastCell=pos(a);if(changed)scheduleEdit();return}
  $('lg-invalid-turn').setAttribute('visibility','hidden');strokeFrom=a;
 }
 lastCell=p;if(changed)scheduleEdit();
}
let activePointer=null,touchHold,queuedTouchErase=null;
function end(){
 clearTimeout(touchHold);touchHold=undefined;
 queuedTouchErase=null;
 strokeFrom=null;
 flushEdit();if(edited){edited=false;flushSave()}const pointer=activePointer;activePointer=null;drag=null;lastCell=null;
 if(pointer!==null&&map.hasPointerCapture(pointer))map.releasePointerCapture(pointer);
 map.classList.remove('lg-building');$('lg-hover').setAttribute('visibility','hidden');
}
map.addEventListener('lg-camerastart',end);
map.addEventListener('pointerdown',ev=>{
 if(!world||notice||failed||!ev.isPrimary||activePointer!==null||ev.button!==0&&ev.button!==2)return;
 ev.preventDefault();setHover(null);map.classList.add('lg-building');
 drag=ev.button===2?'erase':tool;lastCell=null;activePointer=ev.pointerId;
 map.setPointerCapture(ev.pointerId);
 const p=cell(ev);
 if(ev.pointerType==='touch'&&drag==='erase'){queuedTouchErase=lastCell=p}
 else strokeTo(p);
 if(ev.pointerType==='touch'&&p&&drag!=='erase'){
  touchHold=setTimeout(()=>{drag='erase';if(eraseAt(p))scheduleEdit()},500);
 }
});
map.addEventListener('pointermove',ev=>{
 if(notice||failed){$('lg-hover').setAttribute('visibility','hidden');return}
 const p=cell(ev);
 setAttr($('lg-hover'),'visibility',p?'visible':'hidden');
 if(p)setAttr($('lg-hover'),'transform',`translate(${railPoint(key(...p)).join(' ')})`);
 if(!drag||ev.pointerId!==activePointer)return;
 if(!p||p[0]!==lastCell?.[0]||p[1]!==lastCell?.[1]){
  clearTimeout(touchHold);touchHold=undefined;
  if(queuedTouchErase&&eraseAt(queuedTouchErase))scheduleEdit();
  queuedTouchErase=null;
 }
 strokeTo(p);
});
for(const event of ['pointerup','pointercancel','lostpointercapture'])map.addEventListener(event,ev=>{
 if(ev.pointerId!==activePointer)return;
 if(event==='pointerup'&&queuedTouchErase&&eraseAt(queuedTouchErase))scheduleEdit();
 end();
});
map.addEventListener('pointerleave',()=>{$('lg-hover').setAttribute('visibility','hidden');setHover(null)});
map.addEventListener('contextmenu',e=>e.preventDefault());
window.addEventListener('blur',end);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){end();resetClock();}
 else if(!pane.hidden&&world)resumeMap();
});
let saveTimer, savedAt=0;
function queueSave(){saveTimer??=setTimeout(saveNow,2000)}
function saveNow(){
 clearTimeout(saveTimer);saveTimer=undefined;
 savedAt=Math.max(Date.now(),savedAt+1);
 LVStorage.saveGame(LGSnapshot.create({
  savedAt, scenario, seed:world.seed, randomState:world.random.state(), placementSalt:mapPlacementSalt,
  level,event,time,next,week,nextWeek,fleet,free,speedFactor,railBudget,bridgeBudget,expressBudget,
  delivered,totalOre,totalGoods,best,notice,failedSite,status,sites,trains,
  edges:[...edges],express:[...express],doubleTrack:[...doubleTrack],pendingErase:[...pendingErase]
 }));
}
function flushSave(){if(saveTimer!==undefined)saveNow()}
function restore(data,prepared){
 ({savedAt,level,event,time,next,week,nextWeek,fleet,free,railBudget,bridgeBudget,expressBudget,
   delivered,totalOre,totalGoods,failedSite}=data);
 running=false;
 failed=data.notice==='end';
 best=Math.max(best,Number(data.best)||0);
 if(![1,2,3].includes(preferences?.speed)&&[1,2,3].includes(data.speedFactor)){
  speedFactor=data.speedFactor;
  LGHud.speed(speedFactor);
 }
 mapPlacementSalt=placementSalt=data.placementSalt;
 scenario=data.scenario??'legacy';destinations=LGScenarios.industry(data.seed,scenario==='legacy');
 world=LGWorld.create(data.seed,scenario,prepared);
 world.random.restore(data.randomState);
 bridgeCache.clear();
 edges=new Set(data.edges);
 for(const e of data.express)express.add(e);
 for(const e of data.doubleTrack)doubleTrack.add(e);
 for(const e of data.pendingErase)pendingErase.add(e);
 for(const site of data.sites){
  const restored=addSite(site.type,site.x,site.y);
  for(const field of LV.siteFields)if(site[field]!==undefined)restored[field]=site[field];
 }
 invalidateNetwork();
 const sitesByKey=new Map(sites.map(s=>[s.k,s]));
 let returned=false;
 for(const train of data.trains){
  const a=sitesByKey.get(train.a),b=sitesByKey.get(train.b);
  if(hex()&&train.phase==='moving'&&train.path.slice(2).some((to,i)=>!canRailTurn(train.path[i],train.path[i+1],to))){
   if(!train.returning){a.stock+=train.amount;b.incoming-=train.amount}
   returned=true;
   continue;
  }
  const t={...train,a,b,cargo:recipes[a.type].out,color:colors[a.type],span:CAR_GAP*train.amount,segments:[]};
  dockLocks.set(a.k,t);dockLocks.set(b.k,t);
  if(t.phase==='moving'){
   reserveLeg(t,t.path);
   t.motion=t.returning?siteMotion(t.path,b,a):siteMotion(t.path,a,b);
  }
  mountTrain(t);
 }
 if(returned)finishPendingErase();
 displayRegion();
 say(returned?'Составы с крутых поворотов вернулись в резерв. Проложите обход.':typeof data.status==='string'?data.status:'Партия восстановлена.');
 if(data.notice==='upgrade')showUpgrade();
 else if(failed)showEnd(sitesByKey.get(failedSite));
 else refresh();
 // Reconcile a newer local backup after an interrupted IndexedDB write.
 saveNow();
}

const guide=$('lg-guide');
let guideResume=false;
function openGuide(){
 guideResume=running&&!notice&&!failed;running=false;end();setHover(null);refresh();guide.showModal();
 $('lg-guide-content').scrollTop=0;$('lg-guide-close').focus();
}
$('lg-guide-close').onclick=() => guide.close();
$('lg-guide-done').onclick=() => guide.close();
guide.addEventListener('close',()=>{
 if(guideResume&&!notice&&!failed)running=true;
 guideResume=false;resetClock();refresh();$('lg-menu').querySelector('summary').focus();
});
const modes=$('lg-modes');
let resumeModes=false;
function openModes(){
 resumeModes=running;

 running=false;end();flushSave();
 $('lg-free').checked=free;
 $('lg-modes-cancel').hidden=!world;
 modes.showModal();
}
$('lg-modes-cancel').onclick=()=>modes.close();
modes.addEventListener('cancel',event=>{if(!world||generating)event.preventDefault()});
modes.addEventListener('close',()=>{
 if(world&&resumeModes&&!notice&&!failed){running=true;resetClock();refresh()}
 if(world&&!pane.hidden){
  $('lg-play').focus();
 }
});
let generating=false;
async function prepareRegion(seed,mode,apply){
 generating=true;
 const stage=$('lg-stage'),title=$('lg-modes-title');
 stage.inert=true;
 const preparing=$('lg-preparing');
 if(modes.open){
  title.textContent='Создаём регион…';
  modes.setAttribute('aria-busy','true');
  for(const el of modes.querySelectorAll('button,input'))el.disabled=true;
 }else preparing.hidden=false;
 try{
  const prepared=await LGPrepare(seed,mode);
  apply(prepared);
  await railBitmap.ready();
  if(modes.open)modes.close();
 }finally{
  generating=false;preparing.hidden=true;
  modes.removeAttribute('aria-busy');
  title.textContent='Выберите сценарий';
  for(const el of modes.querySelectorAll('button,input'))el.disabled=false;
  stage.inert=!world;resetClock();
 }
}
function newGame(mode,sandbox){
 if(generating)return;
 resumeModes=false;
 const seed=Math.floor(Math.random()*2147483647);
 return prepareRegion(seed,mode,prepared=>{
  scenario=mode;free=sandbox;
  reset(seed,0,prepared);savePreferences();
 });
}
for(const button of modes.querySelectorAll('[data-lg-scenario]')){
 button.addEventListener('click',()=>newGame(button.dataset.lgScenario,$('lg-free').checked));
}
function setTool(value){if(available(value)){tool=value;LGHud.tool(value)}}
LGHud.bind({
 toggle(){if(!world||notice||failed)return;running=!running;resetClock();refresh();if(!running)flushSave()},
 openModes, setTool, openGuide,
 setSpeed(value){speedFactor=value;LGHud.speed(value);savePreferences();queueSave()}
});
LGHud.speed(speedFactor);

let loading;
tabs[2].addEventListener('click',()=>{
 end();$('sim-preset').hidden=true;$('sim-build').hidden=true;pane.hidden=false;
 document.documentElement.classList.add('lg-mode');
 for(const tab of tabs){tab.classList.toggle('on',tab===tabs[2]);tab.setAttribute('aria-selected',String(tab===tabs[2]))}
 if(!world){
  loading??=LVStorage.loadGame(data=>LGSnapshot.valid(data,recipes)).then(async data=>{
   if(data)await prepareRegion(data.seed,data.scenario??'legacy',prepared=>restore(data,prepared));
   else if(!pane.hidden)openModes();
   if(notice&&!pane.hidden)$('lg-notice-title').focus();
  });
 }else{resumeMap();refresh()}
});
for(const tab of tabs.slice(0,2))tab.addEventListener('click',()=>{
 end();flushSave();setHover(null);pane.hidden=true;tabs[2].classList.remove('on');
 tabs[2].setAttribute('aria-selected','false');document.documentElement.classList.remove('lg-mode');
 resetClock();
});
window.addEventListener('pagehide',flushSave);
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushSave()});
let paletteChanged=false;
function resumeMap(){
 if(pane.hidden||document.hidden||!target)return;
 if(paletteChanged){
  paletteChanged=false;
  terrainBitmap.invalidate(terrainBounds);
  railBitmap.theme();drawRails(true);
 }else terrainBitmap.resume();
}
new MutationObserver(()=>{
 if(target){paletteChanged=true;resumeMap()}
}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
setTool('draw');$('lg-hover').setAttribute('visibility','hidden');RL.frameLoop(pane,frame,resetClock);
})();
