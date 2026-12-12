(() => {
  const data = atob('__WASM__');
  const bytes = new Uint8Array(data.length);
  for(let i=0;i<data.length;i++)bytes[i]=data.charCodeAt(i);
  window.LVModule = new WebAssembly.Module(bytes);
  window.LVCore = new WebAssembly.Instance(window.LVModule).exports;
})();
