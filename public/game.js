import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const $ = id => document.getElementById(id);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b8d7);
scene.fog = new THREE.Fog(0x87b8d7, 180, 950);
const camera = new THREE.PerspectiveCamera(68, innerWidth/innerHeight, .1, 1800);
camera.position.set(0, 7, 15);
const renderer = new THREE.WebGLRenderer({antialias:true, powerPreference:"high-performance"});
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
$("game").appendChild(renderer.domElement);

const hemi = new THREE.HemisphereLight(0xcce8ff,0x33452f,2.0); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d4,2.4); sun.position.set(-100,150,80); sun.castShadow=true; sun.shadow.mapSize.set(1024,1024); scene.add(sun);
const world = new THREE.Group(); scene.add(world);
const players = new Map();
let selectedVehicle = "car", started = false, socket = null, myId = null, roomId = null;
let weather = "clear", quality = "medium", clockMode = "day", musicOn=false, audioCtx=null, musicTimer=null;
const keys = {}, input={x:0,y:0,throttle:0,brake:0,boost:0};
const player = {x:0,y:0,z:0,yaw:0,pitch:0,speed:0,vehicle:"car"};
let localVehicle = null;
const mats = {
  road:new THREE.MeshStandardMaterial({color:0x303943,roughness:.92}),
  line:new THREE.MeshStandardMaterial({color:0xe9e6d3,roughness:.8}),
  grass:new THREE.MeshStandardMaterial({color:0x668d54,roughness:1}),
  sand:new THREE.MeshStandardMaterial({color:0xc2a36d,roughness:1}),
  water:new THREE.MeshStandardMaterial({color:0x1d789a,metalness:.25,roughness:.35}),
  building:new THREE.MeshStandardMaterial({color:0x8c969d,roughness:.8}),
  glass:new THREE.MeshStandardMaterial({color:0x244d68,metalness:.4,roughness:.2}),
  tree:new THREE.MeshStandardMaterial({color:0x28583b,roughness:1})
};
function box(parent, x,y,z, sx,sy,sz, mat, cast=true) {
  const m=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),mat); m.position.set(x,y,z); m.castShadow=cast; m.receiveShadow=true; parent.add(m); return m;
}
function makeTree(x,z,scale=1){
  const g=new THREE.Group(); g.position.set(x,0,z); g.scale.setScalar(scale);
  const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.22,.32,2.4,7),new THREE.MeshStandardMaterial({color:0x61442d})); trunk.position.y=1.2; trunk.castShadow=true; g.add(trunk);
  for(let i=0;i<3;i++){const c=new THREE.Mesh(new THREE.ConeGeometry(1.35-i*.2,2.7,7),mats.tree);c.position.y=2.7+i*.65;c.castShadow=true;g.add(c);}
  world.add(g);
}
function makeBuilding(x,z,w,d,h,seed){
  const g=new THREE.Group(); g.position.set(x,0,z);
  const base=new THREE.MeshStandardMaterial({color:[0x9aa3a8,0xbaa98e,0x777f8a,0xc0c5c6][seed%4],roughness:.8});
  box(g,0,h/2,0,w,h,d,base);
  const floors=Math.max(2,Math.floor(h/3));
  for(let f=0;f<floors;f++) for(let c=0;c<Math.max(2,Math.floor(w/2.5));c++){
    const win=box(g,-w/2+1+c*(w-2)/Math.max(1,Math.floor(w/2.5)-1),f*3+1.6,d/2+.015,.85,1.15,.04,mats.glass,false);
    win.material= new THREE.MeshStandardMaterial({color:0x244b60,metalness:.35,roughness:.2,emissive:0x07121b});
  }
  world.add(g);
}
function createWorld(){
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(1800,1800),mats.grass); ground.rotation.x=-Math.PI/2;ground.position.y=-.12;ground.receiveShadow=true;world.add(ground);
  const ocean=new THREE.Mesh(new THREE.PlaneGeometry(2200,2200),mats.water);ocean.rotation.x=-Math.PI/2;ocean.position.y=-1.1;world.add(ocean);
  // Main road and connected bridge
  box(world,0,.03,0,22,.12,1300,mats.road,false);
  for(let z=-640;z<650;z+=12){box(world,-7,.11,z, .22,.025,5,mats.line,false);box(world,7,.11,z,.22,.025,5,mats.line,false);}
  box(world,0,.18,0,.25,.03,1300,mats.line,false);
  // side streets connect to main road
  for(let z=-180;z<=180;z+=90){
    box(world,0,.04,z,300,.12,12,mats.road,false);
    for(let x=-145;x<150;x+=12) box(world,x,.11,z-3,.12,.02,4,mats.line,false);
    for(let x=-145;x<150;x+=12) box(world,x,.11,z+3,.12,.02,4,mats.line,false);
  }
  // Bridge deck visibly meets road; supports and glowing night rails
  box(world,0,.35,-330,28,.55,180,mats.road);
  for(let x of [-14,14]){box(world,x,1.25,-330,.55,1.8,180,new THREE.MeshStandardMaterial({color:0x7e8d98,metalness:.55,roughness:.4}));}
  for(let z=-410;z<-245;z+=18) for(let x of [-13,13]){const lamp=new THREE.PointLight(0x78cfff,0,20);lamp.position.set(x,4,z);world.add(lamp);box(world,x,3.8,z,.18,.18,.18,new THREE.MeshBasicMaterial({color:0x8bdcff}),false);}
  // city blocks
  let seed=1;
  for(let z=-230;z<=230;z+=35) for(let x=-125;x<=125;x+=35){
    if(Math.abs(x)<25 || Math.abs(z)<18) continue;
    const h=10+((seed*17)%47); makeBuilding(x,z,13,14,h,seed++);
  }
  // sidewalk strips
  for(let x of [-14,14]) box(world,x,.12,0,3,.22,1200,new THREE.MeshStandardMaterial({color:0xb8b8ac}),false);
  // parks and trees kept outside roads/sidewalks
  for(let z=-600;z<=600;z+=25){
    for(let side of [-1,1]){
      const x=side*(30+((z*7)%21+21)%21);
      if(Math.abs(z)<260 && Math.abs(x)<150) continue;
      makeTree(x,z,.8+((Math.abs(z)+side*7)%5)*.12);
    }
  }
  // scattered hills
  for(let i=0;i<45;i++){
    const x=(Math.sin(i*12.3)*420),z=(Math.cos(i*8.7)*620);
    const hill=new THREE.Mesh(new THREE.SphereGeometry(1,12,8),new THREE.MeshStandardMaterial({color:i%3===0?0x8b9b77:0x607b59,roughness:1}));
    hill.scale.set(35+(i%5)*8,10+(i%7)*4,30+(i%4)*8);hill.position.set(x,-2,z);hill.castShadow=true;world.add(hill);
  }
  // road lamps
  for(let z=-600;z<=600;z+=45) for(let side of [-1,1]){
    const x=side*17;box(world,x,3,z,.18,6,.18,new THREE.MeshStandardMaterial({color:0x515e68,metalness:.6}),false);
    box(world,x-side*1.1,5.9,z,2.4,.15,.15,new THREE.MeshStandardMaterial({color:0x586875}),false);
    const bulb=new THREE.PointLight(0xffe6b1,0,18);bulb.position.set(x-side*1.1,5.7,z);world.add(bulb);lampLights.push(bulb);
  }
}
const lampLights=[];
createWorld();

