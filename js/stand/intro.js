
(()=>{
 const intro=document.getElementById('stand-intro');
 const root=document.documentElement;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 if(!reduced)root.classList.add('lv-entry-pending');
 let done=false;let timer;
 function close(){
   if(done)return;done=true;clearTimeout(timer);
   root.classList.remove('lv-entry-pending');
   if(!reduced)root.classList.add('lv-entry-active');
   intro.classList.add('leaving');intro.setAttribute('aria-hidden','true');intro.tabIndex=-1;
   document.removeEventListener('keydown',key);
   setTimeout(()=>intro.remove(),reduced?0:640);
   setTimeout(()=>root.classList.remove('lv-entry-active'),reduced?0:850);
 }
 function key(e){if(e.key==='Escape'||e.key==='Enter'||e.key===' '){e.preventDefault();close();}}
 intro.addEventListener('click',close);document.addEventListener('keydown',key);
 timer=setTimeout(close,reduced?250:3250);
})();
