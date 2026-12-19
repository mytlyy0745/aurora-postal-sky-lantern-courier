/* Screen composition: attract flight, mission cards, route briefing and results. */
import {
COLORS,
clamp,
formatTime,
starString}
from './palette.js';
import {
drawTerrain}
from './terrain.js';
import {
drawAircraft}
from './aircraft-render.js';
import {
drawHUD,
glassPanel}
from './hud.js';
import {
drawParticles,
drawSpeedStreaks,
drawFlock,
drawSpray}
from './particles.js';
import {
ROUTES,
loadProgress,
objectiveList}
from './missions.js';
export function drawWorld(ctx,w,h,game){
const {
plane,
mission,
scene,
screen,
time,
particles,
dpr=1}
=game;
ctx.setTransform(dpr,0,0,dpr,0,0);
ctx.clearRect(0,0,w,h);
drawTerrain(ctx,w,h,time,plane,mission,scene);
drawSpeedStreaks(ctx,w,h,time,plane.speed);
drawFlock(ctx,w,h,time);
drawSpray(ctx,w,h,time,plane);
drawParticles(ctx,particles,w,h);
drawAircraft(ctx,w,h,plane,time);
// World and aircraft drawing may use transforms; HUD and overlays always start from the resize transform.
ctx.setTransform(dpr,0,0,dpr,0,0);
if(screen!=='title')drawHUD(ctx,w,h,plane,mission,scene,{
message:game.message,targetBearing:game.targetBearing}
);
if(screen==='title')drawTitle(ctx,w,h,game);
if(screen==='briefing')drawBriefing(ctx,w,h,game);
if(screen==='pause')drawPause(ctx,w,h);
if(screen==='complete')drawResults(ctx,w,h,game);
if(screen==='crash')drawCrash(ctx,w,h,game);
drawVignette(ctx,w,h)}
export function drawVignette(ctx,w,h){
const g=ctx.createRadialGradient(w*.5,h*.5,h*.24,w*.5,h*.5,h*.74);
g.addColorStop(.55,'rgba(9,16,33,0)');
g.addColorStop(1,'rgba(8,15,32,.36)');
ctx.fillStyle=g;
ctx.fillRect(0,0,w,h);
ctx.fillStyle='rgba(255,255,255,.014)';
for(let y=0;y<h;y+=4)ctx.fillRect(0,y,w,1);ctx.fillStyle='rgba(255,225,185,.018)';for(let i=0;i<180;i++){const x=(i*97)%w,y=(i*53)%h;ctx.fillRect(x,y,1,1)}}
export function drawTitle(ctx,w,h,game){
const progress=loadProgress();
const x=w*.5-207,
y=h*.11;
glassPanel(ctx,x,y,414,91,.83);
ctx.fillStyle='#fff0d3';
ctx.textAlign='center';
ctx.font=`900 ${Math.max(22,h*.055)}px Georgia,serif`;
ctx.shadowColor='rgba(255,195,112,.48)';
ctx.shadowBlur=12;
ctx.fillText('AURORA POSTAL',w*.5,y+35);
ctx.shadowBlur=0;
ctx.fillStyle='#ffc875';
ctx.font='bold 9px monospace';
ctx.fillText('S K Y   L A N T E R N   C O U R I E R',w*.5,y+51);
ctx.fillStyle='rgba(218,230,215,.9)';
ctx.font='9px monospace';
ctx.fillText('A small island chain. A sky full of lights. Every parcel matters.',w*.5,y+71);
const cardW=Math.min(210,w*.205),
gap=12,
total=cardW*3+gap*2,
start=w*.5-total/2,
cardY=h*.11+106;
ROUTES.forEach((route,i)=>{
const unlocked=i<=progress.unlocked;drawMissionCardTitle(ctx,start+i*(cardW+gap),cardY,cardW,route,i,progress,unlocked,game.selected===i)}
);
ctx.fillStyle='rgba(14,23,41,.73)';
ctx.beginPath();
ctx.roundRect(w*.5-156,h*.11+197,312,28,6);
ctx.fill();
ctx.strokeStyle='rgba(255,209,136,.65)';
ctx.stroke();
ctx.fillStyle='#ffe4ae';
ctx.font='bold 10px monospace';
ctx.fillText('ENTER  ·  BEGIN FLIGHT',w*.5,h*.11+215);
ctx.fillStyle='rgba(225,232,215,.8)';
ctx.font='8px monospace';
ctx.fillText('WASD / ARROWS steer   ·   mouse drag to bank & climb   ·   SPACE release lantern',w*.5,h*.11+239);
ctx.fillText('SHIFT / CTRL throttle   ·   P pause   ·   M mute',w*.5,h*.11+252);
ctx.fillStyle='rgba(255,218,164,.82)';
ctx.font='bold 8px monospace';
ctx.fillText('GOLDEN HOUR MAIL SERVICE     •     EST. 1948',w*.5,h-13)}
export function drawMissionCardTitle(ctx,x,y,w,route,index,progress,unlocked,selected){
const h=82;
ctx.fillStyle=selected?'rgba(32,54,72,.94)':'rgba(13,24,43,.84)';
ctx.beginPath();
ctx.roundRect(x,y,w,h,8);
ctx.fill();
ctx.strokeStyle=selected?'rgba(255,205,126,.9)':'rgba(126,188,182,.45)';
ctx.stroke();
ctx.fillStyle=selected?'#ffcf80':'#6ed9c1';
ctx.font='bold 7px monospace';
ctx.textAlign='left';
ctx.fillText(`0${index+1}  /  ${unlocked?'ROUTE OPEN':'LOCKED'}`,x+10,y+14);
ctx.fillStyle=unlocked?'#fff0d3':'#8e9a9e';
ctx.font='bold 11px monospace';
ctx.fillText(route.name,x+10,y+33);
ctx.fillStyle='rgba(205,222,210,.82)';
ctx.font='8px monospace';
ctx.fillText(route.subtitle,x+10,y+48);
ctx.fillStyle='rgba(255,208,133,.88)';
ctx.fillText(`${route.deliveries.length} DESTINATIONS  ·  ${route.time.toUpperCase()}`,x+10,y+66);
ctx.fillStyle='#ffc86e';
ctx.textAlign='right';
ctx.fillText(progress.best?.[index]?`BEST ${progress.best[index]}`:'',x+w-9,y+14);
if(!unlocked){
ctx.fillStyle='rgba(8,15,31,.3)';
ctx.beginPath();
ctx.roundRect(x,y,w,h,8);
ctx.fill()}
}
export function drawBriefing(ctx,w,h,game){
overlay(ctx,w,h,.55);
const x=w*.5-200,
y=h*.5-125;
glassPanel(ctx,x,y,400,250,.95);
ctx.textAlign='center';
ctx.fillStyle='#ffc875';
ctx.font='bold 9px monospace';
ctx.fillText('FLIGHT BRIEFING  /  ROUTE '+String(game.mission.index+1).padStart(2,'0'),w*.5,y+22);
ctx.fillStyle='#fff0d3';
ctx.font='bold 21px Georgia,serif';
ctx.fillText(game.mission.route.name,w*.5,y+52);
ctx.fillStyle='rgba(202,221,211,.9)';
ctx.font='10px monospace';
ctx.fillText(game.mission.route.subtitle,w*.5,y+71);
objectiveList(game.mission).forEach((objective,i)=>{
ctx.textAlign='left';ctx.fillStyle=objective.done?'#70e1c3':'#f2dfbd';ctx.font='9px monospace';ctx.fillText(`${objective.done?'✓':'○'}  ${objective.label}`,x+32,y+101+i*17)}
);
ctx.textAlign='center';
ctx.fillStyle='rgba(194,217,208,.78)';
ctx.font='8px monospace';
ctx.fillText(`PAR TIME ${formatTime(game.mission.route.par)}   ·   STARS FOR MAIL, SCORE & PACE`,w*.5,y+194);
ctx.fillStyle='#ffe2aa';
ctx.font='bold 10px monospace';
ctx.fillText('ENTER / SPACE  TO DEPART',w*.5,y+225)}
export function drawPause(ctx,w,h){
overlay(ctx,w,h,.56);
glassPanel(ctx,w*.5-135,h*.5-62,270,124,.95);
ctx.textAlign='center';
ctx.fillStyle='#ffe2ab';
ctx.font='bold 19px Georgia,serif';
ctx.fillText('HOLD POSITION',w*.5,h*.5-19);
ctx.fillStyle='rgba(210,224,215,.88)';
ctx.font='9px monospace';
ctx.fillText('Your lanterns are waiting over the islands.',w*.5,h*.5+4);
ctx.fillStyle='#67dec4';
ctx.font='bold 9px monospace';
ctx.fillText('P / ENTER  RESUME     ·     M  AUDIO',w*.5,h*.5+32)}
export function drawResults(ctx,w,h,game){
overlay(ctx,w,h,.46);
const x=w*.5-194,
y=h*.5-137;
glassPanel(ctx,x,y,388,274,.95);
ctx.textAlign='center';
ctx.fillStyle='#ffd282';
ctx.font='bold 9px monospace';
ctx.fillText('POSTAL SERVICE  /  FLIGHT LOG',w*.5,y+22);
ctx.fillStyle='#fff0d1';
ctx.font='bold 23px Georgia,serif';
ctx.fillText('DELIVERY COMPLETE',w*.5,y+56);
ctx.fillStyle='#ffd077';
ctx.font='27px Georgia,serif';
ctx.fillText(starString(game.mission.stars),w*.5,y+91);
const rows=[['Lantern parcels',
game.mission.breakdown.mail],
['Golden ring passes',
game.mission.breakdown.rings],
['Runway handling',
game.mission.breakdown.landing],
['Time remaining',
game.mission.breakdown.time]];
rows.forEach((row,i)=>{
ctx.textAlign='left';ctx.fillStyle='rgba(216,226,214,.88)';ctx.font='9px monospace';ctx.fillText(row[0],x+51,y+124+i*17);ctx.textAlign='right';ctx.fillStyle='#ffdc9e';ctx.fillText(`+${row[1]}`,x+337,y+124+i*17)}
);
ctx.textAlign='center';
ctx.fillStyle='#64dec2';
ctx.font='bold 12px monospace';
ctx.fillText(`TOTAL  ${game.mission.score}`,w*.5,y+207);
ctx.fillStyle='rgba(207,224,213,.86)';
ctx.font='8px monospace';
ctx.fillText('ENTER  NEXT ROUTE     ·     BACKSPACE  FLIGHT LOG',w*.5,y+244)}
export function drawCrash(ctx,w,h,game){
overlay(ctx,w,h,.55);
glassPanel(ctx,w*.5-165,h*.5-74,330,148,.94);
ctx.textAlign='center';
ctx.fillStyle='#ff8d78';
ctx.font='bold 19px Georgia,serif';
ctx.fillText('A ROUGH LANDING',w*.5,h*.5-24);
ctx.fillStyle='rgba(216,226,215,.88)';
ctx.font='9px monospace';
ctx.fillText('The sea is kind to a seaplane. Catch your breath.',w*.5,h*.5+2);
ctx.fillStyle='#ffe0a5';
ctx.font='bold 9px monospace';
ctx.fillText('SPACE  RECOVER AT HARBOUR     ·     ENTER  RETRY',w*.5,h*.5+34)}
export function overlay(ctx,w,h,alpha){
ctx.fillStyle=`rgba(8,14,29,${alpha})`;
ctx.fillRect(0,0,w,h)}
export function titleCardBounds(w,h,index){
const cardW=Math.min(210,w*.205),
gap=12,
total=cardW*3+gap*2;
return{
x:w*.5-total/2+index*(cardW+gap),
y:h*.11+106,
w:cardW,
h:82}
}
