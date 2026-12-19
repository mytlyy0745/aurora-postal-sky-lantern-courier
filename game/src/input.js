/* Keyboard, mouse and touch input with edge-triggered actions. */
import {
clearTargets,
steerAircraft}
from './aircraft.js';
export function createInput(canvas){
const state={
keys:new Set(),
mouse:{
down:false,
x:0,
y:0}
,
pointer:{
x:0,
y:0}
,
bank:0,
pitch:0,
throttle:0,
drop:false,
start:false,
pause:false,
mute:false,
interact:false,
changed:false}
;
const keydown=e=>{
if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' ','Shift','Control'].includes(e.key))e.preventDefault();
state.keys.add(e.key);
state.changed=true}
;
const keyup=e=>state.keys.delete(e.key);
const pointerdown=e=>{
canvas.setPointerCapture?.(e.pointerId);
const rect=canvas.getBoundingClientRect();
state.mouse.down=true;
state.mouse.x=e.clientX-rect.left;
state.mouse.y=e.clientY-rect.top}
;
const pointermove=e=>{
const rect=canvas.getBoundingClientRect();
state.pointer.x=e.clientX-rect.left;
state.pointer.y=e.clientY-rect.top;
if(state.mouse.down){
state.mouse.x=e.clientX-rect.left;
state.mouse.y=e.clientY-rect.top}
}
;
const pointerup=()=>state.mouse.down=false;
window.addEventListener('keydown',keydown);
window.addEventListener('keyup',keyup);
canvas.addEventListener('pointerdown',pointerdown);
canvas.addEventListener('pointermove',pointermove);
window.addEventListener('pointerup',pointerup);
state.destroy=()=>{
window.removeEventListener('keydown',keydown);
window.removeEventListener('keyup',keyup);
canvas.removeEventListener('pointerdown',pointerdown);
canvas.removeEventListener('pointermove',pointermove);
window.removeEventListener('pointerup',pointerup)}
;
return state}
export function readInput(state,width,height){
const keys=state.keys;
state.bank=(keys.has('ArrowLeft')||keys.has('a')||keys.has('A')?-1:0)+(keys.has('ArrowRight')||keys.has('d')||keys.has('D')?1:0);
state.pitch=(keys.has('ArrowUp')||keys.has('w')||keys.has('W')?1:0)-(keys.has('ArrowDown')||keys.has('s')||keys.has('S')?1:0);
state.throttle=(keys.has('Shift')||keys.has('r')||keys.has('R')?1:0)-(keys.has('Control')||keys.has('f')||keys.has('F')?1:0);
if(state.mouse.down){
const nx=(state.mouse.x-width*.5)/(width*.35),
ny=(state.mouse.y-height*.54)/(height*.35);
state.bank=Math.max(-1,Math.min(1,nx));
state.pitch=Math.max(-1,Math.min(1,-ny))}
state.drop=consume(state,' ');
state.start=consume(state,'Enter');
state.pause=consume(state,'p')||consume(state,'P');
state.mute=consume(state,'m')||consume(state,'M');
state.interact=consume(state,'e')||consume(state,'E');
return state}
function consume(state,key){
if(state.keys.has(key)){
state.keys.delete(key);
return true}
return false}
export function clearInput(state){
state.keys.clear();
state.bank=state.pitch=state.throttle=0}
export function inputHint(){
return'WASD / ARROWS FLY   ·   SHIFT / CTRL THROTTLE   ·   SPACE RELEASE   ·   P PAUSE   ·   M AUDIO'}
export function hitTest(x,y,rect){
return x>=rect.x&&x<=rect.x+rect.w&&y>=rect.y&&y<=rect.y+rect.h}
