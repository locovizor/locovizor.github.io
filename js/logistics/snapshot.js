(() => {
  'use strict';
  const version = 1;
  const siteFields = [
    'stock', 'processed', 'incoming', 'production', 'lastJob', 'lastReceive',
    'demand', 'demandClock', 'born', 'overload', 'received', 'tier', 'shipped'
  ];
  const trainFields = ['path', 'distance', 'velocity', 'returning', 'amount', 'dwell', 'wait', 'phase'];
  const counters = [
    'next', 'time', 'nextWeek', 'week', 'fleet', 'railBudget', 'bridgeBudget',
    'expressBudget', 'delivered', 'totalOre', 'totalGoods'
  ];
  const pick = (source, fields) => Object.fromEntries(fields
    .filter(field => source[field] !== undefined)
    .map(field => [field, source[field]]));

  function create(state) {
    return {
      ...state,
      version,
      sites: state.sites.map(site => pick(site, ['type', 'x', 'y', ...siteFields])),
      trains: state.trains.map(train => ({a: train.a.k, b: train.b.k, ...pick(train, trainFields)}))
    };
  }

  function valid(data, recipes) {
    if (data?.version !== version || !Number.isSafeInteger(data.savedAt) ||
        !Number.isSafeInteger(data.seed) || typeof data.free !== 'boolean' ||
        !Number.isInteger(data.randomState) || ![0, 1, 2, 3].includes(data.placementSalt) ||
        !Number.isInteger(data.level) || data.level < 0 || data.level > LGWorld.MAX ||
        !Number.isInteger(data.event) || data.event < 0 || data.event > 23 ||
        !counters.every(field => Number.isFinite(data[field]) && data[field] >= 0)) return false;
    const bounds = LGWorld.bounds(data.level);
    const scenario = data.scenario ?? 'legacy';
    if (!Object.hasOwn(LGScenarios.scenarios, scenario)) return false;
    const destinations = LGScenarios.industry(data.seed, scenario === 'legacy');
    const coordinate = (x, y) => Number.isInteger(x) && Number.isInteger(y) &&
      x > bounds.x0 && x < bounds.x1 && y > bounds.y0 && y < bounds.y1;
    if (!Array.isArray(data.sites) || data.sites.length < (scenario === 'legacy' ? 3 : 2) || !data.sites.every(site =>
      site && Object.hasOwn(recipes, site.type) && coordinate(site.x, site.y) &&
      [1, 2, 3, 4].includes(site.tier) &&
      siteFields.every(field => Number.isFinite(site[field] ?? (field === 'shipped' ? 0 : NaN))))) return false;
    const byKey = new Map(data.sites.map(site => [LGRail.key(site.x, site.y), site]));
    if (byKey.size !== data.sites.length || ![null, 'upgrade', 'end'].includes(data.notice) ||
        data.notice === 'end' && !byKey.has(data.failedSite)) return false;

    if (!Array.isArray(data.edges) || !data.edges.every(segment => {
      if (typeof segment !== 'string') return false;
      const [a, b, extra] = segment.split('|');
      if (!a || !b || extra !== undefined || a >= b) return false;
      const [x, y] = LGRail.pos(a), [u, v] = LGRail.pos(b);
      return a === LGRail.key(x, y) && b === LGRail.key(u, v) && coordinate(x, y) &&
        coordinate(u, v) && LGLattice.neighbors(x, y, scenario === 'hex').some(([nx, ny]) => nx === u && ny === v);
    })) return false;
    const segments = new Set(data.edges);
    for (const field of ['express', 'doubleTrack', 'pendingErase']) {
      if (!Array.isArray(data[field]) || !data[field].every(segment => segments.has(segment))) return false;
    }

    return Array.isArray(data.trains) && data.trains.every(train => {
      const a = byKey.get(train?.a), b = byKey.get(train?.b);
      if (!a || !b || !destinations[a.type]?.includes(b.type) || ![1, 2].includes(train.amount) ||
          !Number.isFinite(train.distance) || !['moving', 'unload', 'return-wait'].includes(train.phase)) return false;
      if (train.phase !== 'moving') return true;
      const [from, to] = train.returning ? [train.b, train.a] : [train.a, train.b];
      const path = train.path;
      return Array.isArray(path) && path.length >= 2 && path[0] === from && path.at(-1) === to &&
        path.slice(1).every((node, i) => segments.has(LGRail.edge(path[i], node)));
    });
  }

  window.LGSnapshot = {create, valid};
})();
