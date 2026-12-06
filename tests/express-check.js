global.window=global;require('../js/logistics/rail.js');const assert=require('node:assert/strict'),R=LGRail;
const e1='0,0|1,0',e2='1,0|1,1',e3='1,0|2,0',full=new Set([e1,e2]);
const both=R.overlay(full,full);assert.match(both,/Q40 0 40 14/);assert.equal((both.match(/M/g)||[]).length,1);assert.equal(R.overlay(full,new Set([e1])),'M0 0L26 0Q33 0 36.5 3.5');assert.match(R.overlay(full,new Set([e2])),/Q40 7 36.5 3.5/);assert(!R.overlay(new Set([e1,e2,e3]),new Set([e1,e2])).includes('L40 0'));assert.equal(R.overlay(full,new Set(['2,2|3,2'])),'');
const m=R.motion(['0,0','1,0','1,1']);assert.equal(R.edgeAt(m,0),e1);assert.equal(R.edgeAt(m,m.length*.48),e1);assert.equal(R.edgeAt(m,m.length*.52),e2);assert.equal(R.edgeAt(m,m.length-1),e2);assert.equal(R.edgeAt(m,m.length),null);assert.equal(R.edgeAt(m,-1),null);assert.equal(m.segmentEdges.length,m.points.length-1);
console.log('Express: 13 geometry and speed assertions passed');
