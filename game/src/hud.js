/* Flight deck: mission card, bearing tape, chart, target lead and glass toasts. */
import {
COLORS,
clamp,
formatTime}
from './palette.js';
import {
drawAltimeter,
drawAirspeed,
drawThrottle,
drawFuel,
roundRect}
from './instruments.js';
import {
inputHint}
from './input.js';
export function drawHUD(ctx,w,h,plane,mission,scene='flight',state={
}
){
ctx.save();
drawMissionCard(ctx,14,14,mission);
drawHeadingTape(ctx,w*.5,12,w*.34,plane.heading,state.targetBearing);
drawMinimap(ctx,w-174,14,160,92,plane,mission,scene);
drawFlightMarker(ctx,w*.5,h*.48,plane);
if(state.showTargets!==false)drawTargetGate(ctx,w,h,mission,scene);
if(scene==='landing')drawLandingGuidance(ctx,w,h);
drawReadouts(ctx,w,h,plane);
drawNotifications(ctx,w,h,mission,plane,state);
drawControls(ctx,w,h);
if(plane.stall)drawWarning(ctx,w,h,'STALL WARNING');
if(plane.fuel<.16)drawWarning(ctx,w,h,'FUEL LOW');
ctx.restore()}
export function glassPanel(ctx,x,y,w,h,alpha=.75){
ctx.save();
ctx.fillStyle=`rgba(12,23,43,${alpha})`;
roundRect(ctx,x,y,w,h,8);
ctx.fill();
ctx.strokeStyle='rgba(144,206,195,.38)';
ctx.lineWidth=1;
ctx.stroke();
ctx.strokeStyle='rgba(255,205,136,.3)';
ctx.beginPath();
ctx.moveTo(x+9,y+1);
ctx.lineTo(x+w-9,y+1);
ctx.stroke();
ctx.restore()}
export function drawMissionCard(ctx,x,y,mission){
const w=208,
h=79;
glassPanel(ctx,x,y,w,h,.76);
ctx.fillStyle='#ffc875';
ctx.font='bold 8px monospace';
ctx.fillText('AURORA POSTAL  /  COURIER FLIGHT',x+10,y+15);
ctx.fillStyle='#fff0d4';
ctx.font='bold 13px monospace';
ctx.fillText(mission.route.name,x+10,y+33);
ctx.fillStyle='rgba(183,216,205,.86)';
ctx.font='8px monospace';
ctx.fillText(`${mission.route.subtitle}`,x+10,y+46);
ctx.fillStyle='#62ddc2';
ctx.fillText(`MAIL  ${mission.deliveries}/${mission.route.deliveries.length}`,x+10,y+64);
ctx.fillStyle='#ffd17d';
ctx.fillText(`SCORE ${String(mission.score).padStart(5,'0')}`,x+91,y+64);
ctx.fillStyle='rgba(235,238,220,.8)';
ctx.fillText(formatTime(mission.elapsed),x+158,y+64);
ctx.fillStyle='rgba(255,255,255,.12)';
roundRect(ctx,x+10,y+70,w-20,3,1);
ctx.fill();
ctx.fillStyle='#61d6be';
roundRect(ctx,x+10,y+70,(w-20)*mission.deliveries/mission.route.deliveries.length,3,1);
ctx.fill()}
export function drawHeadingTape(ctx,cx,y,width,heading,targetBearing){
glassPanel(ctx,cx-width/2,y,width,35,.67);
ctx.save();
ctx.beginPath();
ctx.rect(cx-width/2+6,y+3,width-12,29);
ctx.clip();
const steps=15;
for(let i=-steps;i<=steps;i++){
const degree=Math.round((heading+i*5)/5)*5;
const x=cx+i*width/(steps*2);
const major=degree%10===0;
ctx.strokeStyle=major?'rgba(239,218,177,.82)':'rgba(157,201,196,.55)';
ctx.beginPath();
ctx.moveTo(x,y+4);
ctx.lineTo(x,y+(major?12:8));
ctx.stroke();
if(major){
ctx.fillStyle='rgba(244,230,202,.9)';
ctx.font='7px monospace';
ctx.textAlign='center';
const cardinal=((degree%360)+360)%360;
ctx.fillText(cardinal===0?'N':cardinal===90?'E':cardinal===180?'S':cardinal===270?'W':String(cardinal).padStart(3,'0'),x,y+24)}
}
if(Number.isFinite(targetBearing)){
const delta=((targetBearing-heading+540)%360)-180;
const tx=cx+delta*width/180;
ctx.fillStyle='#ffc86e';
ctx.beginPath();
ctx.moveTo(tx,y+1);
ctx.lineTo(tx-5,y+8);
ctx.lineTo(tx+5,y+8);
ctx.closePath();
ctx.fill()}
ctx.restore();
ctx.fillStyle='#ffe1a6';
ctx.beginPath();
ctx.moveTo(cx,y+1);
ctx.lineTo(cx-5,y+7);
ctx.lineTo(cx+5,y+7);
ctx.fill();
ctx.fillStyle='#fff2d7';
ctx.font='bold 9px monospace';
ctx.textAlign='center';
ctx.fillText(`${Math.round(heading).toString().padStart(3,'0')}°`,cx,y+32)}
export function drawMinimap(ctx,x,y,w,h,plane,mission,scene){
glassPanel(ctx,x,y,w,h,.74);
ctx.fillStyle='#f5d294';
ctx.font='bold 7px monospace';
ctx.fillText('ARCHIPELAGO CHART',x+9,y+12);
const map={
x:x+7,
y:y+18,
w:w-14,
h:h-25}
;
ctx.save();
ctx.beginPath();
ctx.rect(map.x,map.y,map.w,map.h);
ctx.clip();
ctx.fillStyle='rgba(31,75,84,.65)';
ctx.fillRect(map.x,map.y,map.w,map.h);
for(let i=0;i<8;i++){
const ix=map.x+map.w*(.08+i*.125),
iy=map.y+map.h*(.25+(i%3)*.21),
rx=6+(i%4)*2,
ry=3+(i%2)*2;
ctx.fillStyle=i%2?'#60816f':'#537565';
ctx.beginPath();
ctx.ellipse(ix,iy,rx,ry,0,0,Math.PI*2);
ctx.fill()}
ctx.strokeStyle='rgba(255,195,109,.45)';
ctx.setLineDash([3,3]);
ctx.beginPath();
ctx.moveTo(map.x+map.w*.18,map.y+map.h*.78);
ctx.lineTo(map.x+map.w*.84,map.y+map.h*.23);
ctx.stroke();
ctx.setLineDash([]);
ctx.fillStyle='#ffd16f';
ctx.beginPath();
ctx.arc(map.x+map.w*.8,map.y+map.h*.26,3,0,Math.PI*2);
ctx.fill();
ctx.fillStyle='#73e6cd';
ctx.beginPath();
ctx.arc(map.x+map.w*.48,map.y+map.h*.55,2.5,0,Math.PI*2);
ctx.fill();
ctx.save();
ctx.translate(map.x+map.w*.49,map.y+map.h*.51);
ctx.rotate((plane.heading-90)*Math.PI/180);
ctx.fillStyle='#fff2d0';
ctx.beginPath();
ctx.moveTo(6,0);
ctx.lineTo(-4,-3);
ctx.lineTo(-2,0);
ctx.lineTo(-4,3);
ctx.closePath();
ctx.fill();
ctx.restore();
ctx.restore()}
export function drawFlightMarker(ctx,x,y,plane){
ctx.save();
ctx.translate(x,y);
ctx.rotate(-plane.bank*Math.PI/180);
ctx.strokeStyle='rgba(255,234,192,.42)';
ctx.lineWidth=.8;
for(let i=-2;i<=2;i++){
const yy=i*12+plane.pitch*1.5;
ctx.beginPath();
ctx.moveTo(-28-i*2,yy);
ctx.lineTo(-11,yy);
ctx.moveTo(11,yy);
ctx.lineTo(28+i*2,yy);
ctx.stroke();
if(i!==0){
ctx.beginPath();
ctx.moveTo(-19-i*2,yy-2);
ctx.lineTo(-19-i*2,yy+2);
ctx.moveTo(19+i*2,yy-2);
ctx.lineTo(19+i*2,yy+2);
ctx.stroke()}
}
ctx.strokeStyle='#f8d18d';
ctx.lineWidth=1.3;
ctx.beginPath();
ctx.arc(0,0,5,0,Math.PI*2);
ctx.moveTo(-11,0);
ctx.lineTo(-5,0);
ctx.moveTo(5,0);
ctx.lineTo(11,0);
ctx.stroke();
ctx.restore()}
export function drawTargetGate(ctx,w,h,mission,scene){
const ring=mission.route.rings[mission.activeRing%mission.route.rings.length]||[.5,
.4];
let x=w*(.53+Math.sin(mission.elapsed*.31+ring[0]*4)*.15),
y=h*(scene==='landing'?.48:.41+Math.sin(mission.elapsed*.41)*.045);
if(scene==='landing'){
x=w*.57;
y=h*.48}
const r=Math.min(w,h)*(scene==='ring'?.19:.07);
ctx.save();
ctx.translate(x,y);
ctx.rotate(mission.elapsed*.16);
ctx.strokeStyle='rgba(255,202,107,.3)';
ctx.lineWidth=scene==='ring'?22:10;
ctx.beginPath();
ctx.ellipse(0,0,r*1.17,r,0,0,Math.PI*2);
ctx.stroke();
ctx.shadowColor='#ffc45e';
ctx.shadowBlur=17;
ctx.strokeStyle='#ffda8a';
ctx.lineWidth=scene==='ring'?7:3;
ctx.beginPath();
ctx.ellipse(0,0,r,r*.84,0,0,Math.PI*2);
ctx.stroke();
ctx.shadowBlur=0;
ctx.strokeStyle='rgba(255,245,207,.7)';
ctx.lineWidth=1;
ctx.beginPath();
ctx.ellipse(0,0,r*.83,r*.7,0,0,Math.PI*2);
ctx.stroke();
for(const side of[-1,1]){
const lx=side*r*.78;
ctx.shadowColor='#ffc45e';
ctx.shadowBlur=10;
ctx.fillStyle='#ffd77f';
ctx.beginPath();
ctx.ellipse(lx,0,4,7,0,0,Math.PI*2);
ctx.fill();
ctx.shadowBlur=0;
ctx.strokeStyle='#efbc72';
ctx.beginPath();
ctx.moveTo(lx,-7);
ctx.lineTo(lx,-15);
ctx.stroke();ctx.shadowColor='#ffbd62';ctx.shadowBlur=8;ctx.fillStyle='#ffce76';ctx.beginPath();ctx.arc(lx,-17,3.2,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0}
if(scene==='ring'){for(let i=0;i<26;i++){const a=i*2.399+mission.elapsed*.28,rr=r*(.62+((i*7)%11)/18),pulse=.65+.35*Math.sin(mission.elapsed*5+i);ctx.fillStyle=`rgba(255,231,163,${.45*pulse})`;ctx.shadowColor='#ffd477';ctx.shadowBlur=5;ctx.beginPath();ctx.arc(Math.cos(a)*rr,Math.sin(a)*rr*.84,1+(i%3)*.45,0,Math.PI*2);ctx.fill()}ctx.shadowBlur=0}
ctx.restore();
ctx.fillStyle='rgba(18,31,50,.78)';
roundRect(ctx,x-39,y+r+9,78,19,5);
ctx.fill();
ctx.strokeStyle='rgba(255,207,127,.65)';
ctx.stroke();
ctx.fillStyle='#ffe2a5';
ctx.font='bold 8px monospace';
ctx.textAlign='center';
ctx.fillText(scene==='landing'?'RUNWAY 08':'LANTERN GATE',x,y+r+22);
ctx.fillStyle='rgba(219,229,208,.82)';
ctx.font='7px monospace';
ctx.fillText(scene==='landing'?'FINAL · 0.8 NM':`${Math.max(0,3+Math.sin(mission.elapsed*.3)).toFixed(1)} NM`,x,y+r+34)}
export function drawReadouts(ctx,w,h,plane){
drawAltimeter(ctx,74,h-74,plane);
drawAirspeed(ctx,w-74,h-74,plane);
drawThrottle(ctx,w-194,h-30,plane);
drawFuel(ctx,w-194,h-57,plane);
ctx.fillStyle='rgba(210,229,215,.74)';
ctx.font='7px monospace';
ctx.textAlign='left';
ctx.fillText(`HDG ${Math.round(plane.heading).toString().padStart(3,'0')}°`,12,h-22);
ctx.fillText(`BANK ${Math.round(plane.bank)}°`,12,h-12)}
export function drawNotifications(ctx,w,h,mission,plane,state){
if(mission.toastTimer>0){
const alpha=clamp(mission.toastTimer,0,1);
glassPanel(ctx,w*.5-111,h*.72,222,25,.72*alpha);
ctx.fillStyle=`rgba(255,220,158,${alpha})`;
ctx.font='bold 10px monospace';
ctx.textAlign='center';
ctx.fillText(mission.toast,w*.5,h*.72+16)}
if(state.message){
ctx.fillStyle='rgba(13,25,42,.8)';
roundRect(ctx,w*.5-75,54,150,20,6);
ctx.fill();
ctx.fillStyle='#7ce0c6';
ctx.font='8px monospace';
ctx.textAlign='center';
ctx.fillText(state.message,w*.5,67)}
}
export function drawControls(ctx,w,h){
ctx.save();
ctx.fillStyle='rgba(10,20,37,.54)';
roundRect(ctx,w*.5-190,h-19,380,13,4);
ctx.fill();
ctx.fillStyle='rgba(207,221,209,.8)';
ctx.textAlign='center';
ctx.font='6px monospace';
ctx.fillText(inputHint(),w*.5,h-10);
ctx.restore()}
export function drawWarning(ctx,w,h,label){
ctx.save();
ctx.fillStyle='rgba(157,52,57,.86)';
roundRect(ctx,w*.5-60,h*.57,120,20,5);
ctx.fill();
ctx.fillStyle='#fff1d4';
ctx.font='bold 9px monospace';
ctx.textAlign='center';
ctx.fillText(`▲ ${label} ▲`,w*.5,h*.57+13);
ctx.restore()}
export function drawToast(ctx,w,h,text,color='#ffe0a1'){
glassPanel(ctx,w*.5-110,h*.56,220,28,.82);
ctx.fillStyle=color;
ctx.textAlign='center';
ctx.font='bold 10px monospace';
ctx.fillText(text,w*.5,h*.56+18)}
export function drawTargetBearing(ctx,x,y,bearing,heading){
const delta=((bearing-heading+540)%360)-180;
ctx.fillStyle='#ffd077';
ctx.font='bold 11px monospace';
ctx.textAlign='center';
ctx.fillText(`${Math.round(delta)}°`,x,y)}

export function drawLandingGuidance(ctx,w,h){const x=w*.57,y=h*.64;glassPanel(ctx,x-49,y+25,98,31,.76);ctx.textAlign='center';ctx.fillStyle='#f5d28d';ctx.font='bold 8px monospace';ctx.fillText('PAPI  ▪ ▪ ▫ ▫',x,y+38);ctx.fillStyle='#bfe5d3';ctx.font='7px monospace';ctx.fillText('GLIDE PATH  3°',x,y+50)}
