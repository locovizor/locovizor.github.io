global.window=global;require('../assets/local.js');require('../js/engine.js');require('../js/logistics/rail.js');const assert=require('node:assert/strict'),R=LGRail;
const e1='0,0|1,0',e2='1,0|1,1',e3='1,0|2,0',full=new Set([e1,e2]);
const both=R.overlay(full,full);assert.match(both,/Q40 0 40 14/);assert.equal((both.match(/M/g)||[]).length,1);assert.equal(R.overlay(full,new Set([e1])),'M0 0L26 0Q33 0 36.5 3.5');assert.match(R.overlay(full,new Set([e2])),/Q40 7 36.5 3.5/);assert(!R.overlay(new Set([e1,e2,e3]),new Set([e1,e2])).includes('L40 0'));assert.equal(R.overlay(full,new Set(['2,2|3,2'])),'');
const m=R.motion(['0,0','1,0','1,1']);assert.equal(R.edgeAt(m,0),e1);assert.equal(R.edgeAt(m,m.length*.48),e1);assert.equal(R.edgeAt(m,m.length*.52),e2);assert.equal(R.edgeAt(m,m.length-1),e2);assert.equal(R.edgeAt(m,m.length),null);assert.equal(R.edgeAt(m,-1),null);assert.equal(m.sampleCount,15);
console.log('Express: 13 geometry and speed assertions passed');

const west='4,5', junction='5,5', east='6,5', south='5,6', north='5,4';
const double=new Set([west,east,south,north].map(k=>R.edge(junction,k)));
const eastbound=R.motion([west,junction,east],undefined,double);
const westbound=R.motion([east,junction,west],undefined,double);
assert.equal(R.lanePose(eastbound,40)[1],206);
assert.equal(R.lanePose(westbound,40)[1],194);
assert(R.junctionClear(junction,south,east,{from:east,to:north},double));
assert(!R.junctionClear(junction,north,east,{from:east,to:south},double));
assert(!R.junctionClear(junction,south,east,{from:west,to:east},double));
assert(!R.junctionClear(junction,south,east,{from:east,to:north},new Set()));
console.log('Double track: 6 lane and junction assertions passed');

const hexEdges=new Set(['0,0|1,0','1,0|1,1','0,1|1,0']);
const hexPoint=k=>{const [x,y]=R.pos(k);return [x*40+(y%2)*20,y*40]};
const canTurn=(a,b,c)=>{
  const [u,v]=hexPoint(a),[x,y]=hexPoint(b),[p,q]=hexPoint(c);
  return (x-u)*(p-x)+(y-v)*(q-y)>=0;
};
assert.equal((R.track(hexEdges,new Set(),hexPoint,canTurn).match(/Q/g)||[]).length,1);
assert.equal((R.overlay(hexEdges,hexEdges,new Set(),hexPoint,canTurn).match(/Q/g)||[]).length,1);

// Compare geometry independently of dash direction and path order.
function canonical(d){
  const tokens=d.match(/[MLQ]|-?[0-9.]+/g)||[],parts=[];
  let i=0,k;
  const point=()=>tokens[i++]+','+tokens[i++];
  while(i<tokens.length){
    const c=tokens[i++];
    if(c==='M'){k=point();continue}
    const via=c==='Q'?point():'',end=point();
    parts.push([k,end].sort().join('/')+'@'+via);
    k=end;
  }
  return parts.sort();
}
const grid=new Set(), marked=new Set(),station=new Set(['4,4']),pen=R.ink();
let seed=1691;
const rand=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)%n;
for(let step=0;step<220;step++){
  const changes=new Set();
  for(let n=0;n<3;n++){
    const x=rand(8),y=rand(8),dx=rand(2),k=R.edge(R.key(x,y),R.key(x+dx,y+1-dx));
    changes.add(k);
    if(grid.has(k)&&rand(2)){grid.delete(k);marked.delete(k)}
    else {grid.add(k);if(rand(4))marked.add(k);else marked.delete(k)}
  }
  assert.deepEqual(canonical(pen.update(grid,marked,station,changes)),canonical(R.overlay(grid,marked,station)));
}
console.log('Incremental overlay: 220 changes passed');
