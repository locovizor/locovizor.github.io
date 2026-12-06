/* Raster cache of static terrain and rails. Geometry remains in SVG for exact editing and PNG export. */
(function(){'use strict';
const NS='http://www.w3.org/2000/svg';
function create(map,source,defs){
 // Display the already rasterized canvas directly; no PNG encoding, decoding or object URLs.
 // The original SVG remains the source of truth for editing and full quality export.
 const image=document.createElementNS(NS,'foreignObject');image.setAttribute('pointer-events','none');image.setAttribute('data-lg-cache','');image.setAttribute('display','none');image.style.overflow='hidden';source.after(image);
 let version=0,timer=0,box=null,dirty=true,front=null;
 const hidden=()=>map.closest('#sim-logistics').hidden||document.hidden;
 function resume(){if(dirty&&box&&!hidden()){clearTimeout(timer);const v=version;timer=setTimeout(()=>build(v),90);}}
 function suspend(){clearTimeout(timer);if(dirty)version++;}
 function invalidate(bounds){box=bounds.slice();version++;dirty=true;clearTimeout(timer);source.removeAttribute('display');image.setAttribute('display','none');resume();}
 function raster(b){const scale=Math.min(2,4096/Math.max(b[2],b[3])),w=Math.ceil(b[2]*scale),h=Math.ceil(b[3]*scale);const make=()=>{const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');ctx.setTransform(w/b[2],0,0,h/b[3],-b[0]*w/b[2],-b[1]*h/b[3]);return [c,ctx]};const [canvas,ctx]=make();
 function paint(el,c){const css=getComputedStyle(el),d=el.getAttribute('d');if(!d)return;const p=new Path2D(d);c.save();const opacity=Number(css.opacity)||0;c.lineWidth=parseFloat(css.strokeWidth)||1;c.lineCap=css.strokeLinecap;c.lineJoin=css.strokeLinejoin;c.setLineDash(css.strokeDasharray==='none'?[]:css.strokeDasharray.split(/[ ,]+/).map(parseFloat).filter(Number.isFinite));c.lineDashOffset=parseFloat(css.strokeDashoffset)||0;if(css.fill!=='none'){c.fillStyle=css.fill;c.globalAlpha=opacity*Number(css.fillOpacity);c.fill(p,css.fillRule==='evenodd'?'evenodd':'nonzero')}if(css.stroke!=='none'){c.strokeStyle=css.stroke;c.globalAlpha=opacity*Number(css.strokeOpacity);c.stroke(p)}c.restore();}
 function walk(el,c){for(const child of el.children){if(child.localName==='path'){paint(child,c);continue}if(child.getAttribute('mask')){const [layer,lc]=make(),[mask,mc]=make();walk(child,lc);walk(document.getElementById('lg-bridge-mask'),mc);lc.save();lc.setTransform(1,0,0,1,0,0);lc.globalCompositeOperation='destination-in';lc.drawImage(mask,0,0);lc.restore();c.save();c.setTransform(1,0,0,1,0,0);c.drawImage(layer,0,0);c.restore();layer.width=mask.width=1;}else walk(child,c);}}
 walk(source,ctx);return canvas;}
 function build(v){let canvas=null;try{if(v!==version||!box||hidden())return;const b=box.slice();canvas=raster(b);
   if(v!==version||hidden())return;
   canvas.style.cssText='display:block;width:100%;height:100%;pointer-events:none';
   for(const [k,val] of Object.entries({x:b[0],y:b[1],width:b[2],height:b[3]}))image.setAttribute(k,val);
   image.replaceChildren(canvas);image.removeAttribute('display');source.setAttribute('display','none');
   if(front)front.width=front.height=1;front=canvas;canvas=null;dirty=false;image.dataset.cacheVersion=String(v);
 }catch(e){if(v===version){source.removeAttribute('display');image.setAttribute('display','none');console.warn('Static map cache:',e);}}finally{if(canvas)canvas.width=canvas.height=1;}}
 return {invalidate,resume,suspend};
}
window.LGCache={create};})();
