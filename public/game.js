import * as THREE from "three";

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const fmt = (n) => Math.round(n).toLocaleString("fa-IR");
const SAVE_KEY = "openWorldSaveV2";

const defaults = {
  x: 0, y: 0, z: 0, yaw: 0, speed: 0, vehicle: "car", mode: "vehicle",
  money: 0, completed: [], collected: [], inventory: [],
  appearance: { shirt: "#2878bd", pants: "#202a3a", hair: "#30251f", car: "#d62839" },
  settings: { quality: "medium", time: 14, season: "summer", weather: "clear", transmission: "auto", coords: true, map: true },
  hud: {}
};
function readSave() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
    if (!raw || raw.version !== 2) return structuredClone(defaults);
    return {
      ...structuredClone(defaults), ...raw,
      appearance: { ...defaults.appearance, ...(raw.appearance || {}) },
      settings: { ...defaults.settings, ...(raw.settings || {}) },
      completed: Array.isArray(raw.completed) ? raw.completed : [],
      collected: Array.isArray(raw.collected) ? raw.collected : [],
      inventory: Array.isArray(raw.inventory) ? raw.inventory : [],
      hud: raw.hud && typeof raw.hud === "object" ? raw.hud : {}
    };
  } catch { return structuredClone(defaults); }
}
const save = readSave();
let saveTimer = 0;
function saveGame(force = false) {
  const data = {
    version: 2, x: player.x, y: player.y, z: player.z, yaw: player.yaw,
    vehicle: player.vehicle, mode: player.mode, money: save.money,
    completed: save.completed, collected: save.collected, inventory: save.inventory,
    appearance: save.appearance, settings: save.settings, hud: save.hud
  };
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    $("walletTop").textContent = `${fmt(save.money)} سکه`;
    $("status").textContent = force ? "بازی ذخیره شد" : "ذخیره خودکار فعال است";
  } catch { toast("ذخیره‌سازی مرورگر در دسترس نیست."); }
}
function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.remove("hidden");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.add("hidden"), 2300);
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b8d7);
scene.fog = new THREE.Fog(0x87b8d7, 180, 2600);
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 6500);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
$("game").appendChild(renderer.domElement);

const hemi = new THREE.HemisphereLight(0xcce8ff, 0x33452f, 1.8);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d4, 2.2);
sun.position.set(-100, 180, 80);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun);
const world = new THREE.Group();
scene.add(world);
const remotePlayers = new Map();
const obstacles = [];
const lamps = [];
const npcActors = [];
const trafficActors = [];
const collectibles = [];

