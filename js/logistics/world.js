/* Детерминированная карта: геометрия воды общая для рендера, мостов и зданий. */
(function(){'use strict';
const MAX=4,S=40, bounds=l=>l>=4?{x0:-14,y0:-9,x1:41,y1:27}:({x0:3-4*l,y0:2-Math.floor(8*l/3),x1:23+4*l,y1:16+Math.ceil(8*l/3)});
function rng(seed){
 let a=seed>>>0;
 const random=()=>{a=(a+0x6D2B79F5)>>>0;let t=Math.imul(a^(a>>>15),1|a);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296};
 random.state=()=>a;
 random.restore=value=>{a=value>>>0;};
 return random;
}
function segmentDistance(x,y,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy)}
function lineDistance(x,y,pts){let d=Infinity;for(let i=1;i<pts.length;i++)d=Math.min(d,segmentDistance(x,y,pts[i-1],pts[i]));return d}
function polygonDistance(x,y,pts){let inside=false,d=Infinity;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const a=pts[j],b=pts[i];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;d=Math.min(d,segmentDistance(x,y,a,b))}return inside?-d:d}
// Exact polygon clearance, including crossings between edges.
function segmentGap(a,b,c,d){const cross=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);const u=cross(a,b,c),v=cross(a,b,d),w=cross(c,d,a),z=cross(c,d,b);if(u*v<0&&w*z<0)return 0;return Math.min(segmentDistance(...a,c,d),segmentDistance(...b,c,d),segmentDistance(...c,a,b),segmentDistance(...d,a,b))}
function polygonGap(a,b){if(polygonDistance(...a[0],b)<=0||polygonDistance(...b[0],a)<=0)return 0;let gap=Infinity;for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++){gap=Math.min(gap,segmentGap(a[i],a[(i+1)%a.length],b[j],b[(j+1)%b.length]));if(gap===0)return 0}return gap}
function riverXAt(pts,y){for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];if(y>=a[1]&&y<=b[1])return a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1])}return pts[pts.length-1][0]}
const BIOMES=[{id:'forest',name:'Лесной край',width:.88,lake:true},{id:'river',name:'Речная долина',width:1.28,lake:true},{id:'industrial',name:'Каменистая равнина',width:.94,lake:false}];
function create(seed,scenario='legacy'){
 const random=rng(seed), ri=(a,b)=>a+Math.floor(random()*(b-a+1)), whole=bounds(MAX), biome=BIOMES[ri(0,2)], mirror=random()<.5?-1:1;
 // Authored river profiles, with small seeded changes and no drift outside the central corridor.
 const profiles={forest:[[0,0,-1.5,-1.5,1,1,0,0,-2,-2,0],[1,1,0,-2,-2,0,0,2,2,0,0],[-2,-2,0,0,2,1,-1,-1,0,1,1]],river:[[-1,-1,1.5,1.5,-.5,-.5,2,2,0,0,-1],[1,1,-1.5,-1.5,0,2,2,0,-1,-1,0],[0,-2,-2,0,1.5,1.5,0,-2,-2,0,1]],industrial:[[1,1,-1,-1,1,1,-.5,-.5,1.5,1.5,0],[0,0,2,2,0,0,-2,-2,0,0,1],[-1,-1,1,1,0,-1,-1,1,1,0,0]]};
 const riverRandom=rng((seed^0x72ca31)>>>0), drift=(riverRandom()-.5)*.65, profile=Math.floor(riverRandom()*3);
 const main=profiles[biome.id][profile].map((v,i)=>[13+mirror*(v+drift)+(riverRandom()-.5)*.25,-12+i*5]);
 const rivers=scenario==='legacy'?[{pts:main,w:biome.width}]:LGScenarios.water(seed,scenario,riverRandom),lakes=[];
 const riverDistance=(x,y)=>scenario==='legacy'?lineDistance(x,y,main)-biome.width:Math.min(...rivers.map(r=>lineDistance(x,y,r.pts)-r.w));
 function hash(x,y){let n=Math.imul(x+101,374761393)^Math.imul(y+103,668265263)^seed;n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296}
 const sideX=x=>13+mirror*(x-13);
 if(biome.lake&&scenario!=='plain'){
  const rx=biome.id==='river'?3.15:2.85,ry=biome.id==='river'?2.45:2.15;
  const lakeRandom=rng((seed^0xa51c2e)>>>0), bay=.48+lakeRandom()*.18;
  const shape=(biome.id==='forest'?[[-1,-.1],[-.85,-.65],[-.35,-.94],[.24,-1],[.70,-.76],[1,-.3],[.83,.08],[.98,.46],[.60,.87],[.02,1],[-.45,.85],[-.85,.52]]:[[-1,-.34],[-.82,-.69],[-.46,-.96],[-.06,-1],[.48,-.94],[.90,-.62],[1,-.13],[bay,.09],[.88,.43],[.67,.82],[.25,1],[-.34,.91],[-.77,.66],[-.99,.22]]).map(([u,v])=>[u*(.94+lakeRandom()*.10),v*(.94+lakeRandom()*.10)]);
  const options=[];
  for(let y=12;y<=17;y+=.5)for(let x=-4.5;x<=-1;x+=.4){const cx=sideX(x),cy=y,pts=shape.map(([u,v])=>[cx+mirror*u*rx,cy+v*ry]);if(pts.some((a,i)=>{const b=pts[(i+1)%pts.length];return Array.from({length:25},(_,j)=>j/24).some(t=>riverDistance(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t)<3.0)}))continue;options.push({x:cx,y:cy,pts,score:Math.abs(x+2.8)*1.8+Math.abs(y-14.5)+hash(Math.round(x*10),Math.round(y*10))*.35})}
  if(!options.length){const cx=sideX(-5),cy=19;const pts=shape.map(([u,v])=>[cx+mirror*u*rx,cy+v*ry]);if(pts.every(p=>riverDistance(...p)>=3.4))options.push({x:cx,y:cy,pts,score:100})}
  options.sort((a,b)=>a.score-b.score);if(options.length)lakes.push(options[0]);
 }
 const distance=(x,y)=>Math.min(riverDistance(x,y),...lakes.map(l=>polygonDistance(x,y,l.pts)));
 const water=(x,y)=>distance(x,y)<=0;
 // A polygon is dry only if its full boundary AND interior avoid every water body.
 function dryParcel(pts,margin){
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const [x,y] of pts){minX=Math.min(x,minX);maxX=Math.max(x,maxX);minY=Math.min(y,minY);maxY=Math.max(y,maxY)}
  for(const r of rivers){
   const gap=r.w+margin;
   for(let j=1;j<r.pts.length;j++){
    const a=r.pts[j-1],b=r.pts[j];
    if(Math.max(a[0],b[0])+gap<minX||Math.min(a[0],b[0])-gap>maxX||Math.max(a[1],b[1])+gap<minY||Math.min(a[1],b[1])-gap>maxY)continue;
    if(polygonDistance(...a,pts)<=0||polygonDistance(...b,pts)<=0)return false;
    for(let i=0;i<pts.length;i++)if(segmentGap(pts[i],pts[(i+1)%pts.length],a,b)<gap)return false;
   }
  }return lakes.every(l=>polygonGap(pts,l.pts)>=margin);
 }

 // Test the entire visible site, not merely its grid anchor.
 const landCache=new Map();
 const landSite=(x,y)=>{const k=x+","+y;if(landCache.has(k))return landCache.get(k);const ok=dryParcel([[x-.9,y-1.8],[x+.9,y-1.8],[x+.9,y+.6],[x-.9,y+.6]],.18);landCache.set(k,ok);return ok};
 const coastal=(x,y)=>distance(x,y)<2.8&&distance(x,y)>.15;
 // Stable composition of named natural areas. Coordinates are full-world coordinates.
 // Three functional biomes coexist. Core parcels reserve usable land for the
 // first raw-material sites; the dominant profile only changes outer scenery.
 const core=[['rock',7,6,3.2,2.8],['grove',7,12.1,3.25,2.55],['meadow',19.8,11.6,3.1,3.0],['meadow',20.1,5,2.6,2.15]];
 const production=[['rock',-4,3,4.2,3.1],['grove',-6,9,4.1,3.1],['meadow',-6,23,4.5,3.1],['rock',29,3,4.2,3.0],['grove',29,10,4.4,3.5],['meadow',29,21,4.7,3.5],['rock',5,22,4.2,3.1],['grove',22,22,3.8,3.2],['meadow',4,-4,4.2,2.8],['rock',22,-4,4.0,2.8],['grove',-9,-4,3.3,2.6],['meadow',34,-3,4.0,2.7]];
 const dominant=biome.id==='forest'?'grove':biome.id==='industrial'?'rock':'meadow';
 const outskirts=[[dominant,-9,17,3.0,3.4],[dominant,35,14,3.6,4.2],[dominant,35,24,3.1,2.4],[dominant,10,26,2.7,1.8]];
 const zones=[];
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
 const transitions=[], tr=rng((seed^0x6c139bf5)>>>0), start=bounds(0);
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
 function zoneAt(x,y){return zones.find(z=>Math.abs(x-z.x)<=z.rx*1.1&&Math.abs(y-z.y)<=z.ry*1.1&&polygonDistance(x,y,z.pts)<=0)||null}
 // Groups have their own deterministic layout and spacing. Objects never float outside their parcel.
 const scenery=[];let groupId=0;const bins=new Map(),cellSize=1.5;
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
 // Continuous terrain tint: one world-space field, independent of viewport or construction.
 // A piecewise-linear contour mesh keeps the result vector, cheap to redraw and export.
 let terrainCache=null;
 function terrainContours(){if(terrainCache)return terrainCache;
  const step=.75, cols=Math.ceil((whole.x1-whole.x0)/step)+1, rows=Math.ceil((whole.y1-whole.y0)/step)+1;
  const smooth=t=>t*t*(3-2*t), mix=(a,b,t)=>a+(b-a)*t;
  function noise(x,y,scale,salt){const X=x/scale,Y=y/scale,ix=Math.floor(X),iy=Math.floor(Y),u=smooth(X-ix),v=smooth(Y-iy);return mix(mix(hash(ix+salt,iy),hash(ix+salt+1,iy),u),mix(hash(ix+salt,iy+1),hash(ix+salt+1,iy+1),u),v)}
  const nodes=[];
  for(let j=0;j<rows;j++){const row=[];for(let i=0;i<cols;i++){
   const x=whole.x0+i*step,y=whole.y0+j*step, n=(noise(x,y,5,381)-.5)*.36+(noise(x,y,2.8,691)-.5)*.12;
   const nearest={grove:100,rock:100,meadow:100};for(const z of zones){const d=polygonDistance(x,y,z.pts);nearest[z.kind]=Math.min(nearest[z.kind],d)}
   const score=k=>Math.exp(-(Math.max(0,nearest[k]+.4)**2)/15);
   const g=score('grove'),r=score('rock'),m=score('meadow');
   // Competing influence prevents equally strong forest/rock tint on the same land.
   row.push({x,y,grove:g-.30*r-.13*m+n,rock:r-.33*g-.14*m-n*.65,meadow:m-.25*g-.22*r+n*.7});
  }nodes.push(row)}
  function clip(tri,k,threshold){const result=[];for(let j=0;j<tri.length;j++){const a=tri[j],b=tri[(j+1)%tri.length],ia=a[k]>=threshold,ib=b[k]>=threshold;if(ia)result.push(a);if(ia!==ib){const t=(threshold-a[k])/(b[k]-a[k]);result.push({x:mix(a.x,b.x,t),y:mix(a.y,b.y,t)})}}return result}
  function outline(polys){
   const links=new Map(), id=p=>Math.round(p.x*S*100)+','+Math.round(p.y*S*100);
   for(const poly of polys){const keys=poly.map(id);for(let i=0;i<keys.length;i++){const a=keys[i],b=keys[(i+1)%keys.length];if(a===b)continue;const reverse=b+'|'+a,k=a+'|'+b;if(links.has(reverse))links.delete(reverse);else links.set(k,[a,b]);}}
   const from=new Map();for(const [a,b] of links.values()){if(!from.has(a))from.set(a,new Set());from.get(a).add(b)}
   const result=[], pt=k=>k.split(',').map(v=>Number(v)/100).join(' ');
   while(links.size){const [a,b]=links.values().next().value;let u=a,v=b;const loop=[a];let closed=false;
    for(let guard=0;guard<200000;guard++){links.delete(u+'|'+v);from.get(u)?.delete(v);if(v===a){closed=true;break}loop.push(v);const next=from.get(v)?.values().next();if(!next||next.done)break;u=v;v=next.value;}
    if(closed&&loop.length>=3)result.push('M'+loop.map(pt).join('L')+'Z');
   }return result.join(' ');
  }
  const output=[];for(const [kind,threshold,opacity] of [['meadow',.24,.42],['grove',.24,.35],['rock',.24,.28],['meadow',.62,.22],['grove',.65,.25],['rock',.65,.22]]){
   const parts=[];for(let j=0;j<rows-1;j++)for(let i=0;i<cols-1;i++){const a=nodes[j][i],b=nodes[j][i+1],c=nodes[j+1][i+1],d=nodes[j+1][i];for(const t of [[a,b,c],[a,c,d]]){const p=clip(t,kind,threshold);if(p.length>=3)parts.push(p)}}
   output.push({kind,opacity,d:outline(parts)});
  }return terrainCache=output;
 }
 const resourceKind={mine:'rock',forest:'grove',farm:'meadow'};
 const zoneNames={rock:'Каменистая равнина',grove:'Лесной край',meadow:'Речная долина'};
 // Anchor and body centre must both belong to the same resource parcel.
 // A building may clear the parcel margin, but never jump to an unrelated biome.
 function resourceZone(type,x,y){const kind=resourceKind[type];if(!kind)return null;return zones.find(z=>z.kind===kind&&Math.abs(x-z.x)<=z.rx&&Math.abs(y-z.y)<=z.ry&&polygonDistance(x,y,z.pts)<=-.12&&polygonDistance(x,y-.75,z.pts)<=-.35)||null}
 function siteAllowed(type,x,y){return landSite(x,y)&&(!resourceKind[type]||!!resourceZone(type,x,y))&&(type!=='port'||scenario==='plain'||coastal(x,y))}
 function siteBiome(type,x,y){const z=resourceZone(type,x,y)||zoneAt(x,y-.75);return type==='port'&&scenario!=='plain'?'Берег водоёма':z?zoneNames[z.kind]:'Открытая площадка'}
 return {resourceKind,resourceZone,siteAllowed,siteBiome,zoneNames,seed,biome,mirror,random,rivers,lakes,water,distance,landSite,coastal,hash,riverDistance,zones,transitions,zoneAt,scenery,sideX,terrainContours};
}
window.LGWorld={MAX,S,bounds,create,lineDistance,polygonDistance,polygonGap};})();