function createCar(color=0xd51f2b){
  const g=new THREE.Group();
  const paint=new THREE.MeshStandardMaterial({color,metalness:.72,roughness:.24});
  const dark=new THREE.MeshStandardMaterial({color:0x111820,metalness:.4,roughness:.25});
  const glass=new THREE.MeshStandardMaterial({color:0x152d3c,metalness:.45,roughness:.15});
  // low coupe silhouette, hood, cabin and rear deck
  box(g,0,.78,0,2.25,.62,4.7,paint);
  box(g,0,1.28,-.35,1.72,.68,2.25,paint);
  box(g,0,1.34,-.35,1.58,.5,2.12,glass,false);
  box(g,0,1.02,1.55,1.9,.12,.85,paint);
  box(g,0,1.05,-2.05,1.9,.14,.5,paint);
  // front/rear bumpers, grille and lights
  box(g,0,.58,2.38,1.95,.28,.22,dark);
  box(g,0,.63,2.505,.95,.18,.025,new THREE.MeshStandardMaterial({color:0x05080a}),false);
  for(let x of [-.78,.78]){
    box(g,x,.93,2.39,.48,.18,.07,new THREE.MeshStandardMaterial({color:0xe9f7ff,emissive:0x8bbde8,emissiveIntensity:1.4}),false);
    box(g,x,.9,-2.38,.42,.18,.07,new THREE.MeshStandardMaterial({color:0xe51b31,emissive:0x7d0010,emissiveIntensity:.8}),false);
  }
  // rear wing
  box(g,0,1.75,-1.92,1.9,.09,.38,dark);box(g,-.68,1.58,-1.92,.1,.35,.1,dark);box(g,.68,1.58,-1.92,.1,.35,.1,dark);
  // wheels and rims
  const wheels=[];
  for(let x of [-1.12,1.12]) for(let z of [-1.55,1.55]){
    const w=new THREE.Mesh(new THREE.CylinderGeometry(.48,.48,.28,20),dark);w.rotation.z=Math.PI/2;w.position.set(x,.48,z);w.castShadow=true;g.add(w);wheels.push(w);
    const rim=new THREE.Mesh(new THREE.CylinderGeometry(.26,.26,.3,12),new THREE.MeshStandardMaterial({color:0x9ba8b1,metalness:.85,roughness:.2}));rim.rotation.z=Math.PI/2;rim.position.copy(w.position);g.add(rim);
  }
  g.userData.wheels=wheels;
  // headlights project forward
  for(let x of [-.78,.78]){const l=new THREE.SpotLight(0xdceeff,0,55,.35,.5,1.5);l.position.set(x,.95,2.5);l.target.position.set(x,.3,18);g.add(l,l.target);g.userData.lights=(g.userData.lights||[]).concat(l);}
  return g;
}
function createJet(){
  const g=new THREE.Group();
  const bodymat=new THREE.MeshStandardMaterial({color:0x343e48,metalness:.68,roughness:.32});
  const canopy=new THREE.MeshStandardMaterial({color:0x102e43,metalness:.65,roughness:.12});
  const body=new THREE.Mesh(new THREE.ConeGeometry(.85,7.8,5),bodymat);body.rotation.x=-Math.PI/2;body.position.y=.2;g.add(body);
  box(g,0,.25,-.6,1.45,.65,2.8,bodymat);
  const wing=new THREE.Mesh(new THREE.BufferGeometry(),bodymat);
  const verts=new Float32Array([-0.5,.1,1.4,-5,.05,-1.2,-4.1,.05,-2.4,0,.1,-1.2,.5,.1,1.4,5,.05,-1.2,4.1,.05,-2.4,0,.1,-1.2]);
  wing.geometry.setAttribute("position",new THREE.BufferAttribute(verts,3));wing.geometry.setIndex([0,1,2,0,2,3,4,7,6,4,6,5]);wing.geometry.computeVertexNormals();g.add(wing);
  for(let x of [-.55,.55]){const fin=new THREE.Mesh(new THREE.BoxGeometry(.12,1.25,1.5),bodymat);fin.position.set(x,.85,-2.7);fin.rotation.z=x<0?-.2:.2;g.add(fin);}
  const c=new THREE.Mesh(new THREE.SphereGeometry(.48,16,12),canopy);c.scale.set(.9,.55,1.7);c.position.set(0,.72,.35);g.add(c);
  const engine=new THREE.Mesh(new THREE.CylinderGeometry(.36,.48,.55,16),new THREE.MeshStandardMaterial({color:0x111820,metalness:.8}));engine.rotation.x=Math.PI/2;engine.position.set(0,.05,-3.65);g.add(engine);
  const exhaust=new THREE.PointLight(0x4abaff,0,12);exhaust.position.set(0,.1,-4);g.add(exhaust);g.userData.exhaust=exhaust;
  return g;
}
function createVehicle(type,color){
  return type==="jet"?createJet():createCar(color);
}
function setVehicle(type){
  if(localVehicle)scene.remove(localVehicle);
  player.vehicle=type;player.speed=0;localVehicle=createVehicle(type,0xd51f2b);scene.add(localVehicle);
  localVehicle.position.set(player.x,player.y,player.z);localVehicle.rotation.y=player.yaw;
}
function createRemote(p){
  const g=createVehicle(p.vehicle||"car",0x2698d0);scene.add(g);g.position.set(p.x,p.y,p.z);g.rotation.y=p.yaw||0;players.set(p.id,{group:g,data:p,target:{...p}});
}
function refreshMap(){
  const c=$("mapCanvas"),ctx=c.getContext("2d");ctx.clearRect(0,0,220,220);
  ctx.fillStyle="#132b39";ctx.fillRect(0,0,220,220);
  ctx.strokeStyle="#657b84";ctx.lineWidth=7;ctx.beginPath();ctx.moveTo(110,0);ctx.lineTo(110,220);ctx.stroke();
  ctx.strokeStyle="#b7c1bd";ctx.lineWidth=3;for(let y=10;y<220;y+=24){ctx.beginPath();ctx.moveTo(110,y);ctx.lineTo(110,y+10);ctx.stroke();}
  ctx.fillStyle="#42e0b1";ctx.beginPath();ctx.arc(110,110,6,0,Math.PI*2);ctx.fill();
  for(const [id,p] of players){const dx=(p.target.x-player.x)*.22,dz=(p.target.z-player.z)*.22;ctx.fillStyle="#52a9ff";ctx.beginPath();ctx.arc(Math.max(8,Math.min(212,110+dx)),Math.max(8,Math.min(212,110+dz)),5,0,Math.PI*2);ctx.fill();}
}
function applyTime(){
  const configs={day:[0x87b8d7,2.4,2],sunset:[0xd58b62,1.1,1.1],night:[0x06101e,.12,.45]};
  const [bg,intensity,ambient]=configs[clockMode];scene.background.setHex(bg);scene.fog.color.setHex(bg);sun.intensity=intensity;hemi.intensity=ambient;
  lampLights.forEach(l=>l.intensity=clockMode==="night"?1.5:0);
  if(localVehicle?.userData.lights)localVehicle.userData.lights.forEach(l=>l.intensity=clockMode==="night"?2.5:0);
}
function applyWeather(){
  if(weather==="fog"){scene.fog.near=35;scene.fog.far=300;}
  else {scene.fog.near=180;scene.fog.far=quality==="low"?500:950;}
  if(weather==="cloud"){sun.intensity*=.75;}
  if(weather==="rain"||weather==="snow"){scene.fog.far=weather==="snow"?500:650;}
}
function applyQuality(){
  const dpr=quality==="low"?.8:quality==="medium"?1.25:1.7;
  renderer.setPixelRatio(Math.min(devicePixelRatio,dpr));
  renderer.shadowMap.enabled=quality!=="low";
  renderer.setSize(innerWidth,innerHeight);
}
function startMusic(){
  if(!audioCtx)audioCtx=new (window.AudioContext||window.webkitAudioContext)();
  if(audioCtx.state==="suspended")audioCtx.resume();
  musicOn=true;$("musicToggle").textContent="♫ توقف موسیقی";
  if(musicTimer)clearInterval(musicTimer);
  let step=0;const notes=[261.63,329.63,392,523.25,392,329.63,293.66,349.23];
  musicTimer=setInterval(()=>{if(!musicOn)return;const o=audioCtx.createOscillator(),gain=audioCtx.createGain();o.type="sine";o.frequency.value=notes[step++%notes.length];gain.gain.setValueAtTime(.0001,audioCtx.currentTime);gain.gain.exponentialRampToValueAtTime(.035,audioCtx.currentTime+.04);gain.gain.exponentialRampToValueAtTime(.0001,audioCtx.currentTime+.42);o.connect(gain).connect(audioCtx.destination);o.start();o.stop(audioCtx.currentTime+.45);},420);
}
function stopMusic(){musicOn=false;if(musicTimer)clearInterval(musicTimer);$("musicToggle").textContent="♫ پخش موسیقی محیطی";}
$("musicToggle").onclick=()=>musicOn?stopMusic():startMusic();
$("musicUpload").onchange=e=>{const f=e.target.files[0];if(!f)return;const url=URL.createObjectURL(f);const a=new Audio(url);a.loop=true;a.volume=.45;a.play().then(()=>{$("musicToggle").textContent="♫ آهنگ شخصی در حال پخش";}).catch(()=>{});$("musicToggle").onclick=()=>{if(a.paused){a.play();}else a.pause();};};