const mats = {
  road: new THREE.MeshStandardMaterial({ color: 0x303943, roughness: 0.95 }),
  line: new THREE.MeshStandardMaterial({ color: 0xe9e6d3, roughness: 0.8 }),
  sidewalk: new THREE.MeshStandardMaterial({ color: 0xb8b8ac, roughness: 0.9 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x244d68, metalness: 0.35, roughness: 0.22 }),
  tree: new THREE.MeshStandardMaterial({ color: 0x28583b, roughness: 1 }),
  water: new THREE.MeshStandardMaterial({ color: 0x1d789a, metalness: 0.18, roughness: 0.3 })
};
const zones = [
  { id: "city", name: "شهر مدرن", x: 0, z: 0, r: 520, color: 0x737b81, ground: 0x697b55 },
  { id: "village", name: "روستا", x: -1450, z: -520, r: 360, color: 0xc6b18b, ground: 0x789354 },
  { id: "desert", name: "بیابان تاریخی", x: 1500, z: -820, r: 430, color: 0xd7b56e, ground: 0xb99c65 },
  { id: "snow", name: "کوهستان برفی", x: -850, z: -1900, r: 410, color: 0xf1f5f7, ground: 0xc7d2d7 },
  { id: "tropic", name: "جزیره گرمسیری", x: 1350, z: 1800, r: 390, color: 0x55a86a, ground: 0xe2d29a },
  { id: "castle", name: "قلعه تاریخی", x: -1850, z: 1500, r: 440, color: 0x85898c, ground: 0x72875a }
];
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
function addBox(parent, x, y, z, sx, sy, sz, material, cast = true) {
  const mesh = new THREE.Mesh(boxGeo, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function addTree(x, z, scale = 1, color = null) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.scale.setScalar(scale);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 2.5, 7), new THREE.MeshStandardMaterial({ color: 0x61442d }));
  trunk.position.y = 1.25;
  trunk.castShadow = true;
  group.add(trunk);
  for (let i = 0; i < 3; i++) {
    const foliage = new THREE.Mesh(new THREE.ConeGeometry(1.35 - i * 0.18, 2.9, 7), color ? new THREE.MeshStandardMaterial({ color }) : mats.tree);
    foliage.position.y = 2.8 + i * 0.65;
    foliage.castShadow = true;
    group.add(foliage);
  }
  world.add(group);
  return group;
}
function makeBuilding(x, z, w, d, h, color = null) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  const base = new THREE.MeshStandardMaterial({ color: color ?? [0x9aa3a8, 0xbaa98e, 0x777f8a, 0xc0c5c6][Math.floor(Math.random() * 4)], roughness: 0.82 });
  addBox(group, 0, h / 2, 0, w, h, d, base);
  const floors = Math.max(2, Math.floor(h / 3.2));
  const across = Math.max(2, Math.floor(w / 3));
  for (let f = 0; f < floors; f++) {
    for (let c = 0; c < across; c++) {
      const wx = -w / 2 + 1.2 + c * ((w - 2.4) / Math.max(1, across - 1));
      const windowMesh = addBox(group, wx, f * 3.1 + 1.7, d / 2 + 0.015, 0.9, 1.2, 0.04, mats.glass, false);
      if (save.settings.time < 6 || save.settings.time > 19) {
        windowMesh.material = new THREE.MeshStandardMaterial({ color: 0x25445a, emissive: 0x172b32, emissiveIntensity: 0.7 });
      }
    }
  }
  world.add(group);
  obstacles.push({ x, z, r: Math.max(w, d) * 0.55 });
  return group;
}
function makeIsland(zone) {
  const groundMat = new THREE.MeshStandardMaterial({ color: zone.ground, roughness: 1 });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(zone.r, 72), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(zone.x, -0.02, zone.z);
  ground.receiveShadow = true;
  world.add(ground);
  const shore = new THREE.Mesh(new THREE.RingGeometry(zone.r * 0.96, zone.r * 1.02, 72), new THREE.MeshStandardMaterial({ color: zone.id === "snow" ? 0xe2edf0 : 0xc6b37b, roughness: 0.9 }));
  shore.rotation.x = -Math.PI / 2;
  shore.position.set(zone.x, 0.02, zone.z);
  world.add(shore);
}
function bridge(a, b, width = 24) {
  const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
  const angle = Math.atan2(dx, dz);
  const midX = (a.x + b.x) / 2, midZ = (a.z + b.z) / 2;
  const deck = addBox(world, midX, 0.18, midZ, width, 0.55, len, new THREE.MeshStandardMaterial({ color: 0x3c4650, roughness: 0.85 }));
  deck.rotation.y = angle;
  for (const side of [-1, 1]) {
    const rail = addBox(world, midX + Math.cos(angle) * side * width * 0.48, 1.2, midZ - Math.sin(angle) * side * width * 0.48, 0.45, 1.6, len, new THREE.MeshStandardMaterial({ color: 0x74818d, metalness: 0.45 }));
    rail.rotation.y = angle;
  }
  for (let t = -len / 2 + 40; t < len / 2; t += 90) {
    const px = midX + Math.sin(angle) * t;
    const pz = midZ + Math.cos(angle) * t;
    const light = new THREE.PointLight(0x79cfff, 0, 38);
    light.position.set(px, 4, pz);
    world.add(light);
    lamps.push(light);
    addBox(world, px, 3.8, pz, 0.22, 0.22, 0.22, new THREE.MeshBasicMaterial({ color: 0x8bdcff }), false);
  }
}
function createCity(zone) {
  const half = 265;
  for (let p = -240; p <= 240; p += 60) {
    addBox(world, p, 0.04, 0, 13, 0.12, 550, mats.road, false);
    addBox(world, 0, 0.04, p, 550, 0.12, 13, mats.road, false);
    addBox(world, p - 6, 0.11, 0, 0.18, 0.025, 540, mats.line, false);
    addBox(world, p + 6, 0.11, 0, 0.18, 0.025, 540, mats.line, false);
    addBox(world, 0, 0.11, p - 6, 540, 0.025, 0.18, mats.line, false);
    addBox(world, 0, 0.11, p + 6, 540, 0.025, 0.18, mats.line, false);
  }
  for (let x = -210; x <= 210; x += 60) {
    for (let z = -210; z <= 210; z += 60) {
      if (Math.abs(x) < 38 || Math.abs(z) < 38) continue;
      if (x === 90 && z === 90) continue;
      const h = 16 + Math.random() * 65;
      makeBuilding(x, z, 28, 27, h);
    }
  }
  // An accessible landmark building.
  makeBuilding(90, 90, 34, 30, 20, 0x9b9b91);
  for (const x of [-285, 285]) {
    addBox(world, x, 0.12, 0, 3, 0.22, 590, mats.sidewalk, false);
  }
}
function createWorld() {
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), mats.water);
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.y = -2.2;
  world.add(ocean);
  zones.forEach(makeIsland);
  createCity(zones[0]);
  // Roads and bridges connect the principal regions to the city.
  zones.slice(1).forEach((zone) => bridge(zones[0], zone, 24));
  // Village, desert, snow and tropical / castle landmarks.
  const village = zones[1];
  for (let i = 0; i < 28; i++) {
    const a = i * 2.399, r = 55 + (i % 7) * 34;
    const x = village.x + Math.cos(a) * r, z = village.z + Math.sin(a) * r;
    makeBuilding(x, z, 12, 12, 5 + Math.random() * 3, 0xd1bea0);
    addBox(world, x, 6, z, 15, 2, 15, new THREE.MeshStandardMaterial({ color: 0x8b4935 }), false);
  }
  const desert = zones[2];
  for (let i = 0; i < 8; i++) {
    const x = desert.x + Math.cos(i * Math.PI / 4) * 170;
    const z = desert.z + Math.sin(i * Math.PI / 4) * 170;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 18, 8), new THREE.MeshStandardMaterial({ color: 0xe0c99b }));
    pillar.position.set(x, 9, z); pillar.castShadow = true; world.add(pillar);
  }
  const snow = zones[3];
  for (let i = 0; i < 18; i++) {
    const a = i * 2.4, r = 100 + (i % 5) * 35;
    const peak = new THREE.Mesh(new THREE.ConeGeometry(45 + (i % 3) * 15, 100 + (i % 4) * 25, 7), new THREE.MeshStandardMaterial({ color: 0xe5edf2, roughness: 1 }));
    peak.position.set(snow.x + Math.cos(a) * r, 35, snow.z + Math.sin(a) * r);
    peak.castShadow = true; world.add(peak);
  }
  const tropic = zones[4];
  for (let i = 0; i < 70; i++) {
    const a = rand(0, Math.PI * 2), r = rand(80, 320);
    addTree(tropic.x + Math.cos(a) * r, tropic.z + Math.sin(a) * r, rand(0.8, 1.5), 0x258c55);
  }
  const castle = zones[5];
  addBox(world, castle.x, 18, castle.z, 76, 36, 76, new THREE.MeshStandardMaterial({ color: 0x999b9d }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(10, 12, 48, 12), new THREE.MeshStandardMaterial({ color: 0x858a91 }));
    tower.position.set(castle.x + sx * 42, 24, castle.z + sz * 42); world.add(tower);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(14, 17, 12), new THREE.MeshStandardMaterial({ color: 0x873f38 }));
    roof.position.set(castle.x + sx * 42, 56, castle.z + sz * 42); world.add(roof);
  }
  // Trees around the city perimeter.
  for (let z = -450; z <= 450; z += 28) for (const side of [-1, 1]) {
    if (Math.abs(z) < 295) continue;
    addTree(side * rand(305, 390), z, rand(0.75, 1.25));
  }
  // Collectibles are placed on all regions.
  zones.forEach((zone, zi) => {
    for (let i = 0; i < 5; i++) {
      const a = (i + zi * 0.7) * 2.4, r = zone.r * (0.25 + (i % 3) * 0.12);
      const item = new THREE.Mesh(new THREE.OctahedronGeometry(2.6), new THREE.MeshStandardMaterial({ color: 0x4deaff, metalness: 0.55, roughness: 0.2, emissive: 0x063b55 }));
      item.position.set(zone.x + Math.cos(a) * r, 3, zone.z + Math.sin(a) * r);
      item.userData.collectId = `${zi}-${i}`;
      world.add(item); collectibles.push(item);
    }
  });
  // Small street lights.
  for (let z = -240; z <= 240; z += 60) for (const side of [-1, 1]) {
    const x = side * 17;
    addBox(world, x, 3, z, 0.18, 6, 0.18, new THREE.MeshStandardMaterial({ color: 0x515e68, metalness: 0.5 }), false);
    addBox(world, x - side * 1.0, 5.9, z, 2.2, 0.14, 0.14, new THREE.MeshStandardMaterial({ color: 0x586875 }), false);
    const bulb = new THREE.PointLight(0xffe6b1, 0, 22); bulb.position.set(x - side, 5.5, z); world.add(bulb); lamps.push(bulb);
  }
}
createWorld();

