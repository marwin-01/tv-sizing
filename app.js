import * as THREE from 'three';
import { USDZExporter } from './vendor/exporters/USDZExporter.js';

// ============================================================
//  TV Sizing – virtueller Fernseher in echter Grösse (WebXR)
// ============================================================

const IN = 0.0254;                 // 1 Zoll in Metern
const DIAG = Math.hypot(16, 9);    // Diagonale eines 16:9-Rechtecks
const PRESETS = [43, 50, 55, 65];
const PRESET_COLORS = { 43: '#ff7a7a', 50: '#ffd166', 55: '#4fd1a5', 65: '#7fb2ff' };
const STORE = 'tvsizing.v1';
// Beispielvideos: frei lizenziert, Wikimedia erlaubt das Einbinden (CORS)
const VIDEOS = {
  tv: {
    label: 'TV-Beitrag', name: 'TV-Beitrag „Hiplet“ (Voice of America, gemeinfrei)', cors: true, fallback: 'anim',
    src: 'https://upload.wikimedia.org/wikipedia/commons/f/f5/Hiplet-_When_Ballet_Meets_Hip-Hop.webm',
  },
  doku: {
    label: 'Doku', name: 'Doku „Erde aus dem All“ (NASA, gemeinfrei)', cors: true, fallback: 'anim',
    src: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a7/Earth_Day_2017_-_4K_Earth_Views_From_Space.webm/Earth_Day_2017_-_4K_Earth_Views_From_Space.webm.1080p.vp9.webm',
  },
  anim: {
    label: 'Animation', name: 'Animation „Big Buck Bunny“ (Blender Foundation, CC BY 3.0)', cors: false,
    src: './media/big-buck-bunny-1080p.mp4',
  },
};
const CONTENTS = ['tv', 'doku', 'anim', 'test', 'custom'];
const DEFAULTS = { inch: 55, depth: 4.5, gap: 2.5, bezel: 0.8, content: 'tv', compare: false, seat: 2.5, height: 1.1 };

const state = loadState();
let videoReady = false;
let loadedKey = null; // welches Video gerade im <video> steckt
if (!CONTENTS.includes(state.content)) state.content = 'tv'; // ältere Einstellungen

function loadState() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; }
  catch { return { ...DEFAULTS }; }
}
function saveState() {
  try {
    localStorage.setItem(STORE, JSON.stringify(state));
  } catch { /* privater Modus o.ä. */ }
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmtIn = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const cm = (m) => (m * 100).toFixed(1);
const m2 = (m) => m.toFixed(2);

function dims(inch = state.inch) {
  const d = inch * IN;
  const w = d * 16 / DIAG, h = d * 9 / DIAG;
  const b = state.bezel / 100;
  return { w, h, ow: w + 2 * b, oh: h + 2 * b, depth: state.depth / 100, gap: state.gap / 100 };
}
// Empfohlene Diagonale für einen horizontalen Sichtwinkel (Grad) bei Abstand d (m)
function inchForAngle(d, deg) {
  const w = 2 * d * Math.tan(THREE.MathUtils.degToRad(deg / 2));
  return w * DIAG / 16 / IN;
}
function angleFor(w, d) { return THREE.MathUtils.radToDeg(2 * Math.atan(w / 2 / d)); }

// ============================================================
//  Renderer, Szene, Licht
// ============================================================
const canvas = document.getElementById('preview');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');

const scene = new THREE.Scene();
const previewBg = new THREE.Color(0x1a1c21);
scene.background = previewBg;

scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(1.5, 3, 2.5);
scene.add(sun);

const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 50);
camera.rotation.order = 'YXZ';

// ---------- Vorschau-Raum (nur am Bildschirm sichtbar) ----------
const room = new THREE.Group();
{
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10),
    new THREE.MeshStandardMaterial({ color: 0x6b5a48, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = 5;
  room.add(floor);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.8),
    new THREE.MeshStandardMaterial({ color: 0xd9d4cc, roughness: 1 }));
  wall.position.y = 1.4;
  room.add(wall);
  // Sideboard als Grössenreferenz (160 × 50 × 40 cm)
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 0.4),
    new THREE.MeshStandardMaterial({ color: 0x3b3f46, roughness: 0.7 }));
  board.position.set(0, 0.25, 0.2);
  room.add(board);
}
scene.add(room);

// ============================================================
//  Bildinhalte: Demo-Animation, Testbild, Video
// ============================================================
const CW = 1280, CH = 720;

const demoCanvas = document.createElement('canvas');
demoCanvas.width = CW; demoCanvas.height = CH;
const demoCtx = demoCanvas.getContext('2d');
const demoTex = new THREE.CanvasTexture(demoCanvas);
demoTex.colorSpace = THREE.SRGBColorSpace;

const testCanvas = document.createElement('canvas');
testCanvas.width = CW; testCanvas.height = CH;
const testCtx = testCanvas.getContext('2d');
const testTex = new THREE.CanvasTexture(testCanvas);
testTex.colorSpace = THREE.SRGBColorSpace;

const video = document.getElementById('video');
const videoTex = new THREE.VideoTexture(video);
videoTex.colorSpace = THREE.SRGBColorSpace;

