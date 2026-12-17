// Foreground browser pacing, independent of the simulation clock and FPS cap.
// The report is local. Software rendering and hardware remain distinct.
(function(root){
 'use strict';
 const $=id=>document.getElementById(id);
 let active=null,report=null;
 function stop(reason){
  active=null;
  $('frame-start').disabled=false;
  $('frame-state').textContent=reason;
 }
 function start(){
  const canvas=$('universe'),gl=canvas.getContext('webgl2'),info=gl.getExtension('WEBGL_debug_renderer_info');
  if(document.hidden||gl.isContextLost()){stop('Return to a visible live scene first.');return;}
  report=null;active={frames:[],last:null,start:null,seconds:Number($('frame-length').value)===90?90:15,
   mode:$('visual-mode').value,cap:$('render-cap').value,viewport:[canvas.clientWidth,canvas.clientHeight],
   renderer:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'unreported',
   body:root.StarfallRuntime.nearest?.id,low:Infinity,high:0};
  $('frame-start').disabled=true;
  $('frame-state').textContent='Sampling… Reopen Graphics to view results.';
  $('frame-download').hidden=true;
  $('visual-panel').close();
 }
 function frame(now,renderer){
  if(!active)return;
  const a=active;
  if(a.mode!==renderer.quality||a.cap!==$('render-cap').value||
    renderer.canvas.clientWidth!==a.viewport[0]||renderer.canvas.clientHeight!==a.viewport[1]){
   stop('Settings or viewport changed. Restart for a comparable result.');return;
  }
  if(a.start===null)a.start=now;
  if(now-a.start<1000)return;
  if(a.last!==null&&now>a.last)a.frames.push(now-a.last);
  a.last=now;
  const elapsed=(now-a.start-1000)/1000;
  a.low=Math.min(a.low,renderer.pixelRatio);a.high=Math.max(a.high,renderer.pixelRatio);
  if(elapsed<a.seconds){
   if($('visual-panel').open)$('frame-state').textContent=Math.ceil(a.seconds-elapsed)+' seconds left';
   return;
  }
  if(a.frames.length<2){stop('Insufficient frames');return;}
  const sorted=a.frames.sort((x,y)=>x-y);
  const q=p=>+sorted[Math.ceil(sorted.length*p)-1].toFixed(2);
  report={recorded:new Date().toISOString(),browser:navigator.userAgent,logicalCores:navigator.hardwareConcurrency,
   renderer:a.renderer,software:/swiftshader|llvmpipe|softpipe|software raster|gdi generic/i.test(a.renderer),
   edition:document.body.classList.contains('sfmobile-edition')?'mobile':'desktop',body:a.body,
   mode:a.mode,path:renderer.outputMode,viewport:a.viewport,ratioRange:[a.low,a.high],seconds:elapsed,
   frames:sorted.length,p50ms:q(.5),p95ms:q(.95),worstMs:q(1)};
  stop((report.software?'Software WebGL · ':'')+report.frames+' frames · median '+report.p50ms+' ms · p95 '+report.p95ms+' ms');
  $('frame-download').hidden=false;
 }
 $('frame-start').onclick=start;
 $('frame-download').onclick=()=>{
  if(!report)return;
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
  a.download='Starfall-frame-times.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 };
 document.addEventListener('visibilitychange',()=>{if(active&&document.hidden)stop('Background tab interrupted the trial.');});
 $('universe').addEventListener('webglcontextlost',()=>{if(active)stop('Graphics context lost. Restart the trial.');});
 root.StarfallFrameTrial={frame,get report(){return report&&{...report};}};
})(globalThis);
