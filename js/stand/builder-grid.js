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

  window.LVBuilderGrid={dx,dy,point,polygon,port,cellAt,canTurn};
})();
