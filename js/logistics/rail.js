/* Единая геометрия для отрисовки рельсов и движения поездов. */
(function(){'use strict';const S=40,R=14, key=(x,y)=>`${x},${y}`,pos=k=>k.split(',').map(Number),px=k=>pos(k).map(n=>n*S), edge=(a,b)=>[a,b].sort().join('|');
const f=p=>p.map(n=>+n.toFixed(3)).join(' '), towards=(a,b,r=R)=>{const d=Math.hypot(b[0]-a[0],b[1]-a[1]);return [a[0]+(b[0]-a[0])*r/d,a[1]+(b[1]-a[1])*r/d]};
function graph(edges){const g=new Map;for(const e of edges){const [a,b]=e.split('|');if(!g.has(a))g.set(a,[]);if(!g.has(b))g.set(b,[]);g.get(a).push(b);g.get(b).push(a)}return g}
function corner(a,b,c){return [towards(b,a),b,towards(b,c)]}
function track(edges,stations,point=px,canTurn=null){const g=graph(edges),parts=[];for(const e of edges){const [a,b]=e.split('|'),A=point(a),B=point(b),u=g.get(a).length>1?towards(A,B):A,v=g.get(b).length>1?towards(B,A):B;parts.push(`M${f(u)}L${f(v)}`)}for(const [k,ns] of g){if(ns.length<2)continue;const B=point(k);for(let i=0;i<ns.length;i++){const A=point(ns[i]);if(stations.has(k))parts.push(`M${f(towards(B,A))}L${f(B)}`);for(let j=i+1;j<ns.length;j++){if(canTurn&&!canTurn(ns[i],k,ns[j]))continue;const [u,v,w]=corner(A,B,point(ns[j]));parts.push(`M${f(u)}Q${f(v)} ${f(w)}`)}}}return parts.join(' ')}
// Overlay follows the FULL network, not the topology of the selected edges.
// Join consecutive pieces to avoid restarting the dash pattern at every cell.
function overlay(edges,selected,stations=new Set(),point=px,canTurn=null){
 const g=graph(edges),parts=[],mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
 const line=(a,b)=>parts.push({a,b});const quad=(a,c,b)=>parts.push({a,b,c});
 for(const e of selected){if(!edges.has(e))continue;const [a,b]=e.split('|'),A=point(a),B=point(b);line(g.get(a).length>1?towards(A,B):A,g.get(b).length>1?towards(B,A):B)}
 for(const [k,ns] of g){if(ns.length<2)continue;const B=point(k);for(let i=0;i<ns.length;i++){const a=ns[i],on=selected.has(edge(k,a));if(on&&stations.has(k))line(towards(B,point(a)),B);for(let j=i+1;j<ns.length;j++){const b=ns[j],other=selected.has(edge(k,b));if((!on&&!other)||(canTurn&&!canTurn(a,k,b)))continue;const [u,v,w]=corner(point(a),B,point(b));if(on&&other)quad(u,v,w);else if(ns.length===2&&!stations.has(k)){const l=mid(u,v),r=mid(v,w),m=mid(l,r);if(on)quad(u,l,m);else quad(m,r,w)}}}}
 const adj=new Map();parts.forEach((p,i)=>{for(const q of [p.a,p.b]){const k=f(q);if(!adj.has(k))adj.set(k,[]);adj.get(k).push(i)}});const used=new Set(),out=[];
 function walk(start,index){let k=start,d='M'+k;while(!used.has(index)){used.add(index);const p=parts[index],next=f(p.a)===k?f(p.b):f(p.a);d+=p.c?'Q'+f(p.c)+' '+next:'L'+next;k=next;const ns=adj.get(k);if(ns.length!==2)break;const n=ns.find(i=>!used.has(i));if(n===undefined)break;index=n}out.push(d)}
 for(const [k,ns] of adj)if(ns.length!==2)for(const i of ns)if(!used.has(i))walk(k,i);for(let i=0;i<parts.length;i++)if(!used.has(i))walk(f(parts[i].a),i);return out.join(' ');
}
function motion(keys,point=px){const p=keys.map(point),points=[p[0]],segmentEdges=[];const add=(q,e)=>{const a=points[points.length-1];if(Math.hypot(q[0]-a[0],q[1]-a[1])>1e-6){points.push(q);segmentEdges.push(e)}};for(let i=1;i<p.length-1;i++){const [a,b,c]=corner(p[i-1],p[i],p[i+1]),before=edge(keys[i-1],keys[i]),after=edge(keys[i],keys[i+1]);add(a,before);for(let j=1;j<=12;j++){const t=j/12,u=1-t;add([u*u*a[0]+2*u*t*b[0]+t*t*c[0],u*u*a[1]+2*u*t*b[1]+t*t*c[1]],j<=6?before:after)}}add(p[p.length-1],edge(keys[keys.length-2],keys[keys.length-1]));const dist=[0];for(let i=1;i<points.length;i++)dist.push(dist[i-1]+Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]));return {points,dist,length:dist[dist.length-1],segmentEdges}}
function edgeAt(m,d){if(d<0||d>=m.length)return null;let lo=0,hi=m.dist.length-1;while(lo+1<hi){const mid=(lo+hi)>>1;if(m.dist[mid]<=d)lo=mid;else hi=mid}return m.segmentEdges[lo]||null}
function at(m,d){d=Math.max(0,Math.min(m.length,d));let lo=0,hi=m.dist.length-1;while(lo+1<hi){const mid=(lo+hi)>>1;if(m.dist[mid]<=d)lo=mid;else hi=mid}const a=m.points[lo],b=m.points[hi],t=(d-m.dist[lo])/(m.dist[hi]-m.dist[lo]||1);return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]}
function pose(m,d){const p=at(m,d),a=at(m,d-2),b=at(m,d+2);return [p[0],p[1],Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI]}
function withLanes(m,parallel){
 m.lanes=[];
 for(let i=0;i<m.segmentEdges.length;i++){
  if(!parallel.has(m.segmentEdges[i]))continue;
  const start=m.dist[i];
  while(parallel.has(m.segmentEdges[i+1]))i++;
  m.lanes.push([start,m.dist[i+1]]);
 }
 return m;
}
function lanePose(m,d){
 const center=pose(m,d),lane=m.lanes.find(([start,end])=>d>=start&&d<=end);
 if(!lane)return center;
 const [x,y,angle]=center;
 const offset=6*Math.min(1,(d-lane[0])/10,(lane[1]-d)/10);
 const radians=angle*Math.PI/180;
 return [x-Math.sin(radians)*offset,y+Math.cos(radians)*offset,angle];
}
function junctionClear(k,from,to,other,parallel,point=px){
 const opposite=from===other.to&&parallel.has(edge(from,k))||
  to===other.from&&parallel.has(edge(to,k));
 if(!opposite||from===other.from||to===other.to)return false;
 if(from===other.to&&to===other.from&&parallel.has(edge(from,k))&&parallel.has(edge(to,k)))return true;
 const samples=(a,b)=>{
  const m=withLanes(motion([a,k,b],point),parallel),out=[];
  // The center portion contains the turnout curve and its transitions to each track.
  for(let d=19;d<=m.length-19;d+=1.5)out.push(lanePose(m,d));
  return out;
 };
 const a=samples(from,to),b=samples(other.from,other.to);
 return a.every(([x,y])=>b.every(([u,v])=>(x-u)**2+(y-v)**2>=10.5**2));
}
window.LGRail={track,overlay,motion,edgeAt,pose,withLanes,lanePose,junctionClear,graph,key,pos,edge};})();