let lastDemoDraw = 0;
function drawDemo(t) {
  const g = demoCtx;
  const s = t / 1000;
  // Himmel
  const k = (Math.sin(s * 0.08) + 1) / 2;
  const sky = g.createLinearGradient(0, 0, 0, CH);
  sky.addColorStop(0, `hsl(${225 - k * 15}, 60%, ${22 + k * 18}%)`);
  sky.addColorStop(0.65, `hsl(${25 + k * 10}, 85%, ${58 + k * 8}%)`);
  sky.addColorStop(1, `hsl(${35}, 90%, 70%)`);
  g.fillStyle = sky; g.fillRect(0, 0, CW, CH);
  // Sonne
  const sx = CW * 0.5 + Math.sin(s * 0.05) * 300, sy = CH * 0.5 - k * 120;
  const sunG = g.createRadialGradient(sx, sy, 10, sx, sy, 160);
  sunG.addColorStop(0, 'rgba(255,245,210,1)');
  sunG.addColorStop(0.3, 'rgba(255,210,140,0.9)');
  sunG.addColorStop(1, 'rgba(255,170,90,0)');
  g.fillStyle = sunG; g.beginPath(); g.arc(sx, sy, 160, 0, Math.PI * 2); g.fill();
  // Wolken
  g.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 6; i++) {
    const cx = ((i * 260 + s * (18 + i * 6)) % (CW + 400)) - 200;
    const cy = 90 + (i % 3) * 60;
    g.beginPath();
    g.ellipse(cx, cy, 110, 26, 0, 0, Math.PI * 2);
    g.ellipse(cx + 60, cy - 14, 70, 22, 0, 0, Math.PI * 2);
    g.fill();
  }
  // Hügel in drei Ebenen
  const layers = [
    { base: 0.62, amp: 40, f: 0.006, sp: 12, c: '#5b3f6b' },
    { base: 0.72, amp: 34, f: 0.009, sp: 30, c: '#3a2c55' },
    { base: 0.84, amp: 26, f: 0.013, sp: 70, c: '#1d1730' },
  ];
  for (const L of layers) {
    g.fillStyle = L.c; g.beginPath(); g.moveTo(0, CH);
    for (let x = 0; x <= CW; x += 8) {
      const xx = x + s * L.sp;
      g.lineTo(x, CH * L.base + Math.sin(xx * L.f) * L.amp + Math.sin(xx * L.f * 2.7) * L.amp * 0.35);
    }
    g.lineTo(CW, CH); g.closePath(); g.fill();
  }
  // Bauchbinde wie im TV – gut, um Textgrösse zu beurteilen
  g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, CH - 92, CW, 92);
  g.fillStyle = '#4fd1a5'; g.fillRect(0, CH - 92, 10, 92);
  g.fillStyle = '#fff'; g.font = '600 38px system-ui, sans-serif'; g.textBaseline = 'middle';
  g.fillText(`TV Sizing  ·  ${fmtIn(state.inch)} Zoll`, 36, CH - 58);
  g.font = '26px system-ui, sans-serif'; g.fillStyle = 'rgba(255,255,255,0.8)';
  g.fillText('So gross wirkt normaler TV-Text auf diesem Gerät', 36, CH - 24);
  const now = new Date();
  g.font = '600 38px system-ui, sans-serif'; g.textAlign = 'right'; g.fillStyle = '#fff';
  g.fillText(now.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }), CW - 36, CH - 46);
  g.textAlign = 'left';
  demoTex.needsUpdate = true;
}

function drawTest() {
  const g = testCtx;
  g.fillStyle = '#000'; g.fillRect(0, 0, CW, CH);
  const bars = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
  const bw = CW / bars.length;
  bars.forEach((c, i) => { g.fillStyle = c; g.fillRect(i * bw, 0, bw + 1, CH * 0.55); });
  for (let i = 0; i < 11; i++) {
    const v = Math.round(i * 25.5);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(i * CW / 11, CH * 0.55, CW / 11 + 1, CH * 0.12);
  }
  // Gitter + Kreis
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2;
  for (let x = 0; x <= CW; x += CW / 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, CH); g.stroke(); }
  for (let y = 0; y <= CH; y += CH / 9) { g.beginPath(); g.moveTo(0, y); g.lineTo(CW, y); g.stroke(); }
  g.strokeStyle = '#fff'; g.lineWidth = 4;
  g.beginPath(); g.arc(CW / 2, CH / 2, CH * 0.42, 0, Math.PI * 2); g.stroke();
  g.strokeRect(2, 2, CW - 4, CH - 4);
  // Mittiges Label
  const d = dims();
  g.fillStyle = 'rgba(0,0,0,0.8)'; g.fillRect(CW / 2 - 330, CH / 2 - 70, 660, 140);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 64px system-ui, sans-serif';
  g.fillText(`${fmtIn(state.inch)}″`, CW / 2, CH / 2 - 22);
  g.font = '32px system-ui, sans-serif';
  g.fillText(`${cm(d.w)} × ${cm(d.h)} cm Bildfläche`, CW / 2, CH / 2 + 36);
  // Untertitel-Proben
  const subs = [[26, 'Untertitel klein'], [36, 'Untertitel normal'], [48, 'Untertitel gross']];
  let y = CH * 0.74;
  for (const [px, txt] of subs) {
    g.font = `600 ${px}px system-ui, sans-serif`;
    g.lineWidth = px / 7; g.strokeStyle = '#000'; g.strokeText(`${txt} (${px} px bei 720p)`, CW / 2, y);
    g.fillStyle = '#fff'; g.fillText(`${txt} (${px} px bei 720p)`, CW / 2, y);
    y += px + 22;
  }
  g.textAlign = 'left';
  testTex.needsUpdate = true;
}

function currentTexture() {
  if (state.content === 'test') return testTex;
  if (videoReady && loadedKey === state.content) return videoTex;
  return demoTex; // Platzhalter, solange das Video lädt
}
const showingVideo = () => currentTexture() === videoTex;

// ============================================================
//  Fernseher-Modell
// ============================================================
// Ursprung der Gruppe = Punkt auf der Wand (Bildmitte), +Z zeigt von der Wand in den Raum.
const tv = new THREE.Group();
scene.add(tv);
const tvParts = new THREE.Group();
tv.add(tvParts);

const frameMat = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.35, metalness: 0.25 });
const mountMat = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.6, metalness: 0.4 });
const blackMat = new THREE.MeshBasicMaterial({ color: 0x050506 });
const contentMat = new THREE.MeshBasicMaterial({ map: demoTex, toneMapped: false });
const contentPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), contentMat);

