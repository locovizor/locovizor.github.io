
(()=>{
'use strict';
const $=id=>document.getElementById(id), map=$('lg-map'), pane=$('sim-logistics'), tabs=['tab-preset','tab-build','tab-logistics'].map($), layers={terrain:$('lg-terrain'),rails:$('lg-rails'),reserved:$('lg-reserved'),sites:$('lg-sites'),trains:$('lg-trains')};
const NS='http://www.w3.org/2000/svg', S=LGWorld.S, MAX=LGWorld.MAX, interval=30, LAST_EVENT=23, colors={mine:'var(--lg-ore)',factory:'var(--lg-goods)',port:'var(--lg-port)',forest:'var(--lg-wood)',mill:'var(--lg-planks)',town:'var(--lg-town)',farm:'var(--lg-grain)',food:'var(--lg-food)',market:'var(--lg-market)'}, names={mine:'Шахта',factory:'Металлозавод',port:'Порт',forest:'Лесозаготовка',mill:'Лесопилка',town:'Стройбаза',farm:'Ферма',food:'Пищекомбинат',market:'Рынок'}, recipes={mine:{out:'ore',to:'factory',sec:4},factory:{in:'ore',out:'goods',to:'port',sec:2.5},port:{in:'goods'},forest:{out:'wood',to:'mill',sec:4.5},mill:{in:'wood',out:'planks',to:'town',sec:3},town:{in:'planks'},farm:{out:'grain',to:'food',sec:5},food:{in:'grain',out:'food',to:'market',sec:3.2},market:{in:'food'}}, cargoNames={ore:'руда',goods:'металлопродукция',wood:'древесина',planks:'стройматериалы',grain:'зерно',food:'продукты'};
const E=(tag,attrs={},parent)=>{const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(parent)parent.append(e);return e};
const key=(x,y)=>`${x},${y}`, pos=k=>k.split(',').map(Number), edge=(a,b)=>[a,b].sort().join('|'), clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
let level=0, event=0, bounds, camera, target, sites=[], edges=new Set(), trains=[], reservations=new Map(), reservedNodes=new Map(), time=0, next=interval, delivered=0, totalOre=0, totalGoods=0, running=false, last=0, uiTime=0, dispatchTime=0, tool='draw', drag=null, lastCell=null, status='', world=null, fleet=4;
const WEEK=60, OVERLOAD=28, LIMIT=8, START_RAIL=28, START_BRIDGE=5, START_EXPRESS=4, WEEKLY_RAIL=10; const pendingErase=new Set(), express=new Set(); let expressBudget=START_EXPRESS; let free=false, railBudget=START_RAIL, bridgeBudget=START_BRIDGE, week=1, nextWeek=WEEK, speedFactor=1, notice=null, failed=false, best=0, traffic={waiting:0,unlinked:0}, dockLocks=new Map();
try{best=Number(localStorage.getItem("lv-logistics-best")||0)||0}catch(e){}
const terrainBitmap=LGCache.create(map,layers.terrain,['lg-terrain-clip']), railBitmap=LGCache.create(map,layers.rails,['lg-bridge-mask']);
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
function say(t){status=t;$('lg-event').textContent=t}
const rectFor=LGWorld.bounds;
function viewport(b){return [b.x0*S-12,b.y0*S-12,(b.x1-b.x0)*S+24,(b.y1-b.y0)*S+24]}
function setBounds(){bounds=rectFor(level);target=viewport(bounds);for(const id of ['lg-land','lg-gridfill','lg-cliprect']){const el=$(id);for(const [k,v] of Object.entries({x:target[0],y:target[1],width:target[2],height:target[3]}))el.setAttribute(k,v)}$('lg-region').textContent=String(level+1).padStart(2,'0');drawTerrain()}
function valid(x,y){return x>=bounds.x0+1&&x<=bounds.x1-1&&y>=bounds.y0+1&&y<=bounds.y1-1}
function clearLayers(){Object.values(layers).forEach(n=>n.replaceChildren())}
const water=(x,y)=>world.water(x,y);
const bridgeCache=new Map();function bridge(a,b){const k=edge(key(...a),key(...b));if(bridgeCache.has(k))return bridgeCache.get(k);let wet=false;for(let i=0;i<=16;i++){const t=i/16;if(world.distance(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t)<.14){wet=true;break}}bridgeCache.set(k,wet);return wet}
const xy=p=>p.map(n=>Math.round(n*S*100)/100).join(' '), path=(pts,close=false)=>'M'+pts.map(xy).join('L')+(close?'Z':'');
function waterShapes(parent,fill,extra=0){for(const r of world.rivers)E('path',{d:path(r.pts),stroke:fill,'stroke-width':2*r.w*S+extra*2,fill:'none','stroke-linejoin':'round','stroke-linecap':'round'},parent);for(const l of world.lakes)E('path',{d:path(l.pts,true),fill,stroke:fill,'stroke-width':extra*2,'stroke-linejoin':'round'},parent)}
function drawTerrain(){const g=layers.terrain;g.replaceChildren();const land=E('g',{},g),waterG=E('g',{},g),deco=E('g',{id:'lg-nature-objects'},g);
 const P=(parent,d,attrs)=>{if(d)E('path',{d,...attrs},parent)};
 // Continuous low-contrast terrain replaces repeated concentric halos.
 for(const t of world.terrainContours()){const fill=t.kind==='grove'?'var(--lg-fringe)':t.kind==='rock'?'var(--lg-foothill)':'var(--lg-grassland)';P(land,t.d,{fill,opacity:t.opacity,'data-terrain-field':t.kind});}
 for(const z of world.transitions){const fill=z.style==='scrub'?'var(--lg-fringe)':z.style==='heath'?'var(--lg-foothill)':'var(--lg-grassland)';P(land,path(z.pts,true),{fill,opacity:.24,'data-transition':z.style});}
 for(const z of world.zones){const pts=z.pts;P(land,path(pts,true),{fill:z.kind==='grove'?'var(--lg-grove)':z.kind==='rock'?'var(--lg-rockland)':'var(--lg-meadow)',opacity:z.kind==='rock'?.31:z.kind==='grove'?.38:.26});}
 for(const r of world.rivers)P(land,path(r.pts),{fill:'none',stroke:'var(--lg-grassland)','stroke-width':(r.w*2+1.5)*S,'stroke-linejoin':'round','stroke-linecap':'round',opacity:.46});
 waterShapes(waterG,'var(--lg-shore)',6);waterShapes(waterG,'var(--lg-bank)',2);waterShapes(waterG,'var(--lg-water)');
 for(const r of world.rivers)P(waterG,path(r.pts),{fill:'none',stroke:'var(--lg-water-2)','stroke-width':r.w*S*.96,'stroke-linecap':'round','stroke-linejoin':'round',opacity:.13});
 for(const l of world.lakes){for(const [scale,opacity] of [[.83,.24],[.61,.26]]){const inner=l.pts.map(([x,y])=>[l.x+(x-l.x)*scale,l.y+(y-l.y)*scale]);P(waterG,path(inner,true),{fill:'var(--lg-water-2)',opacity});}}
 const mask=$('lg-bridge-mask');mask.replaceChildren();const v=viewport(rectFor(MAX));for(const [k,val] of Object.entries({x:v[0]-100,y:v[1]-100,width:v[2]+200,height:v[3]+200}))mask.setAttribute(k,val);waterShapes(mask,'white',7);updateNatureClearance();terrainBitmap.invalidate(target);
}
// Every sprite component uses its real rendered contour. No group-wide culling.
function visiblePieces(d=railPath()){
 const index=LGNature.index(d),out=[];
 for(const o of world.scenery){
  if(o.x<bounds.x0-.5||o.x>bounds.x1+.5||o.y<bounds.y0-.5||o.y>bounds.y1+.5)continue;
  for(const p of LGNature.pieces(o)){
   if(p.box[0]<bounds.x0*S||p.box[2]>bounds.x1*S||p.box[1]<bounds.y0*S||p.box[3]>bounds.y1*S)continue;
   if(sites.some(s=>LGNature.siteHit(p,s)))continue;
   if(LGNature.blocked(p,index,world.distance))continue;
   out.push({o,p});
  }
 }
 return out;
}
function visibleNature(){return [...new Set(visiblePieces().map(v=>v.o))]}
function updateNatureClearance(rail=railPath()){
 const deco=$('lg-nature-objects');if(!deco||!world)return;const visible=visiblePieces(rail);
 const signature=visible.map(({o,p})=>o.id+':'+p.id).join(',');if(deco.dataset.visible===signature)return;deco.dataset.visible=signature;deco.replaceChildren();
 const P=(parent,d,attrs)=>{if(d)E('path',{d,...attrs},parent)}, d={},detail={};
 for(const {o,p} of visible){d[o.kind]=(d[o.kind]||'')+p.d+' ';if(p.detail)detail[o.kind]=(detail[o.kind]||'')+p.detail+' ';}
 for(const [kind,color] of Object.entries({pine:'--lg-forest',broad:'--lg-green',rock:'--lg-stone',bush:'--lg-green',heath:'--lg-stone'}))P(deco,d[kind],{'data-nature-kind':kind,fill:`var(${color})`,opacity:.83});
 for(const kind of ['pine','broad','rock'])P(deco,detail[kind],{fill:kind==='rock'?'var(--lg-roof)':'var(--lg-land)',opacity:kind==='rock'?.29:.22,'data-nature-detail':kind});
 for(const [kind,color,width] of [['grass','--lg-grass-stroke',1.45],['reed','--lg-forest',1.4],['flower','--lg-flower',2.5],['wave','--lg-wave',1.2]])P(deco,d[kind],{'data-nature-kind':kind,fill:'none',stroke:`var(${color})`,'stroke-width':width,'stroke-linecap':'round','stroke-linejoin':'round',opacity:kind==='wave'?.3:.8});
 terrainBitmap.invalidate(target);
}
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
function occupiedNear(x,y){return sites.some(s=>Math.abs(s.x-x)<3&&Math.abs(s.y-y)<3)||[...edges].some(e=>e.split('|').includes(key(x,y)))}
let hoverSite=null,cleanView=false;
const chains=[['mine','factory','port'],['forest','mill','town'],['farm','food','market']];
function setHover(site){
 if(site===hoverSite)return;hoverSite=site;
 const group=site&&chains.find(c=>c.includes(site.type));
 for(const v of sites){v.g.classList.toggle('lg-related',!!group&&group.includes(v.type));v.g.classList.toggle('lg-inspected',v===site)}
 updateInspect();
}
function updateInspect(){const el=$('lg-inspect');el.hidden=!hoverSite||cleanView||!!notice;if(el.hidden)return;const v=hoverSite,r=recipes[v.type];
 $('lg-inspect-name').textContent=v.name+(v.tier>1?' · II':'');$('lg-inspect-name').style.color=colors[v.type];
 $('lg-inspect-flow').textContent=[world.siteBiome(v.type,v.x,v.y),r.in?'Приём: '+cargoNames[r.in]:null,r.out?'Отправка: '+cargoNames[r.out]:null].filter(Boolean).join(' · ');
 $('lg-inspect-values').textContent=[r.in?'Заявки '+v.demand:null,r.out?'Запас '+v.stock:null,r.in?'В пути '+v.incoming:null,r.in&&r.out?'Сырьё '+v.processed:null].filter(Boolean).join(' · ');
 $('lg-inspect-state').textContent=v.overload>0&&!free?'Перегрузка: '+Math.max(0,Math.ceil(OVERLOAD-v.overload))+' с':dockLocks.has(v.k)?'Терминал занят':([...edges].some(e=>e.split('|').includes(v.k))?'Подключено к пути':'Нет подключения');
}
function addSite(type,x,y){const id=sites.filter(s=>s.type===type).length+1;const r=recipes[type],s={type,x,y,k:key(x,y),name:`${names[type]} ${id}`,stock:!r.in&&r.out?4:0,processed:0,incoming:0,production:0,lastJob:-30,lastReceive:time,demand:r.in?2:0,demandClock:0,born:time,overload:0,received:0,tier:1};
 const g=E('g',{transform:`translate(${x*S} ${y*S-9})`,class:'lg-site',tabindex:0,role:'group','aria-label':s.name+' · '+world.siteBiome(type,x,y),'data-site-type':type,'data-site-biome':world.siteBiome(type,x,y)},layers.sites);s.g=g;const art=E('g',{class:'lg-site-new'},g);icon(art,type,colors[type]);
 s.focus=E('rect',{class:'lg-site-focus',x:-35,y:-59,width:70,height:58,rx:8,fill:'none',stroke:colors[type],'stroke-width':1.4},art);
 // One row of squares for stock, one row of circles for requests. No persistent labels.
 const status=E('g',{class:'lg-status-mini'},art);s.gauge=E('rect',{x:-27,y:15,width:54,height:r.in&&r.out?17:9,rx:4,fill:'var(--lg-mini-bg)',opacity:.92},status);
 s.pins=[];s.stockPins=[];
 if(r.in)for(let i=0;i<14;i++)s.pins.push(E('circle',{cx:-23.4+i*3.6,cy:19.5,r:1.55,fill:colors[type]},status));
 if(r.out)for(let i=0;i<12;i++)s.stockPins.push(E('rect',{x:-23.5+i*4,y:r.in?25:17.6,width:3.3,height:3.8,rx:.7,fill:colors[type]},status));
 s.tierBadge=E('g',{class:'lg-tier-mark',visibility:'hidden'},art);for(const z of [24,29])E('path',{d:`M${z-2} -57l2 -3 2 3`,fill:'none',stroke:colors[type],'stroke-width':1.9,'stroke-linecap':'round'},s.tierBadge);
 s.risk=E('rect',{class:'lg-risk',x:-36,y:-60,width:72,height:60,rx:8,visibility:'hidden','pathLength':100},art);
 s.alert=E('g',{class:'lg-alert-mini',visibility:'hidden'},art);E('rect',{x:-13,y:-69,width:26,height:12,rx:4,fill:'#38292a',stroke:'var(--lg-alert)','stroke-width':.8},s.alert);s.count=E('text',{class:'lg-risk-text lg-mini-timer',x:0,y:-60},s.alert);
 g.addEventListener('pointerenter',()=>{if(!drag&&!cleanView&&!notice)setHover(s)});g.addEventListener('pointerleave',()=>{if(hoverSite===s)setHover(null)});g.addEventListener('focus',()=>{if(!drag&&!cleanView&&!notice)setHover(s)});g.addEventListener('blur',()=>{if(hoverSite===s)setHover(null)});
 sites.push(s);return s}
function railPath(){let d=LGRail.track(edges,new Set(sites.map(s=>s.k)));const g=LGRail.graph(edges);for(const site of sites){const X=site.x*S,Y=site.y*S;for(const n of g.get(site.k)||[]){const [nx,ny]=pos(n);if(ny<site.y)continue;const dx=nx-site.x,dy=ny-site.y;d+=` M${X} ${Y-16}L${X} ${Y-14}Q${X} ${Y} ${X+dx*14} ${Y+dy*14}`;}}return d;}
function drawRails(){const d=railPath();updateNatureClearance(d);layers.rails.replaceChildren();const bridgeCount=[...edges].filter(e=>bridge(...e.split('|').map(pos))).length;
 const draw=(parent,color,width,attrs={})=>E('path',{d,fill:'none',stroke:color,'stroke-width':width,'stroke-linecap':'round','stroke-linejoin':'round',...attrs},parent);
 draw(layers.rails,'var(--lg-bed)',16);if(bridgeCount){const bridgeLayer=E('g',{mask:'url(#lg-bridge-mask)'},layers.rails);draw(bridgeLayer,'var(--lg-bridge-2)',22);draw(bridgeLayer,'var(--lg-bridge)',19);draw(bridgeLayer,'var(--lg-bed)',13);}
 draw(layers.rails,'var(--lg-sleeper)',11,{'stroke-dasharray':'1.4 5.8','stroke-linecap':'butt'});draw(layers.rails,'var(--lg-track)',7.4);draw(layers.rails,'var(--lg-bed)',4.4);
 for(const [set,cls] of [[express,'lg-express-track'],[pendingErase,'lg-removal-track']]){if(!set.size)continue;const line=LGRail.overlay(edges,set,new Set(sites.map(s=>s.k)));E('path',{d:line,class:cls,fill:'none','stroke-linecap':'round','stroke-linejoin':'round'},layers.rails)}
 $('lg-railcount').textContent=`Путь: ${edges.size} · Мосты: ${bridgeCount} · Демонтаж: ${pendingErase.size}`;if(!running){traffic.unlinked=sites.filter(b=>recipes[b.type].in&&!sites.some(a=>recipes[a.type].to===b.type&&isConnected(a.k,b.k))).length;traffic.waiting=trains.filter(t=>t.phase==='return-wait').length;$('lg-traffic').textContent=`Ожидают отправления: ${traffic.waiting} · Без связи: ${traffic.unlinked}`}refreshResources();updateInspect();drawReserved();railBitmap.invalidate(target);
}
function nextExpansion(){return level<MAX&&(event+1)%4===0}
const setText=(el,v)=>{v=String(v);if(el.textContent!==v)el.textContent=v};const setAttr=(el,k,v)=>{v=String(v);if(el.getAttribute(k)!==v)el.setAttribute(k,v)};
function refresh(){
 setText($('lg-score'),delivered);setText($('lg-fleet'),`${trains.length} / ${fleet}`);setText($('lg-size'),`${bounds.x1-bounds.x0} × ${bounds.y1-bounds.y0}`);
 const complete=event>=LAST_EVENT; setText($('lg-expansion'),complete?'Регион развит':`${nextExpansion()?'Район':'Здание'} · ${Math.max(0,Math.ceil(next-time))} с`);
 $('lg-progress').style.width=(complete?100:clamp(100*(1-(next-time)/interval),0,100))+'%';setText($('lg-site-total'),sites.length);setText($('lg-demand-total'),sites.reduce((n,s)=>n+s.demand,0));
 setText($('lg-play'),failed?'Партия завершена':notice?'Выберите улучшение':running?'Пауза':'Запустить');$('lg-play').disabled=!!notice||failed;$('lg-play').classList.toggle('lg-playing',running);$('lg-live').classList.toggle('paused',!running);setText($('lg-live').lastElementChild,running?'Движение':'Пауза');
 for(const row of pane.querySelectorAll('[data-chain-types]')){const types=row.dataset.chainTypes.split(' ');const open=types.every(t=>sites.some(s=>s.type===t));row.classList.toggle('lg-chain-locked',!open);row.title=open?'Цепочка открыта':'Откроется по мере появления предприятий';}
 refreshResources();setText($('lg-week'),free?'Свободная игра':`Неделя ${week}`);setText($('lg-week-clock'),free?'':`Улучшение через ${Math.max(0,Math.ceil(nextWeek-time))} с`);setText($('lg-traffic'),`Ожидают отправления: ${traffic.waiting} · Без связи: ${traffic.unlinked}`);const inv=$('lg-inventory');let html='';for(const s of sites){const r=recipes[s.type],danger=!free&&s.overload>0,secs=Math.max(0,Math.ceil(OVERLOAD-s.overload)),label=r.in?`Заявки ${s.demand} · ${r.out?'груз '+s.stock:'✓ '+s.received}`:`Запас: ${s.stock}`;const sig=[s.demand,s.stock,s.tier,danger,danger?secs:0].join('|');if(s.uiSig!==sig){s.uiSig=sig;setText(s.count,secs+'с');setAttr(s.alert,'visibility',danger?'visible':'hidden');s.g.classList.toggle('lg-in-danger',danger);setAttr(s.tierBadge,'visibility',s.tier>1?'visible':'hidden');setAttr(s.risk,'visibility',danger?'visible':'hidden');s.pins.forEach((pin,i)=>{setAttr(pin,'opacity',i<s.demand?1:.16);setAttr(pin,'fill',danger?'var(--lg-alert)':colors[s.type])});s.stockPins.forEach((pin,i)=>setAttr(pin,'opacity',i<s.stock?1:.16));}if(danger)setAttr(s.risk,'stroke-dasharray',`${Math.round(100*clamp(1-s.overload/OVERLOAD,0,1))} 100`);html+=`<div class="${danger?'lg-critical':''}"><span style="color:${colors[s.type]}">${s.name}${s.tier>1?' · II':''}</span><b>${danger?'! '+secs+' с · ':''}${label}</b></div>`}if(inv.dataset.render!==html){inv.dataset.render=html;inv.innerHTML=html}updateInspect();
}
const coastal=(x,y)=>world.coastal(x,y);
const partners={mine:['factory'],factory:['mine','port'],port:['factory'],forest:['mill'],mill:['forest','town'],town:['mill'],farm:['food'],food:['farm','market'],market:['food']};
let placementSalt=0, mapPlacementSalt=0;
function candidates(type,b,old=null,zone=null){const out=[];const railNodes=new Set([...edges].flatMap(e=>e.split('|'))),railPositions=[...railNodes].map(pos);const related=sites.filter(s=>partners[type].includes(s.type));const anchors={mine:[7,5],factory:[15,6],port:[17,10],forest:[6,8],mill:[8,11],town:[16,12],farm:[20,6],food:[21,9],market:[22,13]};const [ax,ay]=anchors[type];
 for(let y=b.y0+2;y<=b.y1-2;y++)for(let x=b.x0+2;x<=b.x1-2;x++){
 if(old&&x>old.x0&&x<old.x1&&y>old.y0&&y<old.y1)continue;
 if(zone&&(x<zone[0]||y<zone[1]||x>zone[2]||y>zone[3]))continue;
 if(!world.siteAllowed(type,x,y)||sites.some(s=>Math.hypot(s.x-x,s.y-y)<3.6)||railNodes.has(key(x,y))||railNodes.has(key(x,y-1)))continue;
 if(type==='port'&&!coastal(x,y))continue;
 const nearest=related.length?Math.min(...related.map(s=>Math.abs(s.x-x)+Math.abs(s.y-y))):null;
 const shore=world.distance(x,y),z=world.zoneAt(x,y-.75),nature=world.resourceZone(type,x,y);
 // Raw material producers belong to their resource parcel; industry prefers open land.
 const zonePenalty=nature?Math.abs(LGWorld.polygonDistance(x,y-.75,nature.pts)+.8)*.65:(z?.kind==='grove'||z?.kind==='rock'?5.5:z?.kind==='meadow'?2.5:0);
 const anchor=Math.hypot(x-world.sideX(ax),y-ay),nearRail=railNodes.size?railPositions.reduce((d,[rx,ry])=>Math.min(d,Math.abs(rx-x)+Math.abs(ry-y)),Infinity):0;
 const score=(nearest===null?anchor*.95:Math.abs(nearest-(old?8:5.5))*.95+anchor*.15)+zonePenalty+(type==='port'?Math.abs(shore-1.7)*1.7:0)+Math.min(nearRail,12)*.22+world.hash(x+placementSalt*31,y+Object.keys(recipes).indexOf(type)*17)*1.8;
 out.push({x,y,score});}out.sort((a,b)=>a.score-b.score||a.y-b.y||a.x-b.x);return out;}
function place(type,old=null,zone=null){const opts=candidates(type,bounds,old,zone);const p=opts[0]||candidates(type,bounds,old)[0]||candidates(type,bounds)[0];return p?addSite(type,p.x,p.y):null}
function starterPlan(){
 const [a,b,c]=['mine','factory','port'].map(t=>sites.find(v=>v.type===t));if(!a||!b||!c)return null;
 const blocked=new Set(sites.map(v=>key(v.x,v.y-1))), used=new Set();let wet=0;
 function find(from,to){const q=[{k:from,w:0,d:0,prev:null}],seen=new Set([from+'|0']);for(let i=0;i<q.length;i++){const cur=q[i];if(cur.k===to){for(let t=cur;t.prev;t=t.prev){const e=edge(t.k,t.prev.k);if(!used.has(e)&&bridge(pos(t.k),pos(t.prev.k)))wet++;used.add(e)}return true}if(cur.d>=START_RAIL)continue;const [x,y]=pos(cur.k);for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const X=x+dx,Y=y+dy,k=key(X,Y),e=edge(cur.k,k);if(!valid(X,Y)||blocked.has(k))continue;const w=cur.w+(!used.has(e)&&bridge([x,y],[X,Y])?1:0),id=k+'|'+w;if(w+wet>START_BRIDGE||seen.has(id))continue;seen.add(id);q.push({k,w,d:cur.d+1,prev:cur})}}return false}
 return find(a.k,b.k)&&find(b.k,c.k)&&used.size<=START_RAIL-3?used:null;
}
function reset(seed,preferredSalt=0){end();setTool('draw');setHover(null);running=false;notice=null;failed=false;railBudget=START_RAIL;bridgeBudget=START_BRIDGE;week=1;nextWeek=WEEK;speedFactor=1;traffic={waiting:0,unlinked:0};dockLocks.clear();pendingErase.clear();express.clear();expressBudget=START_EXPRESS;$('lg-notice').hidden=true;pane.querySelectorAll('[data-lg-speed]').forEach(b=>b.classList.toggle('active-cv',b.dataset.lgSpeed==='1'));level=0;event=0;fleet=4;time=0;next=interval;delivered=totalOre=totalGoods=0;sites=[];edges.clear();invalidateNetwork();trains=[];reservations.clear();reservedNodes.clear();clearLayers();let chosen=Number.isInteger(seed)?seed:Math.floor(Math.random()*2147483647);let plan=null;
 for(let attempt=0;attempt<32&&!plan;attempt++){
   if(attempt%4===0){world=LGWorld.create(chosen+Math.floor(attempt/4));bridgeCache.clear();bounds=rectFor(0)}
   sites=[];layers.sites.replaceChildren();placementSalt=(preferredSalt+attempt)%4;
   const slots=[['mine',[5,4,10,9]],['factory',[14,4,20,9]],['port',[13,5,21,14]]];for(const [type,z] of slots){const a=world.sideX(z[0]),b=world.sideX(z[2]);place(type,null,[Math.min(a,b),z[1],Math.max(a,b),z[3]])}
   plan=starterPlan();
 }
 if(!plan&&chosen!==1123)return reset(1123);
 mapPlacementSalt=placementSalt;pane.dataset.biome='mixed';$('lg-biome').textContent='3 природные зоны';$('lg-biome').title='Профиль региона: '+world.biome.name;setBounds();camera=target.slice();window.LVMapZoom.reset(map,camera);
 $('lg-seed').textContent=String(world.seed);drawRails();drag=null;lastCell=null;last=0;dispatchTime=0;uiTime=0;say('Регион готов к строительству.');refresh()}
function expand(){
 if(event>=LAST_EVENT)return;
 const growing=nextExpansion(),old=growing?{...bounds}:null;event++;
 if(growing){level++;setBounds()}
 if(free)fleet=Math.min(12,4+Math.floor(event/3));
 const added=[];for(let i=0;i<(growing?2:1);i++){
   const types=Object.keys(recipes).filter(t=>!added.some(s=>s.type===t));
   const counts=t=>sites.filter(s=>s.type===t).length;
   const unlock=['mine','factory','port','forest','mill','town','farm','food','market'];
   const missing=unlock.find(t=>counts(t)===0);
   const ranked=types.filter(t=>!recipes[t].in||sites.some(s=>recipes[s.type].to===t)).map(t=>({t,score:t===missing?-100:counts(t)+world.random()*.45+(counts(t)===0?10:0)})).sort((a,b)=>a.score-b.score);
   for(const {t} of ranked){const p=place(t,old);if(p){added.push(p);break}}
 }
 drawRails();say(added.length?`${growing?'Новый район':'Новое предприятие'}: ${added.map(s=>s.name).join(' и ')}.`:growing?'Регион расширен.':'Нет свободной площадки для строительства.');next+=interval;refresh()
}
let netDirty=true,netGraph=new Map(),netComponents=new Map();
function invalidateNetwork(){netDirty=true;}
function network(){if(!netDirty)return netGraph;netGraph=LGRail.graph([...edges].filter(e=>!pendingErase.has(e)));netComponents=new Map();let component=0;for(const k of netGraph.keys()){if(netComponents.has(k))continue;const q=[k];netComponents.set(k,++component);for(let i=0;i<q.length;i++)for(const n of netGraph.get(q[i])||[]){if(netComponents.has(n))continue;netComponents.set(n,component);q.push(n)}}netDirty=false;return netGraph;}
function isConnected(from,to){network();return netComponents.has(from)&&netComponents.get(from)===netComponents.get(to);}
function route(from,to,ignore=false){if(from===to)return [from];if(!isConnected(from,to)||!ignore&&(reservedNodes.has(from)||reservedNodes.has(to)))return null;const graph=network(),q=[from],prev=new Map([[from,null]]);for(let i=0;i<q.length;i++){const k=q[i];if(k===to){const out=[];for(let p=k;p!==null;p=prev.get(p))out.push(p);return out.reverse()}for(const n of graph.get(k)||[]){if(prev.has(n)||!ignore&&(reservedNodes.has(n)||reservations.has(edge(k,n))))continue;prev.set(n,k);q.push(n)}}return null}

const CAR_GAP=21;
function motionFromPoints(points){const clean=[];for(const p of points){const q=[+p[0],+p[1]];if(!clean.length||Math.hypot(q[0]-clean[clean.length-1][0],q[1]-clean[clean.length-1][1])>1e-6)clean.push(q)}const dist=[0];for(let i=1;i<clean.length;i++)dist.push(dist[i-1]+Math.hypot(clean[i][0]-clean[i-1][0],clean[i][1]-clean[i-1][1]));return {points:clean,dist,length:dist[dist.length-1]}}
function reverseMotion(m){return motionFromPoints([...m.points].reverse())}
function siteMotion(path,a,b){return LGRail.motion([key(a.x,a.y-2.05),...path,key(b.x,b.y-2.05)])}
function drawReserved(){const g=layers.reserved,keep=new Set();for(const t of trains){if(t.phase!=='moving'||!t.segments.length)continue;
  if(!t.reservedArt||t.reservedArt.leg!==t.segments){const d=LGRail.track(new Set(t.segments),new Set([t.a.k,t.b.k]));t.reservedArt={leg:t.segments,el:E('path',{d,fill:'none',stroke:t.color,'stroke-width':13,'stroke-opacity':.27,'stroke-linecap':'round','stroke-linejoin':'round'},g)};}
  keep.add(t.reservedArt.el);if(t.reservedArt.el.parentNode!==g)g.append(t.reservedArt.el);
 }for(const node of [...g.children])if(!keep.has(node))node.remove();}
function reserveLeg(t,path){t.path=path;t.segments=[];for(let i=1;i<path.length;i++){const e=edge(path[i-1],path[i]);reservations.set(e,t);t.segments.push(e)}for(const k of path)reservedNodes.set(k,t)}
function removeEdge(e){if(!edges.delete(e))return false;invalidateNetwork();pendingErase.delete(e);if(express.delete(e)&&!free)expressBudget++;if(!free){railBudget++;if(bridge(...e.split('|').map(pos)))bridgeBudget++}return true}
function releaseLeg(t){for(const e of t.segments)if(reservations.get(e)===t)reservations.delete(e);for(const k of t.path)if(reservedNodes.get(k)===t)reservedNodes.delete(k);t.segments=[];let changed=false;for(const e of pendingErase)if(!reservations.has(e)&&!e.split('|').some(k=>reservedNodes.has(k)))changed=removeEdge(e)||changed;if(changed)drawRails()}
function startReturn(t){const path=route(t.b.k,t.a.k);if(!path||reservedNodes.has(t.b.k))return false;reserveLeg(t,path);t.motion=siteMotion(path,t.b,t.a);t.distance=0;t.velocity=0;t.returning=true;t.phase='moving';t.wait=0;drawReserved();return true}
function createTrain(a,b,path){
 const cargo=recipes[a.type].out,color=colors[a.type],motion=siteMotion(path,a,b),amount=Math.min(2,a.stock,b.demand-b.incoming,recipes[b.type].out?12-b.processed-b.stock-b.incoming:12);
 if(amount<=0)return;
 const t={a,b,path,motion,distance:0,span:CAR_GAP*amount,returning:false,cargo,color,amount,segments:[],cars:[],loads:[],dwell:0,phase:'moving'};
 if(motion.length<=t.span+28)return;
 reserveLeg(t,path);dockLocks.set(a.k,t);dockLocks.set(b.k,t);
 a.stock-=amount;a.lastJob=time;b.incoming+=amount;
 t.g=E('g',{class:'lg-consist'},layers.trains);
 for(let i=0;i<=amount;i++){
  const cg=E('g',{},t.g);t.cars.push(cg);
  E('rect',{x:-9.6,y:-4.7,width:19.2,height:9.4,rx:2.6,fill:color,'fill-opacity':i?.78:1,stroke:'var(--lg-bed)','stroke-width':.9},cg);
  E('rect',{x:-7.8,y:-3.1,width:15.6,height:6.2,rx:1.9,fill:'rgba(255,255,255,.12)'},cg);
  if(!i){E('rect',{x:2.2,y:-3.2,width:5.6,height:6.4,rx:1.2,fill:'var(--lg-cab)'},cg);E('rect',{x:-6.8,y:-2,width:4.2,height:4,rx:1,fill:'rgba(255,255,255,.16)'},cg);E('circle',{cx:8.3,cy:0,r:1.2,fill:'#ffe8b0'},cg)}
  else {t.loads.push(E('rect',{x:-5.4,y:-2.6,width:10.8,height:5.2,rx:1.2,fill:'var(--lg-cab)',opacity:.82},cg));}
 }
 trains.push(t);renderTrain(t);drawReserved()
}
function dispatch(){
 for(const t of trains)if(t.phase==='return-wait')startReturn(t);
 const jobs=[];traffic={waiting:trains.filter(t=>t.phase==='return-wait').length,unlinked:0};
 for(const b of sites){const r=recipes[b.type];if(!r.in||b.demand<=b.incoming)continue;const sources=sites.filter(a=>recipes[a.type].to===b.type);if(!sources.length){traffic.unlinked++;continue}let connected=false,available=false;
  for(const a of sources){if(!isConnected(a.k,b.k))continue;connected=true;if(a.stock<=0||dockLocks.has(a.k)||dockLocks.has(b.k)||reservedNodes.has(a.k)||r.out&&b.processed+b.stock+b.incoming>=12)continue;const path=route(a.k,b.k);if(path&&path.length>1){available=true;jobs.push({a,b,path,priority:-b.demand*1.4-b.overload*2+path.length*.2-Math.min(60,time-a.lastJob)*.18})}}
  if(!connected)traffic.unlinked++;else if(!available||trains.length>=fleet)traffic.waiting++;
 }
 jobs.sort((a,b)=>a.priority-b.priority||a.path.length-b.path.length);
 for(const j of jobs){if(trains.length>=fleet)break;if(dockLocks.has(j.a.k)||dockLocks.has(j.b.k)||reservedNodes.has(j.a.k))continue;const p=route(j.a.k,j.b.k);if(p)createTrain(j.a,j.b,p)}
}
function renderTrain(t){for(let i=0;i<t.cars.length;i++){const d=t.distance-i*CAR_GAP,c=t.cars[i];if(t.phase!=='moving'||d<27||d>t.motion.length-27){setAttr(c,'visibility','hidden');continue}const [x,y,ang]=LGRail.pose(t.motion,d);setAttr(c,'visibility','visible');setAttr(c,'transform',`translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${ang.toFixed(2)})`)}}
function expressAt(t){return express.size>0&&express.has(LGRail.edgeAt(t.motion,t.distance))}
function move(dt){for(let n=trains.length-1;n>=0;n--){const t=trains[n];if(t.phase==='return-wait'){t.wait=(t.wait||0)+dt;if(t.wait>6&&!isConnected(t.b.k,t.a.k)){dockLocks.delete(t.a.k);dockLocks.delete(t.b.k);t.g.remove();trains.splice(n,1);say('Порожний состав возвращён в резерв: обратный путь удалён.')}continue}if(t.phase==='unload'){t.dwell-=dt;if(t.dwell<=0)t.phase='return-wait';continue}
 const limit=t.motion.length+t.span,remaining=Math.max(0,limit-t.distance);const targetSpeed=Math.min(S*(expressAt(t)?3.8:2.35),Math.max(S*.55,remaining*3));t.velocity=(t.velocity??S*.55)+(targetSpeed-(t.velocity??S*.55))*Math.min(1,dt*5);const speed=Math.min(targetSpeed+S*.35,t.velocity);t.distance=Math.min(limit,t.distance+speed*dt);
 if(t.distance>=limit-.001){releaseLeg(t);drawReserved();if(!t.returning){t.b.incoming-=t.amount;if(recipes[t.b.type].out)t.b.processed+=t.amount;t.b.received+=t.amount;if(t.b.tier===1&&t.b.received>=12&&time-t.b.born>=60){t.b.tier=2;t.b.demandClock=0;say(`${t.b.name}: предприятие выросло, спрос увеличился.`);}t.b.demand=Math.max(0,t.b.demand-t.amount);t.b.lastReceive=time;t.b.overload=Math.max(0,t.b.overload-t.amount*2);if(recipes[t.b.type].out){totalOre+=t.amount;say(`${t.a.name} → ${t.b.name}: ${cargoNames[t.cargo]} ×${t.amount}.`)}else{totalGoods+=t.amount;delivered+=t.amount;say(`${t.b.name}: ${cargoNames[t.cargo]} принято. +${t.amount}.`);if(!free&&delivered>best){best=delivered;try{localStorage.setItem('lv-logistics-best',String(best))}catch(e){}}}t.phase='unload';t.dwell=.9;for(const load of t.loads)load.setAttribute('opacity','.12');renderTrain(t)}else{dockLocks.delete(t.a.k);dockLocks.delete(t.b.k);t.g.remove();trains.splice(n,1)}}
}}
function tick(dt){time+=dt;if(event<LAST_EVENT&&time>=next)expand();for(const s of sites){const r=recipes[s.type];if(r.in){const age=time-s.born,period=Math.max(8.5,18-week*.75)/(s.tier===2?1.35:1);s.demandClock+=dt;if(s.demandClock>=period){s.demandClock-=period;s.demand=Math.min(14,s.demand+1)}if(!free&&age>=45&&s.demand>=(s.tier===2?LIMIT+2:LIMIT)){s.overload+=dt;if(s.overload>=OVERLOAD){finish(s);return}}else s.overload=Math.max(0,s.overload-dt*2)}
 if(!r.in){s.production+=dt;if(s.production>=r.sec){s.production-=r.sec;s.stock=Math.min(12,s.stock+1)}}else if(r.out&&s.processed>0&&s.stock<12){s.production+=dt;if(s.production>=r.sec){s.production-=r.sec;s.processed--;s.stock++}}else s.production=0}
 move(dt);dispatchTime+=dt;if(dispatchTime>=.4){dispatchTime=0;dispatch()}
 if(!free&&time>=nextWeek)offerUpgrade();
}
function refreshResources(){const vals=[['lg-budget-rail',railBudget],['lg-budget-bridge',bridgeBudget],['lg-budget-express',expressBudget]];for(const [id,v] of vals){setText($(id),free?'∞':v);$(id).classList.toggle('lg-empty',!free&&v===0)}setText($('lg-best'),best);$('lg-strategy').classList.toggle('active-cv',!free);$('lg-free').classList.toggle('active-cv',free);$('lg-strategy').disabled=time>0&&!failed;$('lg-free').disabled=time>0&&!failed}
function showNotice(kind,title,desc,choices){setHover(null);notice=kind;running=false;end();$('lg-notice-kicker').textContent=kind==='upgrade'?'РАЗВИТИЕ РЕГИОНА':'ИТОГ ПАРТИИ';$('lg-notice-title').textContent=title;$('lg-notice-text').textContent=desc;const actions=$('lg-notice-actions');actions.replaceChildren();for(const c of choices){const b=document.createElement('button'),name=document.createElement('strong'),detail=document.createElement('span'),symbol=document.createElement('i'),copy=document.createElement('div');symbol.className='lg-upgrade-icon';symbol.textContent=kind==='end'?'↻':c.name.includes('Скорост')?'»':c.name.includes('состав')?'▣':'＋';name.textContent=c.name;detail.textContent=c.detail;copy.append(name,detail);b.append(symbol,copy);b.onclick=c.apply;actions.append(b)}$('lg-notice').hidden=false;refresh()}
function closeNotice(){notice=null;$('lg-notice').hidden=true;refresh()}
function offerUpgrade(){week++;nextWeek+=WEEK;railBudget+=WEEKLY_RAIL;const choices=[{name:'Развитие путей',detail:'+10 рельсов · +2 мостовых участка',apply:()=>{railBudget+=10;bridgeBudget+=2;resumeUpgrade()}},{name:'Подвижной состав',detail:fleet<12?'+1 поезд · +2 рельса · +1 мост':'+6 рельсов · +2 моста',apply:()=>{if(fleet<12){fleet++;railBudget+=2;bridgeBudget+=1}else{railBudget+=6;bridgeBudget+=2}resumeUpgrade()}},{name:'Скоростная магистраль',detail:'+6 скоростных участков · +3 рельса · +1 мост',apply:()=>{expressBudget+=6;railBudget+=3;bridgeBudget+=1;resumeUpgrade()}}];showNotice('upgrade',`Неделя ${week}`, 'Вы получили 10 рельсов. Выберите одно дополнительное улучшение сети.',choices)}
function resumeUpgrade(){closeNotice();running=true;refresh();say('Ресурсы получены. Продолжайте развитие сети.')}
function finish(s){failed=true;showNotice('end','Сеть перегружена',`${s.name} не справляется со спросом. Доставлено ${delivered} ед. · неделя ${week} · рекорд ${best}.`,[{name:'Новая партия',detail:'Новый случайный регион',apply:()=>{free=false;reset()}},{name:'Продолжить свободно',detail:'Сохранить сеть и снять ограничения',apply:()=>{free=true;failed=false;for(const site of sites)site.overload=0;closeNotice();running=true;refresh()}}])}
function selectMode(v){if(time>0&&!failed||free===v)return;free=v;reset(world.seed,mapPlacementSalt)}
function buildEdge(a,b){const A0=pos(a),B0=pos(b);if(!valid(...A0)||!valid(...B0)||!A0.every(Number.isInteger)||!B0.every(Number.isInteger)||Math.abs(A0[0]-B0[0])+Math.abs(A0[1]-B0[1])!==1)return false;const e=edge(a,b);if(edges.has(e)){const changed=pendingErase.delete(e);if(changed)invalidateNetwork();return changed}if(reservedNodes.has(a)||reservedNodes.has(b)){say('Стрелка занята составом. Дождитесь освобождения участка.');return false}const A=pos(a),B=pos(b);if(sites.some(s=>a===key(s.x,s.y-1)||b===key(s.x,s.y-1))){say('Зона здания: подключите путь сбоку или снизу к круглому входу.');return false}const wet=bridge(A,B);if(!free&&(railBudget<1||wet&&bridgeBudget<1)){say(railBudget<1?'Рельсы закончились. Удалите лишние пути или дождитесь улучшения.':'Мостовые участки закончились. Найдите обход или выберите улучшение.');return false}edges.add(e);invalidateNetwork();if(!free){railBudget--;if(wet)bridgeBudget--}return true}

function frame(ts){if(!world)return;const dt=last?Math.max(0,Math.min(.15,(ts-last)/1000)):0;last=ts;if(running&&!notice&&!failed){let remaining=dt*speedFactor;while(remaining>1e-6){const step=Math.min(1/30,remaining);tick(step);remaining-=step;if(notice||failed)break}for(const t of trains)renderTrain(t)}const f=reduced?1:1-Math.exp(-dt*8);let changed=false;for(let i=0;i<4;i++){if(Math.abs(camera[i]-target[i])>.02){camera[i]+=(target[i]-camera[i])*f;changed=true}else if(camera[i]!==target[i]){camera[i]=target[i];changed=true}}if(changed)window.LVMapZoom.base(map,camera);uiTime+=dt;if(uiTime>.2){uiTime=0;if(running||changed)refresh()}}
function cell(ev){const m=map.getScreenCTM();if(!m)return null;const p=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(m.inverse()),x=Math.round(p.x/S),y=Math.round(p.y/S);return valid(x,y)?[x,y]:null}
function eraseAt(p){const k=key(...p);let blocked=false,changed=false;for(const e of [...edges])if(e.split('|').includes(k)){if(reservations.has(e)||e.split('|').some(k=>reservedNodes.has(k))){if(!pendingErase.has(e)){pendingErase.add(e);invalidateNetwork();changed=true}blocked=true;continue}changed=removeEdge(e)||changed}if(blocked)say('Демонтаж запланирован. Поезд освободит путь, затем ресурсы вернутся.');return changed}
function upgradeEdge(a,b){const e=edge(a,b);if(!edges.has(e)||pendingErase.has(e)||express.has(e))return false;if(!free&&expressBudget<=0){say('Скоростные участки закончились. Выберите улучшение на следующей неделе.');return false}express.add(e);if(!free)expressBudget--;return true}
let editFrame=0;function flushEdit(){if(editFrame){cancelAnimationFrame(editFrame);editFrame=0;drawRails()}}function scheduleEdit(){if(!editFrame)editFrame=requestAnimationFrame(()=>{editFrame=0;drawRails()})}
function strokeTo(p){if(!p){lastCell=null;return}if(!lastCell){lastCell=p;if(drag==='erase'&&eraseAt(p))scheduleEdit();return}let [x,y]=lastCell,changed=false;while(x!==p[0]||y!==p[1]){const a=key(x,y);if(Math.abs(p[0]-x)>=Math.abs(p[1]-y)&&x!==p[0])x+=Math.sign(p[0]-x);else y+=Math.sign(p[1]-y);const b=key(x,y);if(drag==='erase'){changed=eraseAt([x,y])||changed}else{if(drag==='express'){if(upgradeEdge(a,b))changed=true}else{const existed=edges.has(edge(a,b));if(buildEdge(a,b))changed=true;else if(!existed){lastCell=pos(a);if(changed)scheduleEdit();return}}}}lastCell=p;if(changed)scheduleEdit()}
let activePointer=null;
function end(){flushEdit();const pointer=activePointer;activePointer=null;drag=null;lastCell=null;if(pointer!==null&&map.hasPointerCapture(pointer))map.releasePointerCapture(pointer);map.classList.remove('lg-building');$('lg-hover').setAttribute('visibility','hidden')}
map.addEventListener('pointerdown',ev=>{if(notice||failed||activePointer!==null||ev.button!==0&&ev.button!==2)return;ev.preventDefault();setHover(null);map.classList.add('lg-building');drag=ev.button===2?'erase':tool;lastCell=null;activePointer=ev.pointerId;map.setPointerCapture(ev.pointerId);strokeTo(cell(ev))});map.addEventListener('pointermove',ev=>{if(notice||failed){$('lg-hover').setAttribute('visibility','hidden');return}const p=cell(ev);$('lg-hover').setAttribute('visibility',p?'visible':'hidden');if(p)$('lg-hover').setAttribute('transform',`translate(${p[0]*S} ${p[1]*S})`);if(drag&&ev.pointerId===activePointer)strokeTo(p)});for(const event of ['pointerup','pointercancel','lostpointercapture'])map.addEventListener(event,ev=>{if(ev.pointerId===activePointer)end()});map.addEventListener('pointerleave',()=>{$('lg-hover').setAttribute('visibility','hidden');setHover(null)});map.addEventListener('contextmenu',e=>e.preventDefault());window.addEventListener('blur',end);document.addEventListener('visibilitychange',()=>{if(document.hidden){end();last=0;terrainBitmap.suspend();railBitmap.suspend()}else if(!pane.hidden&&world){terrainBitmap.resume();railBitmap.resume()}});
function setTool(t){tool=t;for(const [id,v] of [['lg-draw','draw'],['lg-erase','erase'],['lg-express','express']]){$(id).classList.toggle('active-cv',t===v);$(id).setAttribute('aria-pressed',String(t===v))}}
$('lg-draw').onclick=()=>setTool('draw');$('lg-express').onclick=()=>setTool('express');$('lg-erase').onclick=()=>setTool('erase');$('lg-play').onclick=()=>{if(!notice&&!failed){running=!running;refresh()}};$('lg-reset').onclick=()=>reset();$('lg-strategy').onclick=()=>selectMode(false);$('lg-free').onclick=()=>selectMode(true);pane.querySelectorAll('[data-lg-speed]').forEach(b=>b.onclick=()=>{speedFactor=Number(b.dataset.lgSpeed);pane.querySelectorAll('[data-lg-speed]').forEach(x=>x.classList.toggle('active-cv',x===b))});
// Export a clean, full-region image without changing simulation or camera state.
async function exportMap(){const btn=$('lg-photo');btn.disabled=true;let url;try{
 const clone=map.cloneNode(true), originals=[map,...map.querySelectorAll('*')], copies=[clone,...clone.querySelectorAll('*')];
 const props=['fill','fill-opacity','stroke','stroke-width','stroke-opacity','stroke-dasharray','stroke-linecap','stroke-linejoin','opacity','visibility','font-family','font-size','font-weight','text-anchor','paint-order'];
 for(let i=0;i<originals.length;i++){const style=getComputedStyle(originals[i]);for(const prop of props){const value=style.getPropertyValue(prop);if(value)copies[i].style.setProperty(prop,value)}if(originals[i].classList.contains('lg-site-new'))copies[i].style.opacity='1'}
 for(const node of clone.querySelectorAll('[data-lg-cache]'))node.remove();for(const node of clone.querySelectorAll('#lg-terrain,#lg-rails'))node.removeAttribute('display');
 for(const node of clone.querySelectorAll('#lg-hover,#lg-gridfill,#lg-reserved,.lg-status-mini,.lg-site-focus,.lg-alert-mini,.lg-risk,.lg-tier-mark'))node.remove();
 // Internal SVG IDs remain local; CSS custom properties are resolved above.
 clone.setAttribute('xmlns',NS);clone.setAttribute('viewBox',target.join(' '));const width=1920,height=Math.round(width*target[3]/target[2]);clone.setAttribute('width',width);clone.setAttribute('height',height);clone.removeAttribute('class');clone.style.width='';clone.style.height='';
 const blob=new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml;charset=utf-8'});url=URL.createObjectURL(blob);const img=new Image();img.src=url;await img.decode();const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;canvas.getContext('2d').drawImage(img,0,0,width,height);const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!png)throw Error('PNG');const pngURL=URL.createObjectURL(png);const link=document.createElement('a');link.href=pngURL;link.download=`LocoVizor-region-${world.seed}.png`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(pngURL),1000);
 }catch(e){say('Не удалось сохранить снимок карты в этом браузере.')}finally{if(url)URL.revokeObjectURL(url);btn.disabled=false}}
$('lg-photo').onclick=exportMap;
const guide=$('lg-guide');let guideResume=false;
$('lg-help').onclick=()=>{if(guide.open)return;guideResume=running&&!notice&&!failed;running=false;end();setHover(null);refresh();guide.showModal();$('lg-guide-content').scrollTop=0;$('lg-guide-close').focus()};
$('lg-guide-close').onclick=()=>guide.close();$('lg-guide-done').onclick=()=>guide.close();
guide.addEventListener('close',()=>{if(guideResume&&!notice&&!failed)running=true;guideResume=false;last=0;refresh();$('lg-help').focus()});

$('lg-clean').onclick=()=>{cleanView=!cleanView;setHover(null);$('lg-hover').setAttribute('visibility','hidden');map.classList.toggle('lg-clean-view',cleanView);$('lg-clean').classList.toggle('active-cv',cleanView);$('lg-clean').setAttribute('aria-pressed',String(cleanView));};
tabs[2].addEventListener('click',()=>{end();$('sim-preset').hidden=true;$('sim-build').hidden=true;pane.hidden=false;document.documentElement.classList.add('lg-mode');for(const tab of tabs){tab.classList.toggle('on',tab===tabs[2]);tab.setAttribute('aria-selected',String(tab===tabs[2]))}if(!world)reset();else{terrainBitmap.resume();railBitmap.resume();refresh()}});for(const tab of tabs.slice(0,2))tab.addEventListener('click',()=>{end();setHover(null);pane.hidden=true;tabs[2].classList.remove('on');tabs[2].setAttribute('aria-selected','false');document.documentElement.classList.remove('lg-mode');terrainBitmap.suspend();railBitmap.suspend();last=0});
new MutationObserver(()=>{if(target){terrainBitmap.invalidate(target);railBitmap.invalidate(target)}}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
setTool('draw');$('lg-hover').setAttribute('visibility','hidden');RL.frameLoop(pane,frame,()=>{last=0});
})();
