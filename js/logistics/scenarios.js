(function installScenarios(){
  'use strict';
  const scenarios = {
    plain: {name: 'Равнина', bridges: 0, expressAt: 2, doubleAt: 4},
    river: {name: 'Излучина', bridges: 5, expressAt: 1, doubleAt: 3},
    delta: {name: 'Развилка рек', bridges: 8, expressAt: 0, doubleAt: 2},
    hex: {name: 'Гексагональный регион', bridges: 6, expressAt: 0, doubleAt: 1},
    legacy: {name: 'Классический регион', bridges: 5, expressAt: 0, doubleAt: 0}
  };

  function water(seed, scenario, random) {
    if (scenario === 'plain') return [];
    const angle = [0, Math.PI / 4, Math.PI / 2, -Math.PI / 4][(seed >>> 0) % 4] + (random() - .5) * .24;
    const coast = random() * Math.PI * 2, bend = random() * Math.PI * 2;
    const center = 12 + (random() - .5) * 6;
    const amplitude = 3 + random() * 4, width = .65 + random() * .38;
    const turn = (u, v) => [center + u * Math.cos(angle) - v * Math.sin(angle), 9 + u * Math.sin(angle) + v * Math.cos(angle)];
    const channel = u => amplitude * Math.sin(u / 6.5 + coast) + 1.6 * Math.sin(u / 3.5 + bend);
    const sample = (a, b, fn) => {
      const steps = Math.ceil((b - a) / 2.6);
      return Array.from({length: steps + 1}, (_, i) => fn(a + (b - a) * i / steps));
    };
    const rivers = [{pts: sample(-52, 52, u => turn(u, channel(u))), w: width}];
    if (scenario === 'delta' || (scenario === 'hex' && random() < .22)) {
      const start = -12 + random() * 8, sign = random() < .5 ? -1 : 1;
      const island = random() < .55, length = island ? 15 + random() * 9 : 60;
      const spread = 4 + random() * 4;
      const branch = sample(0, length, distance => {
        const offset = island
          ? spread * Math.sin(Math.PI * distance / length)
          : spread * (1 - Math.exp(-distance / 7)) + distance * .34;
        const u = start + distance;
        return turn(u, channel(u) + sign * offset);
      });
      rivers.push({pts: branch, w: width * .67});
    }
    return rivers;
  }

  function industry(seed, legacy) {
    if (legacy) return {mine:['factory'], factory:['port'], forest:['mill'], mill:['town'], farm:['food'], food:['market']};
    return {
      mine: seed % 7 === 0 ? ['factory','port'] : ['factory'],
      factory: seed % 3 === 0 ? ['port','town'] : ['port'],
      forest: seed % 5 === 0 ? ['mill','port'] : ['mill'], mill:['town','port'],
      farm:['food'], food: seed % 2 === 0 ? ['market','port'] : ['market']
    };
  }

  window.LGScenarios = {install:installScenarios,scenarios, water, industry};
})();
