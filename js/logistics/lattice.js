(() => {
  'use strict';
  const square = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const parity = y => ((y % 2) + 2) % 2;

  function neighbors(x, y, hex) {
    const offsets = hex ? [...square, [parity(y) ? 1 : -1, 1], [parity(y) ? 1 : -1, -1]] : square;
    return offsets.map(([dx, dy]) => [x + dx, y + dy]);
  }

  function point(x, y, hex) {
    return [x + (hex ? parity(y) / 2 : 0), y];
  }

  function nearest(x, y, hex) {
    if (!hex) return [Math.round(x), Math.round(y)];
    let best, distance = Infinity;
    for (const row of [Math.floor(y), Math.ceil(y)]) {
      const column = Math.round(x - parity(row) / 2);
      const [px, py] = point(column, row, true);
      const score = (px - x) ** 2 + (py - y) ** 2;
      if (score < distance) { best = [column, row]; distance = score; }
    }
    return best;
  }

  function canTurn([ax, ay], [bx, by], [cx, cy]) {
    return (bx - ax) * (cx - bx) + (by - ay) * (cy - by) >= 0;
  }

  window.LGLattice = {neighbors, point, nearest, canTurn};
})();