const labelTextures = {};
function labelTexture(text, color) {
  const key = text + color;
  if (labelTextures[key]) return labelTextures[key];
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0.7)'; roundRect(g, 4, 4, 248, 88, 20); g.fill();
  g.fillStyle = color; g.font = '700 56px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 52);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return (labelTextures[key] = t);
}

function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.geometry && o !== contentPlane) o.geometry.dispose();
    if (o.material && o.material.userData.temp) o.material.dispose();
  });
}

function buildTV() {
  disposeTree(tvParts);
  tvParts.clear();
  const d = dims();
  const front = d.gap + d.depth;

  if (d.gap > 0.002) {
    const mount = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.4, d.ow * 0.35), Math.min(0.3, d.oh * 0.4), d.gap), mountMat);
    mount.position.z = d.gap / 2;
    tvParts.add(mount);
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(d.ow, d.oh, d.depth), frameMat);
  body.position.z = d.gap + d.depth / 2;
  tvParts.add(body);

  const black = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.h), blackMat);
  black.position.z = front + 0.0008;
  tvParts.add(black);

  contentPlane.position.z = front + 0.0016;
  tvParts.add(contentPlane);
  fitContent();

  if (state.compare) {
    for (const p of PRESETS) {
      if (Math.abs(p - state.inch) < 0.25) continue;
      const pd = dims(p);
      const color = PRESET_COLORS[p];
      const pts = [
        new THREE.Vector3(-pd.ow / 2, -pd.oh / 2, 0), new THREE.Vector3(pd.ow / 2, -pd.oh / 2, 0),
        new THREE.Vector3(pd.ow / 2, pd.oh / 2, 0), new THREE.Vector3(-pd.ow / 2, pd.oh / 2, 0),
      ];
      const lineMat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: false });
      lineMat.userData.temp = true;
      const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), lineMat);
      line.position.z = front + 0.004;
      line.renderOrder = 5;
      tvParts.add(line);
      const lblMat = new THREE.MeshBasicMaterial({ map: labelTexture(`${p}″`, color), transparent: true, depthTest: false });
      lblMat.userData.temp = true;
      const lbl = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.0375), lblMat);
      lbl.position.set(-pd.ow / 2 + 0.06, pd.oh / 2 + 0.028, front + 0.005);
      lbl.renderOrder = 6;
      tvParts.add(lbl);
    }
  }
}

let fitKey = '';
function fitContent() {
  const d = dims();
  let cw = d.w, ch = d.h;
  if (showingVideo() && video.videoWidth) {
    const a = video.videoWidth / video.videoHeight;
    if (a > 16 / 9) ch = d.w / a; else cw = d.h * a;
  }
  contentPlane.scale.set(cw, ch, 1);
  fitKey = `${state.inch}|${state.bezel}|${state.content}|${video.videoWidth}x${video.videoHeight}`;
}

function applyContent() {
  contentMat.map = currentTexture();
  contentMat.needsUpdate = true;
  fitContent();
  if (showingVideo()) video.play().catch(() => {});
  else video.pause();
}

// ============================================================
//  Bildschirm-Vorschau
// ============================================================
let lookYaw = 0, lookPitch = 0;
function placePreview() {
  tv.position.set(0, state.height, 0);
  tv.rotation.set(0, 0, 0);
  const eye = 1.15; // Augenhöhe sitzend
  camera.position.set(0, eye, state.seat);
  const basePitch = Math.atan2(state.height - eye, state.seat);
  camera.rotation.set(basePitch + lookPitch, lookYaw, 0);
}

function resizePreview() {
  const r = canvas.getBoundingClientRect();
  if (!r.width) return;
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / r.height;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resizePreview);

{
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw: lookYaw, pitch: lookPitch }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    lookYaw = clamp(drag.yaw + (e.clientX - drag.x) * 0.004, -1.2, 1.2);
    lookPitch = clamp(drag.pitch + (e.clientY - drag.y) * 0.004, -0.8, 0.8);
  });
  const end = () => { drag = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}

// ============================================================
//  DOM-Oberfläche
// ============================================================
const $ = (id) => document.getElementById(id);
const presetsEl = $('presets');
for (const p of PRESETS) {
  const b = document.createElement('button');
  b.textContent = `${p}″`; b.dataset.inch = p;
  b.addEventListener('click', () => setState({ inch: p }));
  presetsEl.appendChild(b);
}
document.querySelectorAll('[data-step=inch]').forEach((b) =>
  b.addEventListener('click', () => setState({ inch: clamp(state.inch + Number(b.dataset.d), 20, 120) })));
$('inch').addEventListener('change', (e) => {
  const v = parseFloat(e.target.value);
  if (!Number.isNaN(v)) setState({ inch: clamp(Math.round(v * 2) / 2, 20, 120) });
});
for (const key of ['depth', 'gap', 'bezel', 'seat', 'height']) {
  $(key).addEventListener('input', (e) => setState({ [key]: parseFloat(e.target.value) }));
}
document.querySelectorAll('[data-content]').forEach((b) =>
  b.addEventListener('click', () => selectContent(b.dataset.content)));
$('compareBtn').addEventListener('click', () => setState({ compare: !state.compare }));

$('videoFile').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  loadVideo('custom', URL.createObjectURL(f), f.name, false);
});
$('loadUrl').addEventListener('click', () => {
  const url = $('videoUrl').value.trim();
  if (!url) return;
  loadVideo('custom', url, url.split('/').pop(), true);
});

function selectContent(key) {
  if (key === 'custom' && loadedKey !== 'custom') { $('videoFile').click(); return; }
  setState({ content: key });
  if (VIDEOS[key] && loadedKey !== key) loadVideo(key, VIDEOS[key].src, VIDEOS[key].name, VIDEOS[key].cors);
}

