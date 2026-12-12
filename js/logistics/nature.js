/* Geometry shared by nature rendering and clearance. Units: SVG pixels. */
(function installNature(){'use strict';
const S=40, CELL=40, cache=new WeakMap();
const segDist=(p,a,b)=>{const x=b[0]-a[0],y=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y||1)));return Math.hypot(p[0]-a[0]-t*x,p[1]-a[1]-t*y)};
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
function gap(a,b,c,d){if(cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)return 0;return Math.min(segDist(a,c,d),segDist(b,c,d),segDist(c,a,b),segDist(d,a,b))}
function inside(p,poly){let v=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])v=!v}return v}
function bounds(pts,pad=0){return [Math.min(...pts.map(p=>p[0]))-pad,Math.min(...pts.map(p=>p[1]))-pad,Math.max(...pts.map(p=>p[0]))+pad,Math.max(...pts.map(p=>p[1]))+pad]}
function overlap(a,b){return a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1]}
function quad(a,b,c,n=16){return Array.from({length:n},(_,i)=>{const t=(i+1)/n,u=1-t;return [u*u*a[0]+2*u*t*b[0]+t*t*c[0],u*u*a[1]+2*u*t*b[1]+t*t*c[1]]})}
function circle(x,y,r){return Array.from({length:36},(_,i)=>[x+r*Math.cos(i*Math.PI/18),y+r*Math.sin(i*Math.PI/18)])}
function path(p,closed){return 'M'+p.map(q=>q.map(v=>+v.toFixed(3)).join(' ')).join('L')+(closed?'Z':'')}
function pieces(o){if(cache.has(o))return cache.get(o);const k=.85+.15*o.r, x=o.x*S,y=o.y*S, conv=p=>p.map(([u,v])=>[x+u*k,y+v*k]);const out=[];
 const add=(p,detail=null,stroke=0,closed=true)=>{const pts=conv(p);out.push({pts,closed,stroke,box:bounds(pts,stroke/2),d:path(pts,closed),detail:detail?path(conv(detail),true):'',id:out.length})};
 const line=(p,w)=>add(p,null,w,false);
 switch(o.kind){
 case 'pine':add([[0,-12],[-7,0],[-3,0],[-10,9],[10,9],[3,0],[7,0]],[[0,-12],[-7,0],[0,0],[-10,9],[0,9]]);break;
 case 'broad':add(circle(0,0,8),circle(-.5,-2,4.5));break;
 case 'rock':add([[-10,3],[-4,-8],[6,-6],[11,2],[1,7]],[[-10,3],[-4,-8],[6,-6],[1,-1]]);add([[8,-4],[12,-8],[17,-4],[15,1]],[[8,-4],[12,-8],[13,-3]]);break;
 case 'flower':for(const p of [[-5,0],[0,-4],[5,2]])line([p,[p[0]+.1,p[1]]],2.5);break;
 case 'bush':{const a=[-8,1],b=[0,-4],c=[9,-3],d=[5,7],e=[-2,7];add([a,...quad(a,[-6,-6],b),...quad(b,[4,-8],c),...quad(c,[13,4],d),e,...quad(e,[-10,6],a)]);break}
 case 'grass':for(const [a,b,c] of [[[-5,4],[-5,-1],[-7,-3]],[[0,4],[1,-3],[0,-5]],[[5,4],[5,0],[8,-2]]])line([a,...quad(a,b,c)],1.45);break;
 case 'heath':add([[-9,4],[-4,-3],[2,-4],[6,2],[1,5]]);add([[5,-3],[9,-6],[12,-1],[9,1]]);break;
 case 'reed':for(const [a,b] of [[[-4,6],[-4,-1]],[[0,6],[0,-3]],[[4,6],[4,0]]])line([a,b],1.4);break;
 case 'wave':line([[-8,0],[8,0]],1.2);line([[-2,5],[8,5]],1.2);break;
 }
 cache.set(o,out);return out;
}
// Only M/L/Q are emitted by the rail renderer. Never connect separate subpaths.
function railSegments(d){const tokens=d.match(/[MLQ]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi)||[];const out=[];let p=null,i=0;const pt=()=>[Number(tokens[i++]),Number(tokens[i++])];while(i<tokens.length){const cmd=tokens[i++];if(cmd==='M')p=pt();else if(cmd==='L'){const q=pt();out.push([p,q]);p=q}else if(cmd==='Q'){const b=pt(),q=pt();if(Math.abs(cross(p,b,q))<1e-8&&(b[0]-p[0])*(b[0]-q[0])+(b[1]-p[1])*(b[1]-q[1])<=0){out.push([p,q]);p=q}else{for(const v of quad(p,b,q,24)){out.push([p,v]);p=v}}}else throw Error('Unknown rail command: '+cmd)}return out}
function index(d,wide=''){
 const buckets=new Map();
 for(const [path,dry,wet] of [[d,8.08,11.08],[wide,12.08,14.08]]){
  for(const [a,b] of railSegments(path)){
   const box=[Math.min(a[0],b[0])-wet,Math.min(a[1],b[1])-wet,Math.max(a[0],b[0])+wet,Math.max(a[1],b[1])+wet],item={a,b,box,dry,wet};
   for(let y=Math.floor(box[1]/CELL);y<=Math.floor(box[3]/CELL);y++)for(let x=Math.floor(box[0]/CELL);x<=Math.floor(box[2]/CELL);x++){
    const k=x+','+y;if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(item);
   }
  }
 }
 return buckets;
}
function hits(p,a,b,width){const r=width+p.stroke/2;if(!overlap(p.box,bounds([a,b],width)))return false;if(p.closed&&(inside(a,p.pts)||inside(b,p.pts)))return true;for(let i=1;i<p.pts.length;i++)if(gap(a,b,p.pts[i-1],p.pts[i])<=r)return true;return p.closed&&gap(a,b,p.pts.at(-1),p.pts[0])<=r}
// Bridge shoulders are clipped by the same water mask used for rendering.
// Sample only the small additional 3 px band when ordinary ballast does not intersect.
function bridgeContact(p,e,waterDistance){
 // Signed distance to water cannot change faster than distance travelled.
 // Reject a dry box before sampling its perimeter or the bridge shoulder.
 const [x0,y0,x1,y1]=p.box;
 const d=waterDistance((x0+x1)/(2*S),(y0+y1)/(2*S));
 if(d>.175+Math.hypot(x1-x0,y1-y0)/(2*S))return false;
 const pad=p.stroke/2, left=Math.max(p.box[0],e.box[0]),right=Math.min(p.box[2],e.box[2]),top=Math.max(p.box[1],e.box[1]),bottom=Math.min(p.box[3],e.box[3]);
 const check=q=>{if(segDist(q,e.a,e.b)>e.wet-.04||waterDistance(q[0]/S,q[1]/S)>.175)return false;if(p.closed&&inside(q,p.pts))return true;for(let i=1;i<p.pts.length;i++)if(segDist(q,p.pts[i-1],p.pts[i])<=pad+.035)return true;return p.closed&&segDist(q,p.pts.at(-1),p.pts[0])<=.035};
 // Explicit perimeter samples include thin strokes and tiny fragments.
 for(let i=0;i<p.pts.length-(p.closed?0:1);i++){const a=p.pts[i],b=p.pts[(i+1)%p.pts.length],n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.45));for(let j=0;j<=n;j++){const t=j/n,q=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];if(check(q))return true;}}
 for(let y=top;y<=bottom+.001;y+=.65)for(let x=left;x<=right+.001;x+=.65)if(check([x,y]))return true;return false;
}
function blocked(p,buckets,waterDistance){if(!buckets.size)return false;let seen;
 for(let y=Math.floor(p.box[1]/CELL);y<=Math.floor(p.box[3]/CELL);y++)for(let x=Math.floor(p.box[0]/CELL);x<=Math.floor(p.box[2]/CELL);x++)for(const e of buckets.get(x+','+y)||[]){if(!overlap(p.box,e.box))continue;seen??=new Set();if(seen.has(e))continue;seen.add(e);if(hits(p,e.a,e.b,e.dry))return true;if(hits(p,e.a,e.b,e.wet)&&bridgeContact(p,e,waterDistance))return true}return false}
// Building art is translated by -9px. Separate the yard, access apron, and status strip.
function siteHit(p,s){const X=(s.mapX??s.x)*S,Y=s.y*S,rects=[[-33,-66,33,-13],[-18,-15,18,-2],[-7,-7,7,7],[-27,6,27, s.type==='factory'||s.type==='mill'||s.type==='food'?23:15]];
 for(const [l,t,r,b] of rects){const rect=[X+l,Y+t,X+r,Y+b];if(!overlap(rect,p.box))continue;const a=[rect[0],rect[1]],b0=[rect[2],rect[1]],c=[rect[2],rect[3]],d=[rect[0],rect[3]];if(p.pts.some(v=>v[0]>=rect[0]&&v[0]<=rect[2]&&v[1]>=rect[1]&&v[1]<=rect[3])||[[a,b0],[b0,c],[c,d],[d,a]].some(([u,v])=>hits(p,u,v,0)))return true;
 }return false}

window.LGNature={adopt:(o,p)=>cache.set(o,p),install:installNature,pieces,index,blocked,siteHit,railSegments,hits};})();
