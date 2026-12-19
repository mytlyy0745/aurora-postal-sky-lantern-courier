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
dusk:'dusk',
complete:'complete'}
;
/* Screenshot mode is a staged photograph, not a live run: update() checks
   shotMode first and never runs encounters, completion or crash transitions,
   so ?shot=landing can no longer auto-finish the route and swap in the
   ROUTE COMPLETE panel before the capture lands. */
const shotMode=Boolean(requestedShot&&shotScenes[requestedShot]);
if(shotMode){
time=18.4; // fixed phase: birds, beams and glitter start inside the frame
scene=shotScenes[requestedShot];
selected=scene==='dusk'?2:scene==='title'?0:1;
mission=createMission(selected);
if (scene === 'complete') {
  scene = 'dusk';
  selected = 1;
  mission = createMission(selected);
  mission.elapsed = 132;
  mission.deliveries = 4;
  mission.ringCount = 3;
  mission.combo = 4; mission.bestCombo = 4;
  mission.score = 6840; mission.stars = 3;
  mission.breakdown = { mail: 2000, rings: 2100, landing: 1800, time: 940, style: 0 };
  mission.complete = true; mission.toast = 'ROUTE COMPLETE  02:12'; mission.toastTimer = 99;
  setFlightScene(plane, 'dusk');
  plane.parcel = false; plane.altitude = 300; plane.speed = 54;
  screen = 'complete';
} else {
  setFlightScene(plane,scene);
  screen=scene==='title'?'title':'flight';
  mission.complete=false; mission.failed=false;
  if(scene==='title')plane.altitude=1550;
  if(scene==='flight'){
    // Mid-route, not the spawn point: one parcel away, lantern line ahead.
    mission.elapsed=42; mission.deliveries=1; mission.combo=2; mission.bestCombo=2;
    mission.score=1480; mission.ringCount=1;
    plane.bank=-7; plane.fuel=.78;
  }
  if(scene==='ring'){
    mission.elapsed=76; mission.deliveries=2; mission.combo=3; mission.bestCombo=3;
    mission.score=2860; mission.toast='GOLDEN RING  ·  COMBO x3  +700'; mission.toastTimer=99; mission.ringCount=2;
    plane.bank=9; plane.fuel=.64;
  }
  if(scene==='landing'){
    // Held on final approach for the whole capture: 300 ft, wings level,
    // heading 008 aligned with runway 08, every parcel already delivered.
    // update() freezes this state, so the settlement panel cannot appear.
    mission.elapsed=148; mission.deliveries=mission.route.deliveries.length; mission.ringCount=3;
    mission.combo=3; mission.bestCombo=3;
    mission.score=4920; mission.toast='FINAL APPROACH  ·  DELIVERIES 4/4'; mission.toastTimer=99;
    plane.autopilot=true; plane.altitude=300; plane.speed=62; plane.throttle=.38;
    plane.heading=8; plane.bank=0; plane.pitch=-3; plane.verticalSpeed=-2.4;
    plane.parcel=false; plane.fuel=.41; plane.stall=false; plane.damage=0;
  }
  if(scene==='dusk'){
    mission.elapsed=118; mission.deliveries=2; mission.combo=3; mission.bestCombo=4;
    mission.score=3960; mission.ringCount=3;
    mission.toast='AURORA OVER THE FESTIVAL  ·  LAST PARCEL'; mission.toastTimer=99;
    plane.bank=-6; plane.fuel=.52;
  }
}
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
if(shotMode){
/* Deterministic screenshot freeze. The staged state set up above is the
   whole simulation: no input, no autopilot or flight dynamics, no wind,
   no updateEncounters, and therefore no landing, completion or crash
   transition can fire however long the page sits before capture. Only
   presentation keeps moving — the clock that drives water, beams, aurora
   and birds, the ambient particles, and the propeller / bob / strobe
   phases so the aircraft never looks pasted onto the frame. */
updateParticles(particles,dt);
plane.propPhase=(plane.propPhase+dt*(5+plane.speed*.2))%(Math.PI*2);
plane.bobPhase+=dt*2.2;
plane.strobe=(plane.strobe+dt)%1.6;
return}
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
scene='dusk'}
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
