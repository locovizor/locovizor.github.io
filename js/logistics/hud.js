(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const pane = $('sim-logistics');
  const tools = {draw: 'lg-draw', express: 'lg-express', double: 'lg-double', erase: 'lg-erase'};
  const speedButtons = [...pane.querySelectorAll('[data-lg-speed]')];
  const setText = (el, value) => {
    const text = String(value);
    if (el.textContent !== text) el.textContent = text;
  };
  const setAttr = (el, name, value) => {
    const text = String(value);
    if (el.getAttribute(name) !== text) el.setAttribute(name, text);
  };
  let chainSignature;

  function updateChains(destinations, sites, names, colors) {
    const counts = new Map();
    for (const {type} of sites) counts.set(type, (counts.get(type) ?? 0) + 1);
    const signature = JSON.stringify([destinations, [...counts]]);
    if (signature === chainSignature) return;
    chainSignature = signature;

    const rows = [];
    const listed = new Set();
    function render(source, targets) {
      const row = document.createElement('li');
      row.className = 'lg-chain';
      row.dataset.chainTypes = [source, ...targets].join(' ');
      function label(type) {
        listed.add(type);
        const item = document.createElement('span');
        item.className = 'lg-chain-site';
        item.style.setProperty('--industry-color', colors[type]);
        item.textContent = names[type];
        if (counts.get(type) > 1) item.textContent += ' ×' + counts.get(type);
        return item;
      }
      row.append(label(source));
      if (targets.length) {
        const arrow = document.createElement('span');
        arrow.className = 'lg-chain-arrow';
        arrow.textContent = '→';
        row.append(arrow);
        const branches = document.createElement('span');
        branches.className = 'lg-branches';
        branches.append(...targets.map(label));
        row.append(branches);
      }
      rows.push(row);
    }
    for (const [source, targets] of Object.entries(destinations)) {
      const visible = targets.filter(type => counts.has(type));
      if (counts.has(source) && visible.length) render(source, visible);
    }
    for (const type of counts.keys()) if (!listed.has(type)) render(type, []);
    $('lg-chains').replaceChildren(...rows);
  }

  function bind({toggle, openModes, setTool, setSpeed, openGuide}) {
    const menu = $('lg-menu');
    $('lg-play').addEventListener('click', toggle);
    $('lg-reset').addEventListener('click', () => { menu.open = false; openModes(); });
    $('lg-help').addEventListener('click', () => { menu.open = false; openGuide(); });
    for (const button of pane.querySelectorAll('[data-lg-proxy]')) {
      button.addEventListener('click', () => { menu.open = false; $(button.dataset.lgProxy).click(); });
    }
    for (const [tool, id] of Object.entries(tools)) {
      const button = $(id);
      let touchStart;
      button.addEventListener('click', () => setTool(tool));
      button.addEventListener('pointerdown', event => {
        if (event.pointerType === 'touch') touchStart = event;
      });
      button.addEventListener('pointerup', event => {
        if (touchStart?.pointerId === event.pointerId &&
            Math.hypot(event.clientX - touchStart.clientX, event.clientY - touchStart.clientY) < 12) setTool(tool);
        touchStart = undefined;
      });
      button.addEventListener('pointercancel', () => { touchStart = undefined; });
    }
    for (const button of speedButtons) button.addEventListener('click', () => setSpeed(Number(button.dataset.lgSpeed)));

    document.addEventListener('pointerdown', event => {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    });
    document.addEventListener('keydown', event => {
      if(event.code==='F9'&&!pane.hidden&&!$('lg-stage').inert&&!$('lg-guide').open&&!$('lg-modes').open){
        event.preventDefault();
        if(!event.repeat){menu.open=false;openModes()}
        return;
      }
      if (pane.hidden || $('lg-stage').inert || $('lg-guide').open || $('lg-modes').open || !$('lg-notice').hidden) return;
      if (event.key === 'Escape' && menu.open) {
        menu.open = false;
        menu.querySelector('summary').focus();
      }
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const interactive = event.target.closest?.('button, input, select, textarea, a, summary, [contenteditable]');
      if (interactive && interactive.id !== 'tab-logistics' && !pane.contains(interactive)) return;
      if (interactive?.matches('input, select, textarea, [contenteditable]')) return;
      const number = Number(event.code.match(/^(?:Digit|Numpad)([1-4])$/)?.[1]);
      if (number) {
        event.preventDefault();
        if (!event.repeat) {
          if (event.shiftKey && number < 4) setSpeed(number);
          if (!event.shiftKey) setTool(Object.keys(tools)[number - 1]);
        }
      } else if (event.code === 'Space' && !interactive?.matches('a, summary')) {
        event.preventDefault();
        if (!event.repeat) toggle();
      }
    });
  }

  function tool(value) {
    for (const [name, id] of Object.entries(tools)) setAttr($(id), 'aria-pressed', name === value);
  }

  function speed(value) {
    for (const button of speedButtons) setAttr(button, 'aria-pressed', Number(button.dataset.lgSpeed) === value);
  }

  function transport(running, notice, failed) {
    const button = $('lg-play');
    button.disabled = !!notice || failed;
    button.classList.toggle('lg-playing', running);
    setAttr(button, 'aria-label', running ? 'Пауза' : 'Запустить');
  }

  window.LGHud = {bind, setText, setAttr, tool, speed, transport, updateChains};
})();
