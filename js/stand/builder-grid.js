(() => {
  'use strict';
  const side = 36, height = side * Math.sqrt(3) / 2;
  const dx = [0, 1, 0, -1, 1, -1];
  const dy = [-1, 0, 1, 0, -1, 1];
  const originX = -230, originY = 8;
  const point = (r, c) => [originX + side * (c + r / 2), originY + height * r];
  const corners = [[0,-side/Math.sqrt(3)], [side/2,-side/Math.sqrt(3)/2], [side/2,side/Math.sqrt(3)/2],
    [0,side/Math.sqrt(3)], [-side/2,side/Math.sqrt(3)/2], [-side/2,-side/Math.sqrt(3)/2]];
  const polygon = (x, y) => corners.map(([u,v]) => [x+u,y+v].join(' ')).join(' ');
  const port = dir => dir < 0 ? [0,0] : [side * (dx[dir] + dy[dir]/2)/2,height * dy[dir]/2];
  const canTurn = (from, to) => LGLattice.canTurn(port(from), [0,0], port(to));
  const curves = new Map();

  function curve(from,to) {
    const key = from + '>' + to;
    if (curves.has(key)) return curves.get(key);
    const a = port(from), b = port(to), points = [], distances = [0], steps = 24;
    for (let i=0;i<=steps;i++) {
      const t=i/steps,u=1-t;
      const p=from<0||to<0 ? [u*a[0]+t*b[0],u*a[1]+t*b[1]] : [u*u*a[0]+t*t*b[0],u*u*a[1]+t*t*b[1]];
      if(i) distances.push(distances.at(-1)+Math.hypot(p[0]-points.at(-1)[0],p[1]-points.at(-1)[1]));
      points.push(p);
    }
    const result={points,distances,length:distances.at(-1)};
    curves.set(key,result);
    return result;
  }

  function sample(from,to,distance) {
    const {points,distances,length}=curve(from,to);
    const d=Math.min(length,Math.max(0,distance));
    let i=1;
    while (i<distances.length-1 && distances[i]<d) i++;
    const [x,y]=points[i-1],[u,v]=points[i];
    const t=(d-distances[i-1])/(distances[i]-distances[i-1]||1);
    return {x:25+x+(u-x)*t,y:25+y+(v-y)*t,a:Math.atan2(v-y,u-x)*180/Math.PI};
  }

  function cellAt(x,y,rows,cols) {
    const row=(y-originY)/height;
    let best, distance=Infinity;
    for(const r of [Math.floor(row),Math.ceil(row)]) {
      const c=Math.round((x-originX)/side-r/2);
      if(r<0||c<0||r>=rows||c>=cols)continue;
      const [u,v]=point(r,c), d=Math.hypot(x-u,y-v);
      if(d<=side/Math.sqrt(3)&&d<distance){best={r,c};distance=d}
    }
    return best;
  }

  window.LVBuilderGrid={dx,dy,point,polygon,port,curve,sample,cellAt,canTurn};
})();
