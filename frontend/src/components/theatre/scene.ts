/**
 * The Astrix auditorium: a real-time three.js cinema built from the live seat map.
 *
 * One input drives everything: progress p in [0, 1] (scroll through the hero).
 *   0.00  back of the room beside the projection booth, beam crossing to the screen
 *   0.40  down the aisle steps, step lights passing underfoot
 *   0.62  seated, the screen filling the view
 *   1.00  craned up overhead, the whole auditorium laid out below
 *
 * Everything is procedural: no models and no textures to download.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

interface Seat {
  row: string;
  number: number;
  type: 'standard' | 'premium' | 'recliner';
  x: number;
  y: number;
}

export interface TheatreOptions {
  /** Shown on the screen. */
  title: string;
  fontFamily: string;
  mobile: boolean;
  /** Skip the lights-down intro and hold still. */
  reduced?: boolean;
}

export interface Theatre {
  setProgress(p: number): void;
  /** Pointer in [-1, 1] on both axes; the camera leans toward it. */
  setPointer(x: number, y: number): void;
  render(dt: number): void;
  resize(): void;
  dispose(): void;
}

/** A 10-row auditorium: 4 standard rows, 4 premium, 2 rows of recliners at the back. */
function auditorium(): Seat[] {
  const seats: Seat[] = [];
  const rows = 'ABCDEFGHJK'.split('');
  rows.forEach((row, y) => {
    const recliner = y >= 8;
    const type = recliner ? 'recliner' : y >= 4 ? 'premium' : 'standard';
    const count = recliner ? 10 : 16;
    const aisles = recliner ? [5] : [4, 12];
    let x = recliner ? 3 : 0;
    for (let n = 1; n <= count; n++) {
      seats.push({ row, number: n, type, x, y });
      x += aisles.includes(n) ? 2 : 1;
    }
  });
  return seats;
}

// ── palette (the site's own) ────────────────────────────────────────────────────────
const C = {
  room: 0x141612,
  wall: 0x1d201a,
  panel: 0x252920,
  carpet: 0x191b16,
  velvet: { standard: 0x3f5a35, premium: 0x2f4a29, recliner: 0x6d5a3c } as Record<string, number>,
  held: 0xc9de7e,
  step: 0xffd9a0,
  screenGlow: 0xf2f3ef,
};

// ── layout constants (metres) ───────────────────────────────────────────────────────
const SEAT_PITCH = 0.62;   // centre to centre across a row, per grid unit
const ROW_DEPTH = 1.15;
const RECLINER_DEPTH = 1.6;
const RISER = 0.34;        // height gained per row (stadium rake)
const FRONT_Z = -3.2;      // first row
const SCREEN_Z = -11.2;
const SCREEN_W = 13.2;
const SCREEN_H = 5.6;
const SCREEN_Y = 4.2;
const EYE = 1.12;          // seated eye height above the row floor

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function makeSeatGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const cushion = new RoundedBoxGeometry(0.5, 0.13, 0.48, 3, 0.05);
  cushion.translate(0, 0.42, 0.02);
  const back = new RoundedBoxGeometry(0.5, 0.62, 0.11, 3, 0.05);
  back.rotateX(-0.16);
  back.translate(0, 0.78, 0.27);
  const armL = new RoundedBoxGeometry(0.06, 0.22, 0.5, 2, 0.025);
  armL.translate(-0.29, 0.55, 0.05);
  const armR = armL.clone();
  armR.translate(0.58, 0, 0);
  const base = new THREE.BoxGeometry(0.08, 0.36, 0.08);
  base.translate(0, 0.18, 0.05);
  parts.push(cushion, back, armL, armR, base);
  // drop uv so every part shares attributes
  // RoundedBoxGeometry is non-indexed and BoxGeometry is indexed: normalise before merging
  const flat = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    return n;
  });
  const merged = mergeGeometries(flat, false)!;
  merged.computeVertexNormals();
  return merged;
}

