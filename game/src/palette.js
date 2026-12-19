/* Palette and deterministic helpers for the archipelago at the edge of evening. */
export const COLORS={
midnight:'#111832',
deep:'#151f3d',
ocean:'#172b50',
ocean2:'#1b4560',
shallows:'#23706f',
teal:'#56d4bd',
aqua:'#8cf0d4',
amber:'#ffc36f',
gold:'#ffe3a0',
coral:'#ed725f',
cream:'#f7e8c8',
ivory:'#fff3d6',
red:'#a9434b',
redLight:'#d55e58',
leaf:'#578b69',
leafLight:'#93bd7b',
leafDark:'#315b59',
rock:'#455264',
ink:'#172139',
white:'#fff9ec'
}
;
export const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
export const lerp=(a,b,t)=>a+(b-a)*t;
export const smoothstep=(a,b,t)=>{
const x=clamp((t-a)/(b-a),0,1);
return x*x*(3-2*x)}
;
export const fract=value=>value-Math.floor(value);
export function hash2(x,y,seed=1){
const n=Math.sin(x*127.1+y*311.7+seed*74.7)*43758.5453;
return fract(n)}
export function seeded(seed=42){
let state=seed>>>0;
return()=>{
state=(state*1664525+1013904223)>>>0;
return state/4294967296}
}
export function rgba(hex,alpha=1){
const h=hex.replace('#','');
const n=parseInt(h,16);
return`rgba(${n>>16},${n>>8&255},${n&255},${alpha})`}
export function mixColor(a,b,t){
const ah=parseInt(a.slice(1),16),
bh=parseInt(b.slice(1),16);
const r=Math.round(lerp(ah>>16,bh>>16,t)),
g=Math.round(lerp(ah>>8&255,bh>>8&255,t)),
bl=Math.round(lerp(ah&255,bh&255,t));
return`rgb(${r},${g},${bl})`}
export function paletteFor(time){
if(time==='dawn')return{
skyTop:'#687b9e',
skyMid:'#e8a887',
horizon:'#ffd09a',
water:'#28546a',
glow:'#ffb982'}
;
if(time==='dusk')return{
skyTop:'#161b46',
skyMid:'#7a4e83',
horizon:'#ee986e',
water:'#142b4b',
glow:'#e99bda'}
;
return{
skyTop:'#172044',
skyMid:'#a85368',
horizon:'#f9b36f',
water:'#172b50',
glow:'#ffc36f'}
}
export function angleDelta(a,b){
return((b-a+540)%360)-180}
export function formatTime(seconds){
const s=Math.max(0,Math.floor(seconds));
return`${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`}
export function distance2(a,b){
return Math.hypot(a.x-b.x,a.y-b.y)}
export function withAlpha(color,alpha){
return color.startsWith('#')?rgba(color,alpha):color.replace(/\d?\.\d+\)$/,
`${alpha})`)}
export function starString(score){
return'★'.repeat(clamp(score,0,3))+'☆'.repeat(3-clamp(score,0,3))}
