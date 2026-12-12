(async () => {
  const version = '?v=__VERSION__';
  function script(file) {
    return new Promise((ok,fail)=>{
      const s=document.createElement('script');
      s.src='assets/'+file+version;
      s.onload=ok;
      s.onerror=fail;
      document.head.append(s);
    });
  }
  async function loadCore(){
    if (location.protocol==='file:') return script('local.js');
    const response = await fetch('assets/locovizor.wasm'+version);
    if(!response.ok) throw new Error('HTTP '+response.status);
    const compiled = WebAssembly.instantiateStreaming && response.headers.get('Content-Type')?.startsWith('application/wasm')
      ? await WebAssembly.instantiateStreaming(response)
      : await WebAssembly.instantiate(await response.arrayBuffer());
    window.LVModule=compiled.module;
    window.LVCore=compiled.instance.exports;
  }
  try {
    if (!window.WebAssembly) throw new Error('WebAssembly');
    const preload = document.createElement('link');
    preload.rel='preload';preload.as='script';preload.href='assets/app.js'+version;
    document.head.append(preload);
    await loadCore();
    await script('app.js');
  } catch (error) {
    console.error(error);
    const notice=document.createElement('div');
    notice.setAttribute('role','alert');
    notice.style.cssText='position:fixed;inset:30% 10% auto;z-index:99999;background:var(--panel);color:var(--fg);padding:24px;border:1px solid var(--accent);border-radius:14px';
    notice.textContent='Не удалось запустить ЛокоВизор. Проверьте поддержку WebAssembly и наличие папки assets или откройте автономный HTML.';
    document.body.append(notice);
  }
})();
