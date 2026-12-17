// Optional WebGL2 scene pass. The native direct renderer stays available.
// One full-sized buffer and two quarter-width bloom buffers. No network assets.
(function(root){
 'use strict';
 const vertex=`#version 300 es
 out vec2 uv;
 void main(){
  uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(uv*2.-1.,0.,1.);
 }`;
 const fragment=`#version 300 es
 precision highp float;
 in vec2 uv;out vec4 outColor;
 uniform sampler2D source,glow;
 uniform int pass;
 uniform float gain;
 uniform vec2 pixel;
 float luma(vec3 v){return dot(v,vec3(.2126,.7152,.0722));}
 vec3 tap(vec2 offset){return texture(source,uv+offset*pixel).rgb;}
 vec3 bright(vec2 d){
  vec3 color=tap(d);
  return color*smoothstep(.84,1.18,max(color.r,max(color.g,color.b)));
 }
 void main(){
  if(pass==0){
   outColor=vec4(.25*(bright(vec2(-1,-1))+bright(vec2(1,-1))+bright(vec2(-1,1))+bright(vec2(1,1))),1.);
   return;
  }
  if(pass==1||pass==2){
   vec2 dir=pass==1?vec2(1.,0.):vec2(0.,1.);
   vec3 blur=.227027*tap(vec2(0));
   blur+=.316216*(tap(1.384615*dir)+tap(-1.384615*dir));
   blur+=.070270*(tap(3.230769*dir)+tap(-3.230769*dir));
   outColor=vec4(blur,1.);return;
  }
  // Directional edge smoothing, preserving isolated star points.
  vec3 c=tap(vec2(0)),n=tap(vec2(0,1)),s=tap(vec2(0,-1)),w=tap(vec2(-1,0)),e=tap(vec2(1,0));
  vec2 tangent=vec2(luma(n)-luma(s),luma(w)-luma(e));
  float edge=length(tangent);
  if(edge>.07){
   vec2 d=.56*tangent/edge;
   c=mix(c,.5*(tap(d)+tap(-d)),.65*smoothstep(.07,.3,edge));
  }
  if(gain>0.)c+=gain*texture(glow,uv).rgb;
  // Shoulder for display-referred legacy colors. Preserve midtones and hues.
  float peak=max(c.r,max(c.g,c.b));
  if(peak>.78)c*=(.78+.22*(1.-exp(-4.54545*(peak-.78))))/peak;
  outColor=vec4(c,1.);
 }`;
 function create(gl,program){
  const p=program(gl,vertex,fragment),vao=gl.createVertexArray();
  const loc=name=>gl.getUniformLocation(p,name),pass=loc('pass'),pixel=loc('pixel'),gain=loc('gain');
  const half=!!gl.getExtension('EXT_color_buffer_float');
  let targets=[],width=0,height=0,hdr=false,failed=false;
  function clear(){
   for(const t of targets){
    gl.deleteFramebuffer(t.fb);gl.deleteTexture(t.tex);
    if(t.depth)gl.deleteRenderbuffer(t.depth);
   }
   targets=[];width=height=0;
  }
  function target(w,h,depth){
   const t={w,h,fb:gl.createFramebuffer(),tex:gl.createTexture()};targets.push(t);
   if(!t.fb||!t.tex)throw Error('Optics allocation failed');
   gl.bindFramebuffer(gl.FRAMEBUFFER,t.fb);gl.bindTexture(gl.TEXTURE_2D,t.tex);
   gl.texStorage2D(gl.TEXTURE_2D,1,hdr?gl.RGBA16F:gl.RGBA8,w,h);
   for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR);
   for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
   gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t.tex,0);
   if(depth){
    t.depth=gl.createRenderbuffer();gl.bindRenderbuffer(gl.RENDERBUFFER,t.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,w,h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,t.depth);
   }
   return gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
  }
  function begin(w,h){
   if(failed||w*h>8388608)return false;
   if(width!==w||height!==h){
    const q=Math.max(1,w>>2),r=Math.max(1,h>>2);
    clear();
    for(const fp of half?[true,false]:[false]){
     hdr=fp;
     if(target(w,h,true)&&target(q,r,false)&&target(q,r,false)){width=w;height=h;break;}
     clear();
    }
    gl.bindRenderbuffer(gl.RENDERBUFFER,null);gl.bindTexture(gl.TEXTURE_2D,null);
    if(!width){failed=true;gl.bindFramebuffer(gl.FRAMEBUFFER,null);return false;}
   }
   gl.bindFramebuffer(gl.FRAMEBUFFER,targets[0].fb);return true;
  }
  function finish(bloom){
   const [main,a,b]=targets;
   gl.useProgram(p);gl.bindVertexArray(vao);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
   gl.uniform1i(loc('source'),0);gl.uniform1i(loc('glow'),1);gl.uniform1f(gain,bloom?.24:0);
   function draw(i,src,dst){
    gl.bindFramebuffer(gl.FRAMEBUFFER,dst?.fb||null);
    gl.viewport(0,0,dst?.w||width,dst?.h||height);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,src.tex);
    gl.uniform1i(pass,i);gl.uniform2f(pixel,1/src.w,1/src.h);
    gl.drawArrays(gl.TRIANGLES,0,3);
   }
   if(bloom){draw(0,main,a);draw(1,a,b);draw(2,b,a);}
   gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,a.tex);
   draw(3,main,null);
   gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,null);
   gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,null);
   gl.enable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.bindVertexArray(null);
  }
  return {begin,finish,clear,get hdr(){return hdr;},dispose(){clear();gl.deleteProgram(p);gl.deleteVertexArray(vao);}};
 }
 root.StarfallOptics={create};
})(globalThis);