// Vehicle and avatar models.
function createCar(color = 0xd62839) {
  const group = new THREE.Group();
  group.userData.kind = "car";
  const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.7, roughness: 0.25 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x111820, metalness: 0.35, roughness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x142c3c, metalness: 0.35, roughness: 0.18 });
  addBox(group, 0, 0.78, 0, 2.25, 0.62, 4.7, paint);
  addBox(group, 0, 1.28, -0.35, 1.72, 0.68, 2.25, paint);
  addBox(group, 0, 1.34, -0.35, 1.58, 0.5, 2.12, glass, false);
  addBox(group, 0, 0.58, 2.38, 1.95, 0.28, 0.22, dark);
  for (const x of [-0.78, 0.78]) {
    addBox(group, x, 0.93, 2.39, 0.48, 0.18, 0.07, new THREE.MeshStandardMaterial({ color: 0xe9f7ff, emissive: 0x8bbde8, emissiveIntensity: 1.2 }), false);
    addBox(group, x, 0.9, -2.38, 0.42, 0.18, 0.07, new THREE.MeshStandardMaterial({ color: 0xe51b31, emissive: 0x7d0010 }), false);
  }
  addBox(group, 0, 1.75, -1.92, 1.9, 0.09, 0.38, dark);
  const wheels = [];
  for (const x of [-1.12, 1.12]) for (const z of [-1.55, 1.55]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.28, 20), dark);
    wheel.rotation.z = Math.PI / 2; wheel.position.set(x, 0.48, z); wheel.castShadow = true; group.add(wheel); wheels.push(wheel);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.3, 12), new THREE.MeshStandardMaterial({ color: 0x9ba8b1, metalness: 0.85, roughness: 0.2 }));
    rim.rotation.z = Math.PI / 2; rim.position.copy(wheel.position); group.add(rim);
  }
  group.userData.wheels = wheels;
  const headlight = new THREE.SpotLight(0xdceeff, 0, 55, 0.35, 0.5, 1.5);
  headlight.position.set(0, 1, 2.5); headlight.target.position.set(0, 0.3, 20);
  group.add(headlight, headlight.target); group.userData.headlight = headlight;
  return group;
}
function createJet() {
  const group = new THREE.Group();
  group.userData.kind = "jet";
  const bodymat = new THREE.MeshStandardMaterial({ color: 0x48515b, metalness: 0.65, roughness: 0.32 });
  const canopy = new THREE.MeshStandardMaterial({ color: 0x102e43, metalness: 0.6, roughness: 0.12 });
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.85, 7.8, 5), bodymat);
  body.rotation.x = Math.PI / 2; body.position.y = 0.2; group.add(body);
  addBox(group, 0, 0.25, -0.6, 1.45, 0.65, 2.8, bodymat);
  const wingShape = new THREE.BufferGeometry();
  const verts = new Float32Array([-0.5, .1, 1.4, -5, .05, -1.2, -4.1, .05, -2.4, 0, .1, -1.2, .5, .1, 1.4, 5, .05, -1.2, 4.1, .05, -2.4, 0, .1, -1.2]);
  wingShape.setAttribute("position", new THREE.BufferAttribute(verts, 3));
  wingShape.setIndex([0, 1, 2, 0, 2, 3, 4, 7, 6, 4, 6, 5]); wingShape.computeVertexNormals();
  group.add(new THREE.Mesh(wingShape, bodymat));
  const canopyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.48, 16, 12), canopy);
  canopyMesh.scale.set(0.9, 0.55, 1.7); canopyMesh.position.set(0, 0.72, 0.35); group.add(canopyMesh);
  const exhaust = new THREE.PointLight(0x4abaff, 0, 15); exhaust.position.set(0, 0.1, -4); group.add(exhaust);
  group.userData.exhaust = exhaust;
  return group;
}
function createAvatar() {
  const group = new THREE.Group();
  group.userData.kind = "foot";
  const shirt = new THREE.MeshStandardMaterial({ color: save.appearance.shirt });
  const pants = new THREE.MeshStandardMaterial({ color: save.appearance.pants });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc58b65 });
  const hair = new THREE.MeshStandardMaterial({ color: save.appearance.hair });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.72, 4, 8), shirt); torso.position.y = 1.35; group.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 12), skin); head.position.y = 2.08; group.add(head);
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair); hairCap.position.y = 2.17; group.add(hairCap);
  for (const x of [-0.2, 0.2]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.62, 3, 7), pants); leg.position.set(x, 0.48, 0); group.add(leg);
  }
  group.userData.materials = { shirt, pants, hair };
  return group;
}
function updateAppearance() {
  if (!avatar) return;
  avatar.userData.materials.shirt.color.set(save.appearance.shirt);
  avatar.userData.materials.pants.color.set(save.appearance.pants);
  avatar.userData.materials.hair.color.set(save.appearance.hair);
}

const player = {
  x: Number(save.x) || 0, y: Number(save.y) || 0, z: Number(save.z) || 0,
  yaw: Number(save.yaw) || 0, speed: 0, vehicle: save.vehicle === "jet" ? "jet" : "car",
  mode: save.mode === "foot" ? "foot" : "vehicle", pitch: 0, gear: 1, clutch: false
};
let vehicle = null;
const avatar = createAvatar();
scene.add(avatar);
avatar.visible = player.mode === "foot";
function setVehicle(type) {
  if (vehicle) scene.remove(vehicle);
  player.vehicle = type === "jet" ? "jet" : "car";
  vehicle = player.vehicle === "jet" ? createJet() : createCar(parseInt(save.appearance.car.replace("#", "0x")));
  scene.add(vehicle);
  vehicle.position.set(player.x, player.y, player.z);
  vehicle.rotation.y = player.yaw;
  vehicle.visible = player.mode === "vehicle";
  avatar.visible = player.mode === "foot";
  $("manualControls").classList.toggle("hidden", player.vehicle !== "car" || save.settings.transmission !== "manual" || player.mode !== "vehicle");
}
setVehicle(player.vehicle);

function makeInterior() {
  const group = new THREE.Group();
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x786f62 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xd3c5af });
  addBox(group, 0, -0.2, 0, 26, 0.4, 22, floorMat);
  for (let f = 0; f < 3; f++) {
    const y = f * 4;
    addBox(group, 0, y + 3.9, 0, 26, 0.25, 22, new THREE.MeshStandardMaterial({ color: 0xb7a58a }));
    addBox(group, 0, y + 1.9, -10.8, 26, 3.8, 0.35, wallMat);
    addBox(group, -12.8, y + 1.9, 0, 0.35, 3.8, 22, wallMat);
    addBox(group, 12.8, y + 1.9, 0, 0.35, 3.8, 22, wallMat);
    for (let s = 0; s < 8; s++) addBox(group, 7.5, y + s * 0.45, 5 - s * 0.95, 4, 0.22, 0.95, new THREE.MeshStandardMaterial({ color: 0x8c6847 }));
  }
  return group;
}
const interior = makeInterior();
scene.add(interior);
interior.visible = false;
let insideBuilding = false;
let outsidePosition = { x: 0, z: 0, y: 0 };

