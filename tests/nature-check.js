global.window=global;require('../assets/local.js');require('../js/engine.js');require('../js/logistics/nature.js');require('../js/logistics/rail.js');const assert=require('node:assert/strict');const N=LGNature;const dry=()=>100,wet=()=>-1;
const tree=N.pieces({x:0,y:0,r:1,kind:'pine'})[0];const hit=(p,d,w=dry)=>N.blocked(p,N.index(d),w);
assert(hit(tree,'M-40 0L40 0'));assert(!hit(tree,'M-40 19L40 19'));assert(hit(tree,'M-40 19L40 19',wet));assert(!hit(tree,'M-40 23L40 23',wet));
assert(!hit(tree,'M-40 19L40 19',(x,y)=>y<.1?-1:100));
const rock=N.pieces({x:0,y:0,r:1,kind:'rock'});assert(hit(rock[0],'M-20 -40L-20 40')===false);assert(hit(rock[0],'M-10 -40L-10 40'));assert(!hit(rock[1],'M-10 -40L-10 40'));assert(hit(rock[1],'M15 -40L15 40'));
const d=LGRail.track(new Set(['0,0|1,0','1,0|1,1']),new Set());const a=N.railSegments(d);assert(a.length>20);assert(N.railSegments('M0 0L10 0 M50 0L60 0').length===2);
assert(!hit(N.pieces({x:1.33,y:-.29,r:1,kind:'flower'})[1],d));
console.log('Precise geometry: 12 assertions passed');
