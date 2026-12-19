/* Small deterministic particle field and event-driven lantern effects. */
import {
hash2,
clamp}
from './palette.js';
export function createParticles(){
return{
items:[],
clock:0,
serial:0}
}
export function emit(particles,x,y,count,type='spark',seed=0){
for(let i=0;i<count;i++){
const id=particles.serial++,
a=hash2(id,seed,11)*Math.PI*2,
speed=20+hash2(id,seed,27)*80;
particles.items.push({
x,y,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed-15,life:.5+hash2(id,seed,31)*1.1,max:1.6,size:2+hash2(id,seed,55)*4,type,phase:hash2(id,seed,17)*6}
)}
}
export function eventParticles(particles,event){
if(event.type==='ring')emit(particles,event.x,event.y,22,'lantern',event.quality*100);
if(event.type==='delivery')emit(particles,event.x,event.y,28,'gold',71);
if(event.type==='splashdown')emit(particles,event.x,event.y,32,'spray',14);
if(event.type==='landing')emit(particles,.5,.75,18,'gold',22)}
export function updateParticles(particles,dt){
particles.clock+=dt;
for(const p of particles.items){
p.x+=p.vx*dt/500;
p.y+=p.vy*dt/500;
p.vy+=24*dt;
p.life-=dt;
p.phase+=dt*5}
particles.items=particles.items.filter(p=>p.life>0)}
export function drawParticles(ctx,particles,w,h){
ctx.save();
for(const p of particles.items){
const alpha=clamp(p.life/p.max,0,1);
ctx.globalAlpha=alpha;
const x=p.x*w,
y=p.y*h;
if(p.type==='lantern'){
ctx.fillStyle='#ffc56f';
ctx.shadowColor='#ffd580';
ctx.shadowBlur=12;
ctx.beginPath();
ctx.ellipse(x,y,3,5,Math.sin(p.phase)*.3,0,Math.PI*2);
ctx.fill();
ctx.shadowBlur=0}
else if(p.type==='spray'){
ctx.fillStyle='#b3e8df';
ctx.beginPath();
ctx.arc(x,y,p.size*alpha,0,Math.PI*2);
ctx.fill()}
else{
ctx.fillStyle=p.type==='gold'?'#ffe3a0':'#f5b36f';
ctx.fillRect(x,y,p.size*alpha,p.size*alpha)}
}
ctx.restore()}
export function drawSpeedStreaks(ctx,w,h,time,speed){
if(speed<75)return;
ctx.save();
ctx.globalAlpha=clamp((speed-75)/110,.12,.42);
for(let i=0;i<24;i++){
const y=(hash2(i,2,72)*.75+.2)*h;
const x=((hash2(i,9,12)*w-time*(speed*.45+i%4*20))%w+w)%w;
const len=8+(speed-75)*.4;
ctx.strokeStyle=i%3?'rgba(159,229,220,.6)':'rgba(255,217,168,.55)';
ctx.lineWidth=.7;
ctx.beginPath();
ctx.moveTo(x,y);
ctx.lineTo(x+len,y+2);
ctx.stroke()}
ctx.restore()}
export function drawExhaust(ctx,x,y,time){
ctx.save();
for(let i=0;i<4;i++){
const t=(time*.8+i*.24)%1;
ctx.fillStyle=`rgba(225,219,203,${.18*(1-t)})`;
ctx.beginPath();
ctx.arc(x-18-t*13,y+9+t*6,2+t*5,0,Math.PI*2);
ctx.fill()}
ctx.restore()}
export function drawSpray(ctx,w,h,time,plane){
if(plane.altitude>180||plane.speed<60)return;
ctx.save();
ctx.globalAlpha=clamp((180-plane.altitude)/180,0,.45);
for(let i=0;i<18;i++){
const x=w*.5+(hash2(i,2,12)-.5)*w*.42,
y=h*.91+Math.sin(time*5+i)*5;
ctx.strokeStyle='rgba(190,236,226,.55)';
ctx.beginPath();
ctx.moveTo(x,y);
ctx.lineTo(x+(hash2(i,4,11)-.5)*12,y-5-hash2(i,5,13)*12);
ctx.stroke()}
ctx.restore()}
export function drawFlock(ctx,w,h,time){
for(let group=0;group<3;group++){
const gx=((group*.37+time*.014)%1)*w,
gy=h*(.38+group*.025);
ctx.strokeStyle='rgba(35,43,65,.65)';
ctx.lineWidth=1.4;
for(let bird=0;bird<4;bird++){
const x=gx+bird*8,
y=gy+Math.sin(time*3+bird+group)*3;
ctx.beginPath();
ctx.moveTo(x-3,y);
ctx.quadraticCurveTo(x,y-4-Math.sin(time*5+bird)*2,x+3,y);
ctx.stroke()}
}
}
export function seedAmbientParticles(particles,seed=1){
for(let i=0;i<24;i++){
const x=hash2(i,seed,8),
y=.3+hash2(i,seed,12)*.4;
particles.items.push({
x,y,vx:(hash2(i,seed,33)-.5)*3,vy:-1,life:1+hash2(i,seed,44),max:2,size:1,type:'gold',phase:0}
)}
}
export function particleCount(particles,type){
return particles.items.filter(p=>p.type===type).length}
