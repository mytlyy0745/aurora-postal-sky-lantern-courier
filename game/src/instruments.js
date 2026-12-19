/* Round analog instruments with warm glass, luminous ticks and readable numbers. */
import {
clamp}
from './palette.js';
export function drawGauge(ctx,x,y,r,label,value,unit,min,max,color,needleRatio){
ctx.save();
ctx.shadowColor='rgba(10,18,35,.4)';
ctx.shadowBlur=12;
ctx.fillStyle='rgba(13,25,45,.82)';
ctx.beginPath();
ctx.arc(x,y,r,0,Math.PI*2);
ctx.fill();
ctx.shadowBlur=0;
ctx.strokeStyle='rgba(151,202,198,.4)';
ctx.lineWidth=1;
ctx.stroke();
ctx.strokeStyle='rgba(255,210,143,.8)';
ctx.lineWidth=1.3;
ctx.beginPath();
ctx.arc(x,y,r-3,Math.PI*.78,Math.PI*2.22);
ctx.stroke();
for(let i=0;i<=10;i++){
const a=Math.PI*.78+i/10*Math.PI*1.44,
inner=r-9,
outer=r-4;
ctx.strokeStyle=i%2===0?'rgba(255,218,160,.88)':'rgba(139,198,192,.5)';
ctx.lineWidth=i%2===0?1.4:.8;
ctx.beginPath();
ctx.moveTo(x+Math.cos(a)*inner,y+Math.sin(a)*inner);
ctx.lineTo(x+Math.cos(a)*outer,y+Math.sin(a)*outer);
ctx.stroke()}
const a=Math.PI*.78+clamp(needleRatio,0,1)*Math.PI*1.44;
ctx.strokeStyle=color;
ctx.lineWidth=2;
ctx.shadowColor=color;
ctx.shadowBlur=5;
ctx.beginPath();
ctx.moveTo(x,y);
ctx.lineTo(x+Math.cos(a)*(r-12),y+Math.sin(a)*(r-12));
ctx.stroke();
ctx.shadowBlur=0;
ctx.fillStyle='#ffe6b6';
ctx.beginPath();
ctx.arc(x,y,2.5,0,Math.PI*2);
ctx.fill();
ctx.textAlign='center';
ctx.fillStyle='rgba(172,208,201,.8)';
ctx.font='7px monospace';
ctx.fillText(label,x,y-r+12);
ctx.fillStyle='#fff0d2';
ctx.font='bold 16px monospace';
ctx.fillText(String(Math.round(value)),x,y+7);
ctx.fillStyle=color;
ctx.font='7px monospace';
ctx.fillText(unit,x,y+17);
ctx.restore()}
export function drawAltimeter(ctx,x,y,plane){
drawGauge(ctx,x,y,35,'ALTITUDE',plane.altitude,'FT',0,10000,'#ffc573',plane.altitude/5000);
ctx.save();
ctx.fillStyle='#68ddc4';
ctx.font='9px monospace';
ctx.textAlign='center';
ctx.fillText(`${plane.verticalSpeed>=0?'▲':'▼'} ${Math.abs(Math.round(plane.verticalSpeed*100))}`,x,y+29);
ctx.fillStyle='rgba(139,197,195,.7)';
ctx.font='6px monospace';
ctx.fillText('V/S FPM',x,y+37);
ctx.restore()}
export function drawAirspeed(ctx,x,y,plane){
drawGauge(ctx,x,y,35,'AIRSPEED',plane.speed,'KTS',0,160,plane.stall?'#ff7368':'#67e0c1',plane.speed/150)}
export function drawThrottle(ctx,x,y,plane){
ctx.save();
ctx.fillStyle='rgba(12,24,44,.8)';
roundRect(ctx,x,y,82,25,5);
ctx.fill();
ctx.strokeStyle='rgba(110,185,183,.45)';
ctx.stroke();
ctx.fillStyle='rgba(172,205,195,.75)';
ctx.font='7px monospace';
ctx.fillText('THROTTLE',x+7,y+10);
ctx.fillStyle='rgba(255,255,255,.08)';
roundRect(ctx,x+7,y+14,66,5,2);
ctx.fill();
const grad=ctx.createLinearGradient(x+7,0,x+73,0);
grad.addColorStop(0,'#46bea9');
grad.addColorStop(1,'#ffd078');
ctx.fillStyle=grad;
roundRect(ctx,x+7,y+14,66*plane.throttle,5,2);
ctx.fill();
ctx.fillStyle='#fff1d1';
ctx.font='bold 8px monospace';
ctx.fillText(`${Math.round(plane.throttle*100)}%`,x+57,y+10);
ctx.restore()}
export function drawFuel(ctx,x,y,plane){
ctx.save();
ctx.fillStyle='rgba(12,24,44,.8)';
roundRect(ctx,x,y,82,22,5);
ctx.fill();
ctx.strokeStyle='rgba(110,185,183,.45)';
ctx.stroke();
ctx.fillStyle='rgba(172,205,195,.75)';
ctx.font='7px monospace';
ctx.fillText('FUEL',x+7,y+10);
ctx.fillStyle='rgba(255,255,255,.08)';
roundRect(ctx,x+7,y+14,66,4,2);
ctx.fill();
ctx.fillStyle=plane.fuel<.2?'#f16d68':'#64ddbd';
roundRect(ctx,x+7,y+14,66*plane.fuel,4,2);
ctx.fill();
ctx.fillStyle='#fff1d1';
ctx.font='bold 8px monospace';
ctx.fillText(`${Math.round(plane.fuel*100)}%`,x+54,y+10);
ctx.restore()}
export function drawCompassRose(ctx,x,y,heading){
ctx.save();
ctx.translate(x,y);
ctx.strokeStyle='rgba(255,217,160,.55)';
ctx.beginPath();
ctx.arc(0,0,15,0,Math.PI*2);
ctx.stroke();
for(let i=0;i<8;i++){
const a=i*Math.PI/4-heading*Math.PI/180;
ctx.strokeStyle=i%2?'rgba(148,194,192,.7)':'#ffd18a';
ctx.beginPath();
ctx.moveTo(Math.sin(a)*9,Math.cos(a)*9);
ctx.lineTo(Math.sin(a)*13,Math.cos(a)*13);
ctx.stroke()}
ctx.fillStyle='#ffe2a8';
ctx.beginPath();
ctx.moveTo(0,-9);
ctx.lineTo(-3,4);
ctx.lineTo(0,2);
ctx.lineTo(3,4);
ctx.closePath();
ctx.fill();
ctx.fillStyle='#b8dcd3';
ctx.font='7px monospace';
ctx.textAlign='center';
ctx.fillText(`${Math.round(heading).toString().padStart(3,'0')}°`,0,26);
ctx.restore()}
export function drawRoundCompass(ctx,x,y,r,heading){
drawCompassRose(ctx,x,y,heading);
ctx.save();
ctx.fillStyle='#ffdca0';
ctx.font='6px monospace';
ctx.textAlign='center';
for(let i=0;i<4;i++){
const a=i*Math.PI/2-heading*Math.PI/180;
ctx.fillText(['N','E','S','W'][i],x+Math.sin(a)*(r+4),y+Math.cos(a)*(r+4)+2)}
ctx.restore()}
export function roundRect(ctx,x,y,w,h,r){
ctx.beginPath();
ctx.roundRect(x,y,w,h,r)}
