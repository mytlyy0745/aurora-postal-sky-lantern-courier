/* Seeded archipelago geometry: islands, villages, runway and navigation landmarks. */
import {
COLORS,
hash2,
lerp,
clamp,
rgba,
paletteFor}
from './palette.js';
export function drawTerrain(ctx,w,h,time,plane,mission,scene='flight'){
const horizon=h*.50;
drawSky(ctx,w,h,time,mission.route.time);
drawDistantIslands(ctx,w,h,horizon,time);
drawSea(ctx,w,h,horizon,time,plane);
drawIslandChain(ctx,w,h,horizon,time,mission);
drawVillage(ctx,w*.73,horizon+h*.12,h*.27,time);
drawVolcano(ctx,w*.14,horizon+h*.08,h*.48,time);
drawLighthouse(ctx,w*.89,horizon+h*.03,h*.23,time);
drawRunway(ctx,w,h,horizon,scene,mission);
drawWindTurbines(ctx,w,horizon,time);
drawBoats(ctx,w,horizon,time);
drawIslandFoam(ctx,w,horizon,time);
drawBridge(ctx,w*.57,horizon+h*.22,h*.31,time);
drawBirds(ctx,w,h,time);
drawEdgeAtmosphere(ctx,w,h,horizon,time)}
export function drawSky(ctx,w,h,time,season='sunset'){
const colors=paletteFor(season);
const g=ctx.createLinearGradient(0,0,0,h*.62);
g.addColorStop(0,colors.skyTop);
g.addColorStop(.48,colors.skyMid);
g.addColorStop(1,colors.horizon);
ctx.fillStyle=g;
ctx.fillRect(0,0,w,h*.66);
drawSun(ctx,w*.78,h*.43,h*.52,time);
drawCloudBands(ctx,w,h,time);
drawAurora(ctx,w,h,time);
drawStars(ctx,w,h,time);
drawMountainLayers(ctx,w,h,time)}
export function drawSun(ctx,x,y,r,time){
const glow=ctx.createRadialGradient(x,y,r*.08,x,y,r*1.9);
glow.addColorStop(0,'rgba(255,231,174,.52)');
glow.addColorStop(.48,'rgba(255,187,120,.17)');
glow.addColorStop(1,'rgba(255,168,123,0)');
ctx.fillStyle=glow;
ctx.fillRect(x-r*2,y-r*2,r*4,r*4);
ctx.save();
ctx.shadowColor='rgba(255,222,168,.62)';
ctx.shadowBlur=22;
const disc=ctx.createLinearGradient(x,y-r,x,y+r);
disc.addColorStop(0,'#fff0c2');
disc.addColorStop(1,'#ffb274');
ctx.fillStyle=disc;
ctx.beginPath();
ctx.arc(x,y,r*.43,0,Math.PI*2);
ctx.fill();
ctx.restore();
ctx.fillStyle='rgba(255,229,188,.3)';
for(let i=0;i<5;i++){
const yy=y+r*.48+i*5;
ctx.fillRect(x-r*.37,yy,r*.74-i*3,1)}
}
export function drawCloudBands(ctx,w,h,time){
for(let layer=0;layer<3;layer++){
const y=h*(.29+layer*.075),
speed=(layer+1)*5;
ctx.save();
ctx.globalAlpha=.1+layer*.055;
ctx.fillStyle=layer===2?'#ffd1b0':'#c7b3cf';
for(let i=0;i<8;i++){
const x=((i*197-time*speed)% (w+250)+w+250)%(w+250)-120;
const width=100+hash2(i,layer,8)*220;
ctx.beginPath();
ctx.ellipse(x,y+Math.sin(i*3+time*.18)*10,width*.52,5+layer*3,.02,0,Math.PI*2);
ctx.fill();
ctx.fillRect(x-width*.44,y,width*.84,2+layer);ctx.globalAlpha=.11+layer*.025;ctx.fillStyle='#ffad83';ctx.beginPath();ctx.ellipse(x,y+5+layer*2,width*.3,2+layer,0,0,Math.PI);ctx.fill()}
ctx.restore()}
}
export function drawAurora(ctx,w,h,time){
for(let band=0;band<3;band++){
ctx.save();
ctx.globalAlpha=.11+band*.035;
ctx.lineWidth=12+band*5;
ctx.strokeStyle=band===1?'#a28fe0':'#53d9c8';
ctx.shadowColor=ctx.strokeStyle;
ctx.shadowBlur=15;
ctx.beginPath();
for(let x=-20;x<=w+20;x+=12){
const y=h*(.085+band*.07)+Math.sin(x*.006+time*.19+band*1.7)*17+Math.sin(x*.013-time*.11)*6;
if(x===-20)ctx.moveTo(x,y);
else ctx.lineTo(x,y)}
ctx.stroke();
ctx.restore()}
}
export function drawStars(ctx,w,h,time){
for(let i=0;i<44;i++){
const x=hash2(i,1,19)*w,
y=hash2(i,3,44)*h*.24;
const alpha=.18+.3*(.5+.5*Math.sin(time*1.3+i));
ctx.fillStyle=`rgba(255,239,218,${alpha})`;
ctx.fillRect(x,y,1.4,1.4)}
}
export function drawMountainLayers(ctx,w,h,time){
for(let layer=0;layer<3;layer++){
const y=h*(.465+layer*.018),
amp=h*(.025+layer*.016);
ctx.beginPath();
ctx.moveTo(0,h*.55);
for(let x=0;x<=w+8;x+=8){
const drift=time*(layer+1)*2;
const v=Math.sin((x+drift)*(.004+layer*.001))*amp+Math.sin((x-drift)*.011)*amp*.32;
ctx.lineTo(x,y-v)}
ctx.lineTo(w,h*.59);
ctx.closePath();
ctx.fillStyle=['#63516f',
'#52445f',
'#38445d'][layer];
ctx.globalAlpha=.3+layer*.16;
ctx.fill();
ctx.globalAlpha=1}
}
export function drawDistantIslands(ctx,w,h,horizon,time){
for(let layer=0;layer<2;layer++)for(let i=0;i<8;i++){
const x=(i/7)*w+Math.sin(time*.12+i)*8,
y=horizon+h*(.004+layer*.025+hash2(i,2,15)*.035),
rx=w*(.045+hash2(i,4,22)*.06),
ry=h*(.012+hash2(i,5,18)*.018);
ctx.fillStyle=layer===0?'#405f6b':(i%2?'#345660':'#3b5864');
ctx.beginPath();
ctx.ellipse(x,y,rx,ry,.02,Math.PI,Math.PI*2);
ctx.fill();
ctx.fillStyle='rgba(138,190,161,.12)';
ctx.beginPath();
ctx.ellipse(x-rx*.2,y-ry*.18,rx*.42,ry*.25,0,Math.PI,Math.PI*2);
ctx.fill()}
}
export function drawSea(ctx,w,h,horizon,time,plane){
const g=ctx.createLinearGradient(0,horizon,0,h);
g.addColorStop(0,'#397078');
g.addColorStop(.12,'#235765');
g.addColorStop(.45,'#173b59');
g.addColorStop(1,'#111b39');
ctx.fillStyle=g;
ctx.fillRect(0,horizon,w,h-horizon);
for(let band=0;band<10;band++){
const t=band/10,
y=horizon+(h-horizon)*t*t;
ctx.fillStyle=band%2?'rgba(69,175,153,.035)':'rgba(10,22,48,.045)';
ctx.fillRect(0,y,w,(h-horizon)*.1)}
drawSunGlitter(ctx,w,h,horizon,time);
drawWaterStrokes(ctx,w,h,horizon,time,plane)}
export function drawSunGlitter(ctx,w,h,horizon,time){
ctx.save();
for(let i=0;i<125;i++){
const depth=hash2(i,8,44),
y=horizon+Math.pow(depth,1.5)*(h-horizon);
const spread=(y-horizon)*.42;
const x=w*.78+(hash2(i,9,33)-.5)*spread*2+Math.sin(time*1.5+i)*2;
const length=(2+depth*10)*(1+Math.sin(time*2+i)*.3);
ctx.fillStyle=`rgba(255,211,145,${(1-depth)*.24})`;
ctx.fillRect(x,y,length,1+depth*1.2)}
ctx.restore()}
export function drawWaterStrokes(ctx,w,h,horizon,time,plane){
for(let i=0;i<155;i++){
const depth=hash2(i,5,31),
y=horizon+depth*depth*(h-horizon);
const x=((hash2(i,2,72)*w-time*(10+depth*100)+(i%11)*9)%w+w)%w;
const length=(4+depth*22)*(1+Math.min(1,plane.speed/120));
ctx.strokeStyle=depth>.72?'rgba(111,193,181,.25)':'rgba(117,166,177,.12)';
ctx.lineWidth=.6+depth;
ctx.beginPath();
ctx.moveTo(x,y);
ctx.lineTo(x+length,y+Math.sin(time+i)*.7);
ctx.stroke()}
}
export function drawIslandChain(ctx,w,h,horizon,time,mission){
const islands=[{
x:.27,
y:.67,
rx:.2,
ry:.15,
seed:22}
,
{
x:.55,
y:.71,
rx:.17,
ry:.105,
seed:71}
,
{
x:.79,
y:.65,
rx:.14,
ry:.12,
seed:44}
,
{
x:.42,
y:.9,
rx:.19,
ry:.12,
seed:88}
];
for(const island of islands)drawIsland(ctx,w*island.x,horizon+(h-horizon)*island.y,w*island.rx,(h-horizon)*island.ry,island.seed,time);drawIslandRoad(ctx,w,h,horizon);drawHarbour(ctx,w*.44,h*.90,time)}
export function drawIsland(ctx,x,y,rx,ry,seed,time){
ctx.save();
ctx.fillStyle='rgba(8,18,35,.35)';
ctx.beginPath();
ctx.ellipse(x+rx*.08,y+ry*.24,rx*1.08,ry*.85,.03,0,Math.PI*2);
ctx.fill();
ctx.fillStyle='#92785c';
ctx.beginPath();
islandPath(ctx,x,y,rx,ry,seed,1.1);
ctx.fill();
ctx.fillStyle='#557761';
ctx.beginPath();
islandPath(ctx,x,y-ry*.09,rx*.9,ry*.74,seed,1);
ctx.fill();
/* pale surf rim and darker cliff face give the near islands a readable edge */
ctx.strokeStyle='rgba(191,225,210,.75)';ctx.lineWidth=Math.max(1,ry*.12);ctx.beginPath();islandPath(ctx,x,y+ry*.05,rx*1.025,ry*.83,seed,1.03);ctx.stroke();
ctx.fillStyle='rgba(37,54,57,.44)';ctx.beginPath();islandPath(ctx,x,y+ry*.07,rx*.92,ry*.78,seed,1);ctx.fill();
for(let terrace=0;terrace<5;terrace++){
ctx.strokeStyle=terrace%2?'rgba(193,202,126,.4)':'rgba(35,76,65,.46)';
ctx.lineWidth=2+terrace*.7;
ctx.beginPath();
ctx.ellipse(x-rx*.04,y-ry*.1+terrace*ry*.1,rx*(.76-terrace*.14),ry*(.48-terrace*.08),-.12,Math.PI*.1,Math.PI*1.06);
ctx.stroke()}
ctx.fillStyle='rgba(189,205,142,.12)';
for(let i=0;i<24;i++){
const px=x+(hash2(i,seed,5)-.5)*rx*1.5,
py=y+(hash2(i,seed,8)-.5)*ry*.8;
ctx.beginPath();
ctx.ellipse(px,py,rx*.016,ry*.04,0,0,Math.PI*2);
ctx.fill()}
drawIslandTrees(ctx,x,y,rx,ry,seed);
if(ry>16)drawVillage(ctx,x+rx*.12,y-ry*.27,Math.min(rx,ry)*.54,time);
ctx.restore()}
export function drawIslandTrees(ctx,x,y,rx,ry,seed){
for(let i=0;i<48;i++){const px=x+(hash2(i,seed,41)-.5)*rx*1.55,py=y-ry*.1+(hash2(i,seed,43)-.5)*ry*.7,s=1.8+hash2(i,seed,47)*3.1;ctx.fillStyle=i%3?'#173d3b':'#3d7357';ctx.beginPath();ctx.arc(px,py,s*1.25,0,Math.PI*2);ctx.arc(px-s*.7,py+s*.1,s,0,Math.PI*2);ctx.arc(px+s*.7,py+s*.1,s,0,Math.PI*2);ctx.fill();ctx.fillStyle='rgba(205,224,151,.58)';ctx.beginPath();ctx.arc(px-s*.35,py-s*.35,s*.48,0,Math.PI*2);ctx.fill()}
}
export function drawIslandFoam(ctx,w,horizon,time){ctx.save();for(let i=0;i<42;i++){const x=(hash2(i,44,19)*w+time*7)%w,y=horizon+35+hash2(i,44,22)*145,rx=4+hash2(i,44,27)*18;ctx.strokeStyle=`rgba(202,235,215,${.08+hash2(i,44,30)*.16})`;ctx.lineWidth=1;ctx.beginPath();ctx.ellipse(x,y,rx,1.5,0,0,Math.PI);ctx.stroke()}ctx.restore()}
export function islandPath(ctx,x,y,rx,ry,seed,scale=1){
ctx.moveTo(x-rx*scale,y);
for(let i=0;i<=32;i++){
const a=Math.PI*2*i/32;
const rugged=.88+hash2(i,seed,7)*.16;
ctx.lineTo(x+Math.cos(a)*rx*scale*rugged,y+Math.sin(a)*ry*scale*rugged)}
ctx.closePath()}
export function drawVillage(ctx,x,y,size,time){
ctx.save();
for(let i=0;i<14;i++){
const hx=x+(hash2(i,8,22)-.5)*size*1.25,
hy=y+(hash2(i,3,42)-.5)*size*.3,
s=size*(.035+hash2(i,5,74)*.025);
drawHouse(ctx,hx,hy,s,time,i)}
ctx.restore()}
export function drawHouse(ctx,x,y,s,time,id){
ctx.save();
ctx.fillStyle='rgba(18,28,42,.72)';
ctx.fillRect(x-s*.55,y-s*.35,s*1.1,s*.75);
ctx.fillStyle=id%3===0?'#e8b588':'#d1b992';
ctx.beginPath();
ctx.moveTo(x-s*.7,y-s*.28);
ctx.lineTo(x,y-s*.85);
ctx.lineTo(x+s*.7,y-s*.28);
ctx.closePath();
ctx.fill();
ctx.fillStyle='#533e49';
ctx.fillRect(x-s*.72,y-s*.32,s*1.44,s*.15);
ctx.shadowColor='#ffd17b';
ctx.shadowBlur=4;
ctx.fillStyle=`rgba(255,220,137,${.88+.1*Math.sin(time*2+id)})`;
ctx.fillRect(x-s*.34,y-s*.12,s*.18,s*.2);
ctx.fillRect(x+s*.14,y-s*.12,s*.18,s*.2);
ctx.shadowBlur=0;
ctx.fillStyle='#473d47';
ctx.fillRect(x-s*.07,y+s*.02,s*.17,s*.38);
ctx.restore()}
export function drawVolcano(ctx,x,y,size,time){
ctx.save();
ctx.fillStyle='#35464f';
ctx.beginPath();
ctx.moveTo(x-size*.34,y+size*.12);
ctx.lineTo(x-size*.05,y-size*.62);
ctx.quadraticCurveTo(x,y-size*.69,x+size*.08,y-size*.56);
ctx.lineTo(x+size*.39,y+size*.15);
ctx.closePath();
ctx.fill();
ctx.fillStyle='#744d4c';
ctx.beginPath();
ctx.moveTo(x-size*.04,y-size*.6);
ctx.lineTo(x+size*.13,y-size*.53);
ctx.lineTo(x+size*.39,y+size*.15);
ctx.lineTo(x+size*.02,y+size*.15);
ctx.closePath();
ctx.fill();
ctx.strokeStyle='rgba(255,132,81,.8)';
ctx.lineWidth=2;
ctx.shadowColor='#ff5b38';
ctx.shadowBlur=10;
ctx.beginPath();
ctx.moveTo(x-size*.03,y-size*.03);
ctx.lineTo(x+size*.06,y+size*.09);
ctx.lineTo(x+size*.1,y+size*.17);
ctx.stroke();
ctx.shadowBlur=0;
for(let i=0;i<9;i++){
const t=(time*.018+i*.13)%1,
s=size*(.025+t*.08),
sx=x+Math.sin(i*12+time*.22)*size*.055,
sy=y-size*(.59+t*.55);
ctx.fillStyle=`rgba(53,55,76,${.48*(1-t)})`;
ctx.beginPath();
ctx.arc(sx,sy,s,0,Math.PI*2);
ctx.fill()}
ctx.restore()}
export function drawLighthouse(ctx,x,y,size,time){
ctx.save();
ctx.fillStyle='#dbd3bd';
ctx.beginPath();
ctx.moveTo(x-size*.11,y+size*.4);
ctx.lineTo(x-size*.075,y-size*.23);
ctx.lineTo(x+size*.075,y-size*.23);
ctx.lineTo(x+size*.11,y+size*.4);
ctx.closePath();
ctx.fill();
ctx.fillStyle='#a34c4c';
ctx.fillRect(x-size*.085,y-size*.11,size*.17,size*.08);
ctx.fillStyle='#f8d69a';
ctx.fillRect(x-size*.105,y-size*.3,size*.21,size*.085);
ctx.fillStyle='#594855';
ctx.beginPath();
ctx.moveTo(x-size*.16,y-size*.29);
ctx.lineTo(x,y-size*.43);
ctx.lineTo(x+size*.16,y-size*.29);
ctx.closePath();
ctx.fill();
const angle=time*1.2;
const beam=ctx.createLinearGradient(x,y-size*.25,x+Math.cos(angle)*size*2,y+Math.sin(angle)*size*2);
beam.addColorStop(0,'rgba(255,233,173,.3)');
beam.addColorStop(1,'rgba(255,220,152,0)');
ctx.fillStyle=beam;
ctx.beginPath();
ctx.moveTo(x,y-size*.26);
ctx.lineTo(x+Math.cos(angle-.18)*size*2,y-size*.26+Math.sin(angle-.18)*size*2);
ctx.lineTo(x+Math.cos(angle+.18)*size*2,y-size*.26+Math.sin(angle+.18)*size*2);
ctx.closePath();
ctx.fill();
ctx.restore()}
export function drawWindTurbines(ctx,w,horizon,time){
for(let i=0;i<4;i++){
const x=w*(.35+i*.12),
y=horizon+50+i%2*18,
s=16+i*2;
ctx.strokeStyle='#bec9c1';
ctx.lineWidth=2;
ctx.beginPath();
ctx.moveTo(x,y);
ctx.lineTo(x,y-s*1.6);
ctx.stroke();
for(let blade=0;blade<3;blade++){
const a=time*1.2+blade*Math.PI*2/3;
ctx.beginPath();
ctx.moveTo(x,y-s*1.6);
ctx.lineTo(x+Math.cos(a)*s,y-s*1.6+Math.sin(a)*s);
ctx.stroke()}
}
}
export function drawBoats(ctx,w,horizon,time){
for(let i=0;i<3;i++){
const x=w*(.26+i*.22)+Math.sin(time*.25+i)*8,
y=horizon+70+i*22,
s=8+i*2;
ctx.strokeStyle='rgba(201,237,223,.27)';
ctx.lineWidth=2;
ctx.beginPath();
ctx.moveTo(x-s*2,y+s*.4);
ctx.lineTo(x-s*4,y+s*.7);
ctx.moveTo(x+s*2,y+s*.4);
ctx.lineTo(x+s*4,y+s*.7);
ctx.stroke();
ctx.fillStyle='#493f50';
ctx.beginPath();
ctx.moveTo(x-s,y);
ctx.lineTo(x+s,y);
ctx.lineTo(x+s*.65,y+s*.5);
ctx.lineTo(x-s*.7,y+s*.5);
ctx.fill();
ctx.fillStyle='#f4c67f';
ctx.beginPath();
ctx.moveTo(x,y-s);
ctx.lineTo(x+s*.5,y);
ctx.lineTo(x,y);
ctx.fill()}
}
export function drawBridge(ctx,x,y,length,time){
ctx.save();
ctx.strokeStyle='#877a67';
ctx.lineWidth=3;
ctx.beginPath();
ctx.moveTo(x-length/2,y);
ctx.quadraticCurveTo(x,y-7,x+length/2,y-2);
ctx.stroke();
for(let i=0;i<7;i++){
const px=x-length/2+i*length/6;
ctx.strokeStyle='#b8a27d';
ctx.lineWidth=1;
ctx.beginPath();
ctx.moveTo(px,y-3);
ctx.lineTo(px,y+7);
ctx.stroke()}
ctx.restore()}
export function drawRunway(ctx,w,h,horizon,scene,mission){
const landing=scene==='landing',x=w*(landing?.57:.72),
y=horizon+h*(landing?.12:.22),
farW=w*.015,
nearW=w*.115,
length=h*(landing?.48:.31);
ctx.save();
ctx.fillStyle='rgba(14,24,38,.7)';
ctx.beginPath();
ctx.moveTo(x-farW,y);
ctx.lineTo(x+farW,y);
ctx.lineTo(x+nearW,y+length);
ctx.lineTo(x-nearW,y+length);
ctx.closePath();
ctx.fill();
ctx.strokeStyle='#c8c4a6';
ctx.lineWidth=1;
for(let i=0;i<5;i++){
const t=(i+1)/6,
yy=y+length*t,
ww=farW+(nearW-farW)*t;
ctx.beginPath();
ctx.moveTo(x-ww,yy);
ctx.lineTo(x+ww,yy);
ctx.stroke()}
for(let side of[-1,1]){
ctx.fillStyle='#ffc66c';
for(let i=0;i<7;i++){
const t=(i+1)/8,
yy=y+length*t,
ww=farW+(nearW-farW)*t;
ctx.beginPath();
ctx.arc(x+side*(ww+3),yy,1+t,0,Math.PI*2);
ctx.fill()}
}
ctx.fillStyle='#fff0cd';
for(let side of[-1,1]){
ctx.beginPath();
ctx.moveTo(x+side*farW*.45,y+4);
ctx.lineTo(x+side*farW*.8,y+4);
ctx.lineTo(x+side*nearW*.2,y+length*.12);
ctx.lineTo(x+side*nearW*.12,y+length*.12);
ctx.closePath();
ctx.fill()}
if(scene==='landing'||scene==='title'){
ctx.fillStyle='#f3d8a1';
for(let i=0;i<6;i++){ctx.fillRect(x-25+i*9,y-8,5,3)}ctx.fillStyle='#f7e5bf';ctx.font='bold 9px monospace';ctx.textAlign='center';ctx.fillText('08',x,y+Math.min(30,length*.24));ctx.fillStyle='rgba(255,205,126,.8)';for(let i=0;i<8;i++){const t=(i+1)/10,yy=y-length*.09*(1-t),span=8+t*19;ctx.fillRect(x-span,yy,3,2);ctx.fillRect(x+span-3,yy,3,2)}
ctx.fillStyle='#dd726d';
for(let i=0;i<3;i++)ctx.fillRect(x-21+i*14,y-16,5,2)}
ctx.restore()}
export function drawIslandRoad(ctx,w,h,horizon){const y=horizon+(h-horizon)*.88;ctx.save();ctx.lineCap='round';ctx.strokeStyle='rgba(48,53,49,.82)';ctx.lineWidth=Math.max(3,h*.012);ctx.beginPath();ctx.moveTo(w*.40,h*.99);ctx.bezierCurveTo(w*.52,h*.91,w*.34,h*.87,w*.50,y);ctx.stroke();ctx.strokeStyle='rgba(225,190,135,.42)';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(w*.40,h*.99);ctx.bezierCurveTo(w*.52,h*.91,w*.34,h*.87,w*.50,y);ctx.stroke();ctx.restore()}
export function drawHarbour(ctx,x,y,time){ctx.save();ctx.strokeStyle='#806c58';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(x-32,y);ctx.lineTo(x+30,y-3);ctx.moveTo(x-14,y-1);ctx.lineTo(x-19,y-21);ctx.moveTo(x+5,y-2);ctx.lineTo(x+9,y-18);ctx.stroke();for(let i=0;i<3;i++){const bx=x-20+i*20,by=y-11+(i%2)*5;ctx.fillStyle=i===1?'#d8c49c':'#a84c50';ctx.beginPath();ctx.moveTo(bx-7,by);ctx.lineTo(bx+8,by);ctx.lineTo(bx+5,by+4);ctx.lineTo(bx-5,by+4);ctx.closePath();ctx.fill();ctx.fillStyle='rgba(255,203,125,.6)';ctx.fillRect(bx,by-4,1,4)}ctx.restore()}
export function drawBirds(ctx,w,h,time){ctx.save();ctx.strokeStyle='rgba(31,38,55,.72)';ctx.lineWidth=1.3;for(let i=0;i<9;i++){const x=((i*137-time*(12+i%3*4))%(w+50)+w+50)%(w+50)-20,y=h*(.31+(i%4)*.035)+Math.sin(time*1.8+i)*5,s=3+(i%3);ctx.beginPath();ctx.moveTo(x-s,y);ctx.quadraticCurveTo(x,y-s*.8,x+s,y);ctx.stroke()}ctx.restore()}
export function drawEdgeAtmosphere(ctx,w,h,horizon,time){
const g=ctx.createLinearGradient(0,horizon-8,0,horizon+32);
g.addColorStop(0,'rgba(255,198,140,0)');
g.addColorStop(.6,'rgba(251,186,135,.15)');
g.addColorStop(1,'rgba(251,186,135,0)');
ctx.fillStyle=g;
ctx.fillRect(0,horizon-8,w,40)}
export function terrainHeightAt(x,y){
return Math.sin(x*.02)*20+Math.cos(y*.04)*12}
export function sampleIsland(seed,count=24){
return Array.from({
length:count}
,(_,i)=>{
const a=i/count*Math.PI*2,r=.9+hash2(i,seed)*.14;return{
x:Math.cos(a)*r,y:Math.sin(a)*r}
}
)}
export function landmarkColor(type){
return type==='village'?'#ffd078':type==='runway'?'#f8eccb':'#65d8c2'}
export function islandDepthScale(depth){
return lerp(.25,1,clamp(depth,0,1))}