function addNpc(x, z, color) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.72, 4, 7), new THREE.MeshStandardMaterial({ color }));
  body.position.y = 1; group.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 7), new THREE.MeshStandardMaterial({ color: 0xc58b65 }));
  head.position.y = 1.72; group.add(head);
  group.position.set(x, 0, z); scene.add(group);
  npcActors.push({ group, cx: x, cz: z, phase: rand(0, 6.28), radius: rand(8, 22), speed: rand(0.25, 0.65) });
}
for (let i = 0; i < 22; i++) addNpc(rand(-220, 220), rand(-220, 220), [0x3c8d70, 0xb56b43, 0x7867b5, 0xc0a34e][i % 4]);
for (let i = 0; i < 8; i++) {
  const car = createCar([0x2698d0, 0xecf0f1, 0x7f8c8d, 0xf1c40f][i % 4]);
  car.scale.setScalar(0.62); scene.add(car);
  trafficActors.push({ group: car, offset: i * 55, speed: 8 + (i % 4) * 2, lane: i % 2 ? 11 : -11 });
}

// Weather particle field.
const particleCount = 1000;
const particlePositions = new Float32Array(particleCount * 3);
for (let i = 0; i < particleCount; i++) {
  particlePositions[i * 3] = rand(-100, 100);
  particlePositions[i * 3 + 1] = rand(-10, 120);
  particlePositions[i * 3 + 2] = rand(-100, 100);
}
const particleGeometry = new THREE.BufferGeometry();
particleGeometry.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
const particles = new THREE.Points(particleGeometry, new THREE.PointsMaterial({ color: 0xb9d8ed, size: 0.8, transparent: true, opacity: 0.6 }));
scene.add(particles);

const input = { x: 0, y: 0, throttle: 0, brake: 0, boost: 0 };
const keys = {};
let started = false, socket = null, myId = null, currentRoom = null, inviteUrl = "";
let lastNet = 0, distanceTravelled = 0;
let uiEditMode = false, dragTarget = null, dragOffset = { x: 0, y: 0 };
let time = Number(save.settings.time) || 14;
let musicContext = null, musicTimer = null, gameMusicOn = false;
let uploadedAudio = null, userMusicOn = false;
const missionDefs = [
  { id: "city", title: "بازدید از شهر مدرن", reward: 100 },
  { id: "village", title: "رسیدن به روستا", reward: 150 },
  { id: "desert", title: "کشف منطقه بیابانی", reward: 200 },
  { id: "snow", title: "رسیدن به کوهستان برفی", reward: 200 },
  { id: "tropic", title: "کشف جزیره گرمسیری", reward: 250 },
  { id: "castle", title: "بازدید از قلعه", reward: 250 },
  { id: "drive1k", title: "رانندگی یا پرواز به مسافت ۱ کیلومتر", reward: 250 },
  { id: "interior", title: "ورود به ساختمان", reward: 100 }
];
function completeMission(id) {
  if (save.completed.includes(id)) return;
  const mission = missionDefs.find((m) => m.id === id);
  if (!mission) return;
  save.completed.push(id);
  save.money += mission.reward;
  saveGame(true);
  renderMissions();
  toast(`ماموریت کامل شد: ${mission.title} · ${fmt(mission.reward)} سکه`);
}
function renderMissions() {
  $("missionList").innerHTML = missionDefs.map((m) => {
    const done = save.completed.includes(m.id);
    return `<div class="shopItem"><b>${done ? "✓ " : "○ "}${m.title}</b><small>پاداش: ${fmt(m.reward)} سکه</small></div>`;
  }).join("");
  $("collectibleCount").textContent = `آیتم‌های مخفی: ${save.collected.length} / ${collectibles.length}`;
}
const shopCatalog = [
  { id: "shirt_gold", name: "لباس طلایی", detail: "لباس ویژه شخصیت", price: 180, type: "shirt", color: "#c99b2e" },
  { id: "shirt_purple", name: "لباس بنفش", detail: "لباس ویژه شخصیت", price: 160, type: "shirt", color: "#8056bd" },
  { id: "pants_black", name: "شلوار تیره", detail: "ظاهر جدید", price: 120, type: "pants", color: "#111820" },
  { id: "hair_silver", name: "موی نقره‌ای", detail: "ظاهر ویژه", price: 140, type: "hair", color: "#c4cbd2" },
  { id: "car_blue", name: "رنگ آبی متالیک GT-R", detail: "رنگ بدنه خودرو", price: 220, type: "car", color: "#1675bd" },
  { id: "car_gold", name: "رنگ طلایی GT-R", detail: "رنگ بدنه خودرو", price: 300, type: "car", color: "#c99b2e" }
];
function renderShop() {
  $("shopItems").innerHTML = shopCatalog.map((item) => {
    const owned = save.inventory.includes(item.id);
    return `<div class="shopItem"><b>${item.name}</b><small>${item.detail} · ${fmt(item.price)} سکه</small><button data-buy="${item.id}" ${owned ? "disabled" : ""}>${owned ? "خریداری شده" : "خرید"}</button></div>`;
  }).join("");
  $("shopItems").querySelectorAll("[data-buy]").forEach((button) => {
    button.addEventListener("click", () => buyItem(button.dataset.buy));
  });
}
function buyItem(id) {
  const item = shopCatalog.find((x) => x.id === id);
  if (!item || save.inventory.includes(id)) return;
  if (save.money < item.price) { toast("سکه کافی نداری؛ ماموریت‌ها را انجام بده."); return; }
  save.money -= item.price;
  save.inventory.push(id);
  if (item.type === "shirt") save.appearance.shirt = item.color;
  if (item.type === "pants") save.appearance.pants = item.color;
  if (item.type === "hair") save.appearance.hair = item.color;
  if (item.type === "car") save.appearance.car = item.color;
  updateAppearance();
  setVehicle(player.vehicle);
  syncCustomizationInputs();
  saveGame(true); renderShop();
  toast(`${item.name} خریداری شد.`);
}
function syncCustomizationInputs() {
  $("shirtColor").value = save.appearance.shirt;
  $("pantsColor").value = save.appearance.pants;
  $("hairColor").value = save.appearance.hair;
  $("carColor").value = save.appearance.car;
}
function applySettings() {
  const quality = save.settings.quality;
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality === "low" ? 0.75 : quality === "medium" ? 1.25 : 1.65));
  renderer.shadowMap.enabled = quality !== "low";
  scene.fog.near = save.settings.weather === "fog" ? 35 : 180;
  scene.fog.far = save.settings.weather === "fog" ? 440 : quality === "low" ? 1500 : 2600;
  if (save.settings.weather === "rain" || save.settings.weather === "snow") scene.fog.far *= 0.72;
  const isNight = time < 6 || time > 19;
  lamps.forEach((lamp) => lamp.intensity = isNight ? 1.3 : 0);
  if (vehicle?.userData.headlight) vehicle.userData.headlight.intensity = isNight ? 2.4 : 0;
  particles.visible = save.settings.weather === "rain" || save.settings.weather === "snow";
  particles.material.color.setHex(save.settings.weather === "snow" ? 0xffffff : 0x9fc6e5);
  particles.material.size = save.settings.weather === "snow" ? 1.7 : 0.7;
  $("coords").style.display = save.settings.coords ? "block" : "none";
  $("miniMap").style.display = save.settings.map ? "block" : "none";
  $("manualControls").classList.toggle("hidden", save.settings.transmission !== "manual" || player.vehicle !== "car" || player.mode !== "vehicle");
}
function setTimeOfDay() {
  const angle = (time - 6) / 24 * Math.PI * 2;
  const daylight = clamp(Math.sin(angle) * 3 + 0.3, 0.05, 1);
  const dusk = clamp(1 - Math.abs(Math.sin(angle)) * 4, 0, 1);
  const sky = new THREE.Color(0x071323).lerp(new THREE.Color(0x83bde2), daylight).lerp(new THREE.Color(0xe38b5d), dusk * 0.5);
  scene.background.copy(sky); scene.fog.color.copy(sky);
  sun.intensity = daylight * (save.settings.weather === "cloudy" ? 1.1 : 2.2);
  hemi.intensity = 0.25 + daylight * 1.5;
  applySettings();
}
function loadSettingsUI() {
  $("qualitySelect").value = save.settings.quality;
  $("timeSelect").value = time;
  $("seasonSelect").value = save.settings.season;
  $("weatherSelect").value = save.settings.weather;
  $("transmissionSelect").value = save.settings.transmission;
  $("coordsToggle").checked = save.settings.coords;
  $("mapToggleSetting").checked = save.settings.map;
}
loadSettingsUI();
setTimeOfDay();

