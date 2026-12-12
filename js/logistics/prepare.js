/* A dedicated WebAssembly instance builds the map while the UI keeps painting.
   Its module is shared, but its memory and the live train state stay isolated. */
(() => {
  'use strict';
  function build({data:{module,seed,scenario}}){
    self.LVCore=new WebAssembly.Instance(module).exports;
    installEngine();
    installScenarios();
    installWorld();
    installNature();
    const w=LGWorld.create(seed,scenario),bounds=LGWorld.bounds(LGWorld.MAX);
    for(let y=bounds.y0+2;y<=bounds.y1-2;y++){
      const offset=scenario==='hex'&&y%2?.5:0;
      for(let x=bounds.x0+2;x<=bounds.x1-2;x++)w.landSite(x+offset,y);
    }
    const {zones,rivers,lakes,transitions,scenery}=w;
    self.postMessage({zones,rivers,lakes,transitions,scenery,land:w.landCache,
      contours:w.terrainContours(),pieces:scenery.map(LGNature.pieces)});
  }
  let source;
  window.LGPrepare=async(seed,scenario)=>{
    let url,worker,timer;
    if(!window.Worker||!window.LVModule)return null;
    try{
      // The offline build cannot fetch scripts from file://. Reuse the same
      // pure module definitions without an external file or an eval call.
      source??=new Blob(["'use strict';const window=self;\n",
        LV.install.toString(),'\n',LGScenarios.install.toString(),'\n',
        LGWorld.install.toString(),'\n',LGNature.install.toString(),'\n',
        'self.onmessage=',build.toString(),';'],{type:'text/javascript'});
      url=URL.createObjectURL(source);
      worker=new Worker(url,{name:'LocoVizor map'});
      const data=await new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(new Error('Map worker timeout')),15000);
        worker.onmessage=e=>resolve(e.data);
        worker.onmessageerror=reject;
        worker.onerror=e=>{e.preventDefault();reject(new Error(e.message||'Map worker unavailable'))};
        worker.postMessage({module:window.LVModule,seed,scenario});
      });
      data.scenery.forEach((o,i)=>LGNature.adopt(o,data.pieces[i]));
      delete data.pieces;
      return data;
    }catch(error){
      // A restrictive browser policy can block blob workers. Use the same
      // deterministic synchronous generator on this device.
      console.warn('Local map generation:',error);
      return null;
    }finally{
      clearTimeout(timer);
      worker?.terminate();
      if(url)URL.revokeObjectURL(url);
    }
  };
})();
