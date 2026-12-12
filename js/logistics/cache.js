/* The terrain is immutable for a given region/theme. The track canvas also
   holds scenery, so removing rails restores the exact sprites underneath. */
(() => {
  'use strict';
  const ns='http://www.w3.org/2000/svg';
  function surface(source){
    const host=document.createElementNS(ns,'foreignObject');
    host.setAttribute('pointer-events','none');
    host.setAttribute('data-lg-cache','');
    host.setAttribute('display','none');
    host.style.overflow='hidden';
    source.after(host);
    const canvas=document.createElement('canvas');
    canvas.style.cssText='display:block;width:100%;height:100%;pointer-events:none';
    host.append(canvas);
    const ctx=canvas.getContext('2d');
    let revision=0;
    function open([x,y,w,h],scale){
      for(const [k,v] of Object.entries({x,y,width:w,height:h}))host.setAttribute(k,v);
      const width=Math.round(w*scale),height=Math.round(h*scale);
      if(canvas.width!==width||canvas.height!==height){
        canvas.width=width;canvas.height=height;
      }else{
        ctx.resetTransform();ctx.clearRect(0,0,width,height);
      }
      ctx.setTransform(scale,0,0,scale,-x*scale,-y*scale);
      ctx.lineCap=ctx.lineJoin='round';
    }
    function show(){
      host.dataset.cacheVersion=String(++revision);
      host.removeAttribute('display');
      source.setAttribute('display','none');
    }
    return {host,ctx,open,show};
  }
  // Both layers have an integer number of pixels per tile, even on a phone.
  // Limit memory on low-memory devices, independently of monitor pixel ratio.
  function resolution(){
    if(navigator.deviceMemory<=2||innerWidth<600)return 1;
    return innerWidth>=1800&&navigator.deviceMemory>=8?1.75:1.5;
  }
  function create(map,source){
    const output=surface(source),ctx=output.ctx;
    let box,dirty=false;
    function resume(){
      if(!dirty||document.hidden||map.closest('#sim-logistics').hidden)return;
      output.open(box,resolution());
      for(const el of source.querySelectorAll('path')){
        const css=getComputedStyle(el),path=new Path2D(el.getAttribute('d'));
        ctx.globalAlpha=Number(css.opacity);
        if(css.fill!=='none'){ctx.fillStyle=css.fill;ctx.fill(path)}
        if(css.stroke!=='none'&&parseFloat(css.strokeWidth)>0){
          ctx.strokeStyle=css.stroke;ctx.lineWidth=parseFloat(css.strokeWidth);ctx.stroke(path);
        }
      }
      ctx.globalAlpha=1;
      output.show();dirty=false;
    }
    return {invalidate(b){box=b;dirty=true;resume()},resume};
  }
  const styles=[
    ['pine','forest'],['broad','green'],['rock','stone'],['bush','green'],['heath','stone'],
    ['pine','land',0,.22,true],['broad','land',0,.22,true],['rock','roof',0,.29,true],
    ['grass','grass-stroke',1.45,.8],['reed','forest',1.4,.8],['flower','flower',2.5,.8],['wave','wave',1.2,.3]
  ];
  const palette=['bridge-2','bridge','bed','sleeper','track','double',...styles.map(s=>s[1])];
  // Local tiles include neighbours for the true curve at every boundary. The
  // extra margin also covers the widest bridge and a whole scenery sprite.
  const SIDE=160, MARGIN=64;
  function trackLayer(map,source){
    const output=surface(source), ctx=output.ctx;
    const overlay=document.createElementNS(ns,'g');
    overlay.setAttribute('pointer-events','none');
    output.host.after(overlay);
    const scratch=()=>document.createElement('canvas').getContext('2d');
    const deck=scratch(),mask=scratch();
    let scale,world,area,columns,rows,tiles,water,colors,siteCount=0,revision=0;
    const dirty=new Set(),pending=new Set(),extents=new Map();
    function visit(left,top,right,bottom,fn){
      const x0=Math.max(0,Math.floor((left-area[0])/SIDE)),x1=Math.min(columns-1,Math.floor((right-area[0])/SIDE));
      const y0=Math.max(0,Math.floor((top-area[1])/SIDE)),y1=Math.min(rows-1,Math.floor((bottom-area[1])/SIDE));
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)fn(tiles[x+y*columns]);
    }
    function link(e,exists,point){
      const [a,b]=e.split('|'),[x,y]=point(a),[u,v]=point(b);
      if(exists)extents.set(e,[Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v)]);
      else extents.delete(e);
      visit(Math.min(x,u)-MARGIN,Math.min(y,v)-MARGIN,Math.max(x,u)+MARGIN,Math.max(y,v)+MARGIN,t=>{
        if(exists)t.edges.add(e);else t.edges.delete(e);
        dirty.add(t);
      });
    }
    function theme(){
      revision++;
      const css=getComputedStyle(map);
      colors=Object.fromEntries(palette.map(name=>[name,css.getPropertyValue('--lg-'+name).trim()]));
      if(tiles)for(const t of tiles)dirty.add(t);
    }
    function start(region,box,edges,point){
      world=region;area=box;scale=resolution();siteCount=0;
      const [x,y,w,h]=box;
      output.open(box,scale);
      columns=Math.ceil(w/SIDE);rows=Math.ceil(h/SIDE);
      tiles=Array.from({length:columns*rows},(_,i)=>({
        x:x+i%columns*SIDE,y:y+Math.floor(i/columns)*SIDE,edges:new Set(),pieces:[]
      }));
      pending.clear();dirty.clear();extents.clear();theme();
      for(const e of edges)link(e,true,point);
      const lim=LGWorld.bounds(LGWorld.MAX),s=LGWorld.S;
      for(const o of world.scenery)for(const p of LGNature.pieces(o)){
        const [l,t,r,b]=p.box;
        if(l<lim.x0*s||r>lim.x1*s||t<lim.y0*s||b>lim.y1*s)continue;
        // Precompile paths once per new world. A piece can overlap several tiles.
        const item={o,p,body:new Path2D(p.d),detail:p.detail?new Path2D(p.detail):null};
        visit(l-1,t-1,r+1,b+1,tile=>tile.pieces.push(item));
      }
      water=Array.from(document.getElementById('lg-bridge-mask').children,el=>({
        path:new Path2D(el.getAttribute('d')),width:Number(el.getAttribute('stroke-width')),fill:el.getAttribute('fill')!=='none'
      }));
      for(const c of [deck,mask]){
        c.canvas.width=c.canvas.height=SIDE*scale;
        c.lineCap=c.lineJoin='round';
      }
    }
    function scenery(t,sites,d,wide){
      if(!t.pieces.length)return;
      const index=LGNature.index(d,wide),kinds={};
      for(const item of t.pieces){
        const {o,p}=item;
        if(sites.some(s=>Math.abs(s.mapX-o.x)<1.5&&Math.abs(s.y-o.y)<2.25&&LGNature.siteHit(p,s)))continue;
        if(LGNature.blocked(p,index,world.distance))continue;
        (kinds[o.kind]??=[]).push(item);
      }
      for(const [kind,color,width,alpha=.83,detail] of styles){
        if(!kinds[kind])continue;
        ctx.globalAlpha=alpha;
        if(width){ctx.lineWidth=width;ctx.strokeStyle=colors[color]}
        else ctx.fillStyle=colors[color];
        for(const v of kinds[kind]){
          if(width)ctx.stroke(v.body);
          else ctx.fill(detail?v.detail:v.body);
        }
      }
      ctx.globalAlpha=1;
    }
    function stroke(c,path,name,width){
      c.strokeStyle=colors[name];c.lineWidth=width;c.stroke(path);
    }
    function bridges(t,line,wide){
      // Composite in two reusable tile-sized buffers. No world-sized mask or
      // texture allocation on a pointer event.
      for(const c of [deck,mask]){
        c.setTransform(scale,0,0,scale,-t.x*scale,-t.y*scale);
        c.clearRect(t.x,t.y,SIDE,SIDE);
      }
      for(const shape of water){
        if(shape.fill)mask.fill(shape.path);
        if(shape.width>0){mask.lineWidth=shape.width;mask.stroke(shape.path)}
      }
      stroke(deck,line,'bridge-2',22);stroke(deck,line,'bridge',19);stroke(deck,line,'bed',13);
      if(wide){stroke(deck,wide,'bridge-2',28);stroke(deck,wide,'bridge',26)}
      deck.resetTransform();
      deck.globalCompositeOperation='destination-in';deck.drawImage(mask.canvas,0,0);
      deck.globalCompositeOperation='source-over';
      ctx.drawImage(deck.canvas,t.x,t.y,SIDE,SIDE);
    }
    function paint(t,sites,geometry){
      const [d,w,wet]=geometry(t.edges);
      ctx.save();
      ctx.beginPath();ctx.rect(t.x,t.y,SIDE,SIDE);ctx.clip();
      ctx.clearRect(t.x,t.y,SIDE,SIDE);
      scenery(t,sites,d,w);
      if(d){
        const line=new Path2D(d),wide=w?new Path2D(w):null;
        stroke(ctx,line,'bed',16);
        if(wet)bridges(t,line,wide);
        ctx.setLineDash([1.4,5.8]);ctx.lineCap='butt';stroke(ctx,line,'sleeper',11);
        ctx.setLineDash([]);ctx.lineCap='round';
        stroke(ctx,line,'track',7.4);stroke(ctx,line,'bed',4.4);
        if(wide)for(const [color,width] of [['bed',25],['double',20],['bed',17.5],['double',7],['bed',4.5]])stroke(ctx,wide,color,width);
      }
      ctx.restore();
    }
    // A single changed edge fits in one patch, even when it touches four
    // fixed tiles. Query a halo for neighbouring curves but only repaint the patch.
    function patch(x,y){
      x=4*Math.floor((x-SIDE/2)/4);y=4*Math.floor((y-SIDE/2)/4);
      const edges=new Set(),pieces=new Set();
      visit(x,y,x+SIDE,y+SIDE,t=>{
        for(const e of t.edges){
          const [l,u,r,b]=extents.get(e);
          if(r>=x-MARGIN&&l<=x+SIDE+MARGIN&&b>=y-MARGIN&&u<=y+SIDE+MARGIN)edges.add(e);
        }
        for(const item of t.pieces){
          const [l,u,r,b]=item.p.box;
          if(r>=x-1&&l<=x+SIDE+1&&b>=y-1&&u<=y+SIDE+1)pieces.add(item);
        }
      });
      return {x,y,edges,pieces:[...pieces]};
    }
    let finish=Promise.resolve();
    function render(region,box,edges,sites,point,geometry,loading){
      if(world!==region)start(region,box,edges,point);
      const small=!dirty.size&&pending.size+sites.length-siteCount===1;
      let center;
      for(const e of pending){
        link(e,edges.has(e),point);
        if(small){
          const [a,b]=e.split('|'),[x,y]=point(a),[u,v]=point(b);
          center=[(x+u)/2,(y+v)/2];
        }
      }
      pending.clear();
      for(;siteCount<sites.length;siteCount++){
        const s=sites[siteCount],x=s.mapX*40,y=s.y*40;
        if(small)center=[x,y-22];
        visit(x-70,y-100,x+70,y+56,t=>dirty.add(t));
      }
      if(!dirty.size)return;
      const queue=small?[patch(...center)]:[...dirty];
      dirty.clear();
      if(loading){
        const token=revision;
        // Yield regularly when restoring a large saved network. Only reveal
        // the finished canvas once the simulation and its display agree.
        finish=(async()=>{
          await new Promise(resolve=>requestAnimationFrame(resolve));
          let start=performance.now();
          for(const t of queue){
            if(revision!==token||world!==region)return;
            paint(t,sites,geometry);
            if(performance.now()-start>6){
              await new Promise(resolve=>requestAnimationFrame(resolve));
              start=performance.now();
            }
          }
          if(revision===token)output.show();
        })();
      }else{
        for(const t of queue)paint(t,sites,geometry);
        output.show();
      }
    }
    return {changed:e=>pending.add(e),render,theme,overlay,ready:()=>finish};
  }
  window.LGCache={create,trackLayer};
})();