function nearestZone(x, z) {
  return zones.find((zone) => Math.hypot(x - zone.x, z - zone.z) < zone.r * 0.88);
}
function updateCollectibles() {
  for (const item of collectibles) {
    if (!item.visible) continue;
    item.rotation.y += 0.012;
    if (Math.hypot(player.x - item.position.x, player.z - item.position.z) < 5) {
      const id = item.userData.collectId;
      if (!save.collected.includes(id)) {
        save.collected.push(id);
        save.money += 25;
        item.visible = false;
        saveGame(true);
        renderMissions();
        toast("آیتم مخفی پیدا شد: ۲۵ سکه");
      }
    }
  }
}
function updateWorldProgress() {
  const zone = nearestZone(player.x, player.z);
  if (zone) completeMission(zone.id);
  if (distanceTravelled >= 1000) completeMission("drive1k");
  updateCollectibles();
}

function enterFootMode() {
  if (player.vehicle === "jet") { toast("برای پیاده‌شدن ابتدا خودرو را انتخاب کن."); return; }
  player.mode = "foot";
  avatar.visible = true; vehicle.visible = false;
  avatar.position.set(player.x, player.y, player.z); avatar.rotation.y = player.yaw;
  $("walkToggle").textContent = "سوار شدن";
  $("pedals").style.display = "none";
  $("manualControls").classList.add("hidden");
  toast("حالت پیاده‌روی");
  saveGame();
}
function enterVehicleMode() {
  player.mode = "vehicle";
  avatar.visible = false; vehicle.visible = true;
  vehicle.position.set(player.x, player.y, player.z);
  $("walkToggle").textContent = "پیاده شدن";
  $("pedals").style.display = "";
  applySettings();
  toast("سوار خودرو شدی");
  saveGame();
}
$("walkToggle").addEventListener("click", () => {
  if (!started) return;
  if (player.mode === "vehicle") enterFootMode(); else enterVehicleMode();
});
function nearBuilding() {
  return Math.hypot(player.x - 90, player.z - 90) < 34;
}
function toggleBuilding() {
  if (player.mode !== "foot") { toast("برای ورود به ساختمان پیاده شو."); return; }
  if (!insideBuilding) {
    if (!nearBuilding()) { toast("برای ورود به ساختمان به ورودی نزدیک شو."); return; }
    outsidePosition = { x: player.x, z: player.z, y: player.y };
    insideBuilding = true; interior.visible = true;
    player.x = 0; player.y = 0; player.z = 7; avatar.position.set(0, 0, 7);
    completeMission("interior");
    $("interactButton").textContent = "خروج از ساختمان";
    toast("وارد ساختمان شدی.");
  } else {
    insideBuilding = false; interior.visible = false;
    player.x = outsidePosition.x; player.y = outsidePosition.y; player.z = outsidePosition.z;
    avatar.position.set(player.x, player.y, player.z);
    $("interactButton").textContent = "ورود به ساختمان";
    toast("از ساختمان خارج شدی.");
  }
  saveGame(true);
}
$("interactButton").addEventListener("click", toggleBuilding);

function updatePlayer(dt) {
  if (!started) return;
  const steer = clamp(input.x + ((keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0)), -1, 1);
  const forward = (input.throttle || keys.KeyW || keys.ArrowUp ? 1 : 0) - (input.brake || keys.KeyS || keys.ArrowDown ? 1 : 0);
  const boost = input.boost || keys.ShiftLeft;
  if (player.mode === "foot") {
    let moveY = -input.y + ((keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0));
    player.yaw -= steer * dt * 2;
    const speed = 7.5;
    const oldX = player.x, oldZ = player.z;
    player.x += Math.sin(player.yaw) * moveY * speed * dt;
    player.z += Math.cos(player.yaw) * moveY * speed * dt;
    if (insideBuilding) {
      player.x = clamp(player.x, -11, 11); player.z = clamp(player.z, -9, 9);
      player.y = Math.floor(clamp((player.z + 4) / 4, 0, 2)) * 4;
    } else {
      player.y = 0;
      const hit = obstacles.some((o) => Math.hypot(player.x - o.x, player.z - o.z) < o.r + 1);
      if (hit) { player.x = oldX; player.z = oldZ; }
    }
    avatar.position.set(player.x, player.y, player.z); avatar.rotation.y = player.yaw;
    return;
  }

  if (player.vehicle === "car") {
    if (save.settings.transmission === "manual") {
      const ratio = player.gear <= 1 ? 18 : 18 + player.gear * 7;
      player.speed += forward * (boost ? 28 : ratio) * dt;
    } else {
      player.speed += forward * (boost ? 32 : 20) * dt;
    }
    player.speed *= Math.pow(0.986, dt * 60);
    player.speed = clamp(player.speed, -13, save.settings.transmission === "manual" ? 52 + player.gear * 9 : 70);
    const steeringFactor = 0.55 + Math.min(1, Math.abs(player.speed) / 23);
    player.yaw -= steer * dt * steeringFactor * (player.speed < 0 ? -1 : 1);
    const nx = player.x + Math.sin(player.yaw) * player.speed * dt;
    const nz = player.z + Math.cos(player.yaw) * player.speed * dt;
    const collision = obstacles.some((o) => Math.hypot(nx - o.x, nz - o.z) < o.r + 2.2);
    if (!collision) { player.x = nx; player.z = nz; }
    else player.speed *= -0.18;
    vehicle.userData.wheels?.forEach((w) => w.rotation.x += player.speed * dt * 1.8);
  } else {
    player.speed += forward * (boost ? 42 : 22) * dt;
    player.speed *= Math.pow(0.994, dt * 60);
    player.speed = clamp(player.speed, -8, 110);
    player.yaw -= steer * dt * 0.8;
    player.pitch = clamp(-input.y * 0.45 + (keys.KeyQ ? 0.35 : 0) - (keys.KeyE ? 0.35 : 0), -0.65, 0.65);
    player.y = Math.max(2, player.y + ((keys.KeyE ? 1 : 0) - (keys.KeyQ ? 1 : 0) - input.y) * dt * 14);
    player.x += Math.sin(player.yaw) * player.speed * dt;
    player.z += Math.cos(player.yaw) * player.speed * dt;
    vehicle.rotation.x = player.pitch;
    if (vehicle.userData.exhaust) vehicle.userData.exhaust.intensity = boost ? 2.4 : 0;
  }
  const distance = Math.abs(player.speed * dt);
  distanceTravelled += distance;
  vehicle.position.set(player.x, player.y, player.z);
  vehicle.rotation.y = player.yaw;
  if (vehicle.userData.headlight) vehicle.userData.headlight.intensity = (time < 6 || time > 19) ? 2.4 : 0;
  updateWorldProgress();
}