function textTexture(lines: { text: string; size: number; weight: number; color: string; y: number; tracking?: number }[], w: number, h: number, bg: string | null, font: string) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const l of lines) {
    g.font = `${l.weight} ${l.size}px ${font}`;
    g.fillStyle = l.color;
    if ('letterSpacing' in g) (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${l.tracking ?? 0}px`;
    g.fillText(l.text, w / 2, l.y);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const GRAIN_SHADER = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float g = h(vUv * vec2(1280.0, 720.0) + fract(uTime) * 91.7) - 0.5;
      c.rgb += g * 0.028;
      vec2 d = vUv - 0.5;
      c.rgb *= mix(1.0, 1.0 - dot(d, d) * 1.35, uVignette);
      gl_FragColor = c;
    }`,
};

export function createTheatre(canvas: HTMLCanvasElement, opts: TheatreOptions): Theatre {
  const data = { seats: auditorium(), title: opts.title, fontFamily: opts.fontFamily, featured: { row: 'E', number: 7 } };
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !opts.mobile, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.mobile ? 1.25 : 1.6));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(C.room);
  scene.fog = new THREE.FogExp2(C.room, 0.012);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 200);
  RectAreaLightUniformsLib.init();

  // ── seats: grid coordinates from the real seat map ──
  const rows = [...new Set(data.seats.map((s) => s.y))].sort((a, b) => a - b);
  const maxX = Math.max(...data.seats.map((s) => s.x));
  const rowZ = new Map<number, number>();
  const rowFloor = new Map<number, number>();
  let z = FRONT_Z;
  rows.forEach((y, i) => {
    const anyRecliner = data.seats.some((s) => s.y === y && s.type === 'recliner');
    rowZ.set(y, z);
    rowFloor.set(y, i * RISER);
    z += anyRecliner ? RECLINER_DEPTH : ROW_DEPTH;
  });
  const backZ = z + 1.4;
  const topFloor = (rows.length - 1) * RISER;
  const seatX = (x: number) => (x - maxX / 2) * SEAT_PITCH;

  // the room shell
  const roomW = (maxX + 6) * SEAT_PITCH;
  const roomGroup = new THREE.Group();
  scene.add(roomGroup);
  const wallMat = new THREE.MeshStandardMaterial({ color: C.wall, roughness: 0.95 });
  const panelMat = new THREE.MeshStandardMaterial({ color: C.panel, roughness: 0.85 });
  const carpetMat = new THREE.MeshStandardMaterial({ color: C.carpet, roughness: 1 });
  const length = backZ - SCREEN_Z + 1;
  const midZ = (backZ + SCREEN_Z) / 2;
  const height = 9;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(roomW, length), carpetMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -0.01, midZ);
  roomGroup.add(floor);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(roomW, length), wallMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, height, midZ);
  roomGroup.add(ceiling);
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(length, height), wallMat);
    wall.rotation.y = -side * Math.PI / 2;
    wall.position.set((side * roomW) / 2, height / 2, midZ);
    roomGroup.add(wall);
    // acoustic panels down each side wall, one draw call per side
    const panelCount = Math.floor(length / 1.6);
    const panels = new THREE.InstancedMesh(new RoundedBoxGeometry(0.12, 4.2, 1.3, 2, 0.04), panelMat, panelCount);
    const m = new THREE.Matrix4();
    for (let i = 0; i < panelCount; i++) {
      m.makeTranslation((side * roomW) / 2 - side * 0.07, 3.4, SCREEN_Z + 1.4 + i * 1.6);
      panels.setMatrixAt(i, m);
    }
    roomGroup.add(panels);
  }
  const back = new THREE.Mesh(new THREE.PlaneGeometry(roomW, height), wallMat);
  back.rotation.y = Math.PI;
  back.position.set(0, height / 2, backZ);
  roomGroup.add(back);
  const front = new THREE.Mesh(new THREE.PlaneGeometry(roomW, height), wallMat);
  front.position.set(0, height / 2, SCREEN_Z - 0.3);
  roomGroup.add(front);

  // stadium risers: one slab per row, full width
  const riserGeo = new THREE.BoxGeometry(roomW - 0.1, 1, 1);
  rows.forEach((y, i) => {
    if (i === 0) return;
    const depth = (rowZ.get(rows[i + 1] ?? -1) ?? backZ) - rowZ.get(y)!;
    const slab = new THREE.Mesh(riserGeo, carpetMat);
    const h = rowFloor.get(y)!;
    slab.scale.set(1, h, depth);
    slab.position.set(0, h / 2, rowZ.get(y)! - 0.55 + depth / 2);
    roomGroup.add(slab);
  });
  // the booth platform at the back
  const booth = new THREE.Mesh(new THREE.BoxGeometry(roomW, topFloor + 0.6, 2.2), carpetMat);
  booth.position.set(0, (topFloor + 0.6) / 2, backZ - 1.1);
  roomGroup.add(booth);

  // ── seats ──
  const seatGeo = makeSeatGeometry();
  // velvet: a rough base with a sheen layer that catches the screen light at grazing angles
  const seatMat = new THREE.MeshPhysicalMaterial({
    roughness: 0.86, metalness: 0, color: 0xffffff,
    sheen: 1, sheenRoughness: 0.42, sheenColor: new THREE.Color(0xb9cfa0),
  });
  const seatMesh = new THREE.InstancedMesh(seatGeo, seatMat, data.seats.length);
  const baseColor: THREE.Color[] = [];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  data.seats.forEach((s, i) => {
    const big = s.type === 'recliner' ? 1.32 : 1;
    sc.set(big, big, big);
    q.identity();
    const pos = new THREE.Vector3(seatX(s.x), rowFloor.get(s.y)!, rowZ.get(s.y)!);
    m4.compose(pos, q, sc);
    seatMesh.setMatrixAt(i, m4);
    const base = new THREE.Color(C.velvet[s.type] ?? C.velvet.standard!);
    baseColor.push(base);
    seatMesh.setColorAt(i, base);
  });
  seatMesh.instanceMatrix.needsUpdate = true;
  scene.add(seatMesh);

  // contact shadows: a soft dark pool under every seat so nothing floats (no shadow maps needed)
  const shadowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.85)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.35)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const shadowGeo = new THREE.PlaneGeometry(0.78, 0.82);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadows = new THREE.InstancedMesh(shadowGeo, new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.9 }), data.seats.length);
  data.seats.forEach((s, i) => {
    const big = s.type === 'recliner' ? 1.35 : 1;
    m4.compose(new THREE.Vector3(seatX(s.x), rowFloor.get(s.y)! + 0.012, rowZ.get(s.y)! + 0.06), q.identity(), sc.set(big, 1, big));
    shadows.setMatrixAt(i, m4);
  });
  shadows.renderOrder = 1;
  scene.add(shadows);

  // ── aisle step lights (emissive dots that bloom) + a few warm point lights ──
  const aisleXs = new Set<number>();
  {
    const byRow = new Map<number, number[]>();
    for (const s of data.seats) byRow.set(s.y, [...(byRow.get(s.y) ?? []), s.x]);
    const xs = [...(byRow.get(rows[0]!) ?? [])].sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) if (xs[i]! - xs[i - 1]! > 1) aisleXs.add((xs[i]! + xs[i - 1]!) / 2);
    aisleXs.add(-1.5);
    aisleXs.add(maxX + 1.5);
  }
  const stepMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.25, 0.82, 0.42), toneMapped: false });
  const stepGeo = new THREE.BoxGeometry(0.06, 0.018, 0.02);
  const steps = new THREE.InstancedMesh(stepGeo, stepMat, aisleXs.size * rows.length * 2);
  let k = 0;
  for (const ax of aisleXs) {
    for (const y of rows) {
      for (const dx of [-0.32, 0.32]) {
        m4.makeTranslation(seatX(ax) + dx, rowFloor.get(y)! + 0.05, rowZ.get(y)! - 0.56);
        steps.setMatrixAt(k++, m4);
      }
    }
  }
  scene.add(steps);

  // the screen: the film on tonight, as a lit title card
  const screenTex = textTexture(
    [
      { text: 'NOW SHOWING', size: 42, weight: 500, color: 'rgba(242,243,239,0.55)', y: 300, tracking: 16 },
      { text: data.title, size: 200, weight: 200, color: '#f4f6ee', y: 470, tracking: -5 },
      { text: 'ASTRIX', size: 36, weight: 600, color: 'rgba(201,222,126,0.8)', y: 690, tracking: 24 },
    ],
    2048, 870, null, data.fontFamily,
  );
  // the picture: drifting pools of moss, teal and amber light under a gate weave and a soft
  // flicker, like the opening seconds of a film, with the title card laid over it
  const screenMat = new THREE.ShaderMaterial({
    uniforms: { uTitle: { value: screenTex }, uTime: { value: 0 }, uLevel: { value: 0.15 }, uTitleIn: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D uTitle; uniform float uTime; uniform float uLevel; uniform float uTitleIn; varying vec2 vUv;
      float blob(vec2 uv, vec2 c, float r){ float d = length((uv - c) * vec2(2.35, 1.0)); return exp(-d * d / (r * r)); }
      void main(){
        float t = uTime;
        vec2 weave = vec2(sin(t * 11.0) * 0.0006, sin(t * 7.0 + 1.3) * 0.0009);
        vec2 uv = vUv + weave;
        vec3 col = vec3(0.025, 0.035, 0.022);
        col += vec3(0.31, 0.42, 0.26) * blob(uv, vec2(0.5 + 0.18 * sin(t * 0.11), 0.52 + 0.08 * sin(t * 0.17)), 0.42);
        col += vec3(0.08, 0.24, 0.22) * blob(uv, vec2(0.18 + 0.1 * sin(t * 0.07 + 2.0), 0.4), 0.33);
        col += vec3(0.36, 0.22, 0.07) * blob(uv, vec2(0.86 + 0.06 * sin(t * 0.09 + 4.0), 0.62 + 0.1 * sin(t * 0.13)), 0.26);
        // a slow light leak sweeping across
        float leak = smoothstep(0.35, 0.0, abs(uv.x - fract(t * 0.035) * 1.6 + 0.3)) * 0.18;
        col += vec3(0.9, 0.62, 0.32) * leak;
        float flicker = 0.94 + 0.035 * sin(t * 1.3) + 0.025 * sin(t * 3.7 + 0.6);
        vec4 title = texture2D(uTitle, uv);
        col = mix(col, title.rgb * 1.08, title.a * uTitleIn);
        float vign = smoothstep(1.1, 0.25, length((vUv - 0.5) * vec2(1.7, 1.25)));
        gl_FragColor = vec4(col * flicker * vign * uLevel * 1.25, 1.0);
      }`,
    toneMapped: false,
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), screenMat);
  screen.position.set(0, SCREEN_Y, SCREEN_Z);
  scene.add(screen);
  const screenFrame = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W + 0.5, SCREEN_H + 0.5), new THREE.MeshBasicMaterial({ color: 0x050605 }));
  screenFrame.position.set(0, SCREEN_Y, SCREEN_Z - 0.02);
  scene.add(screenFrame);

  // the screen is the key light, like a real cinema
  const screenLight = new THREE.RectAreaLight(0xc8dcb4, 5, SCREEN_W, SCREEN_H);
  screenLight.position.set(0, SCREEN_Y, SCREEN_Z + 0.05);
  screenLight.lookAt(0, SCREEN_Y - 1, 0);
  scene.add(screenLight);
  const fill = new THREE.HemisphereLight(0x8a9a7a, 0x0b0c0a, 0.18);
  scene.add(fill);
  const warm: THREE.PointLight[] = [];
  for (const side of [-1, 1]) {
    for (const f of [0.25, 0.7]) {
      const l = new THREE.PointLight(0xffc98a, 1.4, 6, 2);
      l.position.set((side * roomW) / 2 - side * 0.5, 2.2 + f * 2, SCREEN_Z + f * length);
      scene.add(l);
      warm.push(l);
    }
  }

  // sconces: the warm lights get a visible fitting that blooms
  const sconceMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.15, 0.7), toneMapped: false });
  const sconceGeo = new RoundedBoxGeometry(0.08, 0.42, 0.16, 2, 0.03);
  for (const l of warm) {
    const sconce = new THREE.Mesh(sconceGeo, sconceMat);
    sconce.position.copy(l.position).setX(Math.sign(l.position.x) * (roomW / 2 - 0.05));
    scene.add(sconce);
  }

  // exit signs, the one green every cinema has
  const exitTex = textTexture([{ text: 'EXIT', size: 70, weight: 600, color: '#c9de7e', y: 64, tracking: 14 }], 256, 128, '#0d140b', data.fontFamily);
  const exitMat = new THREE.MeshBasicMaterial({ map: exitTex, toneMapped: false, color: new THREE.Color(1.4, 1.5, 1.3) });
  for (const side of [-1, 1]) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.35), exitMat);
    sign.position.set((side * roomW) / 2 - side * 0.02, 2.6, SCREEN_Z + 1.6);
    sign.rotation.y = -side * Math.PI / 2;
    scene.add(sign);
  }

  // star ceiling: fibre-optic points that twinkle and dim with the house lights
  const starN = opts.mobile ? 260 : 620;
  const starPos = new Float32Array(starN * 3);
  const starSeed = new Float32Array(starN);
  for (let i = 0; i < starN; i++) {
    starPos[i * 3] = (Math.random() - 0.5) * (roomW - 0.6);
    starPos[i * 3 + 1] = height - 0.02;
    starPos[i * 3 + 2] = SCREEN_Z + 0.5 + Math.random() * (length - 1.5);
    starSeed[i] = Math.random() * 100;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('seed', new THREE.BufferAttribute(starSeed, 1));
  const starMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uStrength: { value: 0 }, uScale: { value: 1 } },
    vertexShader: `attribute float seed; uniform float uTime; uniform float uScale; varying float vF;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = uScale * (0.8 + fract(seed * 7.1) * 1.4) * (10.0 / max(-mv.z, 0.5));
        vF = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (0.4 + fract(seed) * 1.3) + seed), 3.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float uStrength; varying float vF;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vF * uStrength; gl_FragColor = vec4(vec3(1.0, 0.95, 0.82) * a, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  scene.add(new THREE.Points(starGeo, starMat));

  // the polished stage in front of the screen reflects the picture (desktop only: it renders the scene twice)
  if (!opts.mobile) {
    const stageDepth = FRONT_Z - 1.2 - (SCREEN_Z + 0.2);
    const mirror = new Reflector(new THREE.PlaneGeometry(roomW, stageDepth), {
      clipBias: 0.003,
      textureWidth: Math.round(window.innerWidth * 0.5),
      textureHeight: Math.round(window.innerHeight * 0.5),
      color: 0x3c4437,
    });
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.set(0, 0.002, SCREEN_Z + 0.2 + stageDepth / 2);
    scene.add(mirror);
  }

  // ── the projector beam: an additive pyramid from the booth port to the screen, plus dust ──
  const port = new THREE.Vector3(0, topFloor + 3.4, backZ - 0.2);
  const beamGeo = new THREE.BufferGeometry();
  const corners = [
    [-SCREEN_W / 2, SCREEN_Y - SCREEN_H / 2], [SCREEN_W / 2, SCREEN_Y - SCREEN_H / 2],
    [SCREEN_W / 2, SCREEN_Y + SCREEN_H / 2], [-SCREEN_W / 2, SCREEN_Y + SCREEN_H / 2],
  ];
  const verts: number[] = [];
  const along: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = corners[i]!, b = corners[(i + 1) % 4]!;
    verts.push(port.x, port.y, port.z, a[0], a[1], SCREEN_Z + 0.02, b[0], b[1], SCREEN_Z + 0.02);
    along.push(0, 1, 1);
  }
  beamGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  beamGeo.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uStrength: { value: 1 } },
    vertexShader: 'attribute float along; varying float vA; varying float vD; void main(){ vA = along; vec4 mv = modelViewMatrix * vec4(position,1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform float uTime; uniform float uStrength; varying float vA; varying float vD;
      void main(){
        float flicker = 0.92 + 0.08 * sin(uTime * 23.0) * sin(uTime * 7.3);
        float a = ((1.0 - vA) * 0.045 + vA * 0.012) * smoothstep(1.5, 9.0, vD);
        gl_FragColor = vec4(vec3(0.93, 0.95, 0.88) * a * flicker * uStrength, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  scene.add(beam);

  const dustN = opts.mobile ? 500 : 1400;
  const dustPos = new Float32Array(dustN * 3);
  const dustSeed = new Float32Array(dustN);
  for (let i = 0; i < dustN; i++) {
    const t = Math.random();
    const cx = (Math.random() - 0.5) * SCREEN_W * t * 0.95;
    const cy = SCREEN_Y + (Math.random() - 0.5) * SCREEN_H * t * 0.95;
    dustPos[i * 3] = port.x + cx;
    dustPos[i * 3 + 1] = port.y + (cy - port.y) * t;
    dustPos[i * 3 + 2] = port.z + (SCREEN_Z - port.z) * t;
    dustSeed[i] = Math.random() * 100;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('seed', new THREE.BufferAttribute(dustSeed, 1));
  const dustMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uStrength: { value: 1 }, uScale: { value: 1 } },
    vertexShader: `attribute float seed; uniform float uTime; uniform float uScale; varying float vF;
      void main(){
        vec3 p = position + vec3(sin(uTime * 0.13 + seed) * 0.12, sin(uTime * 0.09 + seed * 1.7) * 0.1, cos(uTime * 0.11 + seed) * 0.12);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uScale * (0.6 + fract(seed) * 1.6) * (14.0 / max(-mv.z, 0.5));
        vF = 0.45 + 0.55 * sin(uTime * (0.6 + fract(seed * 3.1)) + seed);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float uStrength; varying float vF;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vF * 0.55 * uStrength; gl_FragColor = vec4(vec3(1.0, 0.98, 0.9) * a, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  scene.add(dust);

  // ── the camera path ──
  const feat = data.seats.find((s) => s.row === data.featured.row && s.number === data.featured.number) ?? data.seats[Math.floor(data.seats.length / 2)]!;
  const aisleList = [...aisleXs].sort((a, b) => Math.abs(seatX(a) - seatX(feat.x)) - Math.abs(seatX(b) - seatX(feat.x)));
  const aisle = seatX(aisleList[0] ?? 0);
  const featFloor = rowFloor.get(feat.y)!;
  const featZ = rowZ.get(feat.y)!;
  const seatEye = new THREE.Vector3(seatX(feat.x), featFloor + EYE, featZ + 0.05);

  const posCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(port.x - 2.4, port.y - 1.1, port.z - 0.9),              // below and beside the booth port
    new THREE.Vector3(aisle * 0.55, topFloor + 2.0, backZ - 3.0),               // stepping off the platform
    new THREE.Vector3(aisle, topFloor * 0.6 + 1.7, (backZ + featZ) / 2 + 1.0),  // down the aisle
    new THREE.Vector3(aisle, featFloor + 1.62, featZ + 0.25),                   // at the featured row
    new THREE.Vector3(seatEye.x, seatEye.y, seatEye.z),                          // seated
  ], false, 'centripetal', 0.5);
  const lookCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, SCREEN_Y - 0.4, SCREEN_Z),
    new THREE.Vector3(aisle * 0.4, SCREEN_Y - 1.2, SCREEN_Z + 2),
    new THREE.Vector3(aisle, featFloor + 0.8, featZ - 3),
    new THREE.Vector3(seatEye.x + (aisle - seatEye.x) * 0.2, featFloor + 0.9, featZ - 2.5),
    new THREE.Vector3(seatEye.x * 0.4, SCREEN_Y - 0.3, SCREEN_Z),
  ], false, 'centripetal', 0.5);

  // overhead: centred on the seating block, straight down, long lens (reads as a plan)
  const blockCentreZ = (FRONT_Z + (rowZ.get(rows[rows.length - 1]!) ?? 0)) / 2;
  const overhead = new THREE.Vector3(0, 35, blockCentreZ + 4.3);
  const overheadLook = new THREE.Vector3(0, 0, blockCentreZ + 1.8);

  // ── post ──
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.45, 0.6, 0.9);
  composer.addPass(bloom);
  const grain = new ShaderPass(GRAIN_SHADER);
  composer.addPass(grain);
  composer.addPass(new OutputPass());

  // ── state ──
  let progress = 0;
  let time = 0;
  // the lights-down intro: house lights up at load, dimming as the picture comes up
  let intro = opts.reduced ? 1 : 0;
  const pointer = new THREE.Vector2();
  const pointerSmooth = new THREE.Vector2();
  const lean = new THREE.Vector3();
  const right = new THREE.Vector3();
  // adaptive resolution: drop the pixel ratio a step if frames run long
  let dpr = renderer.getPixelRatio();
  let frameAcc = 0;
  let frameCount = 0;
  let lastGlow = -1;
  const heldColor = new THREE.Color(C.held);
  const featIndex = data.seats.indexOf(feat);
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const color = new THREE.Color();

  function applyProgress(p: number) {
    // 0 → 0.62: the walk, eased per segment; 0.62 → 0.72 hold in the seat; 0.72 → 1: crane up
    const walk = smooth(0, 0.62, p);
    const crane = smooth(0.72, 1, p);
    posCurve.getPointAt(walk, tmpA);
    lookCurve.getPointAt(walk, tmpB);
    camPos.copy(tmpA).lerp(overhead, crane);
    camLook.copy(tmpB).lerp(overheadLook, crane);
    // a hand-held breath while walking, gone when seated or overhead
    const breath = (1 - smooth(0.55, 0.62, p)) * (1 - crane);
    camPos.y += Math.sin(time * 1.7) * 0.025 * breath;
    camPos.x += Math.sin(time * 0.9) * 0.02 * breath;
    // the camera leans a little toward the pointer: more while walking, less overhead
    const leanAmt = 0.55 * (1 - crane) + 0.12 * crane;
    right.subVectors(camLook, camPos).cross(camera.up).normalize();
    lean.copy(right).multiplyScalar(pointerSmooth.x * leanAmt);
    lean.y -= pointerSmooth.y * leanAmt * 0.55;
    camera.position.copy(camPos);
    camera.up.set(0, 1, 0);
    if (crane > 0.98) camera.up.set(0, 0, -1);
    camera.lookAt(camLook.add(lean));
    // long lens overhead flattens the room into a plan
    camera.fov = THREE.MathUtils.lerp(48, 32, crane);
    camera.updateProjectionMatrix();

    // house lights rise and the projector dims as the room becomes the map
    const house = 1 - intro; // house lights: full at load, gone once the picture is up
    const flicker = 0.94 + 0.035 * Math.sin(time * 1.3) + 0.025 * Math.sin(time * 3.7 + 0.6);
    beamMat.uniforms.uStrength!.value = (1 - crane * 0.85) * intro;
    dustMat.uniforms.uStrength!.value = (1 - crane) * intro;
    starMat.uniforms.uStrength!.value = (0.25 + 0.75 * intro) * (1 - crane * 0.6);
    screenMat.uniforms.uLevel!.value = 0.12 + 0.88 * intro;
    screenMat.uniforms.uTitleIn!.value = smooth(0.45, 1, intro);
    fill.intensity = 0.18 + crane * 1.6 + house * 3.2;
    for (const l of warm) l.intensity = 1.4 + house * 14;
    renderer.toneMappingExposure = 1.05 + house * 0.55;
    sconceMat.color.setRGB(1.6 + house * 1.4, 1.15 + house * 1, 0.7 + house * 0.6);
    screenLight.intensity = (5 - crane * 2) * (0.12 + 0.88 * intro) * flicker;
    (scene.fog as THREE.FogExp2).density = 0.012 * (1 - crane * 0.85);
    grain.uniforms.uVignette!.value = 1 - crane * 0.5;

    // your seat warms to the held colour as you sit, and stays lit seen from above
    const glow = smooth(0.5, 0.62, p);
    if (glow !== lastGlow) {
      lastGlow = glow;
      color.copy(baseColor[featIndex]!).lerp(heldColor, glow);
      seatMesh.setColorAt(featIndex, color);
      seatMesh.instanceColor!.needsUpdate = true;
    }
  }

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.setSize(w, h);
    camera.aspect = w / h;
    // keep the whole plan in frame on tall phones
    camera.filmGauge = 35;
    camera.updateProjectionMatrix();
    dustMat.uniforms.uScale!.value = renderer.getPixelRatio() * (h / 900);
    starMat.uniforms.uScale!.value = renderer.getPixelRatio() * (h / 900);
  }
  resize();
  applyProgress(0);

  return {
    setProgress(p) {
      progress = Math.min(1, Math.max(0, p));
    },
    setPointer(x, y) {
      pointer.set(x, y);
    },
    render(dt) {
      time += dt;
      if (!opts.reduced) intro = smooth(0.5, 3.1, time);
      pointerSmooth.lerp(pointer, 1 - Math.pow(0.02, dt));
      beamMat.uniforms.uTime!.value = time;
      dustMat.uniforms.uTime!.value = time;
      starMat.uniforms.uTime!.value = time;
      screenMat.uniforms.uTime!.value = time;
      grain.uniforms.uTime!.value = time;
      applyProgress(progress);
      composer.render(dt);
      // after a second of frames, step resolution down if we are under ~40 fps
      frameAcc += dt;
      frameCount++;
      if (frameCount === 60) {
        if (frameAcc / frameCount > 1 / 40 && dpr > 1) {
          dpr = Math.max(1, dpr - 0.25);
          renderer.setPixelRatio(dpr);
          resize();
        }
        frameAcc = 0;
        frameCount = 0;
      }
    },
    resize,
    dispose() {
      composer.dispose();
      renderer.dispose();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((mm) => mm.dispose());
      });
      screenTex.dispose();
      exitTex.dispose();
      shadowTex.dispose();
    },
  };
}
