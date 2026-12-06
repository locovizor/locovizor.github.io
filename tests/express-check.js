global.window=global;require('../js/logistics/rail.js');const assert=require('node:assert/strict'),R=LGRail;
const e1='0,0|1,0',e2='1,0|1,1',e3='1,0|2,0',full=new Set([e1,e2]);
const both=R.overlay(full,full);assert.match(both,/Q40 0 40 14/);assert.equal((both.match(/M/g)||[]).length,1);assert.equal(R.overlay(full,new Set([e1])),'M0 0L26 0Q33 0 36.5 3.5');assert.match(R.overlay(full,new Set([e2])),/Q40 7 36.5 3.5/);assert(!R.overlay(new Set([e1,e2,e3]),new Set([e1,e2])).includes('L40 0'));assert.equal(R.overlay(full,new Set(['2,2|3,2'])),'');
const m=R.motion(['0,0','1,0','1,1']);assert.equal(R.edgeAt(m,0),e1);assert.equal(R.edgeAt(m,m.length*.48),e1);assert.equal(R.edgeAt(m,m.length*.52),e2);assert.equal(R.edgeAt(m,m.length-1),e2);assert.equal(R.edgeAt(m,m.length),null);assert.equal(R.edgeAt(m,-1),null);assert.equal(m.segmentEdges.length,m.points.length-1);
console.log('Express: 13 geometry and speed assertions passed');

const west='4,5', junction='5,5', east='6,5', south='5,6', north='5,4';
const double=new Set([west,east,south,north].map(k=>R.edge(junction,k)));
const eastbound=R.withLanes(R.motion([west,junction,east]),double);
const westbound=R.withLanes(R.motion([east,junction,west]),double);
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
