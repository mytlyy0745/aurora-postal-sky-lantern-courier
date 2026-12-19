/* AURORA POSTAL runtime: full-screen canvas, deterministic attract and flight loop. */
import {
createAircraft,
setFlightScene,
flightDynamics,
autoFlight}
from './aircraft.js';
import {
createMission,
ROUTES,
saveResult,
finishMission,
deliverParcel,
addScore,
loadProgress}
from './missions.js';
import {
createInput,
readInput,
clearInput}
from './input.js';
import {
createPhysicsState,
updateEncounters,
recoverAtHarbour,
updateWind}
from './physics.js';
import {
createParticles,
seedAmbientParticles,
updateParticles,
eventParticles}
from './particles.js';
import {
drawWorld,
titleCardBounds}
from './world.js';
import {
createAudio}
from './audio.js';
const canvas=document.querySelector('#flight');
const ctx=canvas.getContext('2d',{
alpha:false}
);
const sr=document.querySelector('#sr');
const input=createInput(canvas);
const audio=createAudio();
const params=new URLSearchParams(location.search);
const requestedShot=params.get('shot');
let dpr=1,
width=1280,
height=720,
last=performance.now();
let screen='title',
selected=0,
scene='flight',
time=0,
message='',
messageTimer=0;
let plane=createAircraft(),
mission=createMission(selected),
physics=createPhysicsState(),
particles=createParticles();
seedAmbientParticles(particles,8);
const shotScenes={
title:'title',
flight:'flight',
ring:'ring',
landing:'landing',
dusk:'dusk'}
;
if(requestedShot&&shotScenes[requestedShot]){
scene=shotScenes[requestedShot];
selected=scene==='dusk'?2:scene==='title'?0:1;
mission=createMission(selected);
setFlightScene(plane,scene);
screen=scene==='title'?'title':'flight';
if(scene==='title')plane.altitude=1550;
if(scene==='ring'){mission.combo=3;mission.bestCombo=3;mission.score=1800;mission.toast='LANTERN RING  ·  COMBO x2.5  +700';mission.toastTimer=99;mission.ringCount=2;}
}
function resize(){
const rect=canvas.getBoundingClientRect();
width=Math.max(320,rect.width);
height=Math.max(240,rect.height);
dpr=Math.min(2,window.devicePixelRatio||1);
canvas.width=Math.round(width*dpr);
canvas.height=Math.round(height*dpr);
ctx.setTransform(dpr,0,0,dpr,0,0)}
window.addEventListener('resize',resize);
resize();
function startBriefing(){
audio.start();
audio.click();
mission=createMission(selected);
plane=createAircraft();
setFlightScene(plane,'flight');
physics=createPhysicsState();
scene=selected===2?'dusk':'flight';
screen='briefing';
sr.textContent=`${mission.route.name} briefing.`}
function beginFlight(){
audio.start();
audio.click();
screen='flight';
mission.elapsed=0;
message='CLEAR SKIES, COURIER';
messageTimer=2.5;
sr.textContent='Flight underway. Use arrows or WASD to steer.'}
function restartRoute(){
mission=createMission(selected);
plane=createAircraft();
setFlightScene(plane,scene);
physics=createPhysicsState();
screen='flight';
mission.elapsed=0}
function update(dt){
time+=dt;
const controls=readInput(input,width,height);
if(controls.mute){
audio.toggle();
message=audio.muted?'AUDIO MUTED':'AUDIO ON';
messageTimer=1.4}
if(screen==='title'){
if(controls.start){
startBriefing()}
else if(controls.interact)startBriefing();
autoFlight(plane,mission,dt,scene);
mission.elapsed+=dt;
mission.toastTimer=0;
mission.toast='';
const click=input.pointer.down;
void click;
return}
if(screen==='briefing'){
if(controls.start||controls.drop)beginFlight();
return}
if(screen==='pause'){
if(controls.pause||controls.start)screen='flight';
return}
if(screen==='complete'){
if(controls.start){
selected=Math.min(2,selected+1);
scene=selected===2?'dusk':'flight';
startBriefing()}
if(input.keys.has('Backspace')){
input.keys.delete('Backspace');
screen='title'}
return}
if(screen==='crash'){
if(controls.drop){
recoverAtHarbour(plane,physics);
screen='flight';
message='HARBOUR RECOVERY · FUEL +35%';
messageTimer=2.5}
if(controls.start)restartRoute();
return}
if(controls.pause){
screen='pause';
return}
mission.elapsed+=dt;
mission.toastTimer=Math.max(0,mission.toastTimer-dt);
if(controls.bank||controls.pitch||controls.throttle)plane.autopilot=false;
if(plane.autopilot)autoFlight(plane,mission,dt,scene);
else flightDynamics(plane,controls,dt);
updateWind(physics,time);
const events=updateEncounters(plane,mission,physics,dt,scene);
for(const event of events){
eventParticles(particles,event);
if(event.type==='ring')audio.ringChime();
if(event.type==='delivery'||event.type==='landing')audio.deliveryBell();
if(event.type==='splashdown')audio.warning();
if(event.type==='landing'&&mission.deliveries>=mission.route.deliveries.length){
finishMission(mission);
scene='flight'}
}
if(controls.drop)releaseParcel();
if(controls.interact&&plane.altitude<180)recoverAtHarbour(plane,physics);
if(mission.failed){
screen='crash';
audio.warning()}
if(mission.complete){
screen='complete';
saveResult(mission)}
if(plane.stall||plane.fuel<.14)audio.warning();
updateParticles(particles,dt);
audio.update(plane,dt);
if(messageTimer>0)messageTimer-=dt;
else message='';
if(plane.damage>.9){
mission.failed=true;
screen='crash'}
}
function releaseParcel(){
if(!plane.parcel){
message='PARCEL WINCH EMPTY';
messageTimer=1;
return}
if(plane.altitude>1500){
message='TOO HIGH — DESCEND TO THE VILLAGE';
messageTimer=1.5;
return}
plane.parcel=false;
const target=mission.route.deliveries[mission.deliveries];
if(target){
if(plane.speed>118||Math.abs(plane.bank)>32){
message='PARCEL MISSED · STEADY THE WINGS';
messageTimer=1.5;
plane.parcel=false;
return}
deliverParcel(mission);
eventParticles(particles,{
type:'delivery',x:.5,y:.63}
);
audio.deliveryBell();
message=`${target[0].toUpperCase()}  ·  LANTERN AWAY`;
messageTimer=2;
if(mission.deliveries>=mission.route.deliveries.length){
scene='landing';
plane.autopilot=true;
message='ALL PARCELS DELIVERED · RETURN TO RUNWAY';
messageTimer=4}
setTimeout(()=>{
if(screen==='flight')plane.parcel=true}
,1000)}
else{
addScore(mission,100,'HARBOR MAIL');
message='PARCEL RELEASED';
messageTimer=1.5}
}
function frame(now){
const dt=Math.min(.05,(now-last)/1000);
last=now;
update(dt);
drawWorld(ctx,width,height,{
plane,mission,scene,screen,time,particles,message,targetBearing:scene==='landing'?8:74,selected,dpr}
);
// Leave the canvas on the resize transform for the next frame and any overlays.
ctx.setTransform(dpr,0,0,dpr,0,0);
requestAnimationFrame(frame)}
canvas.addEventListener('pointerdown',event=>{
if(screen!=='title')return;audio.start();const rect=canvas.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;for(let
i=0;i<ROUTES.length;i++){
const b=titleCardBounds(width,height,i);if(x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h){
if(i>loadProgress().unlocked)return;selected=i;audio.click();return}
}
if(Math.abs(x-width*.5)<156&&y>height*.11+197&&y<height*.11+230)startBriefing()
}
);
canvas.addEventListener('dblclick',()=>{
if(screen==='title')startBriefing();else if(screen==='flight')releaseParcel()}
);
requestAnimationFrame(frame);
