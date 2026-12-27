import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BONE, BONES, CLIPS, HEAVY, PARENT, PUNCH_GROUPS, PunchWarp, STYLES, TWIN, VariantPicker, hitGroup, lettersOf, makePose, parseClips, punchGroup,
  quickStart, sampleClip, variantsOf, type ClipLibrary,
} from '../client/src/scene/fighter-anim.ts';
import { FighterMorphs, type FighterModel } from '../client/src/scene/fighter-assets.ts';
import { RiggedFighter } from '../client/src/scene/fighter.ts';
import { FIGHTER_IDS, ROSTER, type FighterId } from '../shared/roster.ts';
import type { Hand, Punch, PunchType, Target } from '../shared/types.ts';

const GLB = 'client/public/fighters/anims.glb';
let lib: ClipLibrary;
beforeAll(() => {
  const raw = readFileSync(GLB);
  lib = parseClips(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
});

/** Clip names from the design doc: `a_b_x/y` lists, `l/r` sides and `<id>` placeholders spelled out. */
function namesInDoc(): string[] {
  const doc = readFileSync('docs/design.md', 'utf8');
  const part = doc.slice(doc.indexOf('## Clip names'), doc.indexOf('## Arenas'));
  const out: string[] = [];
  for (const line of part.split('\n').filter((l) => l.startsWith('- '))) {
    for (const [, code] of line.matchAll(/`([a-z][\w<>*/]*)`/g)) {
      if (code.endsWith('*')) out.push(...FIGHTER_IDS.map((id) => code.replace('*', id)));
      else if (code.includes('<id>')) out.push(...FIGHTER_IDS.map((id) => code.replace('<id>', id)));
      else {
        const [first, ...rest] = code.split('/');
        const stem = first.slice(0, first.lastIndexOf('_') + 1);
        out.push(first, ...rest.map((r) => stem + r));
      }
    }
  }
  return out;
}

describe('clip table', () => {
  it('has every clip the design doc names', () => {
    const names = namesInDoc();
    expect(names.length).toBeGreaterThan(60);
    const have = Object.keys(CLIPS);
    const missing = names.filter((n) => !have.some((h) => h === n || h.startsWith(`${n}_`)));
    expect(missing).toEqual([]);
  });

  it('has enough variants of each move', () => {
    for (const g of PUNCH_GROUPS) {
      expect(variantsOf(`${g}_head`).length, `${g}_head`).toBeGreaterThanOrEqual(3);
      expect(variantsOf(`${g}_body`).length, `${g}_body`).toBeGreaterThanOrEqual(2);
    }
    for (const g of ['guard_high', 'duck', 'slipl', 'slipr', 'stagger', 'tired']) expect(variantsOf(g).length, g).toBeGreaterThanOrEqual(3);
    for (const s of ['l', 'r']) for (const w of ['light', 'heavy']) expect(variantsOf(`hit_head_${s}_${w}`).length).toBeGreaterThanOrEqual(2);
  });

  it('keeps coil, impact and hold inside the clip', () => {
    for (const [name, c] of Object.entries(CLIPS)) {
      const punch = PUNCH_GROUPS.some((g) => name.startsWith(`${g}_`));
      expect(c.impact !== undefined, name).toBe(punch);
      if (punch) {
        expect(c.load!, name).toBeGreaterThan(0.05);
        expect(c.impact!, name).toBeGreaterThan(c.load! + 0.1);
        expect(c.dur, name).toBeGreaterThan(c.impact! + 0.25);
        expect(Math.abs(c.impact! * 60 - Math.round(c.impact! * 60)), `${name} impact on a frame`).toBeLessThan(0.01);
      }
      const dodge = /^(duck|slip)/.test(name);
      expect(c.hold !== undefined, name).toBe(dodge);
      if (dodge) expect(0 < c.hold![0] && c.hold![0] < c.hold![1] && c.hold![1] < c.dur, name).toBe(true);
      if (name.startsWith('ko_')) expect(['back', 'front']).toContain(c.down);
    }
  });

  it('matches the clip file, within the size budget', () => {
    expect([...lib.clips.keys()].sort()).toEqual(Object.keys(CLIPS).sort());
    expect(readFileSync(GLB).length).toBeLessThan(3e6);
    for (const c of lib.clips.values()) {
      expect(c.pos.length, c.name).toBe(c.n * 3);
      expect(Math.abs((c.n - 1) / c.fps - c.dur), c.name).toBeLessThan(1.01 / c.fps);
    }
  });

  it('gives every fighter clips of his own and only variants that exist', () => {
    for (const id of FIGHTER_IDS) {
      for (const own of ['idle', 'intro', 'taunt', 'win']) expect(CLIPS[`${own}_${id}`], `${own}_${id}`).toBeDefined();
      const { use, falls } = STYLES[id];
      for (const [group, letters] of Object.entries(use)) for (const l of letters!) expect(CLIPS[`${group}_${l}`], `${id} ${group}_${l}`).toBeDefined();
      for (const f of falls) expect(CLIPS[f], f).toBeDefined();
    }
  });

  it('makes no two fighters throw the same set of punches', () => {
    const key = (id: FighterId) => PUNCH_GROUPS.map((g) => lettersOf(id, `${g}_head`).sort().join('')).join('|');
    const keys = FIGHTER_IDS.map(key);
    expect(new Set(keys).size).toBe(FIGHTER_IDS.length);
  });
});

describe('variant choice', () => {
  it('never repeats the last variant while there is a choice', () => {
    for (const id of FIGHTER_IDS) {
      const p = new VariantPicker(STYLES[id].use);
      for (const group of ['jab_head', 'cross_head', 'lhook_body', 'guard_high', 'duck', 'slipl', 'blockhit_l', 'hit_upper']) {
        let last = '';
        const seen = new Set<string>();
        for (let i = 0; i < 80; i++) {
          const n = p.pick(group);
          if (lettersOf(id, group).length > 1) expect(n, `${id} ${group}`).not.toBe(last);
          seen.add((last = n));
        }
        expect(seen.size).toBe(lettersOf(id, group).length);
      }
    }
  });

  it('follows the style table and survives a random number of 1', () => {
    const p = new VariantPicker({ jab_head: 'bc' }, () => 1);
    expect(p.pick('jab_head')).toBe('jab_head_c');
    expect(p.pick('jab_head')).toBe('jab_head_b');
    expect(() => p.pick('nothing')).toThrow();
  });
});

describe('naming', () => {
  const punch = (type: PunchType, hand: Hand, target: Target = 'head'): Punch => ({ type, hand, target });

  it('names punches by lead and rear hand', () => {
    expect(punchGroup(punch('jab', 'left'), false)).toBe('jab_head');
    expect(punchGroup(punch('cross', 'right', 'body'), false)).toBe('cross_body');
    expect(punchGroup(punch('leftHook', 'left'), false)).toBe('lhook_head');
    expect(punchGroup(punch('rightUppercut', 'right'), false)).toBe('rupper_head');
    // A southpaw plays everything mirrored: his right hand leads.
    expect(punchGroup(punch('jab', 'right'), true)).toBe('jab_head');
    expect(punchGroup(punch('cross', 'left'), true)).toBe('cross_head');
    expect(punchGroup(punch('rightHook', 'right'), true)).toBe('lhook_head');
    // A straight right from an orthodox body is a cross, whatever it was called.
    expect(punchGroup(punch('jab', 'right'), false)).toBe('cross_head');
  });

  it('names hits by side, height and strength', () => {
    expect(hitGroup(punch('cross', 'right'), 'head-left', 0.3, false)).toBe('hit_head_l_light');
    expect(hitGroup(punch('cross', 'right'), 'head-left', HEAVY, false)).toBe('hit_head_l_heavy');
    expect(hitGroup(punch('cross', 'right'), 'head-left', 0.3, true)).toBe('hit_head_r_light');
    expect(hitGroup(punch('leftHook', 'left', 'body'), 'body-right', 0.3, false)).toBe('hit_body_r');
    expect(hitGroup(punch('leftHook', 'left', 'body'), 'body-right', 0.9, false)).toBe('hit_body_heavy');
    expect(hitGroup(punch('leftUppercut', 'left'), 'head-right', 0.9, false)).toBe('hit_upper');
  });
});

describe('time warp', () => {
  it('lands exactly on time, runs forward and keeps the clip speed at impact', () => {
    const w = new PunchWarp();
    for (const c of Object.values(CLIPS)) {
      if (!c.impact) continue;
      for (const travel of [0.06, 0.12, 0.18, 0.26, 0.5, 0.9]) for (const from of [quickStart(c, travel), c.load!, 0]) {
        w.set(from, c.impact, travel, 0.9);
        expect(w.at(0)).toBeCloseTo(from, 6);
        expect(w.at(travel)).toBeCloseTo(c.impact, 6);
        let last = from;
        for (let i = 1; i <= 60; i++) {
          const t = w.at((travel * i) / 60);
          expect(t).toBeGreaterThanOrEqual(last - 1e-9);
          last = t;
        }
        // Never slower than drawn when the glove arrives, unless the punch has far more time than the clip.
        const speed = (w.at(travel) - w.at(travel - 1e-4)) / 1e-4;
        expect(speed).toBeGreaterThan(Math.min(0.98, (2.9 * (c.impact - from)) / travel));
        expect(w.at(travel + 0.1)).toBeCloseTo(c.impact + 0.09, 6);
      }
    }
  });
});

describe('clips', () => {
  it('mirror into the same pose on the other side', () => {
    const a = makePose(), b = makePose();
    for (const name of ['jab_head_a', 'ko_spin', 'idle_reed']) {
      const c = lib.clips.get(name)!;
      sampleClip(c, 0.31, a);
      sampleClip(c, 0.31, b, true);
      expect(b.pos[0]).toBeCloseTo(-a.pos[0], 6);
      BONES.forEach((_, i) => {
        const j = TWIN[i];
        expect(b.rot[j * 4]).toBeCloseTo(a.rot[i * 4], 6);
        expect(b.rot[j * 4 + 1]).toBeCloseTo(-a.rot[i * 4 + 1], 6);
        expect(b.rot[j * 4 + 3]).toBeCloseTo(a.rot[i * 4 + 3], 6);
      });
    }
  });

  it('loop without a seam', () => {
    const a = makePose(), b = makePose();
    for (const c of lib.clips.values()) {
      if (!c.loop) continue;
      sampleClip(c, 0, a);
      sampleClip(c, c.dur - 1e-6, b);
      for (let i = 0; i < a.rot.length; i += 4) {
        const dot = a.rot[i] * b.rot[i] + a.rot[i + 1] * b.rot[i + 1] + a.rot[i + 2] * b.rot[i + 2] + a.rot[i + 3] * b.rot[i + 3];
        expect(Math.abs(dot), `${c.name} ${BONES[i / 4]}`).toBeGreaterThan(0.99999);
      }
    }
  });
});

describe('fighter', () => {
  /** A bare skeleton of the clips' own proportions, scaled. */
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
  const make = (id: FighterId, k = 1) => new RiggedFighter(id, 'red', bareModel(k), lib);
  const run = (f: RiggedFighter, seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) f.update(1 / 60);
  };
  const at = new THREE.Vector3(), glove = new THREE.Vector3(), before = new THREE.Vector3();
  const bone = (f: RiggedFighter, name: string, out: THREE.Vector3) => {
    f.object.updateMatrixWorld(true);
    return out.setFromMatrixPosition(f.model.bones[name].matrixWorld);
  };

  it('puts the glove on the target at the right moment, at speed', () => {
    for (const id of FIGHTER_IDS) {
      const south = ROSTER[id].stance === 'southpaw';
      const f = make(id, ROSTER[id].height / 1.8);
      f.object.position.set(0.4, 0, -0.6);
      f.object.rotation.y = 0.3;
      const all: [PunchType, Hand, number][] = [
        ['jab', south ? 'right' : 'left', 180], ['cross', south ? 'left' : 'right', 220], ['leftHook', 'left', 260],
        ['rightHook', 'right', 260], ['leftUppercut', 'left', 280], ['rightUppercut', 'right', 280],
      ];
      for (const [type, hand, ms] of all) for (const target of ['head', 'body'] as const) {
        run(f, 1);
        at.set(0, target === 'head' ? 1.55 : 1.15, 1.05);
        f.object.updateMatrixWorld(true);
        f.object.localToWorld(at);
        f.punch({ type, hand, target }, ms, at);
        const n = Math.round(ms / 5);
        for (let i = 0; i < n; i++) {
          f.knuckles(hand, before);
          f.update(0.005);
        }
        f.knuckles(hand, glove);
        expect(glove.distanceTo(at), `${id} ${type} ${target}`).toBeLessThan(0.06);
        expect(glove.distanceTo(before) / 0.005, `${id} ${type} ${target} speed`).toBeGreaterThan(3);
      }
    }
  });

  it('swings the way the person did, and still lands on the same spot', () => {
    for (const id of FIGHTER_IDS) {
      // The same variant of the clip each time, so only the swing differs.
      const path = (type: PunchType, hand: Hand, swing?: Punch['swing']) => {
        const dice = vi.spyOn(Math, 'random').mockReturnValue(0.4);
        const f = make(id), pts: THREE.Vector3[] = [];
        run(f, 1);
        at.set(0, 1.55, 1.05);
        f.punch({ type, hand, target: 'head', swing }, 200, at);
        for (let i = 0; i < 40; i++) {
          f.update(0.005);
          pts.push(f.knuckles(hand, new THREE.Vector3()).clone());
        }
        dice.mockRestore();
        return pts;
      };
      for (const [type, hand, out] of [['leftHook', 'left', 1], ['rightHook', 'right', -1]] as const) {
        const tight = path(type, hand, [0.5, 0.25, 12]), wide = path(type, hand, [2, 0.25, 12]), plain = path(type, hand);
        const apart = wide.map((p, i) => out * (p.x - tight[i].x));
        expect(Math.max(...apart), `${id} ${type}`).toBeGreaterThan(0.1);
        for (const p of [tight, wide, plain]) expect(p.at(-1)!.distanceTo(at), `${id} ${type}`).toBeLessThan(0.06);
        // No kink where the bow comes in: at most half again what the clip alone does in 5 ms.
        for (const p of [tight, wide]) for (let i = 1; i < p.length; i++) expect(p[i].distanceTo(p[i - 1]), `${id} ${type} ${i}`).toBeLessThan(0.09);
      }
    }
  });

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
    let hit = 0;
    for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) {
      const p = to(face(FACE * 0.8 * (i / 3 - 1), LIP + ((BROW - LIP) * j) / 6));
      if (gloves.some(({ a, b, r }) => {
        const ab = b.clone().sub(a);
        const k = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
        return p.distanceTo(a.clone().addScaledVector(ab, k)) < r;
      })) hit++;
    }
    return { under, gap: inner[0] - inner[1], cover: hit / 49 };
  }

  it('leaves the face open in every stance, seen by the player', () => {
    for (const id of FIGHTER_IDS) for (const c of [{ hurt: 0, tired: 0, dazed: 0 }, { hurt: 0, tired: 1, dazed: 0 }, { hurt: 1, tired: 0, dazed: 0 }]) {
      const f = make(id, ROSTER[id].height / 1.8);
      f.setCondition(c);
      run(f, 4);
      for (let i = 0; i < 30; i++) {
        run(f, 0.15);
        const s = playerView(f);
        const at = `${id} ${JSON.stringify(c)} ${s.under.map((u) => (u * 100).toFixed(1))} gap ${(s.gap * 100).toFixed(1)}`;
        expect(s.cover, at).toBe(0);
        // Tops of the gloves at or under the chin.
        expect(Math.min(...s.under), at).toBeGreaterThan(-0.012);
        // A face wide apart, unless one hand hangs far below or both rest together under the chin (tanaka).
        if (Math.max(...s.under) < 0.1 && id !== 'tanaka') expect(s.gap, at).toBeGreaterThan(2 * FACE - 0.012);
      }
    }
  }, 60_000);

  it('closes a high guard in front of the face in time', () => {
    for (const id of FIGHTER_IDS) for (let n = 0; n < 6; n++) {
      const f = make(id, ROSTER[id].height / 1.8);
      run(f, 1 + n * 0.31);
      f.setDefense({ guard: true, duck: false, slip: 'none' });
      const step = (ms: number) => { for (let t = 0; t < ms; t += 5) f.update(0.005); };
      step(90);
      expect(playerView(f).cover, `${id} after 90 ms, ${f.status}`).toBeGreaterThan(0.4);
      step(50);
      expect(playerView(f).cover, `${id} after 140 ms, ${f.status}`).toBeGreaterThan(0.8);
      for (let i = 0; i < 12; i++) {
        run(f, 0.2);
        const s = playerView(f);
        expect(s.cover, `${id} held, ${f.status}`).toBeGreaterThan(0.85);
        expect(s.gap, `${id} held, ${f.status}`).toBeLessThan(0.02);
      }
    }
  }, 60_000);

  it('keeps the head up while winding up and punching', () => {
    const head = new THREE.Vector3(), home = new THREE.Vector3(), sum = new THREE.Vector3();
    for (const id of FIGHTER_IDS) {
      const south = ROSTER[id].stance === 'southpaw';
      const f = make(id, ROSTER[id].height / 1.8);
      run(f, 0.5);
      sum.set(0, 0, 0);
      for (let i = 0; i < 240; i++) {
        f.update(1 / 60);
        sum.add(bone(f, 'head', head));
      }
      home.copy(sum).divideScalar(240);
      const all: [PunchType, Hand, number][] = [
        ['jab', south ? 'right' : 'left', 180], ['cross', south ? 'left' : 'right', 220], ['leftHook', 'left', 260],
        ['rightHook', 'right', 260], ['leftUppercut', 'left', 280], ['rightUppercut', 'right', 280],
      ];
      for (const [type, hand, ms] of all) for (const target of ['head', 'body'] as const) for (let n = 0; n < 4; n++) {
        run(f, 1);
        const p: Punch = { type, hand, target };
        f.windup(p, 400);
        for (let i = 0; i < 90; i++) {
          if (i === 24) f.punch(p, ms, at.set(0, target === 'head' ? 1.6 : 1.15, 1.12));
          f.update(1 / 60);
          bone(f, 'head', head);
          const where = `${id} ${f.status} frame ${i}`;
          expect(home.y - head.y, `${where} down`).toBeLessThan(0.22);
          expect(Math.abs(head.x - home.x), `${where} side`).toBeLessThan(0.21);
          if (i < 20 && i % 5 === 0) expect(playerView(f).cover, `${where} face`).toBeLessThan(0.25);
        }
      }
    }
  }, 60_000);

  it('keeps the feet on the floor through a fight', () => {
    const f = make('okafor');
    const foot = new THREE.Vector3();
    const punch: Punch = { type: 'cross', hand: 'right', target: 'head' };
    run(f, 0.5);
    for (let i = 0; i < 600; i++) {
      if (i % 90 === 0) f.punch(punch, 220, at.set(0, 1.55, 1.05));
      if (i % 90 === 40) f.react({ outcome: 'hit', zone: 'head-left', punch, strength: 0.4, stagger: false });
      f.setDefense({ guard: i % 200 > 150, duck: i % 200 > 60 && i % 200 < 90, slip: 'none' });
      f.update(1 / 60);
      for (const s of ['l', 'r']) {
        bone(f, `ball_${s}`, foot);
        expect(foot.y, `ball at step ${i}`).toBeGreaterThan(0.005);
        expect(foot.y, `ball at step ${i}`).toBeLessThan(0.14);
      }
    }
  });

  it('goes down, stays down and gets up again', () => {
    for (const id of FIGHTER_IDS) for (const zone of ['head-left', 'head-right', 'body-left'] as const) {
      const f = make(id);
      const head = new THREE.Vector3();
      run(f, 0.5);
      f.knockdown(zone);
      run(f, 2.6);
      expect(bone(f, 'head', head).y, `${id} ${zone} down`).toBeLessThan(0.4);
      f.punch({ type: 'jab', hand: 'left', target: 'head' }, 180);
      run(f, 0.5);
      expect(bone(f, 'head', head).y, `${id} ${zone} still down`).toBeLessThan(0.4);
      f.getUp();
      run(f, 3.8);
      expect(bone(f, 'head', head).y, `${id} ${zone} up`).toBeGreaterThan(1.35);
      expect(Math.hypot(head.x, head.z)).toBeLessThan(0.45);
    }
  });

  it('breaks a wind-up when hit and leaves a thrown punch alone', () => {
    const f = make('volkov');
    const p: Punch = { type: 'cross', hand: 'right', target: 'head' };
    f.windup(p, 600);
    run(f, 0.2);
    expect(f.status).toMatch(/^windup cross_head/);
    f.react({ outcome: 'hit', zone: 'head-left', punch: p, strength: 0.3, stagger: false });
    expect(f.status).not.toMatch(/^windup/);
    f.punch(p, 220);
    run(f, 0.1);
    f.react({ outcome: 'hit', zone: 'head-left', punch: p, strength: 0.3, stagger: false });
    expect(f.status).toMatch(/^punch cross_head/);
    f.react({ outcome: 'hit', zone: 'head-left', punch: p, strength: 0.9, stagger: false });
    expect(f.status).toMatch(/^hit hit_head_l_heavy/);
  });

  it('is never still and never jumps', () => {
    for (const id of FIGHTER_IDS) {
      const f = make(id);
      const now = new Float32Array(BONES.length * 3), last = new Float32Array(BONES.length * 3);
      const v = new THREE.Vector3();
      const read = (o: Float32Array) => BONES.forEach((n, i) => bone(f, n, v).toArray(o, i * 3));
      run(f, 0.5);
      read(last);
      let moved = 0;
      for (let i = 0; i < 480; i++) {
        if (i === 60) f.setDefense({ guard: true, duck: false, slip: 'none' });
        if (i === 120) f.setDefense({ guard: false, duck: true, slip: 'none' });
        if (i === 150) f.setDefense({ guard: false, duck: false, slip: 'left' });
        if (i === 190) f.setDefense({ guard: false, duck: false, slip: 'none' });
        if (i === 250) f.setCondition({ hurt: 0.2, tired: 1, dazed: 0 });
        if (i === 400) f.setCondition({ hurt: 1, tired: 0.2, dazed: 1 });
        f.update(1 / 60);
        read(now);
        let step = 0;
        for (let b = 0; b < BONES.length; b++) step = Math.max(step, Math.hypot(now[b * 3] - last[b * 3], now[b * 3 + 1] - last[b * 3 + 1], now[b * 3 + 2] - last[b * 3 + 2]));
        expect(step, `${id} jump at frame ${i}`).toBeLessThan(0.26);
        moved += Math.abs(now[BONE.head * 3 + 1] - last[BONE.head * 3 + 1]);
        last.set(now);
      }
      expect(moved).toBeGreaterThan(0.2);
    }
  });

  it('stays far inside the CPU budget', () => {
    const f = make('reed');
    const p: Punch = { type: 'leftHook', hand: 'left', target: 'head' };
    run(f, 1);
    const t0 = performance.now();
    for (let i = 0; i < 2000; i++) {
      if (i % 50 === 0) f.punch(p, 260, at.set(0, 1.5, 1));
      if (i % 30 === 0) f.react({ outcome: 'hit', zone: 'head-right', punch: p, strength: 0.3, stagger: false });
      f.update(1 / 60);
    }
    expect((performance.now() - t0) / 2000).toBeLessThan(0.6);
  });
});

it('keeps the review page out of the build', () => {
  expect(existsSync('client/dev/anim.html')).toBe(true);
  expect(readFileSync('client/index.html', 'utf8')).not.toContain('/dev/');
  expect(readFileSync('vite.config.ts', 'utf8')).not.toContain('dev/anim');
});
