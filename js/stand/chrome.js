
/* РельсЛаб · звук, тема, UI-хром */
/* ---- FX: Web Audio синтезатор + тема пульта ---- */
(function fx(){
  const RL = window.RL;
  const {el$} = RL;
  const thmBtn=el$('thm-btn');
  let dark=LVStorage.read('lv-theme')!=='light';
  function applyTheme(isDark){
    document.documentElement.setAttribute('data-theme',isDark?'dark':'light');
    thmBtn.setAttribute('aria-pressed', String(!isDark));
  }
  applyTheme(dark);
  thmBtn.addEventListener('click',()=>{
    dark=!dark;
    applyTheme(dark);
    LVStorage.write('lv-theme', dark?'dark':'light');
  });

  /* ---- UI-хром: часы реального времени ---- */
  const clock=el$('clock');
  if(clock){
    const pad=n=>String(n).padStart(2,'0');
    const tick=()=>{
      const d=new Date();
      clock.textContent=pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());
    };
    tick();
    setInterval(()=>{if(!document.hidden)tick()},1000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});
  }

  /* ---- Статус систем в шапке (СЦБ / АТП / CV) ---- */
  const sysMap={};
  document.querySelectorAll('.sys').forEach(node=>{
    sysMap[node.getAttribute('data-sys')]=node;
  });
  RL.setStatus=function(key,on,label){
    const node=sysMap[key];
    if(!node)return;
    node.classList.toggle('on',!!on);
    const b=node.querySelector('b');
    if(b&&label)b.textContent=label;
    node.title=(node.firstChild.nextSibling?.textContent||key)+' — '+(label||'');
  };
  RL.setStatus('scb',true,'активна');

  /* ---- Вкладки пульта: Тяга / Путь / Сенсоры / Журнал ---- */
  document.querySelectorAll('.console > .panel').forEach(panel=>{
    const tabs=[...panel.querySelectorAll('.ptab[data-ptab]')];
    const panes=[...panel.querySelectorAll('.pane[data-pane]')];
    tabs.forEach(btn=>btn.addEventListener('click',()=>{
      const id=btn.dataset.ptab;
      tabs.forEach(t=>{
        const on=t===btn;
        t.classList.toggle('on',on);
        t.setAttribute('aria-selected',String(on));
      });
      panes.forEach(p=>p.classList.toggle('on',p.dataset.pane===id));
    }));
  });
})();

