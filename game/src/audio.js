/* Offline WebAudio orchestra: engine, sea wind, lantern chimes and cockpit alerts. */
export class FlightAudio{
constructor(){
this.context=null;
this.master=null;
this.engine=null;
this.wind=null;
this.pad=null;
this.muted=false;
this.started=false;
this.chimeTime=0;
this.warningTime=0}
start(){
if(this.started)return;
const Audio=window.AudioContext||window.webkitAudioContext;
if(!Audio)return;
this.context=new Audio();
this.master=this.context.createGain();
this.master.gain.value=.26;
this.master.connect(this.context.destination);
this.createEngine();
this.createWind();
this.createAmbientPad();
this.started=true;
this.context.resume()}
createEngine(){
const c=this.context;
this.engine=c.createOscillator();
this.engine.type='sawtooth';
const filter=c.createBiquadFilter();
filter.type='lowpass';
filter.frequency.value=180;
const gain=c.createGain();
gain.gain.value=.055;
this.engine.connect(filter);
filter.connect(gain);
gain.connect(this.master);
this.engine.start();
this.engineGain=gain;
this.engineFilter=filter}
createWind(){
const c=this.context;
const buffer=c.createBuffer(1,c.sampleRate*2,c.sampleRate),
data=buffer.getChannelData(0);
for(let i=0;i<data.length;i++)data[i]=Math.sin(i*.031)*.25+Math.sin(i*.007)*.2;
const source=c.createBufferSource();
source.buffer=buffer;
source.loop=true;
const filter=c.createBiquadFilter();
filter.type='lowpass';
filter.frequency.value=480;
const gain=c.createGain();
gain.gain.value=.018;
source.connect(filter);
filter.connect(gain);
gain.connect(this.master);
source.start();
this.windGain=gain}
createAmbientPad(){
const c=this.context;
this.padNodes=[];
for(const [frequency,gainValue]of[[110,.012],[164.81,.009],[220,.007]]){
const oscillator=c.createOscillator(),
gain=c.createGain();
oscillator.type='sine';
oscillator.frequency.value=frequency;
gain.gain.value=gainValue;
oscillator.connect(gain);
gain.connect(this.master);
oscillator.start();
this.padNodes.push(oscillator)}
}
update(plane,dt){
if(!this.started||!this.context)return;
const now=this.context.currentTime;
this.engine.frequency.setTargetAtTime(42+plane.throttle*42+plane.speed*.32,now,.12);
this.engineFilter.frequency.setTargetAtTime(120+plane.throttle*220,now,.2);
this.engineGain.gain.setTargetAtTime(this.muted?.0001:.035+plane.throttle*.05,now,.15);
this.windGain.gain.setTargetAtTime(this.muted?.0001:.012+plane.speed*.00013,now,.3)}
tone(frequency=660,duration=.25,wave='sine',volume=.12){
if(!this.started||this.muted)return;
const c=this.context,
o=c.createOscillator(),
g=c.createGain();
o.type=wave;
o.frequency.setValueAtTime(frequency,c.currentTime);
o.frequency.exponentialRampToValueAtTime(frequency*.72,c.currentTime+duration);
g.gain.setValueAtTime(volume,c.currentTime);
g.gain.exponentialRampToValueAtTime(.001,c.currentTime+duration);
o.connect(g);
g.connect(this.master);
o.start();
o.stop(c.currentTime+duration)}
ringChime(){
this.tone(784,.55,'sine',.14);
setTimeout(()=>this.tone(988,.5,'sine',.1),95);
setTimeout(()=>this.tone(1174,.7,'sine',.11),185)}
deliveryBell(){
this.tone(659,.45,'triangle',.16);
setTimeout(()=>this.tone(880,.5,'triangle',.12),110)}
warning(){
const now=Date.now();
if(now-this.warningTime<500)return;
this.warningTime=now;
this.tone(250,.16,'square',.035)}
click(){
this.tone(520,.08,'sine',.045)}
setMuted(value){
this.muted=value;
if(this.master)this.master.gain.setTargetAtTime(value?.0001:.26,this.context.currentTime,.04)}
toggle(){
this.setMuted(!this.muted);
return this.muted}
}
export function createAudio(){
return new FlightAudio()}
