/* Encounters, ring gates, runway alignment and recovery from water contact. */
import {
clamp,
angleDelta}
from './palette.js';
import {
deliverParcel,
passRing,
scoreLanding,
finishMission,
failMission,
missOpportunity}
from './missions.js';
export function createPhysicsState(){
return{
waterTimer:0,
landingTimer:0,
nearMissCooldown:0,
ringCooldown:0,
parcelCooldown:0,
landing:false,
crashed:false,
perfectApproach:0,
wind:{
crosswind:0,
lift:0}
,
lastRing:-1}
}
export function distanceToTarget(plane,target){
const dx=(target.x-.5)*4200,
dy=(target.y-.6)*2800;
return Math.hypot(dx,dy)}
export function ringScreenPosition(ring,index,mission,scene='flight'){
const phase=mission.elapsed*.34+index;
const x=.5+Math.sin(phase*.56)*.25;
const y=.43+Math.sin(phase)*.075;
return{
x,
y,
scale:clamp(.75+Math.cos(phase*.7)*.18,.55,1.2)}
}
export function evaluateRingPass(plane,ring,mission,state,scene='flight'){
if(state.ringCooldown>0)return null;
const position=ringScreenPosition(ring,mission.activeRing,mission,scene);
const dx=(position.x-.5)*2,
dy=(position.y-.48)*2;
const error=Math.hypot(dx,dy);
if(error<.095&&plane.speed>48){
state.ringCooldown=.8;
mission.activeRing=(mission.activeRing+1)%Math.max(1,mission.route.rings.length);
const quality=clamp(1-error/.095,0,1);
passRing(mission,quality);
return{
type:'ring',
quality,
x:position.x,
y:position.y}
}
return null}
export function evaluateDelivery(plane,mission,state,scene='flight'){
if(state.parcelCooldown>0||!plane.parcel||mission.deliveries>=mission.route.deliveries.length)return null;
const target=mission.route.deliveries[mission.deliveries];
const phase=mission.elapsed*.22;
const tx=.5+Math.sin(phase+target[1]*4)*.27,
ty=.65+Math.sin(phase*.77+target[2]*3)*.13;
const aligned=Math.abs(plane.bank)<28&&Math.abs(plane.pitch)<11;
if(aligned&&Math.hypot(tx-.5,ty-.66)<.18){
plane.parcel=false;
state.parcelCooldown=2.4;
deliverParcel(mission);
return{
type:'delivery',
x:tx,
y:ty}
}
return null}
export function evaluateLanding(plane,mission,state,dt){
const height=plane.altitude;
const aligned=Math.abs(angleDelta(plane.heading,8))<13;
const slow=plane.speed<75;
const descent=plane.verticalSpeed<2.7&&plane.verticalSpeed>-4;
const nearRunway=height<105&&plane.x%1<.18;
if(height<85&&aligned&&slow&&descent){
state.landingTimer+=dt;
if(state.landingTimer>.9&&!state.landing){
state.landing=true;
const quality=clamp(1-Math.abs(plane.verticalSpeed)/6,0,1);
scoreLanding(mission,quality);
plane.grounded=true;
return{
type:'landing',
quality}
}
}
else state.landingTimer=Math.max(0,state.landingTimer-dt);
return null}
export function updateEncounters(plane,mission,state,dt,scene='flight'){
state.ringCooldown=Math.max(0,state.ringCooldown-dt);
state.parcelCooldown=Math.max(0,state.parcelCooldown-dt);
state.nearMissCooldown=Math.max(0,state.nearMissCooldown-dt);
const events=[];
if(scene!=='landing'){
const result=evaluateRingPass(plane,mission.route.rings[mission.activeRing%mission.route.rings.length],mission,state,scene);
if(result)events.push(result)}
if(scene!=='landing'){
const delivery=evaluateDelivery(plane,mission,state,scene);
if(delivery)events.push(delivery)}
const landed=evaluateLanding(plane,mission,state,dt);
if(landed)events.push(landed);
if(plane.altitude<70&&plane.speed>92){
state.nearMissCooldown-=dt;
if(state.nearMissCooldown<=0){
state.nearMissCooldown=2.5;
missOpportunity(mission)}
}
if(plane.altitude<8&&plane.speed>38){
state.waterTimer+=dt;
if(state.waterTimer>1.4){
plane.damage=clamp(plane.damage+.35,0,1);
state.waterTimer=0;
state.crashed=plane.damage>.8;
plane.altitude=180;
plane.speed=48;
plane.verticalSpeed=0;
events.push({
type:'splashdown',x:.5,y:.77}
);
if(state.crashed)failMission(mission)}
}
else state.waterTimer=Math.max(0,state.waterTimer-dt);
if(mission.elapsed>=mission.route.duration&&mission.deliveries>=mission.route.deliveries.length)finishMission(mission);
return events}
export function recoverAtHarbour(plane,state){
plane.altitude=320;
plane.speed=54;
plane.heading=42;
plane.damage=Math.max(0,plane.damage-.45);
plane.fuel=Math.min(1,plane.fuel+.35);
plane.grounded=false;
state.crashed=false;
state.landing=false;
state.waterTimer=0;
return plane}
export function updateWind(state,time){
state.wind.crosswind=Math.sin(time*.08)*7;
state.wind.lift=Math.sin(time*.11)*.04;
return state.wind}
export function collisionWarning(plane){
return plane.altitude<180&&plane.speed>88?'LOW ALTITUDE':''}
export function approachQuality(plane){
return clamp(1-Math.abs(plane.verticalSpeed)/7,0,1)*clamp(1-Math.abs(plane.bank)/35,0,1)}
export function isStableApproach(plane){
return plane.altitude<800&&Math.abs(plane.bank)<12&&Math.abs(plane.verticalSpeed)<3}
export function calculateGLoad(plane){
return 1+Math.abs(plane.bank)/45+Math.abs(plane.pitch)/50}
export function fuelRange(plane){
return Math.round(plane.fuel*plane.speed*3.2)}
