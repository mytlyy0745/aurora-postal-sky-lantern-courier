/* Flight state and aircraft silhouette helpers shared by simulation and renderer. */
import {
clamp,
angleDelta}
from './palette.js';
export function createAircraft(){
return{
x:0,
y:0,
heading:42,
altitude:1650,
speed:86,
throttle:.68,
bank:0,
pitch:0,
verticalSpeed:0,
fuel:1,
parcel:true,
propPhase:0,
bobPhase:0,
damage:0,
stall:false,
grounded:false,
autopilot:true,
waterContact:0,
strobe:0,
trim:0}
}
export function setFlightScene(plane,scene='flight'){
plane.autopilot=true;
plane.heading=scene==='landing'?8:scene==='ring'?38:scene==='dusk'?218:42;
plane.altitude=scene==='landing'?460:scene==='ring'?1280:scene==='dusk'?1750:1450;
plane.speed=scene==='landing'?64:92;
plane.throttle=scene==='landing'?.48:.72;
plane.x=0;
plane.y=0;
plane.bank=0;
plane.pitch=0;
plane.fuel=1;
plane.parcel=true}
export function setControl(plane,key,down){
if(!down)return;
plane.autopilot=false;
switch(key){
case'ArrowLeft':case'a':case'A':plane.bankTarget=-1;
break;
case'ArrowRight':case'd':case'D':plane.bankTarget=1;
break;
case'ArrowUp':case'w':case'W':plane.pitchTarget=1;
break;
case'ArrowDown':case's':case'S':plane.pitchTarget=-1;
break;
case'Shift':case'r':case'R':plane.throttleTarget=1;
break;
case'Control':case'f':case'F':plane.throttleTarget=-1;
break}
}
export function clearTargets(plane){
plane.bankTarget=0;
plane.pitchTarget=0;
plane.throttleTarget=0}
export function steerAircraft(plane,x,y){
plane.autopilot=false;
plane.bankTarget=clamp(x,-1,1);
plane.pitchTarget=clamp(y,-1,1)}
export function flightDynamics(plane,controls,dt){
const p=plane;
const step=Math.min(dt,.05);
p.bankTarget=controls.bank;
p.pitchTarget=controls.pitch;
p.throttleTarget=controls.throttle;
p.bank+=(p.bankTarget*32-p.bank)*Math.min(1,step*2.9);
p.pitch+=(p.pitchTarget*16-p.pitch)*Math.min(1,step*2.5);
p.throttle=clamp(p.throttle+p.throttleTarget*step*.32,0,1);
const lift=clamp((p.speed-32)/68,0,1.35);
const acceleration=(p.throttle*.46-.12-(p.speed>115?.10:0))*step*18;
p.speed=clamp(p.speed+acceleration,0,145);
p.heading=(p.heading+p.bank*.15*step*(p.speed/75)+360)%360;
p.verticalSpeed=p.pitch*3.2+(lift-.72)*2.4;
p.altitude=clamp(p.altitude+p.verticalSpeed*step*18,0,9500);
p.stall=p.speed<43&&p.altitude>40;
p.fuel=Math.max(0,p.fuel-step*(.0014+p.throttle*.0018));
p.propPhase=(p.propPhase+step*(5+p.speed*.2))%(Math.PI*2);
p.bobPhase+=step*2.2;
p.strobe=(p.strobe+step)%1.6;
p.damage=clamp(p.damage,0,1);
if(p.fuel<=0)p.throttle=Math.min(p.throttle,.22);
return p}
export function autoFlight(plane,mission,dt,scene='flight'){
const t=mission.elapsed;
plane.autopilot=true;
plane.bank=scene==='flight'?(-11+Math.sin(t*.25)*8):scene==='ring'?(8+Math.sin(t*.25)*10):Math.sin(t*.25)*12;
plane.pitch=Math.sin(t*.18)*1.5;
plane.heading=(scene==='dusk'?216:scene==='landing'?5:40+Math.sin(t*.12)*7+360)%360;
plane.throttle=scene==='landing'?.47:.69;
plane.speed=scene==='landing'?62:88+Math.sin(t*.4)*2;
const returnFlight=scene==='landing'&&mission.deliveries>=mission.route.deliveries.length;
plane.altitude=scene==='landing'?(returnFlight?64+Math.sin(t*.22)*2:430+Math.sin(t*.22)*15):scene==='ring'?1300+Math.sin(t*.3)*20:1460+Math.sin(t*.2)*26;
plane.verticalSpeed=returnFlight?-.7:Math.cos(t*.2)*2;
plane.propPhase+=dt*20;
plane.bobPhase+=dt*2;
plane.strobe=(plane.strobe+dt)%1.6}
export function worldVelocity(plane){
const angle=(plane.heading-90)*Math.PI/180;
return{
x:Math.cos(angle)*plane.speed,
y:Math.sin(angle)*plane.speed}
}
export function applyWind(plane,wind,dt){
plane.heading=(plane.heading+wind.crosswind*dt*.02+360)%360;
plane.altitude+=wind.lift*dt}
export function calculateAttitude(plane){
return{
bank:plane.bank,
pitch:plane.pitch,
turnRate:plane.bank*.15,
climb:plane.verticalSpeed}
}
export function navBearing(plane,target){
return(Math.atan2(target.x,target.y)*180/Math.PI+360)%360}
export function navError(plane,bearing){
return angleDelta(plane.heading,bearing)}
export function aircraftCondition(plane){
if(plane.damage>.85)return'CRITICAL';
if(plane.stall)return'STALL';
if(plane.fuel<.15)return'LOW FUEL';
return'FLIGHT NORMAL'}
export function refuelAircraft(plane){
plane.fuel=1;
plane.damage=0;
plane.parcel=true;
plane.speed=Math.max(plane.speed,48)}