function updateCamera(dt) {
  const yaw = player.yaw;
  const distance = player.mode === "foot" ? 8 : player.vehicle === "jet" ? 22 : 12;
  const height = player.mode === "foot" ? 4.5 : player.vehicle === "jet" ? 7 : 6;
  const target = new THREE.Vector3(player.x, player.y + (player.mode === "foot" ? 1.4 : 1.2), player.z);
  const desired = new THREE.Vector3(player.x - Math.sin(yaw) * distance, player.y + height, player.z - Math.cos(yaw) * distance);
  camera.position.lerp(desired, 1 - Math.pow(0.001, dt));
  camera.lookAt(target);
}
function updateNpcs(dt) {
  for (const npc of npcActors) {
    npc.phase += dt * npc.speed;
    npc.group.position.x = npc.cx + Math.cos(npc.phase) * npc.radius;
    npc.group.position.z = npc.cz + Math.sin(npc.phase) * npc.radius;
    npc.group.rotation.y = -npc.phase;
  }
  for (const car of trafficActors) {
    car.offset = (car.offset + car.speed * dt) % 530;
    car.group.position.set(-265 + car.offset, 0.1, car.lane);
    car.group.rotation.y = Math.PI / 2;
  }
}
function updateParticles(dt) {
  if (!particles.visible) return;
  const positions = particleGeometry.attributes.position;
  const snowing = save.settings.weather === "snow";
  for (let i = 0; i < particleCount; i++) {
    let y = positions.getY(i) - (snowing ? 6 : 34) * dt;
    if (y < -8) y = 90;
    positions.setY(i, y);
    if (snowing) positions.setX(i, positions.getX(i) + Math.sin(y + i) * dt * 2);
  }
  positions.needsUpdate = true;
  particles.position.set(player.x, 0, player.z);
}

function drawMap() {
  const canvas = $("mapCanvas"), ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#102332"; ctx.fillRect(0, 0, 180, 180);
  const px = (x) => (x + 2400) / 4800 * 180;
  const pz = (z) => (z + 2400) / 4800 * 180;
  ctx.strokeStyle = "#71838c"; ctx.lineWidth = 2;
  zones.slice(1).forEach((zone) => {
    ctx.beginPath(); ctx.moveTo(px(0), pz(0)); ctx.lineTo(px(zone.x), pz(zone.z)); ctx.stroke();
  });
  zones.forEach((zone) => {
    ctx.fillStyle = zone.id === "city" ? "#8c969d" : "#59794d";
    ctx.beginPath(); ctx.arc(px(zone.x), pz(zone.z), Math.max(4, zone.r / 4800 * 180), 0, Math.PI * 2); ctx.fill();
  });
  ctx.fillStyle = "#40e0b0"; ctx.beginPath(); ctx.arc(px(player.x), pz(player.z), 4, 0, Math.PI * 2); ctx.fill();
  for (const remote of remotePlayers.values()) {
    ctx.fillStyle = "#57adff"; ctx.beginPath(); ctx.arc(px(remote.target.x), pz(remote.target.z), 3, 0, Math.PI * 2); ctx.fill();
  }
}
function renderRemotes(dt) {
  for (const remote of remotePlayers.values()) {
    remote.group.position.lerp(new THREE.Vector3(remote.target.x, remote.target.y, remote.target.z), 1 - Math.exp(-dt * 8));
    remote.group.rotation.y = THREE.MathUtils.lerp(remote.group.rotation.y, remote.target.yaw || 0, 0.18);
  }
}
function remoteCreate(p) {
  let existing = remotePlayers.get(p.id);
  if (existing) { existing.target = p; return; }
  const group = p.vehicle === "jet" ? createJet() : p.vehicle === "foot" || p.mode === "foot" ? createAvatar() : createCar(parseInt((p.color || "#2698d0").replace("#", "0x")));
  group.position.set(p.x || 0, p.y || 0, p.z || 0);
  group.rotation.y = p.yaw || 0;
  scene.add(group);
  remotePlayers.set(p.id, { group, target: p, name: p.name || "Player" });
}
function syncRemoteList(list) {
  const active = new Set(list.map((p) => p.id).filter((id) => id !== myId));
  list.filter((p) => p.id !== myId).forEach(remoteCreate);
  for (const [id, remote] of remotePlayers) {
    if (!active.has(id)) { scene.remove(remote.group); remotePlayers.delete(id); }
  }
  $("onlineMessage").textContent = `بازیکنان آنلاین: ${list.length}/8`;
}
function connectOnline() {
  if (!window.io) { $("onlineMessage").textContent = "کتابخانه اتصال آنلاین بارگذاری نشد؛ صفحه را تازه‌سازی کن."; return; }
  if (!socket) {
    socket = window.io({ transports: ["websocket", "polling"] });
    socket.on("connect", () => $("connectionDot").classList.add("online"));
    socket.on("disconnect", () => $("connectionDot").classList.remove("online"));
    socket.on("joined", (data) => {
      myId = data.id; currentRoom = data.roomId;
      inviteUrl = `${location.origin}${location.pathname}?room=${encodeURIComponent(currentRoom)}`;
      $("copyInvite").disabled = false;
      syncRemoteList(data.players);
      $("onlineMessage").textContent = `متصل شدی · اتاق ${currentRoom} · ${data.players.length}/8 بازیکن`;
      $("onlinePanel").classList.add("hidden");
      toast("اتصال چندنفره برقرار شد.");
    });
    socket.on("joinError", (message) => $("onlineMessage").textContent = message);
    socket.on("players", syncRemoteList);
    socket.on("playerMoved", (data) => {
      const remote = remotePlayers.get(data.id);
      if (remote) {
        remote.target = data;
        const expectedType = data.mode === "foot" ? "foot" : data.vehicle;
        const currentType = remote.group.userData.kind || "car";
        if (expectedType !== currentType) {
          scene.remove(remote.group); remotePlayers.delete(data.id); remoteCreate(data);
        }
      } else remoteCreate(data);
    });
  }
  const visibility = $("roomType").value;
  const roomCode = $("roomCode").value.trim();
  if (visibility === "private" && !roomCode) { toast("برای اتاق خصوصی یک کد وارد کن."); return; }
  $("onlineMessage").textContent = "در حال اتصال...";
  socket.emit("join", {
    roomId: visibility === "public" ? "public" : roomCode,
    name: $("playerName").value.trim() || "Player",
    visibility
  });
}
function leaveOnline() {
  if (socket) socket.disconnect();
  socket = null; myId = null; currentRoom = null;
  for (const remote of remotePlayers.values()) scene.remove(remote.group);
  remotePlayers.clear();
  $("connectionDot").classList.remove("online");
  $("onlineMessage").textContent = "از اتاق خارج شدی.";
  $("copyInvite").disabled = true;
}
$("joinOnline").addEventListener("click", connectOnline);
$("leaveOnline").addEventListener("click", leaveOnline);
$("copyInvite").addEventListener("click", async () => {
  if (!inviteUrl) return;
  try { await navigator.clipboard.writeText(inviteUrl); toast("لینک دعوت کپی شد."); }
  catch { $("onlineMessage").textContent = inviteUrl; }
});
function sendNetState(now) {
  if (!socket?.connected || now - lastNet < 100) return;
  lastNet = now;
  socket.emit("state", {
    x: player.x, y: player.y, z: player.z, yaw: player.yaw, pitch: player.pitch, speed: player.speed,
    vehicle: player.vehicle, mode: player.mode, color: save.appearance.car
  });
}