function loadVideo(key, src, name, cors) {
  videoReady = false;
  loadedKey = null;
  if (key === 'custom') state.content = 'custom';
  applyContent();
  $('fileName').textContent = `Lade ${name} …`;
  if (cors) video.setAttribute('crossorigin', 'anonymous'); else video.removeAttribute('crossorigin');
  video.src = src;
  video.load();
  video.onloadeddata = () => {
    videoReady = true;
    loadedKey = key;
    $('fileName').textContent = `${name} · ${video.videoWidth}×${video.videoHeight}`;
    setState({ content: state.content });
  };
  video.onerror = () => {
    const fb = VIDEOS[key] && VIDEOS[key].fallback;
    if (fb && state.content === key) {
      $('fileName').textContent = `${VIDEOS[key].label} nicht erreichbar – zeige ${VIDEOS[fb].label}.`;
      selectContent(fb);
    } else {
      $('fileName').textContent = 'Video konnte nicht geladen werden (Format oder CORS).';
    }
  };
}

function updateDOM() {
  presetsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.inch) === state.inch));
  if (document.activeElement !== $('inch')) $('inch').value = state.inch;
  $('depth').value = state.depth; $('depthVal').textContent = `${state.depth.toFixed(1)} cm`;
  $('gap').value = state.gap; $('gapVal').textContent = `${state.gap.toFixed(1)} cm`;
  $('bezel').value = state.bezel; $('bezelVal').textContent = `${state.bezel.toFixed(1)} cm`;
  $('seat').value = state.seat; $('seatVal').textContent = `${state.seat.toFixed(1)} m`;
  $('height').value = state.height; $('heightVal').textContent = `${state.height.toFixed(2)} m`;
  document.querySelectorAll('[data-content]').forEach((b) => b.classList.toggle('on', b.dataset.content === state.content));
  $('compareBtn').classList.toggle('on', state.compare);

  const d = dims();
  $('readout').innerHTML =
    `<b>${fmtIn(state.inch)}″</b> · ${cm(d.w)} × ${cm(d.h)} cm Bildfläche` +
    `<div>Aussenmass ${cm(d.ow)} × ${cm(d.oh)} cm · steht ${cm(d.depth + d.gap)} cm von der Wand ab</div>`;
  const ang = angleFor(d.w, state.seat);
  $('angleInfo').textContent =
    `Bei ${state.seat.toFixed(1)} m Abstand füllt der ${fmtIn(state.inch)}″ etwa ${ang.toFixed(0)}° deines Blickfelds. ` +
    `Für 30–40° (übliche Empfehlung) wären ${Math.round(inchForAngle(state.seat, 30))}–${Math.round(inchForAngle(state.seat, 40))}″ ideal. ` +
    `Unterkante ${m2(state.height - d.oh / 2)} m über Boden.`;
}

let lastInch = state.inch;
function setState(patch) {
  const prevContent = state.content;
  Object.assign(state, patch);
  buildTV();
  if (state.content !== prevContent || 'content' in patch) applyContent();
  if (state.inch !== lastInch || 'bezel' in patch) { drawTest(); lastInch = state.inch; }
  saveState();
  updateDOM();
  panelDirty = true;
}

// ============================================================
//  XR: Menü-Panel in der Brille
// ============================================================
const PW = 1024, PH = 1184;
const panelCanvas = document.createElement('canvas');
panelCanvas.width = PW; panelCanvas.height = PH;
const pg = panelCanvas.getContext('2d');
const panelTex = new THREE.CanvasTexture(panelCanvas);
panelTex.colorSpace = THREE.SRGBColorSpace;
const PANEL_W = 0.27;
const panel = new THREE.Mesh(
  new THREE.PlaneGeometry(PANEL_W, PANEL_W * PH / PW),
  new THREE.MeshBasicMaterial({ map: panelTex, transparent: true, toneMapped: false }));
