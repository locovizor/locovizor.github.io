global.window=global;require('../assets/local.js');require('../js/engine.js');require('../js/logistics/world.js');
const {create,bounds,polygonGap,polygonDistance}=LGWorld;let stats={},fail=[],lakeGap=Infinity,minZoneGap=Infinity, total=0, groups=0, transitionTotal=0, transitionObjects=0, startMin=Infinity, startMax=0;
for(let i=0;i<9;i++){const w=create(203983+i*98431),b=bounds(4),id=w.biome.id;stats[id]=(stats[id]||0)+1;const bad=(why)=>fail.push({seed:w.seed,why});const start=bounds(0);for(const type of ['mine','forest','farm']){let n=0;for(let y=start.y0+2;y<=start.y1-2;y++)for(let x=start.x0+2;x<=start.x1-2;x++){if(w.siteAllowed(type,x,y)){n++;if(w.resourceZone(type,x,y)?.kind!==w.resourceKind[type])bad('resource mismatch')}}if(!n)bad('missing start resource parcel: '+type)}if(w.lakes.length!==(id==='industrial'?0:1))bad('lake count');for(const l of w.lakes)for(let j=0;j<l.pts.length;j++){const a=l.pts[j],b=l.pts[(j+1)%l.pts.length];for(let k=0;k<=50;k++){const t=k/50,d=w.riverDistance(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t);lakeGap=Math.min(lakeGap,d);if(d<2.98)bad('lake separation')}}
for(let j=0;j<w.zones.length;j++){const z=w.zones[j];for(const p of z.pts)if(p[0]<b.x0||p[0]>b.x1||p[1]<b.y0||p[1]>b.y1||w.distance(...p)<.44)bad('zone bounds/water');for(const q of w.zones.slice(j+1)){const d=polygonGap(z.pts,q.pts);minZoneGap=Math.min(minZoneGap,d);if(d<.5499)bad('zone overlap')}}
transitionTotal+=w.transitions.length;const inStart=w.transitions.filter(z=>z.x>start.x0&&z.x<start.x1&&z.y>start.y0&&z.y<start.y1).length;startMin=Math.min(startMin,inStart);startMax=Math.max(startMax,inStart);if(inStart<2)bad('too few start transitions');for(let j=0;j<w.transitions.length;j++){const z=w.transitions[j];for(const p of z.pts)if(p[0]<b.x0||p[0]>b.x1||p[1]<b.y0||p[1]>b.y1||w.distance(...p)<.44)bad('transition bounds/water');for(const q of [...w.zones,...w.transitions.slice(j+1)])if(polygonGap(z.pts,q.pts)<.5499)bad('transition overlap')}
const by=new Map;for(const o of w.scenery){total++;if(o.fringe!==undefined){const z=w.zones.find(z=>z.id===o.fringe);if(!z||polygonDistance(o.x,o.y,z.pts)>.951||[...w.zones,...w.transitions].some(q=>polygonDistance(o.x,o.y,q.pts)<o.radius))bad("fringe placement")}if(o.transition!==null){transitionObjects++;const z=w.transitions.find(z=>z.id===o.transition);if(!z||polygonDistance(o.x,o.y,z.pts)>-o.radius)bad("object outside transition")}if(!by.has(o.group))by.set(o.group,[]);by.get(o.group).push(o);const d=w.distance(o.x,o.y);if(o.kind==='wave'?d> -o.radius:d<o.radius)bad('object water');if(o.zone!==null&&polygonDistance(o.x,o.y,w.zones.find(z=>z.id===o.zone).pts)>-o.radius)bad('object zone');}groups+=by.size;
for(const g of by.values())if(g.length<2)bad('group');}
console.log(JSON.stringify({stats,total,groups,transitionTotal,transitionObjects,startMin,startMax,lakeGap,minZoneGap,fail:fail.slice(0,20),failCount:fail.length}));

if(fail.length)process.exitCode=1;

require('../js/logistics/scenarios.js');
require('../js/logistics/lattice.js');
require('../js/stand/builder-grid.js');
const assert=require('node:assert/strict');
const plain=create(1200,'plain'),river=create(1200,'river'),vertical=create(1202,'river'),delta=create(1200,'delta');
assert.deepEqual(plain.rivers,[]);
assert.deepEqual(plain.lakes,[]);
assert.equal(river.rivers.length,1);
assert.equal(delta.rivers.length,2);
assert.deepEqual(delta.rivers,create(1200,'delta').rivers);
const endDirection=world=>world.rivers[0].pts.at(-1).map((v,i)=>Math.abs(v-world.rivers[0].pts[0][i]));
assert(endDirection(river)[0]>endDirection(river)[1]);
assert(endDirection(vertical)[1]>endDirection(vertical)[0]);
assert.notDeepEqual(LGScenarios.industry(1200,false),LGScenarios.industry(1201,false));
assert.deepEqual(LGScenarios.industry(1200,false).mill,['town','port']);
for(const row of [-3,0,1,14]){
 const p=[6,row],links=LGLattice.neighbors(...p,true);
 assert.equal(links.length,6);
 for(const neighbor of links)assert(LGLattice.neighbors(...neighbor,true).some(([x,y])=>x===p[0]&&y===p[1]));
 const points=links.map(link=>LGLattice.point(...link,true)),center=LGLattice.point(...p,true);
 for(const from of points)assert.equal(points.filter(to=>LGLattice.canTurn(from,center,to)).length,3);
 assert.deepEqual(LGLattice.nearest(...LGLattice.point(...p,true),true),p);
}
for(const from of LVBuilderGrid.dx.keys()){
 const options=[...LVBuilderGrid.dx.keys()].filter(to=>LVBuilderGrid.canTurn(from,to));
 assert.equal(options.length,3);
 assert(!options.includes(from));
}
console.log('Procedural scenarios, branching industry and hex adjacency passed');
