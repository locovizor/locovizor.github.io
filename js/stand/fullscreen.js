
(function(){
 const f=document.getElementById('fullscreen-btn');
 const toggle=()=>{if(document.fullscreenElement)document.exitFullscreen?.();else document.documentElement.requestFullscreen?.().catch(()=>{});};
 f.addEventListener('click',toggle); document.addEventListener('fullscreenchange',()=>f.classList.toggle('expanded',!!document.fullscreenElement));
 // Begin with the simulated machine-vision overlay enabled.
 document.getElementById('cv-btn').click();
 // Remove dynamically generated native SVG tooltips, but keep their controls accessible.
 const strip=()=>document.querySelectorAll('.stage svg title').forEach(t=>t.remove()); strip();
 const observer=new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes){if(n.nodeType!==1)continue;if(n.localName==='title')n.remove();else n.querySelectorAll('title').forEach(t=>t.remove());}});observer.observe(document.getElementById('cstage'),{childList:true,subtree:true});
})();