panel.renderOrder = 10;
let panelButtons = [];
let panelDirty = true;
let lastPanelDraw = 0;
const hovered = new Set();

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function drawPanel() {
  const g = pg;
  panelButtons = [];
  g.clearRect(0, 0, PW, PH);
  g.fillStyle = 'rgba(16,18,23,0.94)'; roundRect(g, 0, 0, PW, PH, 40); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 3; roundRect(g, 2, 2, PW - 4, PH - 4, 38); g.stroke();
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';

  const X = 36;
  g.fillStyle = '#fff'; g.font = '700 46px system-ui, sans-serif';
  g.fillText('TV Sizing', X, 74);

  // Statuszeile
  let status, sc = '#9095a1';
  if (xr.placing) {
    if (xr.wallHit) { status = 'Wand erkannt – Trigger drücken zum Platzieren'; sc = '#4fd1a5'; }
    else if (xr.noHitSince && performance.now() - xr.noHitSince > 3000) { status = 'Keine Wand gefunden – Raumeinrichtung prüfen oder „Vor mich“'; sc = '#f2b84b'; }
    else { status = 'Mit dem rechten Controller auf eine Wand zielen'; }
  } else if (xr.placed) { status = 'Platziert – rechter Stick verschiebt den TV'; }
  else { status = '„Platzieren“ wählen, um den TV aufzuhängen'; }
  g.fillStyle = sc; g.font = '30px system-ui, sans-serif';
  g.fillText(status, X, 120);

  // Messwerte
  const d = dims();
  g.fillStyle = '#fff'; g.font = '700 44px system-ui, sans-serif';
  g.fillText(`${fmtIn(state.inch)}″   ${cm(d.w)} × ${cm(d.h)} cm`, X, 184);
  g.fillStyle = '#c4c8d0'; g.font = '30px system-ui, sans-serif';
  g.fillText(`Aussen ${cm(d.ow)} × ${cm(d.oh)} cm · steht ${cm(d.depth + d.gap)} cm ab`, X, 228);
  if (xr.placed) {
    g.fillText(`Bildmitte ${m2(tv.position.y)} m · Unterkante ${m2(tv.position.y - d.oh / 2)} m über Boden`, X, 268);
    if (xr.dist) {
      const ang = angleFor(d.w, xr.dist);
      g.fillText(`Abstand ${m2(xr.dist)} m · ${ang.toFixed(0)}° · empfohlen ${Math.round(inchForAngle(xr.dist, 30))}–${Math.round(inchForAngle(xr.dist, 40))}″`, X, 308);
    }
  } else {
    g.fillStyle = '#6c717c';
    g.fillText('Höhe und Abstand erscheinen nach dem Platzieren', X, 268);
  }

  // Knopf-Reihen
  let y = 340;
  const RH = 84, GAP = 14, LABEL_W = 250;
  const row = (label, items) => {
    let x0 = X;
    if (label) {
      g.fillStyle = '#9095a1'; g.font = '30px system-ui, sans-serif'; g.textBaseline = 'middle';
      label.split('\n').forEach((l, i, a) => g.fillText(l, X, y + RH / 2 + (i - (a.length - 1) / 2) * 34));
      g.textBaseline = 'alphabetic';
      x0 = X + LABEL_W;
    }
    const totalW = PW - X - x0;
    const bw = (totalW - GAP * (items.length - 1)) / items.length;
    items.forEach((it, i) => button(it, x0 + i * (bw + GAP), y, bw, RH));
    y += RH + GAP + 4;
  };

  const sizeItems = PRESETS.map((p) => ({ id: `size:${p}`, label: `${p}″`, active: state.inch === p, color: state.compare ? PRESET_COLORS[p] : null }));
  row('Grösse', sizeItems);
  row('Feiner', [
    { id: 'inch:-5', label: '−5″' }, { id: 'inch:-1', label: '−1″' },
    { id: 'inch:1', label: '+1″' }, { id: 'inch:5', label: '+5″' }]);
  row(`Dicke\n${state.depth.toFixed(1)} cm`, [{ id: 'depth:-0.5', label: '−' }, { id: 'depth:0.5', label: '+' }]);
  row(`Halterung\n${state.gap.toFixed(1)} cm`, [{ id: 'gap:-0.5', label: '−' }, { id: 'gap:0.5', label: '+' }]);
  row('Höhe', [
    { id: 'move:-0.05', label: '−5 cm', disabled: !xr.placed }, { id: 'move:-0.01', label: '−1 cm', disabled: !xr.placed },
    { id: 'move:0.01', label: '+1 cm', disabled: !xr.placed }, { id: 'move:0.05', label: '+5 cm', disabled: !xr.placed }]);
  row(null, [
    ...['tv', 'doku', 'anim'].map((k) => ({ id: `content:${k}`, label: VIDEOS[k].label, active: state.content === k })),
    { id: 'content:test', label: 'Testbild', active: state.content === 'test' }]);
  row(null, [
    { id: 'place', label: xr.placing ? 'Platzieren …' : 'Platzieren', active: xr.placing },
    { id: 'front', label: 'Vor mich' },
    { id: 'compare', label: 'Vergleich', active: state.compare }]);
  row(null, [
    { id: 'sound', label: video.muted ? 'Ton aus' : 'Ton an', active: !video.muted, disabled: !showingVideo() },
    { id: 'pin', label: xr.panelMode === 'hand' ? 'Menü fixieren' : 'Menü an Hand' },
    { id: 'exit', label: 'Beenden' }]);

  panelTex.needsUpdate = true;
  panelDirty = false;
  lastPanelDraw = performance.now();
}

function button(it, x, y, w, h) {
  const g = pg;
  const hov = hovered.has(it.id) && !it.disabled;
  g.fillStyle = it.active ? '#4fd1a5' : hov ? '#3a3f4a' : '#262a32';
  if (it.disabled) g.fillStyle = '#1c1f25';
  roundRect(g, x, y, w, h, 18); g.fill();
  if (hov) { g.strokeStyle = '#4fd1a5'; g.lineWidth = 4; roundRect(g, x + 2, y + 2, w - 4, h - 4, 16); g.stroke(); }
  if (it.color && !it.active) { g.fillStyle = it.color; g.fillRect(x + 16, y + h - 12, w - 32, 5); }
  g.fillStyle = it.active ? '#062a1f' : it.disabled ? '#4c515c' : '#e9eaee';
  g.font = '600 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(it.label, x + w / 2, y + h / 2 + 2);
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  panelButtons.push({ ...it, x, y, w, h });
}

function panelButtonAt(uv) {
  const px = uv.x * PW, py = (1 - uv.y) * PH;
  return panelButtons.find((b) => !b.disabled && px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) || null;
}

function onPanelClick(id) {
  const [cmd, arg] = id.split(':');
  const n = parseFloat(arg);
  switch (cmd) {
    case 'size': setState({ inch: n }); break;
    case 'inch': setState({ inch: clamp(state.inch + n, 20, 120) }); break;
    case 'depth': setState({ depth: clamp(+(state.depth + n).toFixed(1), 1, 15) }); break;
    case 'gap': setState({ gap: clamp(+(state.gap + n).toFixed(1), 0, 15) }); break;
    case 'move': if (xr.placed) tv.position.y = clamp(tv.position.y + n, 0.1, 3); break;
    case 'content':
      selectContent(arg);
      break;
    case 'place': xr.placing = !xr.placing; break;
    case 'front': placeInFront(); break;
    case 'compare': setState({ compare: !state.compare }); break;
    case 'sound':
      video.muted = !video.muted;
      video.play().catch(() => {});
      break;
    case 'pin': togglePanelMode(); break;
    case 'exit': renderer.xr.getSession()?.end(); break;
  }
  panelDirty = true;
}

