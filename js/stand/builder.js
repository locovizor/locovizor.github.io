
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
  const QL=25*Math.PI/2;
  const LOOK=120,STEP=2,GAP=10,TRAILN=MAX_CARS*GAP+16;
  const tailLen=tr=>(tr.len-1)*GAP+12;
  const effAcc=tr=>68/(1+(tr.len-1)*0.11);
  const effDec=tr=>190/(1+(tr.len-1)*0.08);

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
  function route(cell,f){
    if(!cell.op[f])return -2;
    const options=cell.switchable?[cell.pairs[cell.st]]:cell.pairs;
    const pair=options.find(link=>link.includes(f));
    if(pair)return pair[0]===f?pair[1]:pair[0];
    return cell.switchable&&cell.pairs.some(link=>link.includes(f))?-2:-1;
  }
  function plen(f,t){if(hex)return hexGrid.curve(f,t).length;return f<0||t<0?25:(t===opposite(f)?CS:QL)}
  function lpt(f,t,u){
    if(hex)return hexGrid.sample(f,t,u);
    let k,dx,dy;
    if(f<0){k=Math.min(1,u/25);return{x:25+(MX[t]-25)*k,y:25+(MY[t]-25)*k,a:Math.atan2(MY[t]-25,MX[t]-25)*180/Math.PI}}
    if(t<0){k=Math.min(1,u/25);return{x:MX[f]+(25-MX[f])*k,y:MY[f]+(25-MY[f])*k,a:Math.atan2(25-MY[f],25-MX[f])*180/Math.PI}}
    if(t===opposite(f)){k=Math.min(1,u/CS);dx=MX[t]-MX[f];dy=MY[t]-MY[f];return{x:MX[f]+dx*k,y:MY[f]+dy*k,a:Math.atan2(dy,dx)*180/Math.PI}}
    const cx=(f===1||t===1)?CS:0,cy=(f===2||t===2)?CS:0;
    const a0=Math.atan2(MY[f]-cy,MX[f]-cx),a1=Math.atan2(MY[t]-cy,MX[t]-cx);let d=a1-a0;
    while(d>Math.PI)d-=2*Math.PI;
    while(d<=-Math.PI)d+=2*Math.PI;
    const ang=a0+d*Math.min(1,u/QL),sg=d>0?1:-1;
    return{x:cx+25*Math.cos(ang),y:cy+25*Math.sin(ang),a:(ang+sg*Math.PI/2)*180/Math.PI};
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
  function trackDetails(r,c,from,to){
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
    return {ties,rails,double};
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
  let simT=0,uiT=1,stuckT=0,dlShown=false;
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
    cells=[];swList=[];
    for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){
      const k=r*COLS+c;
      const op=[...dirs()].map(s=>has(r,c,s)),open=[...dirs()].filter(s=>op[s]),deg=open.length;
      const pairs=trackPairs(open),switchable=isSwitch(open,pairs);
      const ce={r,c,k,op,deg,pairs,switchable,st:0,num:0,mk:null,btn:null};
      if(switchable){
        ce.st=(swSt[k]||0)%pairs.length;ce.num=swList.length+1;swList.push(ce);
      }
      cells[k]=ce;
    }
    drawTrack();
  }
  function swText(ce){const pr=ce.pairs[ce.st];return NAMES[pr[0]]+'–'+NAMES[pr[1]]}
  function drawTrack(){
    let dAll='',dBuf='',ties='',single='',parallel='',wide='';
    gBlk.textContent='';blkEls=[];total=0;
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
      blkEls.push({k:ce.k,el:svgEl('path',{d:dd,'class':'blk'},gBlk)});
    }
    bedP.setAttribute('d',dAll);doubleBed.setAttribute('d',wide);tieP.setAttribute('d',ties);clP.setAttribute('d',single);doubleP.setAttribute('d',parallel);bufP.setAttribute('d',dBuf);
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
    let u=st.u+ds;
    for(let g=0;g<8;g++){
      const L=plen(st.f,st.t);
      if(st.t<0){if(u>=L){st.u=L;return 1}st.u=u;return 0}
      if(u<L){st.u=u;return 0}
      const nr=st.r+DY[st.t],nc=st.c+DX[st.t];
      if(nr<0||nc<0||nr>=ROWS||nc>=COLS){st.u=L;return 1}
      const nf=opposite(st.t),nt=route(cells[nr*COLS+nc],nf);
      if(nt===-2){st.u=L;return 2}
      u-=L;st.r=nr;st.c=nc;st.f=nf;st.t=nt;
    }
    st.u=u;return 0;
  }
  function back(st,ds){
    let u=st.u-ds;
    for(let g=0;g<8;g++){
      if(u>=0){st.u=u;return true}
      if(st.f<0)return false;
      const pr=st.r+DY[st.f],pc=st.c+DX[st.f];
      if(pr<0||pc<0||pr>=ROWS||pc>=COLS)return false;
      const pt=opposite(st.f),pcell=cells[pr*COLS+pc];let pf=-1;
      for(const s of dirs())if(s!==pt&&pcell.op[s]&&route(pcell,s)===pt){pf=s;break}
      if(pf<0)return false;
      st.r=pr;st.c=pc;st.f=pf;st.t=pt;u+=plen(pf,pt);
    }
    return false;
  }
  const occ=tr=>{const o={},a=tr.trail,n=a.length,tl=tailLen(tr);for(let i=Math.max(0,n-tl);i<n;i++)o[a[i].k]=1;return o};
  function pushTrail(tr){const p=gsample(tr.st),last=tr.trail[tr.trail.length-1];
    if(last&&Math.hypot(p.x-last.x,p.y-last.y)<1e-6)return false;
    tr.trail.push(p);if(tr.trail.length>TRAILN)tr.trail.shift();recovery.record(tr);return true;
  }
  function blocked(i,k,occs,plans){
    if(obstacleB&&obstacleB.k===k)return true;
    for(let j=0;j<trains.length;j++){
      if(j===i)continue;
      if(occs[j][k])return true;
      if(j<i&&plans[j]&&plans[j].claims[k])return true;
    }
    return false;
  }
  function plan(i,occs,plans){
    const tr=trains[i],st={...tr.st},claims={};
    const res={db:Infinity,bk:-1,dt:Infinity,why:'',claims};
    const fraction=tr.acc||0;
    let d=0;
    const maxLook=LOOK+(tr.len-1)*10;
    for(let guard=0;guard<64&&d<maxLook;guard++){
      const k=st.r*COLS+st.c;
      if((occs[i][k]?((obstacleB&&obstacleB.k===k)||occs.some((o,j)=>j!==i&&o[k])):blocked(i,k,occs,plans))){res.db=Math.max(0,d-fraction);res.bk=k;break;}
      claims[k]=1;
      const remaining=Math.max(0,plen(st.f,st.t)-st.u);
      if(d+remaining>maxLook)break;
      d+=remaining;
      if(st.t<0){res.dt=Math.max(0,d-fraction);res.why='тупик';break;}
      const nr=st.r+DY[st.t],nc=st.c+DX[st.t],nf=opposite(st.t);
      if(nr<0||nc<0||nr>=ROWS||nc>=COLS){res.dt=Math.max(0,d-fraction);res.why='тупик';break;}
      const nt=route(cells[nr*COLS+nc],nf);
      if(nt===-2){res.dt=Math.max(0,d-fraction);res.why='стрелка';break;}
      st.r=nr;st.c=nc;st.f=nf;st.t=nt;st.u=0;
    }
    return res;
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
  function clearanceB(i,occs,d){
    const st={...trains[i].st},own=occs[i];const max=d+220;
    for(let x=STEP;x<=max;x+=STEP){
      const rc=adv(st,STEP);if(rc)return {distance:x,dead:rc===1};
      const k=st.r*COLS+st.c;if((obstacleB&&obstacleB.k===k)||(!own[k]&&blocked(i,k,occs,[])))return {distance:x,dead:false};
    }
    return {distance:max,dead:false};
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
        const p=clearanceB(i,occs,d);candidates.push({state,score:p.distance-(p.dead?70:0),distance:p.distance,dead:p.dead});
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
  function escapeOverlap(p,q){
    const dx=q.x-p.x,dy=q.y-p.y;if(dx*dx+dy*dy>24*24)return 0;
    const a=p.a*Math.PI/180,b=q.a*Math.PI/180,ax=Math.cos(a),ay=Math.sin(a),bx=Math.cos(b),by=Math.sin(b);
    let depth=Infinity;
    for(const [x,y] of [[ax,ay],[-ay,ax],[bx,by],[-by,bx]]){
      const r=9*Math.abs(x*ax+y*ay)+4.5*Math.abs(-x*ay+y*ax)+9*Math.abs(x*bx+y*by)+4.5*Math.abs(-x*by+y*bx);
      depth=Math.min(depth,r-Math.abs(dx*x+dy*y));if(depth<=0)return 0;
    }return depth;
  }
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
    autoDispatchB(dt,occs);
    for(let i=0;i<n;i++)plans[i]=plan(i,occs,plans);
    for(let i=0;i<n;i++){
      const tr=trains[i],pl=plans[i],dec=effDec(tr),acc=effAcc(tr);
      const lim=Math.min(pl.db,pl.dt);
      const vAll=Math.min(tr.vmax,Math.sqrt(2*dec*0.7*Math.max(0,lim-12)));
      const want=tr.speed/100*tr.vmax;
      const wait=lim<Infinity&&vAll<3&&want>0;
      const vT=Math.min(want,vAll);
      const oldV=tr.v;
      if(tr.v<vT)tr.v=Math.min(vT,tr.v+acc*dt);else tr.v=Math.max(vT,tr.v-dec*dt);
      let why='';
      if(wait)why=(lim===pl.dt)?(pl.why==='тупик'?'впереди тупик':'стрелка закрыта'):(obstacleB&&pl.bk===obstacleB.k?'помеха на пути':lab(pl.bk)+' занят');
      if(wait&&!tr.wait)log(tr.name+' остановлен: '+why);
      if(!wait&&tr.wait)log(tr.name+' продолжил движение');
      tr.wait=wait;tr.why=why;tr.by=-1;
      if(wait&&lim!==pl.dt&&pl.bk>=0)for(let jj=0;jj<n;jj++)if(jj!==i&&occs[jj][pl.bk]){tr.by=jj;break}
      tr.acc+=(oldV+tr.v)*.5*dt;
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
    last=0;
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
  function refreshEdit(){markCustom();rebuild();hideAlert();ui();}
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
  cModeBtn.addEventListener('click',()=>{if(mode==='build')tryRun();else setMode('build')});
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
  let last=0,idleUntil=0,themeSeen='',wasRunning=false;
  function resetClock(){last=0;idleUntil=0;themeSeen='';wasRunning=false;}
  function frame(ts){
    const dt=last?Math.min(.075,Math.max(0,(ts-last)/1000)):0;last=ts;
    const running=mode==='run'&&!transport.paused,theme=document.documentElement.dataset.theme;
    if(running){const steps=Math.max(1,Math.ceil(dt/(1/60)));for(let j=0;j<steps;j++)update(dt/steps);idleUntil=ts+1000;}
    if(mode==='run'&&(running||wasRunning||theme!==themeSeen||ts<idleUntil)){draw(dt);themeSeen=theme;}
    uiT+=dt;if((wasRunning&&!running)||uiT>.2){uiT=0;if(running||wasRunning)ui();}wasRunning=running;
  }

  drawGrid();loadSample();rebuild();setTool('draw');setMode('build');cCvBtn.click();
  RL.frameLoop(simB,frame,resetClock);
})();

