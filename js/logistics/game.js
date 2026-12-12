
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