// ============================================================
//  XR: Session, Controller, Hit-Test
// ============================================================
const xr = {
  placing: true, placed: false, wallHit: false, noHitSince: 0,
  hitSource: null, hitCtrl: null, panelMode: 'hand', leftGrip: null,
  dist: 0, startedAt: 0, lastSizeStep: 0,
};

// Zielring an der Wand
const reticle = new THREE.Mesh(
  new THREE.RingGeometry(0.035, 0.05, 40),
  new THREE.MeshBasicMaterial({ color: 0x4fd1a5, transparent: true, opacity: 0.95, depthTest: false }));
reticle.renderOrder = 8;
reticle.visible = false;
scene.add(reticle);

const raycaster = new THREE.Raycaster();
const tmpM = new THREE.Matrix4();
const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const hitPos = new THREE.Vector3();
const hitNormal = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);

const controllers = [0, 1].map((i) => {
  const c = renderer.xr.getController(i);
  const grip = renderer.xr.getControllerGrip(i);
  c.userData = { source: null, hoverId: null, rayLen: 2, prev: [] };
  const rayGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
  const ray = new THREE.Line(rayGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7 }));
  ray.name = 'ray';
  c.add(ray);
  c.addEventListener('connected', (e) => onConnected(c, grip, e.data));
  c.addEventListener('disconnected', () => onDisconnected(c, grip));
  c.addEventListener('select', () => onSelect(c));
  scene.add(c); scene.add(grip);
  c.visible = false;
  return { c, grip };
});

function onConnected(c, grip, source) {
  c.userData.source = source;
  c.visible = true;
  const session = renderer.xr.getSession();
  if (source.handedness === 'left') {
    xr.leftGrip = grip;
    if (xr.panelMode === 'hand') attachPanelToHand();
  } else if (!xr.hitSource && session) {
    session.requestHitTestSource({ space: source.targetRaySpace }).then((hs) => {
      xr.hitSource = hs; xr.hitCtrl = c;
    }).catch((err) => console.warn('Hit-Test nicht verfügbar', err));
  }
}

function onDisconnected(c, grip) {
  if (xr.hitCtrl === c) { xr.hitSource?.cancel(); xr.hitSource = null; xr.hitCtrl = null; }
  if (xr.leftGrip === grip) {
    xr.leftGrip = null;
    if (panel.parent === grip) { scene.attach(panel); }
  }
  c.userData.source = null;
  c.visible = false;
}

function onSelect(c) {
  if (c.userData.hoverId) { onPanelClick(c.userData.hoverId); return; }
  if (c === xr.hitCtrl && xr.placing && xr.wallHit) {
    xr.placing = false;
    xr.placed = true;
    panelDirty = true;
  }
}

function attachPanelToHand() {
  if (!xr.leftGrip) return;
  xr.leftGrip.add(panel);
  panel.position.set(0, 0.2, -0.03);
  panel.rotation.set(-0.45, 0, 0);
  panel.visible = true;
}

function placePanelInFront() {
  const cam = renderer.xr.getCamera();
  cam.getWorldPosition(tmpV);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(tmpQ));
  fwd.y = 0; fwd.normalize();
  scene.attach(panel);
  panel.position.copy(tmpV).addScaledVector(fwd, 0.5);
  panel.position.y -= 0.15;
  panel.lookAt(tmpV.x, panel.position.y, tmpV.z);
  panel.visible = true;
}

function togglePanelMode() {
  if (xr.panelMode === 'hand') {
    xr.panelMode = 'world';
    scene.attach(panel); // bleibt dort stehen, wo es gerade ist
  } else {
    xr.panelMode = 'hand';
    if (xr.leftGrip) attachPanelToHand(); else placePanelInFront();
  }
}

function placeAt(pos, normal) {
  tv.position.copy(pos);
  tv.rotation.set(0, Math.atan2(normal.x, normal.z), 0); // senkrecht, Front zeigt in den Raum
  tv.visible = true;
}

function placeInFront() {
  const cam = renderer.xr.getCamera();
  cam.getWorldPosition(tmpV);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(tmpQ));
  fwd.y = 0; fwd.normalize();
  const pos = tmpV.clone().addScaledVector(fwd, 2.5);
  pos.y = state.height;
  placeAt(pos, fwd.clone().negate());
  xr.placing = false;
  xr.placed = true;
  panelDirty = true;
}

// Gamepad-Eingaben (Sticks und Tasten)
function handleGamepads(dt, now) {
  for (const { c } of controllers) {
    const src = c.userData.source;
    const gp = src && src.gamepad;
    if (!gp) continue;
    const pressed = gp.buttons.map((b) => b.pressed);
    const prev = c.userData.prev;
    const edge = (i) => pressed[i] && !prev[i];
    const ax = gp.axes[2] || 0, ay = gp.axes[3] || 0;

    if (src.handedness === 'left') {
      if (edge(4)) panel.visible = !panel.visible;                // X: Menü ein/aus
      if (Math.abs(ay) > 0.6 && now - xr.lastSizeStep > 180) {    // Stick: Grösse
        setState({ inch: clamp(Math.round(state.inch) + (ay < 0 ? 1 : -1), 20, 120) });
        xr.lastSizeStep = now;
      }
    } else {
      if (edge(4)) { xr.placing = !xr.placing; panelDirty = true; } // A: Platzieren
      if (xr.placed && !xr.placing) {
        const dz = (v) => (Math.abs(v) < 0.15 ? 0 : Math.sign(v) * (Math.abs(v) - 0.15) / 0.85);
        const mx = dz(ax), my = dz(ay);
        if (mx || my) {
          const speed = 0.35; // m/s bei Vollausschlag, quadratisch für Feinkontrolle
          const right = new THREE.Vector3(1, 0, 0).applyQuaternion(tv.quaternion);
          tv.position.addScaledVector(right, mx * Math.abs(mx) * speed * dt);
          tv.position.y = clamp(tv.position.y - my * Math.abs(my) * speed * dt, 0.1, 3);
        }
      }
    }
    c.userData.prev = pressed;
  }
}