function setupJoystick() {
  const joy = $("joystick"), stick = $("stick");
  let pointer = null;
  const move = (e) => {
    const rect = joy.getBoundingClientRect();
    let dx = e.clientX - (rect.left + rect.width / 2);
    let dy = e.clientY - (rect.top + rect.height / 2);
    const max = rect.width * 0.32, len = Math.hypot(dx, dy);
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    input.x = dx / max; input.y = dy / max;
    stick.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  joy.addEventListener("pointerdown", (e) => { pointer = e.pointerId; joy.setPointerCapture(pointer); move(e); });
  joy.addEventListener("pointermove", (e) => { if (e.pointerId === pointer) move(e); });
  const reset = () => { pointer = null; input.x = 0; input.y = 0; stick.style.transform = "translate(0,0)"; };
  joy.addEventListener("pointerup", reset); joy.addEventListener("pointercancel", reset); joy.addEventListener("lostpointercapture", reset);
}
function holdButton(id, key) {
  const el = $(id);
  el.addEventListener("pointerdown", (e) => { e.preventDefault(); input[key] = 1; el.setPointerCapture(e.pointerId); });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((event) => el.addEventListener(event, () => input[key] = 0));
}
setupJoystick();
holdButton("throttle", "throttle"); holdButton("brake", "brake"); holdButton("boost", "boost");
addEventListener("keydown", (e) => { keys[e.code] = true; if (["Space", "ArrowUp", "ArrowDown"].includes(e.code)) e.preventDefault(); });
addEventListener("keyup", (e) => keys[e.code] = false);
$("clutch").addEventListener("pointerdown", () => { player.clutch = true; $("clutch").classList.add("active"); });
["pointerup", "pointercancel", "pointerleave"].forEach((e) => $("clutch").addEventListener(e, () => { player.clutch = false; $("clutch").classList.remove("active"); }));
function shiftGear(delta) {
  if (save.settings.transmission !== "manual" || player.vehicle !== "car") return;
  if (!player.clutch) { toast("برای تعویض دنده ابتدا کلاچ بگیر."); return; }
  player.gear = clamp(player.gear + delta, 1, 6);
  $("gearValue").textContent = player.gear;
  saveGame();
}
$("gearUp").addEventListener("click", () => shiftGear(1));
$("gearDown").addEventListener("click", () => shiftGear(-1));

function togglePanel(id) {
  const panel = $(id);
  document.querySelectorAll(".panel").forEach((p) => {
    if (p.id !== "vehicleMenu" && p.id !== "hudEditor") p.classList.add("hidden");
  });
  panel.classList.toggle("hidden");
}
$("settingsToggle").addEventListener("click", () => togglePanel("settingsPanel"));
$("onlineToggle").addEventListener("click", () => togglePanel("onlinePanel"));
$("missionsToggle").addEventListener("click", () => { renderMissions(); togglePanel("missionsPanel"); });
$("shopToggle").addEventListener("click", () => { renderShop(); togglePanel("shopPanel"); });
$("customToggle").addEventListener("click", () => { syncCustomizationInputs(); togglePanel("customPanel"); });
document.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", () => $(button.dataset.close).classList.add("hidden")));
$("roomType").addEventListener("change", () => $("roomCodeWrap").classList.toggle("hidden", $("roomType").value !== "private"));
$("timeSelect").addEventListener("input", (e) => { time = Number(e.target.value); save.settings.time = time; setTimeOfDay(); });
$("qualitySelect").addEventListener("change", (e) => { save.settings.quality = e.target.value; setTimeOfDay(); saveGame(); });
$("seasonSelect").addEventListener("change", (e) => {
  save.settings.season = e.target.value;
  const colors = { spring: 0x78bd66, summer: 0x668d54, autumn: 0xa6682c, winter: 0xdbe7ec };
  mats.tree.color.setHex(colors[e.target.value]); setTimeOfDay(); saveGame();
});
$("weatherSelect").addEventListener("change", (e) => { save.settings.weather = e.target.value; setTimeOfDay(); saveGame(); });
$("transmissionSelect").addEventListener("change", (e) => { save.settings.transmission = e.target.value; applySettings(); saveGame(); });
$("coordsToggle").addEventListener("change", (e) => { save.settings.coords = e.target.checked; applySettings(); saveGame(); });
$("mapToggleSetting").addEventListener("change", (e) => { save.settings.map = e.target.checked; applySettings(); saveGame(); });
$("saveCustom").addEventListener("click", () => {
  save.appearance.shirt = $("shirtColor").value;
  save.appearance.pants = $("pantsColor").value;
  save.appearance.hair = $("hairColor").value;
  save.appearance.car = $("carColor").value;
  updateAppearance(); setVehicle(player.vehicle); saveGame(true); toast("ظاهر ذخیره شد.");
});
$("playerName").value = localStorage.getItem("openWorldPlayerName") || "Player";
$("playerName").addEventListener("change", () => localStorage.setItem("openWorldPlayerName", $("playerName").value.slice(0, 18)));

function initGameMusic() {
  if (!musicContext) musicContext = new (window.AudioContext || window.webkitAudioContext)();
  if (musicContext.state === "suspended") musicContext.resume();
  if (musicTimer) clearInterval(musicTimer);
  let index = 0;
  const notes = [261.63, 329.63, 392, 523.25, 392, 329.63, 293.66, 349.23];
  musicTimer = setInterval(() => {
    if (!gameMusicOn || !musicContext) return;
    const osc = musicContext.createOscillator(), gain = musicContext.createGain();
    osc.type = "sine"; osc.frequency.value = notes[index++ % notes.length];
    gain.gain.setValueAtTime(0.0001, musicContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.025, musicContext.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, musicContext.currentTime + 0.4);
    osc.connect(gain).connect(musicContext.destination); osc.start(); osc.stop(musicContext.currentTime + 0.42);
  }, 420);
}
$("gameMusicToggle").addEventListener("click", () => {
  gameMusicOn = !gameMusicOn;
  if (gameMusicOn) initGameMusic();
  $("gameMusicToggle").textContent = gameMusicOn ? "توقف موسیقی بازی" : "پخش موسیقی بازی";
});
$("musicUpload").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (uploadedAudio) { uploadedAudio.pause(); URL.revokeObjectURL(uploadedAudio.src); }
  uploadedAudio = new Audio(URL.createObjectURL(file));
  uploadedAudio.loop = true; uploadedAudio.volume = 0.45;
  userMusicOn = false; $("userMusicToggle").textContent = "پخش آهنگ شخصی";
  toast("آهنگ انتخاب شد؛ برای پخش دکمه آهنگ شخصی را بزن.");
});
$("userMusicToggle").addEventListener("click", async () => {
  if (!uploadedAudio) { toast("ابتدا یک آهنگ از گوشی انتخاب کن."); return; }
  if (userMusicOn) { uploadedAudio.pause(); userMusicOn = false; }
  else { try { await uploadedAudio.play(); userMusicOn = true; } catch { toast("مرورگر اجازه پخش نداد؛ دوباره بزن."); } }
  $("userMusicToggle").textContent = userMusicOn ? "توقف آهنگ شخصی" : "پخش آهنگ شخصی";
});