function enterGame(){
  started=true;$("vehicleMenu").classList.add("hidden");setVehicle(selectedVehicle);
  $("status").textContent=selectedVehicle==="car"?"رانندگی آزاد · WASD یا جوی‌استیک":"پرواز آزاد · جوی‌استیک و دکمه‌های ارتفاع";
}
document.querySelectorAll(".vehicleCard").forEach(b=>b.onclick=()=>{
  document.querySelectorAll(".vehicleCard").forEach(x=>x.classList.remove("selected"));
  b.classList.add("selected");selectedVehicle=b.dataset.vehicle;$("continueBtn").disabled=false;
});
$("continueBtn").onclick=enterGame;
$("settingsToggle").onclick=()=>$("settingsPanel").classList.toggle("hidden");
$("settingsClose").onclick=()=>$("settingsPanel").classList.add("hidden");
$("onlineToggle").onclick=()=>$("onlinePanel").classList.toggle("hidden");
$("onlineClose").onclick=()=>$("onlinePanel").classList.add("hidden");
$("mapToggle").onclick=()=>$("miniMap").classList.toggle("hidden");
$("coordsToggle").onchange=e=>$("coords").style.display=e.target.checked?"block":"none";
$("mapSettingToggle").onchange=e=>$("miniMap").style.display=e.target.checked?"block":"none";
$("timeSelect").onchange=e=>{clockMode=e.target.value;applyTime();};
$("weatherSelect").onchange=e=>{weather=e.target.value;applyWeather();};
$("qualitySelect").onchange=e=>{quality=e.target.value;applyQuality();};
$("roomType").onchange=e=>$("roomCodeWrap").style.display=e.target.value==="private"?"flex":"none";
let inviteUrl="";
$("joinOnline").onclick=()=>{
  if(!window.io){$("onlineMessage").textContent="اتصال آنلاین برقرار نشد؛ سرور را اجرا کن.";return;}
  if(!socket)socket=io();
  const visibility=$("roomType").value;
  roomId=visibility==="public"?"public":($("roomCode").value.trim()||Math.random().toString(36).slice(2,9).toUpperCase());
  socket.emit("join",{roomId,name:$("playerName").value,visibility});
  $("onlineMessage").textContent="در حال اتصال...";
  socket.off("joined").on("joined",data=>{
    myId=data.id;roomId=data.roomId;inviteUrl=location.origin+location.pathname+"?room="+encodeURIComponent(roomId);
    $("roomLabel").textContent="اتاق "+roomId;$("onlineMessage").textContent=`متصل شدی · ${data.players.length}/8 بازیکن`;
    $("copyInvite").disabled=false;
    data.players.filter(p=>p.id!==myId).forEach(createRemote);
    $("onlinePanel").classList.add("hidden");
  });
  socket.off("joinError").on("joinError",msg=>$("onlineMessage").textContent=msg);
  socket.off("players").on("players",list=>{
    $("onlineMessage").textContent=`بازیکنان آنلاین: ${list.length}/8`;
    list.filter(p=>p.id!==myId&&!players.has(p.id)).forEach(createRemote);
    for(const [id,p] of players)if(!list.some(x=>x.id===id)){scene.remove(p.group);players.delete(id);}
  });
  socket.off("playerMoved").on("playerMoved",p=>{
    const r=players.get(p.id);if(r){r.target=p;if(r.data.vehicle!==p.vehicle){scene.remove(r.group);players.delete(p.id);createRemote(p);}}
  });
};
$("copyInvite").onclick=async()=>{try{await navigator.clipboard.writeText(inviteUrl);$("onlineMessage").textContent="لینک دعوت کپی شد.";}catch{$("onlineMessage").textContent=inviteUrl;}};