function xrFrame(time, frame) {
  const now = performance.now();
  const dt = Math.min(0.05, (now - (xr.lastT || now)) / 1000);
  xr.lastT = now;
  const refSpace = renderer.xr.getReferenceSpace();
  scene.updateMatrixWorld(true);

  // Kein linker Controller (z.B. Handtracking)? Menü frei vor den Nutzer stellen.
  if (!panel.parent && now - xr.startedAt > 1500) placePanelInFront();

  // Controller-Strahlen gegen das Menü testen
  hovered.clear();
  for (const { c } of controllers) {
    c.userData.hoverId = null;
    c.userData.rayLen = 2;
    c.userData.onPanel = false;
    if (!c.userData.source || !panel.visible || !panel.parent) continue;
    if (panel.parent === xr.leftGrip && c.userData.source.handedness === 'left') continue;
    tmpM.identity().extractRotation(c.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(c.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tmpM);
    const hit = raycaster.intersectObject(panel, false)[0];
    if (hit && hit.uv) {
      c.userData.rayLen = hit.distance;
      const b = panelButtonAt(hit.uv);
      if (b) { c.userData.hoverId = b.id; hovered.add(b.id); }
      c.userData.onPanel = true;
    } else c.userData.onPanel = false;
  }
  const hoverKey = [...hovered].join(',');
  if (hoverKey !== xr.hoverKey) { xr.hoverKey = hoverKey; panelDirty = true; }

  // Wand suchen. Der Hit-Test liefert nur die Wand-Ebene (Punkt + Normale); die Position
  // rechnen wir jedes Frame selbst aus dem Controller-Strahl. Das ist verzögerungsfrei
  // und zittert nicht, weil die Ebene nur bei echtem Wandwechsel ersetzt wird.
  const wasWall = xr.wallHit;
  xr.wallHit = false;
  reticle.visible = false;
  if (xr.placing && xr.hitCtrl && !xr.hitCtrl.userData.onPanel) {
    const c = xr.hitCtrl;
    tmpM.identity().extractRotation(c.matrixWorld);
    const origin = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld);
    const dir = new THREE.Vector3(0, 0, -1).applyMatrix4(tmpM);

    const results = xr.hitSource ? frame.getHitTestResults(xr.hitSource) : [];
    const pose = results.length ? results[0].getPose(refSpace) : null;
    let badHit = null;
    if (pose) {
      xr.noHitSince = 0;
      tmpM.fromArray(pose.transform.matrix);
      hitPos.setFromMatrixPosition(tmpM);
      const e = tmpM.elements;
      hitNormal.set(e[4], e[5], e[6]).normalize(); // Y-Achse der Trefferpose = Flächennormale
      if (hitNormal.dot(tmpV.copy(origin).sub(hitPos)) < 0) hitNormal.negate();
      if (Math.abs(hitNormal.y) < 0.35) {
        const n = hitNormal.clone().setY(0).normalize();
        const P = xr.plane;
        const offset = P ? Math.abs(tmpV.copy(hitPos).sub(P.p).dot(P.n)) : Infinity;
        if (!P || n.angleTo(P.n) > 0.14 || offset > 0.06) xr.plane = { p: hitPos.clone(), n };
        xr.planeSeen = now;
      } else {
        badHit = { pos: hitPos.clone(), n: hitNormal.clone() };
        xr.plane = null; // zielt auf Boden/Decke/Möbel
      }
    } else if (!xr.noHitSince) xr.noHitSince = now;

    const P = xr.plane;
    if (P && now - xr.planeSeen < 600) {
      const denom = dir.dot(P.n);
      if (denom < -0.05) {
        const t = tmpV.copy(P.p).sub(origin).dot(P.n) / denom;
        if (t > 0.1 && t < 10) {
          const pos = origin.clone().addScaledVector(dir, t);
          xr.wallHit = true;
          reticle.visible = true;
          reticle.position.copy(pos).addScaledVector(P.n, 0.003);
          reticle.quaternion.setFromUnitVectors(Z, P.n);
          reticle.material.color.set(0x4fd1a5);
          c.userData.rayLen = t;
          placeAt(pos, P.n); // TV folgt live dem Zielpunkt
        }
      }
    } else if (badHit) {
      reticle.visible = true;
      reticle.position.copy(badHit.pos).addScaledVector(badHit.n, 0.003);
      reticle.quaternion.setFromUnitVectors(Z, badHit.n);
      reticle.material.color.set(0xff6b6b);
      c.userData.rayLen = origin.distanceTo(badHit.pos);
    }
  }
  if (wasWall !== xr.wallHit) panelDirty = true;

  for (const { c } of controllers) {
    const ray = c.getObjectByName('ray');
    if (ray) ray.scale.z = c.userData.rayLen;
  }

  handleGamepads(dt, now);

  // Abstand Kopf → Bildmitte
  const vp = frame.getViewerPose(refSpace);
  if (vp && xr.placed) {
    const p = vp.transform.position;
    const center = new THREE.Vector3(0, 0, state.gap / 100 + state.depth / 100).applyMatrix4(tv.matrixWorld);
    xr.dist = Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z);
  }

  if (!panelDirty && now - lastPanelDraw > 500) {
    const key = `${xr.placed}|${tv.position.y.toFixed(2)}|${Math.round(xr.dist * 20)}|${xr.noHitSince && now - xr.noHitSince > 3000}|${video.muted}|${showingVideo()}`;
    if (key !== xr.panelKey) { xr.panelKey = key; panelDirty = true; }
  }
  if (panelDirty) drawPanel();
}

