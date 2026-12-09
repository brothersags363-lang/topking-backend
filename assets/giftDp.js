// giftDp.js - "DP Magic" gift (11 sec): dhaara -> gola -> bhanwar -> dots se DP + naam -> asli photo
// gift PANE WALE ki DP + naam
const TPL = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}canvas{width:100%;height:100%;display:block}</style>
</head><body><canvas id="c"></canvas><script>
var NAME=__NAME__,DP=__DP__;
var W=360,H=640,NT=700,DUR=11,PX=30,PY=130,S=300;
var LOW=(navigator.hardwareConcurrency||4)<=4||(navigator.deviceMemory||4)<=3;
var N=LOW?2200:3200,STEP=1,ft=0,fc=0,lastNow=0;
var c=document.getElementById('c'),x=c.getContext('2d'),k=LOW?1:Math.min(window.devicePixelRatio||1,1.25),s=1,ox=0,oy=0;
var bgC=null;
function size(){c.width=innerWidth*k;c.height=innerHeight*k;s=Math.min(c.width/W,c.height/H);ox=(c.width-W*s)/2;oy=(c.height-H*s)/2;
 bgC=document.createElement('canvas');bgC.width=Math.max(1,c.width>>2);bgC.height=Math.max(1,c.height>>2);var b=bgC.getContext('2d'),gr=b.createRadialGradient(bgC.width/2,bgC.height*.45,0,bgC.width/2,bgC.height*.45,bgC.height*.7);gr.addColorStop(0,'#171b33');gr.addColorStop(1,'#04050b');b.fillStyle=gr;b.fillRect(0,0,bgC.width,bgC.height)}
addEventListener('resize',size);size();
document.addEventListener('visibilitychange',function(){if(document.hidden)DUR=0});
function clamp(v){return v<0?0:v>1?1:v}
function ease(v){v=clamp(v);return v*v*v*(v*(v*6-15)+10)}
function mix(a,b,t){return a+(b-a)*t}
function canvas(w,h){var e=document.createElement('canvas');e.width=w;e.height=h;return e}
// naam
var fs=40,m=canvas(W,70).getContext('2d'),LET='7px';
function font(g){g.font='bold '+fs+'px sans-serif';g.textAlign='center';g.textBaseline='middle';if('letterSpacing' in g)g.letterSpacing=LET}
font(m);while(m.measureText(NAME).width>320&&fs>16){fs-=2;font(m)}
var nameC=canvas(W*2,140),n2=nameC.getContext('2d');n2.scale(2,2);font(n2);n2.shadowColor='#d77bff';n2.shadowBlur=22;n2.fillStyle='#ffe4f4';n2.fillText(NAME,W/2,35);
m.fillStyle='#fff';m.fillText(NAME,W/2,35);
var d=m.getImageData(0,0,W,70).data,txt=[];
for(var y=0;y<70;y+=2)for(var X=0;X<W;X+=2)if(d[(y*W+X)*4+3]>120)txt.push([X,510+y-35]);
if(!txt.length)txt.push([180,510]);

