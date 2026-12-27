import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { BONES, PARENT, parseClips, STYLES } from '../client/src/scene/fighter-anim.ts';
import { FighterMorphs, type FighterModel } from '../client/src/scene/fighter-assets.ts';
import { RiggedFighter } from '../client/src/scene/fighter.ts';
import { FIGHTER_IDS, ROSTER } from '../shared/roster.ts';
const raw = readFileSync('client/public/fighters/anims.glb');
const lib = parseClips(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  function bareModel(k = 1): FighterModel {
    const scene = new THREE.Group();
    const bones: Record<string, THREE.Bone> = {};
    BONES.forEach((name, i) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.fromArray(lib.restT, i * 3).multiplyScalar(k);
      b.quaternion.fromArray(lib.restR, i * 4);
      bones[name] = b;
      const p: number = PARENT[i];
      (p < 0 ? scene : bones[BONES[p]]).add(b);
    });
    return { scene, skeleton: null as unknown as THREE.Skeleton, bones, morphs: new FighterMorphs(scene), setGloveColor: () => undefined };
  }
  // What the player sees: eye at (0, 1.6, 1.24) in front of the fighter, looking at (0, 1.45, 0). The glove is a
  // capsule along the fist, the face a rectangle around the head joint, both a little smaller than the models.
  const EYE = new THREE.Vector3(0, 1.6, 1.24);
  const FWD = new THREE.Vector3(0, 1.45, 0).sub(EYE).normalize();
  const RIGHT = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3().crossVectors(RIGHT, FWD);
  const CHIN = -0.085, LIP = -0.032, BROW = 0.06, FACE = 0.068, GLOVE = 0.066;
  const project = (p: THREE.Vector3, depth: number, o: THREE.Vector2) => {
    p.sub(EYE);
    const d = p.dot(FWD);
    return o.set(p.dot(RIGHT), p.dot(UP)).multiplyScalar(depth / d);
  };
  function playerView(f: RiggedFighter) {
    f.object.updateMatrixWorld(true);
    const head = f.model.bones.head.matrixWorld;
    const face = (x: number, y: number) => new THREE.Vector3(x, y, 0.115).applyMatrix4(head);
    const depth = face(0, 0.01).sub(EYE).dot(FWD);
    const to = (p: THREE.Vector3) => project(p, depth, new THREE.Vector2());
    const gloves = (['left', 'right'] as const).map((side) => {
      const tip = f.knuckles(side, new THREE.Vector3());
      const wrist = new THREE.Vector3().setFromMatrixPosition(f.model.bones[side === 'left' ? 'hand_l' : 'hand_r'].matrixWorld);
      const a = wrist.clone().lerp(tip, 0.35), b = wrist.clone().lerp(tip, 0.62);
      const r = (GLOVE * depth) / a.clone().add(b).multiplyScalar(0.5).sub(EYE).dot(FWD);
      return { a: to(a), b: to(b), r };
    });
    const chin = to(face(0, CHIN)).y;
    const under = gloves.map((g) => chin - Math.max(g.a.y, g.b.y) - g.r);
    const inner = gloves.map((g, i) => (i ? Math.max(g.a.x, g.b.x) + g.r : Math.min(g.a.x, g.b.x) - g.r));
    let hit = 0; const map: string[] = [];
    for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) {
      const p = to(face(FACE * 0.8 * (i / 3 - 1), LIP + ((BROW - LIP) * j) / 6));
      if (gloves.some(({ a, b, r }) => {
        const ab = b.clone().sub(a);
        const k = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
        return p.distanceTo(a.clone().addScaledVector(ab, k)) < r;
      })) { hit++; map[j * 7 + i] = '#'; } else map[j * 7 + i] = '.';
    }
    return { under, gap: inner[0] - inner[1], cover: hit / 49, map: [6, 5, 4, 3, 2, 1, 0].map((j) => map.slice(j * 7, j * 7 + 7).join('')).join(' ') };
  }


