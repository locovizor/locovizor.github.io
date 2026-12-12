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