var COL=['#ffffff','#f1ddf7','#c9a8de','#8f79ad'],P=[],photo=canvas(S*2,S*2),glow=canvas(W,H),dots=null;
for(var i=0;i<N;i++){
 var j=(i*7919)%N,sy=1-2*(j+.5)/N,r=Math.sqrt(1-sy*sy),th=j*2.39996;
 P.push({sx:r*Math.cos(th),sy:sy,sz:r*Math.sin(th),a:Math.random(),b:Math.random(),ang:Math.random()*6.2832,rad:35+Math.pow(Math.random(),.7)*215,tx:180,ty:280,col:i%4,px:null,py:0});
}
// DP: kinare mulayam, neeche se dhundhla
function build(img){
 var g=photo.getContext('2d'),T=S*2;g.clearRect(0,0,T,T);
 if(img){var q=Math.min(img.width,img.height);g.drawImage(img,(img.width-q)/2,(img.height-q)/2,q,q,0,0,T,T)}
 else{g.fillStyle='#4b2f78';g.fillRect(0,0,T,T);g.fillStyle='#fff';g.font='bold 280px sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(Array.from(NAME)[0]||'?',S,S)}
 var mk=canvas(T,T),h=mk.getContext('2d');h.filter='blur(14px)';h.fillStyle='#000';
 h.beginPath();h.moveTo(24,T+40);h.lineTo(24,190);h.quadraticCurveTo(24,24,190,24);h.lineTo(T-190,24);h.quadraticCurveTo(T-24,24,T-24,190);h.lineTo(T-24,T+40);h.fill();h.filter='none';
 g.globalCompositeOperation='destination-in';g.drawImage(mk,0,0);
 g.globalCompositeOperation='destination-out';var f=g.createLinearGradient(0,T*.72,0,T);f.addColorStop(0,'rgba(0,0,0,0)');f.addColorStop(1,'#000');g.fillStyle=f;g.fillRect(0,T*.72,T,T*.28);
 g.globalCompositeOperation='source-over';
 var q2=glow.getContext('2d');q2.clearRect(0,0,W,H);var rg=q2.createRadialGradient(180,260,40,180,260,230);rg.addColorStop(0,'rgba(165,105,255,.55)');rg.addColorStop(1,'rgba(165,105,255,0)');q2.fillStyle=rg;q2.fillRect(0,0,W,H);
}
// particles ki manzil: DP ke andar + naam
function aim(){
 for(var i=0;i<N;i++){var p=P[i];
  if(i<NT){var t=txt[(i*txt.length/NT)|0];p.tx=t[0];p.ty=t[1]}
  else{var u=Math.random(),v=Math.pow(Math.random(),1.1)*.92;p.tx=PX+14+u*(S-28);p.ty=PY+14+v*(S-14)}
 }
}
// DP ke rang wale dots (CORS na ho to safed dots hi rahenge)
function makeDots(){
 try{
  var sm=canvas(75,75),g=sm.getContext('2d');g.drawImage(photo,0,0,75,75);var px=g.getImageData(0,0,75,75).data;
  var out=canvas(S*2,S*2),o=out.getContext('2d');
  for(var y=0;y<75;y++)for(var X=0;X<75;X++){var n=(y*75+X)*4;if(px[n+3]<20)continue;
   o.fillStyle='rgba('+px[n]+','+px[n+1]+','+px[n+2]+','+(px[n+3]/255)+')';o.beginPath();o.arc(X*8+4+(y%2)*4,y*8+4,3.4,0,6.2832);o.fill()}
  dots=out;
 }catch(e){dots=null}
}
var t0=null;
function post(m){try{window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(m)}catch(e){}}
function start(){if(t0===null){aim();post('start');requestAnimationFrame(frame)}}
var started=false;
function ready(img){if(started)return;started=true;build(img);makeDots();start()}
function load(cors){var im=new Image();if(cors)im.crossOrigin='anonymous';im.onload=function(){ready(im)};im.onerror=function(){cors?load(false):ready(null)};im.src=DP}
if(DP){load(true);setTimeout(function(){ready(null)},DP.indexOf("data:")===0?1500:3500)}else ready(null);

function frame(now){
 if(t0===null)t0=now;var t=(now-t0)/1000;
 if(lastNow){var dt=now-lastNow;if(dt<200){ft+=dt;fc++}if(fc>=12){var av=ft/fc;if(av>24&&STEP<3)STEP++;else if(av<14&&STEP>1&&!LOW)STEP--;ft=0;fc=0}}lastNow=now;
 x.setTransform(1,0,0,1,0,0);x.globalAlpha=1;x.clearRect(0,0,c.width,c.height);
 if(t>=DUR){post('end');return}
 var out=1-ease((t-10.3)/.7);
 x.globalAlpha=.95*ease(t/.5)*out;
 x.drawImage(bgC,0,0,c.width,c.height);
 x.setTransform(s,0,0,s,ox,oy);
 var reveal=ease((t-7.6)/1.2),fade=1-ease((t-7.7)/1);
 if(fade>.01){
  var path=[new Path2D(),new Path2D(),new Path2D(),new Path2D()];
  var spin=t*.55,cs=Math.cos(spin),sn=Math.sin(spin);
  for(var i=0;i<N;i+=(i<NT?1:STEP)){
   var p=P[i],X=p.sx*cs+p.sz*sn,Z=-p.sx*sn+p.sz*cs,nx=180+X*112,ny=235+p.sy*112;
   // 1) neeche-daayein se dhaara
   var a=ease((t-p.a*.9)/1.4);
   if(a<1){var e=1-a,bx=430-p.b*60,by=700+p.b*120;
    nx=e*e*bx+2*e*a*(120+p.b*90)+a*a*nx+Math.sin(p.ang+t*4)*26*e*a;
    ny=e*e*by+2*e*a*(430+p.a*60)+a*a*ny+Math.cos(p.ang+t*3)*18*e*a}
   // 2) bada bhanwar
   var v=ease((t-3.6-p.b*.35)/.9);
   if(v>0){var q=p.ang+(t-3.6)*(330/(p.rad+90)),rr=p.rad*(1-.35*ease((t-5)/1));
    nx=mix(nx,180+Math.cos(q)*rr,v);ny=mix(ny,265+Math.sin(q)*rr*1.1,v)}
   // 3) DP aur naam (upar se neeche, naam akshar-akshar)
   var order=i<NT?(p.tx-20)/320:(p.ty-PY)/S;
   var mm=ease((t-5.6-order*.8-p.a*.3)/1);
   if(mm>0){var sw=Math.sin(mm*3.1416)*22;nx=mix(nx,p.tx,mm)+Math.cos(p.ang+t*5)*sw;ny=mix(ny,p.ty,mm)+Math.sin(p.ang+t*5)*sw}
   var dx=p.px===null?0:nx-p.px,dy=p.px===null?0:ny-p.py;p.px=nx;p.py=ny;
   var len=Math.sqrt(dx*dx+dy*dy);if(len>7){dx*=7/len;dy*=7/len}
   var col=(t<3.8&&Z<0)?3:p.col,pp=path[col];pp.moveTo(nx-dx,ny-dy);pp.lineTo(nx+.5,ny);
  }
  var dim=1-.6*ease((t-6.8)/.8)*(dots?1:0);
  x.lineWidth=1.4+(STEP-1)*.5;x.lineCap='round';x.globalAlpha=.9*fade*dim*out;
  for(var n=0;n<4;n++){x.strokeStyle=COL[n];x.stroke(path[n])}
 }
 // dots wali tasveer
 if(dots){var da=ease((t-6.5)/.8)*(1-reveal)*out;if(da>.01){x.globalAlpha=da;x.drawImage(dots,PX,PY,S,S)}}
 if(reveal>0){
  x.globalAlpha=reveal*out*(.85+.15*Math.sin(t*2.5));x.drawImage(glow,0,0);
  // asli photo upar se neeche khulti hai
  x.save();x.beginPath();x.rect(0,0,W,PY+S*ease((t-7.6)/1.2)+2);x.clip();x.globalAlpha=Math.min(1,reveal*2)*out;x.drawImage(photo,PX,PY,S,S);x.restore();
 }
 var na=ease((t-7.4)/.8)*out;
 if(na>0){x.globalAlpha=na;x.drawImage(nameC,0,475,W,70);
  var line=190*ease((t-8.4)/.9);x.fillStyle='#e3a6ff';x.fillRect(180-line/2,545,line,1.5)}
 var ra=ease((t-7)/1)*out;
 if(ra>0){x.globalAlpha=ra*.7;x.setLineDash([2,4]);x.lineWidth=1.4;
  [[42,110,13,'#5fd8d0'],[322,420,9,'#d9b76a'],[38,455,15,'#d98acb']].forEach(function(o,i){x.strokeStyle=o[3];x.beginPath();x.arc(o[0],o[1]+Math.sin(t*1.3+i*2)*14,o[2],0,6.2832);x.stroke()});x.setLineDash([])}
 requestAnimationFrame(frame);
}
</script></body></html>`;

const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

export const dpGiftHtml = (receiverName = '', receiverPhoto = '') => {
  const name = Array.from(String(receiverName || 'TopKing')).slice(0, 18).join('');
  const url = /^(https:|data:image\/)/.test(String(receiverPhoto)) ? String(receiverPhoto) : '';
  return TPL.replace('__NAME__', () => js(name)).replace('__DP__', () => js(url));
};