void STYLES;
const cm = (x: number) => (x * 100).toFixed(1).padStart(6);
const run = (f: RiggedFighter, s: number) => { for (let t = 0; t < s; t += 1 / 60) f.update(1 / 60); };
const mk = (id: (typeof FIGHTER_IDS)[number]) => new RiggedFighter(id, 'red', bareModel(ROSTER[id].height / 1.8), lib);
for (const id of FIGHTER_IDS) {
  const row = [id.padEnd(8)];
  for (const c of [{ hurt: 0, tired: 0, dazed: 0 }, { hurt: 0, tired: 1, dazed: 0 }, { hurt: 1, tired: 0, dazed: 0 }]) {
    let u = 9, mx = -9, gap = 9, cov = 0;
    for (let r = 0; r < 3; r++) { const f = mk(id); f.setCondition(c); run(f, 4); for (let i = 0; i < 40; i++) { run(f, 0.12); const s = playerView(f); u = Math.min(u, ...s.under); mx = Math.max(mx, ...s.under); if (Math.max(...s.under) < 0.1) gap = Math.min(gap, s.gap); cov = Math.max(cov, s.cover); } }
    row.push(`${c.tired ? 'tired' : c.hurt ? 'hurt' : 'idle'} under ${cm(u)}..${cm(mx)} gap ${gap > 8 ? '   far' : cm(gap)} cover ${cov.toFixed(2)} |`);
  }
  let c90 = 1, c140 = 1, held = 1, g = -9; let which = '', hm = '';
  for (let n = 0; n < 12; n++) { const f = mk(id); run(f, 1 + n * 0.31); f.setDefense({ guard: true, duck: false, slip: 'none' }); const step = (ms: number) => { for (let t = 0; t < ms; t += 5) f.update(0.005); };
    step(90); c90 = Math.min(c90, playerView(f).cover); step(50); const v = playerView(f).cover; if (v < c140) { c140 = v; which = f.status.trim(); } for (let i = 0; i < 15; i++) { run(f, 0.2); const s = playerView(f); if (s.cover < held) { held = s.cover; hm = f.status.trim() + ' ' + s.map; } g = Math.max(g, s.gap); } }
  row.push(`guard 90ms ${c90.toFixed(2)} 140ms ${c140.toFixed(2)} (${which}) held ${held.toFixed(2)} gap ${cm(g)} ${hm}`);
  console.log(row.join(' '));
}
const h = new THREE.Vector3(), home = new THREE.Vector3(), tgt = new THREE.Vector3();
for (const id of FIGHTER_IDS) {
  const f = mk(id); run(f, 0.5); home.set(0, 0, 0); const rd = () => { f.object.updateMatrixWorld(true); return h.setFromMatrixPosition(f.model.bones.head.matrixWorld); };
  for (let i = 0; i < 240; i++) { f.update(1 / 60); home.add(rd()); } home.divideScalar(240);
  const south = ROSTER[id].stance === 'southpaw'; let dn = 0, sd = 0, cv = 0, up = 0; let a = '', b = '', c = '';
  for (const [type, hand, ms] of [['jab', south ? 'right' : 'left', 180], ['cross', south ? 'left' : 'right', 220], ['leftHook', 'left', 260], ['rightHook', 'right', 260], ['leftUppercut', 'left', 280], ['rightUppercut', 'right', 280]] as const)
    for (const target of ['head', 'body'] as const) for (let n = 0; n < 6; n++) { run(f, 1); const p = { type, hand, target }; f.windup(p, 400);
      for (let i = 0; i < 90; i++) { if (i === 24) f.punch(p, ms, tgt.set(0, target === 'head' ? 1.6 : 1.15, 1.12)); f.update(1 / 60); rd(); const st = `${f.status.trim()} f${i}`; if (home.y - h.y > dn) { dn = home.y - h.y; a = st; } up = Math.max(up, h.y - home.y); if (Math.abs(h.x - home.x) > sd) { sd = Math.abs(h.x - home.x); b = st; } if (i < 22) { const q = playerView(f).cover; if (q > cv) { cv = q; c = st; } } } }
  console.log(id.padEnd(8), 'punch head down', cm(dn), a, '| side', cm(sd), b, '| up', cm(up), '| windup cover', cv.toFixed(2), c);
}