const stick=$("stick"),joy=$("joystick");let joyId=null;
joy.addEventListener("pointerdown",e=>{joyId=e.pointerId;joy.setPointerCapture(joyId);moveJoy(e);});
joy.addEventListener("pointermove",e=>{if(e.pointerId===joyId)moveJoy(e);});
function moveJoy(e){const r=joy.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;let dx=e.clientX-cx,dy=e.clientY-cy;const max=34,len=Math.hypot(dx,dy);if(len>max){dx=dx/len*max;dy=dy/len*max;}stick.style.transform=`translate(${dx}px,${dy}px)`;input.x=dx/max;input.y=dy/max;}
function endJoy(){joyId=null;stick.style.transform="translate(0,0)";input.x=0;input.y=0;}
joy.addEventListener("pointerup",endJoy);joy.addEventListener("pointercancel",endJoy);
function hold(id,key){const el=$(id);el.addEventListener("pointerdown",e=>{e.preventDefault();input[key]=1;el.setPointerCapture(e.pointerId);});["pointerup","pointercancel","lostpointercapture"].forEach(ev=>el.addEventListener(ev,()=>input[key]=0));}
hold("throttle","throttle");hold("brake","brake");hold("boost","boost");
addEventListener("keydown",e=>{keys[e.code]=true;if(["Space","ArrowUp","ArrowDown"].includes(e.code))e.preventDefault();});
addEventListener("keyup",e=>keys[e.code]=false);
function update(dt){
  if(!started||!localVehicle)return;
  const forward=(input.throttle||keys.KeyW||keys.ArrowUp?1:0)-(input.brake||keys.KeyS||keys.ArrowDown?1:0);
  const steer=input.x||((keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0));
  const boost=input.boost||keys.ShiftLeft?1:0;
  if(player.vehicle==="car"){
    player.speed+=forward*(boost?30:18)*dt;
    player.speed*=Math.pow(.985,dt*60);
    player.speed=Math.max(-12,Math.min(65,player.speed));
    player.yaw-=steer*dt*(.8+Math.min(1,Math.abs(player.speed)/22));
    const dx=Math.sin(player.yaw)*player.speed*dt,dz=Math.cos(player.yaw)*player.speed*dt;
    player.x+=dx;player.z+=dz;player.y=0;
    localVehicle.userData.wheels?.forEach(w=>w.rotation.x+=player.speed*dt*1.8);
  } else {
    player.speed+=forward*(boost?32:17)*dt;player.speed*=Math.pow(.994,dt*60);player.speed=Math.max(-8,Math.min(100,player.speed));
    player.yaw-=steer*dt*.8;
    player.pitch=THREE.MathUtils.clamp((input.y*-1)*.5+(keys.KeyQ?.35:0)+(keys.KeyE?-.35:0),-.65,.65);
    player.y=Math.max(2,player.y+((keys.KeyE?1:0)-(keys.KeyQ?1:0))*dt*16 + (-input.y)*dt*10);
    player.x+=Math.sin(player.yaw)*player.speed*dt;player.z+=Math.cos(player.yaw)*player.speed*dt;
    localVehicle.rotation.x=player.pitch;
    if(localVehicle.userData.exhaust)localVehicle.userData.exhaust.intensity=boost?2:0;
  }
  localVehicle.position.set(player.x,player.y,player.z);localVehicle.rotation.y=player.yaw;
  const behind=new THREE.Vector3(Math.sin(player.yaw)*-12,player.vehicle==="jet"?5+player.y*.12:6,Math.cos(player.yaw)*-12);
  const target=new THREE.Vector3(player.x,player.y+1.4,player.z);
  camera.position.lerp(target.clone().add(behind),1-Math.pow(.001,dt));camera.lookAt(target);
  $("coords").textContent=`X: ${player.x.toFixed(1)} · Y: ${player.y.toFixed(1)} · Z: ${player.z.toFixed(1)}`;
  if(socket&&socket.connected)socket.emit("state",{...player});
  for(const [id,r] of players){const t=r.target;r.group.position.lerp(new THREE.Vector3(t.x,t.y,t.z),.18);r.group.rotation.y=THREE.MathUtils.lerp(r.group.rotation.y,t.yaw||0,.18);}
  refreshMap();
}
let last=performance.now();
function loop(now){requestAnimationFrame(loop);const dt=Math.min(.04,(now-last)/1000);last=now;update(dt);renderer.render(scene,camera);}
requestAnimationFrame(loop);
addEventListener("resize",()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
applyTime();applyQuality();
const params=new URLSearchParams(location.search);if(params.get("room")){$("roomCode").value=params.get("room");$("onlinePanel").classList.remove("hidden");}