function applyHudLayout() {
  for (const id of ["joystick", "pedals", "speedPanel", "miniMap", "coords"]) {
    const el = $(id), pos = save.hud[id];
    if (!el || !pos) continue;
    if (pos.left != null) { el.style.left = `${pos.left}px`; el.style.right = "auto"; }
    if (pos.top != null) { el.style.top = `${pos.top}px`; el.style.bottom = "auto"; }
  }
}
function enableHudDragging() {
  uiEditMode = true;
  $("hudEditor").classList.remove("hidden");
  toast("کنترل موردنظر را بکش و سپس ذخیره کن.");
  const ids = ["joystick", "pedals", "speedPanel", "miniMap"];
  ids.forEach((id) => {
    const el = $(id);
    el.style.pointerEvents = "auto";
    el.onpointerdown = (e) => {
      if (!uiEditMode) return;
      dragTarget = id;
      const rect = el.getBoundingClientRect();
      dragOffset = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      el.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    el.onpointermove = (e) => {
      if (dragTarget !== id || !uiEditMode) return;
      el.style.left = `${cl(e.clientX - dragOffset.x, 0, innerWidth - el.offsetWidth)}px`;
      el.style.top = `${cl(e.clientY - dragOffset.y, 0, innerHeight - el.offsetHeight)}px`;
      el.style.right = "auto"; el.style.bottom = "auto";
    };
    el.onpointerup = el.onpointercancel = () => dragTarget = null;
  });
  $("showJoystick").checked = $("joystick").style.display !== "none";
  $("showPedals").checked = $("pedals").style.display !== "none";
}
$("hudEditToggle").addEventListener("click", enableHudDragging);
$("saveHudLayout").addEventListener("click", () => {
  for (const id of ["joystick", "pedals", "speedPanel", "miniMap"]) {
    const rect = $(id).getBoundingClientRect();
    save.hud[id] = { left: Math.round(rect.left), top: Math.round(rect.top) };
  }
  $("joystick").style.display = $("showJoystick").checked ? "" : "none";
  $("pedals").style.display = $("showPedals").checked ? "" : "none";
  uiEditMode = false; dragTarget = null;
  saveGame(true); $("hudEditor").classList.add("hidden");
});
$("resetHudLayout").addEventListener("click", () => { save.hud = {}; saveGame(true); location.reload(); });
applyHudLayout();

document.querySelectorAll(".vehicleCard").forEach((button) => button.addEventListener("click", () => {
  document.querySelectorAll(".vehicleCard").forEach((x) => x.classList.remove("selected"));
  button.classList.add("selected"); player.vehicle = button.dataset.vehicle;
}));
$("continueBtn").addEventListener("click", () => {
  started = true;
  $("vehicleMenu").classList.add("hidden");
  if (player.mode === "vehicle") setVehicle(player.vehicle);
  $("status").textContent = "آزادانه در جهان حرکت کن";
  saveGame(true);
});
const queryRoom = new URLSearchParams(location.search).get("room");
if (queryRoom) { $("roomType").value = "private"; $("roomCodeWrap").classList.remove("hidden"); $("roomCode").value = queryRoom; $("onlinePanel").classList.remove("hidden"); }

function updateHud() {
  $("coords").textContent = `X: ${player.x.toFixed(1)} · Y: ${player.y.toFixed(1)} · Z: ${player.z.toFixed(1)}`;
  $("speedValue").textContent = fmt(Math.abs(player.speed) * 3.6);
  $("gearValue").textContent = player.vehicle === "jet" ? "JET" : save.settings.transmission === "manual" ? String(player.gear) : "A";
  $("walletTop").textContent = `${fmt(save.money)} سکه`;
  $("interactButton").textContent = insideBuilding ? "خروج از ساختمان" : "ورود به ساختمان";
  $("interactButton").style.opacity = player.mode === "foot" && (insideBuilding || nearBuilding()) ? "1" : "0.55";
}
let lastFrame = performance.now(), saveAccumulator = 0, mapAccumulator = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.04, (now - lastFrame) / 1000);
  lastFrame = now;
  updatePlayer(dt);
  updateNpcs(dt);
  updateParticles(dt);
  updateCamera(dt);
  renderRemotes(dt);
  sendNetState(now);
  updateHud();
  saveAccumulator += dt; mapAccumulator += dt;
  if (mapAccumulator > 0.22) { drawMap(); mapAccumulator = 0; }
  if (saveAccumulator > 5) { saveGame(); saveAccumulator = 0; }
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
addEventListener("pagehide", () => saveGame(true));
document.addEventListener("visibilitychange", () => { if (document.hidden) saveGame(true); });

renderShop(); renderMissions(); syncCustomizationInputs();
$("walkToggle").textContent = player.mode === "foot" ? "سوار شدن" : "پیاده شدن";
if (player.mode === "foot") { vehicle.visible = false; avatar.visible = true; }
if (save.settings.quality === "low") renderer.shadowMap.enabled = false;
saveGame();
if (typeof window !== "undefined" && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}