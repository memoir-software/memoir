'use strict';
const {nodes, links} = JSON.parse(document.querySelector('#shape').textContent);
const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d');
const motion = document.querySelector('#motion');
document.querySelector('#count').textContent = nodes.length.toLocaleString() + (nodes.length === 1 ? ' page' : ' pages');
const turn = Math.PI * 2;
const golden = Math.PI * (3 - Math.sqrt(5));
const children = nodes.map(() => []);
const roots = [];
nodes.forEach(([parent], i) => {
  if (parent >= 0 && parent < nodes.length && parent !== i) children[parent].push(i);
  else roots.push(i);
});

// Branches fan out from their parent. Their depth sets their distance from the centre.
const points = new Array(nodes.length);
const queue = roots.slice();
roots.forEach((i, k) => { points[i] = {a: k * golden, y: 0, depth: 0}; });
let maxDepth = 1;
for (let n = 0; n < queue.length; n++) {
  const i = queue[n], point = points[i], siblings = children[i];
  siblings.forEach((child, k) => {
    if (points[child]) return;
    const first = point.depth === 0;
    const spread = .9 / Math.sqrt(point.depth + 1);
    const angle = (k + .5) * golden + i * .87;
    const a = first ? angle : point.a + Math.cos(angle) * spread;
    const y = first ? 1 - 2 * (k + .5) / siblings.length
      : Math.max(-.98, Math.min(.98, point.y + Math.sin(angle) * spread * .59));
    points[child] = {a, y, depth:point.depth + 1};
    maxDepth = Math.max(maxDepth, point.depth + 1);
    queue.push(child);
  });
}
const xyz = nodes.map((_, i) => {
  const {a, y, depth} = points[i] || {a:i * golden, y:0, depth:0};
  const r = roots.length === 1 && depth === 0 ? 0 : .24 + .73 * Math.sqrt(depth / maxDepth);
  const plane = Math.sqrt(1 - y*y);
  return [r * plane * Math.cos(a), r * y, r * plane * Math.sin(a)];
});
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let playing = !reduced.matches, yaw = -.36, tilt = -.17, pointer, pending, previous = 0;
function requestFrame() {
  if (!pending && !document.hidden) pending = requestAnimationFrame(frame);
}
function setMotion(enabled) {
  playing = enabled;
  motion.textContent = playing ? 'Pause rotation' : 'Rotate';
  previous = 0;
  requestFrame();
}
function frame(time) {
  pending = undefined;
  if (playing && !pointer && previous) yaw += Math.min(time - previous, 80) * .00007;
  previous = time;
  const w = canvas.clientWidth, h = canvas.clientHeight, ratio = Math.min(devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w*ratio) || canvas.height !== Math.round(h*ratio)) {
    canvas.width = Math.round(w*ratio); canvas.height = Math.round(h*ratio);
  }
  ctx.setTransform(ratio,0,0,ratio,0,0);
  const cx = w/2, cy = h*.5;
  const radius = Math.max(15, Math.min(w*.395, h*.36));
  const bg = ctx.createRadialGradient(cx,cy,0,cx,cy,radius*1.8);
  bg.addColorStop(0,'#18303b'); bg.addColorStop(.53,'#101f2a'); bg.addColorStop(1,'#080d14');
  ctx.fillStyle=bg; ctx.fillRect(0,0,w,h);
  // A faint spherical boundary gives even small memoirs a frame of reference.
  const atmosphere = ctx.createRadialGradient(cx,cy,radius*.3,cx,cy,radius*1.1);
  atmosphere.addColorStop(0,'rgba(69,121,133,.025)');
  atmosphere.addColorStop(.73,'rgba(38,115,132,.13)');
  atmosphere.addColorStop(.82,'rgba(90,170,178,.15)');
  atmosphere.addColorStop(.875,'rgba(93,183,191,.21)');
  atmosphere.addColorStop(.89,'rgba(132,220,213,.10)');
  atmosphere.addColorStop(1,'rgba(67,123,142,0)');
  ctx.fillStyle=atmosphere; ctx.fillRect(cx-radius*1.1,cy-radius*1.1,radius*2.2,radius*2.2);
  ctx.strokeStyle='rgba(134,204,204,.27)'; ctx.lineWidth=.8;
  ctx.beginPath(); ctx.arc(cx,cy,radius,0,turn); ctx.stroke();
  const sin=Math.sin(yaw), cos=Math.cos(yaw), st=Math.sin(tilt), ct=Math.cos(tilt);
  const view=xyz.map(([x,y,z])=>{
    const rx=x*cos-z*sin, rz=x*sin+z*cos;
    return [cx+radius*rx,cy+radius*(y*ct-rz*st),y*st+rz*ct];
  });
  function edge(a,b) {
    const from=view[a], to=view[b];
    ctx.moveTo(from[0],from[1]); ctx.lineTo(to[0],to[1]);
  }
  ctx.lineWidth=.65; ctx.beginPath(); ctx.strokeStyle='rgba(157,187,208,.13)';
  for (const [a,b] of links) edge(a,b);
  ctx.stroke(); ctx.beginPath(); ctx.strokeStyle='rgba(143,228,206,.33)';
  nodes.forEach(([parent],i)=>{ if (parent>=0 && parent<view.length) edge(parent,i); });
  ctx.stroke();
  const size=Math.max(.6,Math.min(1.65,19/Math.sqrt(Math.max(1,nodes.length))));
  view.forEach(([x,y,z],i)=>{
    const warm=nodes[i][1], depth=(z+1)/2;
    const dot=(1.1+depth*1.6)*size;
    ctx.fillStyle=warm?'rgba(255,165,78,.18)':'rgba(111,234,225,.10)';
    ctx.beginPath(); ctx.arc(x,y,dot*3.7,0,turn); ctx.fill();
    ctx.globalAlpha=.45+.55*depth; ctx.fillStyle=warm?'#ffd39b':'#b9fae6';
    ctx.beginPath(); ctx.arc(x,y,dot,0,turn); ctx.fill(); ctx.globalAlpha=1;
  });
  if (playing && !pointer) requestFrame();
}
canvas.addEventListener('pointerdown', e=>{
  if (pointer) return;
  pointer={id:e.pointerId,x:e.clientX,y:e.clientY}; canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e=>{
  if (pointer?.id!==e.pointerId) return;
  yaw+=(e.clientX-pointer.x)*.007; tilt=Math.max(-1.5,Math.min(1.5,tilt+(e.clientY-pointer.y)*.007));
  pointer.x=e.clientX; pointer.y=e.clientY; requestFrame();
});
canvas.addEventListener('lostpointercapture', ()=>{ pointer=null; previous=0; requestFrame(); });
canvas.addEventListener('keydown',e=>{
  if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  if(e.key==='ArrowLeft') yaw-=.12;
  if(e.key==='ArrowRight') yaw+=.12;
  if(e.key==='ArrowUp') tilt-=.12;
  if(e.key==='ArrowDown') tilt+=.12;
  requestFrame();
});
motion.addEventListener('click', ()=>setMotion(!playing));
reduced.addEventListener('change',e=>setMotion(!e.matches));
document.addEventListener('visibilitychange',()=>{previous=0;requestFrame();});
window.addEventListener('resize',requestFrame);
document.querySelector('#save').addEventListener('click',()=>{
  canvas.toBlob(blob=>{
    if (!blob) return;
    const url=URL.createObjectURL(blob), link=document.createElement('a');
    link.href=url; link.download='memoir-orb.png'; link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  },'image/png');
});
setMotion(playing);
