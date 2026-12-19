/* Three authored courier routes, with readable objectives and persistent medals. */
import {
clamp,
formatTime}
from './palette.js';
export const ROUTES=[
{
id:'dawn',
name:'DAWN RUN',
subtitle:'Five lights before sunrise',
time:'dawn',
duration:210,
par:145,
deliveries:[['Mallow Quay',
.43,
.77],
['Fernhill',
.61,
.58],
['Bellweather',
.79,
.73],
['Pinewatch',
.33,
.46],
['Northlight',
.68,
.35]],
rings:[[.52,
.48],
[.71,
.56],
[.47,
.35]],
runway:[.84,
.35]}
,
{
id:'aurora',
name:'AURORA EXPRESS',
subtitle:'Follow the lantern line',
time:'sunset',
duration:235,
par:165,
deliveries:[['Lumen Bay',
.36,
.72],
['Tern Island',
.59,
.62],
['Starling Point',
.74,
.43],
['Moss Harbor',
.45,
.36]],
rings:[[.48,
.53],
[.64,
.45],
[.8,
.34],
[.39,
.4]],
runway:[.84,
.3]}
,
{
id:'volcano',
name:'VOLCANO FINAL',
subtitle:'One last parcel at dusk',
time:'dusk',
duration:250,
par:180,
deliveries:[['Ember Cove',
.34,
.75],
['Cinder Village',
.58,
.56],
['Old Beacon',
.74,
.68]],
rings:[[.48,
.47],
[.68,
.41]],
runway:[.84,
.35]}
];
export function createMission(index=1){
const route=ROUTES[clamp(index,0,2)];
return{
route,
index,
elapsed:0,
score:0,
combo:0,
bestCombo:0,
deliveries:0,
ringCount:0,
landings:0,
activeRing:0,
toast:'',
toastTimer:0,
complete:false,
failed:false,
stars:0,
breakdown:{
mail:0,
rings:0,
landing:0,
time:0,
style:0}
}
}
export function objectiveList(mission){
const r=mission.route;
return r.deliveries.map((place,i)=>({
label:`Deliver to ${place[0]}`,done:i<mission.deliveries}
))}
export function missionProgress(mission){
return mission.deliveries/mission.route.deliveries.length}
export function addScore(mission,points,reason=''){
const multiplier=Math.min(4,1+Math.floor(mission.combo/2)*.5);
const total=Math.round(points*multiplier);
mission.score+=total;
mission.toast=`${reason}  +${total}`.trim();
mission.toastTimer=2.6;
return total}
export function deliverParcel(mission){
if(mission.deliveries>=mission.route.deliveries.length)return false;
mission.deliveries++;
mission.combo++;
mission.bestCombo=Math.max(mission.bestCombo,mission.combo);
mission.breakdown.mail+=500;
addScore(mission,500,'LANTERN DELIVERED');
return true}
export function passRing(mission,quality=1){
mission.ringCount++;
mission.combo++;
mission.bestCombo=Math.max(mission.bestCombo,mission.combo);
const score=Math.round(300+700*quality);
mission.breakdown.rings+=score;
addScore(mission,score,quality>.8?'PERFECT RING':'GOLDEN RING');
return score}
export function missOpportunity(mission){
mission.combo=0}
export function scoreLanding(mission,quality){
mission.landings++;
const score=Math.round(500+1500*clamp(quality,0,1));
mission.breakdown.landing+=score;
addScore(mission,score,quality>.8?'GREASER LANDING':'SAFE LANDING');
return score}
export function finishMission(mission){
if(mission.complete)return mission;
mission.complete=true;
const remaining=Math.max(0,mission.route.duration-mission.elapsed);
mission.breakdown.time=Math.round(remaining*2);
mission.score+=mission.breakdown.time;
const required=mission.route.deliveries.length;
mission.stars=(mission.deliveries>=required?1:0)+(mission.score>=2500?1:0)+(mission.elapsed<=mission.route.par?1:0);
mission.toast=`ROUTE COMPLETE  ${formatTime(mission.elapsed)}`;
mission.toastTimer=5;
return mission}
export function failMission(mission){
mission.failed=true;
mission.toast='FLIGHT ENDED — RECOVER AND RETRY';
mission.toastTimer=5}
export function loadProgress(){
try{
return JSON.parse(localStorage.getItem('aurora-postal-progress')||'{"unlocked":0,"best":[]}')}
catch{
return{
unlocked:0,
best:[]}
}
}
export function saveResult(mission){
const progress=loadProgress();
progress.best=progress.best||[];
progress.best[mission.index]=Math.max(progress.best[mission.index]||0,mission.score);
progress.unlocked=Math.max(progress.unlocked||0,Math.min(2,mission.index+1));
try{
localStorage.setItem('aurora-postal-progress',JSON.stringify(progress))}
catch{
}
return progress}
export function formattedObjectives(mission){
return`${mission.deliveries}/${mission.route.deliveries.length} POSTCARDS  ·  ${mission.ringCount} RINGS`}
export function gradeForScore(score){
return score>=6000?3:score>=2800?2:1}
export function routeUnlocked(index){
return index<=loadProgress().unlocked}
