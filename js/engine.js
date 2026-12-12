// The same Rust module runs over HTTP and offline. Only the loader changes.
(function installEngine(){
  'use strict';
  const wasm = window.LVCore;
  let memory, out, geometry, state;
  function refresh() {
    if (memory === wasm.memory.buffer) return;
    memory = wasm.memory.buffer;
    out = new Float64Array(memory, wasm.output_ptr(), 16);
    state = new Float64Array(memory, wasm.sites_ptr(), 32 * 13);
    geometry = new Float64Array(memory, wasm.shapes_ptr(), 512 * 128);
  }
  refresh();

  // Two consecutive lookups may use adjacent slots. Protect the first argument on eviction.
  const shapes = new WeakMap(), slots = [];
  let cursor = 0;
  function shape(pts, protect = -1) {
    const saved = shapes.get(pts);
    if (saved !== undefined && slots[saved] === pts) return saved;
    if (pts.length > 64) throw new RangeError('Слишком много точек контура');
    if ((cursor & 511) === protect) ++cursor;
    const slot = cursor++ & 511;
    refresh();
    let i = slot * 128;
    for (const [x, y] of pts) { geometry[i++] = x; geometry[i++] = y; }
    slots[slot] = pts;
    shapes.set(pts, slot);
    return slot;
  }
  function contours(seed, zones) {
    const types = ['grove','rock','meadow'];
    wasm.clear_zones();
    for (const z of zones) wasm.add_zone(types.indexOf(z.kind), shape(z.pts), z.pts.length);
    wasm.terrain(seed);
    const layers = [[2,.24,.42],[0,.24,.35],[1,.24,.28],[2,.62,.22],[0,.65,.25],[1,.65,.22]];
    return layers.map(([k, threshold, opacity]) => {
      const n = wasm.contours(k, threshold);
      const points = new Int32Array(wasm.memory.buffer, wasm.contours_ptr(), 2*n);
      let d = '', begin = true;
      for (let i=0; i<points.length; i+=2) {
        if (points[i]===-2147483648) { d+='Z '; begin=true; continue; }
        d += (begin?'M':'L')+(points[i]/100)+' '+(points[i+1]/100);
        begin=false;
      }
      return {kind:types[k],opacity,d:d.trim()};
    });
  }
  const fields = ['stock','processed','incoming','production','lastJob','lastReceive','demand',
                  'demandClock','born','overload','received','tier','shipped'];
  const siteAccess = Object.fromEntries(fields.map((name,index) => [name, {
    enumerable: true,
    get() {refresh();return state[this.index*fields.length+index]},
    set(value) {refresh();state[this.index*fields.length+index]=value}
  }]));
  function attachSite(site,index,recipe,kind,accepts,now){
    site.index=index;
    wasm.site_add(index,node(site.k),!!recipe.in,recipe.sec||0,kind,accepts,now);
    Object.defineProperties(site,siteAccess);
  }
  const ids = new Map(), keys = [];
  function node(key){
    if (!key) return 0;
    let id=ids.get(key);
    if (id===undefined){
      const comma=key.indexOf(',');
      id=(Number(key.slice(comma+1))+10)*64+Number(key.slice(0,comma))+16;
      keys[id]=key;ids.set(key,id);
    }
    return id;
  }
  function route(from,to,ignore){
    const len=wasm.route(node(from),node(to),ignore);
    if (!len) return null;
    const view=new Uint16Array(wasm.memory.buffer,wasm.route_ptr(),len);
    const result=new Array(len);
    for(let i=0;i<len;i++)result[i]=keys[view[i]];
    return result;
  }
  window.LV = {install:installEngine,wasm,shape,contours,node,route,attachSite,siteFields:fields,get out(){refresh();return out}};
})();