async function startAR() {
  try {
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test', 'local-floor'],
      optionalFeatures: ['hand-tracking', 'plane-detection'],
    });
    if (showingVideo()) video.play().catch(() => {});
    Object.assign(xr, { placing: true, placed: false, wallHit: false, noHitSince: 0, panelMode: 'hand', dist: 0, startedAt: performance.now(), lastT: 0, plane: null, planeSeen: 0 });
    room.visible = false;
    scene.background = null;
    tv.visible = false;
    panel.visible = true;
    session.addEventListener('end', onSessionEnd);
    await renderer.xr.setSession(session);
    if (xr.leftGrip) attachPanelToHand();
    panelDirty = true;
  } catch (err) {
    console.error(err);
    setStatus(`AR konnte nicht gestartet werden: ${err.message || err}`, true);
  }
}

function onSessionEnd() {
  xr.hitSource?.cancel();
  xr.hitSource = null; xr.hitCtrl = null; xr.leftGrip = null;
  panel.removeFromParent();
  reticle.visible = false;
  room.visible = true;
  scene.background = previewBg;
  tv.visible = true;
  controllers.forEach(({ c }) => { c.visible = false; c.userData.source = null; });
  resizePreview();
}

// ============================================================
//  Haupt-Schleife
// ============================================================
function loop(time, frame) {
  if (currentTexture() === demoTex && time - lastDemoDraw > 33) { drawDemo(time); lastDemoDraw = time; }
  if (showingVideo() && !fitKey.endsWith(`${video.videoWidth}x${video.videoHeight}`)) fitContent();
  if (frame) xrFrame(time, frame);
  else placePreview();
  renderer.render(scene, camera);
}

// ============================================================
//  Start
// ============================================================
function setStatus(text, warn = false) {
  const el = $('xrStatus');
  el.textContent = text;
  el.classList.toggle('warn', warn);
}

async function checkXR() {
  const btn = $('startAR');
  if (!window.isSecureContext) { setStatus('WebXR braucht HTTPS. Öffne die GitHub-Pages-Adresse.', true); return; }
  if (!navigator.xr) { setStatus('Kein WebXR in diesem Browser. Öffne die Seite im Browser der Meta Quest 3.', true); return; }
  try {
    const ok = await navigator.xr.isSessionSupported('immersive-ar');
    if (ok) { btn.disabled = false; setStatus('Bereit. Setz die Brille auf und starte AR.'); }
    else setStatus('AR wird hier nicht unterstützt. Am PC kannst du die Vorschau unten nutzen.', true);
  } catch { setStatus('WebXR-Prüfung fehlgeschlagen.', true); }
}
$('startAR').addEventListener('click', startAR);

// ============================================================
//  iPhone / iPad: AR Quick Look (Safari kann kein WebXR)
// ============================================================
const quickLookSupported = (() => {
  const a = document.createElement('a');
  return !!(a.relList && a.relList.supports && a.relList.supports('ar'));
})();
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (quickLookSupported || isIOS) {
  $('iosAR').hidden = false;
  if (!navigator.xr) setStatus('Auf dem iPhone geht AR über Quick Look – Knopf rechts.');
}

function snapshotTexture() {
  const c = document.createElement('canvas');
  c.width = 1920; c.height = 1080;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  const tex = currentTexture();
  if (tex === videoTex && video.videoWidth) {
    const a = video.videoWidth / video.videoHeight;
    let w = c.width, h = c.height;
    if (a > 16 / 9) h = w / a; else w = h * a;
    g.drawImage(video, (c.width - w) / 2, (c.height - h) / 2, w, h);
  } else {
    g.drawImage(tex.image, 0, 0, c.width, c.height);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

async function openQuickLook() {
  const btn = $('iosAR');
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = 'Erstelle 3D-Modell …';
  try {
    const d = dims();
    const model = new THREE.Group();
    const std = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.2 });
    // Rückseite liegt bei z = 0 auf der Wand, +Z zeigt in den Raum
    if (d.gap > 0.002) {
      const mount = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.4, d.ow * 0.35), Math.min(0.3, d.oh * 0.4), d.gap), std(0x2b2d31));
      mount.position.z = d.gap / 2;
      model.add(mount);
    }
    const body = new THREE.Mesh(new THREE.BoxGeometry(d.ow, d.oh, d.depth), std(0x141518));
    body.position.z = d.gap + d.depth / 2;
    model.add(body);
    const screenMat = new THREE.MeshStandardMaterial({
      color: 0x000000, emissive: 0xffffff, emissiveMap: snapshotTexture(), roughness: 0.15, metalness: 0,
    });
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.h), screenMat);
    scr.position.z = d.gap + d.depth + 0.001;
    model.add(scr);

    const buf = await new USDZExporter().parseAsync(model, {
      ar: { anchoring: { type: 'plane' }, planeAnchoring: { alignment: 'vertical' } },
      quickLookCompatible: true,
      maxTextureSize: 2048,
    });
    const url = URL.createObjectURL(new Blob([buf], { type: 'model/vnd.usdz+zip' }));
    const a = document.createElement('a');
    a.rel = 'ar';
    a.href = `${url}#allowsContentScaling=0`; // echte Grösse, kein Zoomen
    a.download = `tv-${fmtIn(state.inch)}zoll.usdz`;
    a.appendChild(document.createElement('img'));
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 1000);
  } catch (err) {
    console.error(err);
    alert(`3D-Modell konnte nicht erstellt werden: ${err.message || err}`);
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}
$('iosAR').addEventListener('click', openQuickLook);

// Debug: ?panel zeigt das Brillen-Menü auch am Bildschirm
if (new URLSearchParams(location.search).has('panel')) {
  drawPanel();
  panelCanvas.style.cssText = 'width:420px;margin:16px;border-radius:16px';
  panelCanvas.id = 'panelDebug';
  document.querySelector('main').appendChild(panelCanvas);
  setInterval(drawPanel, 500);
}

buildTV();
drawTest();
applyContent();
selectContent(state.content === 'custom' ? 'tv' : state.content);
updateDOM();
resizePreview();
checkXR();
renderer.setAnimationLoop(loop);
