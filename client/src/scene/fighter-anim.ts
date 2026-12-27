import type { FighterId } from '../../../shared/roster.ts';
import { punchKind } from '../../../shared/rules.ts';
import type { Hand, Punch, Zone } from '../../../shared/types.ts';
import table from './clips.json';

/** Bones in the order poses are stored: parents before children. */
export const BONES = [
  'Root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head',
  'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
  'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r',
] as const;
export type BoneName = (typeof BONES)[number];
export const NB = BONES.length;
export const BONE = Object.fromEntries(BONES.map((n, i) => [n, i])) as Record<BoneName, number>;
export const PARENT = [-1, 0, 1, 2, 3, 4, 5, 4, 7, 8, 9, 4, 11, 12, 13, 1, 15, 16, 17, 1, 19, 20, 21] as const;
/** The same bone on the other side of the body. */
export const TWIN = BONES.map((n) => BONE[(n.endsWith('_l') ? `${n.slice(0, -2)}_r` : n.endsWith('_r') ? `${n.slice(0, -2)}_l` : n) as BoneName]);

export interface ClipInfo {
  /** The move, without the variant: jab_head, duck, idle. */
  group: string;
  dur: number;
  loop: boolean;
  /** Where the motion comes from: keyed by hand or a CMU take. */
  src: string;
  /** Punches: the moment the glove arrives, and the coiled pose a wind-up holds before it. */
  impact?: number;
  load?: number;
  /** Ducks and slips: the stretch that can be held. */
  hold?: number[];
  /** Knockdowns: which way he ends up lying. */
  down?: string;
  /** 'hold': the last pose is kept instead of going back to the guard. */
  end?: string;
  fighters?: string[];
}

export const CLIPS = table.clips as Record<string, ClipInfo>;
/** Hip height of the skeleton the clips were made on. */
export const CLIP_HIP = table.hip;
export const PUNCH_GROUPS = ['jab', 'cross', 'lhook', 'rhook', 'lupper', 'rupper'] as const;

const byGroup = new Map<string, string[]>();
for (const [name, c] of Object.entries(CLIPS)) byGroup.set(c.group, [...(byGroup.get(c.group) ?? []), name]);

/** Every clip of a move. */
export function variantsOf(group: string): readonly string[] {
  return byGroup.get(group) ?? [];
}

// ---------------------------------------------------------------- clip data

export interface Clip extends ClipInfo {
  name: string;
  fps: number;
  n: number;
  /** Local rotations, frame by frame, bone by bone, as 16-bit quaternions. */
  rot: Int16Array;
  /** Pelvis position in the Root's space. */
  pos: Float32Array;
}

export interface ClipLibrary {
  clips: Map<string, Clip>;
  /** Rest translation of each bone of the skeleton the clips were made on, and its rest rotation. */
  restT: Float32Array;
  restR: Float32Array;
}

interface Gltf {
  nodes: { name: string; translation?: number[]; rotation?: number[] }[];
  animations: { name: string; samplers: { input: number; output: number }[]; channels: { sampler: number; target: { node: number; path: string } }[] }[];
  accessors: { bufferView: number; componentType: number; count: number }[];
  bufferViews: { byteOffset?: number; byteLength: number }[];
}

/** Reads anims.glb straight into flat arrays; no scene graph, no keyframe tracks. */
export function parseClips(glb: ArrayBuffer): ClipLibrary {
  const dv = new DataView(glb);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB file');
  const jsonLen = dv.getUint32(12, true);
  const g = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jsonLen))) as Gltf;
  const bin = 20 + jsonLen + 8;
  const floats = (i: number, size: number) => {
    const a = g.accessors[i];
    return new Float32Array(glb, bin + (g.bufferViews[a.bufferView].byteOffset ?? 0), a.count * size);
  };
  const shorts = (i: number) => {
    const a = g.accessors[i];
    return new Int16Array(glb, bin + (g.bufferViews[a.bufferView].byteOffset ?? 0), a.count * 4);
  };
  const node = g.nodes.map((n) => BONE[n.name as BoneName]);
  const restT = new Float32Array(NB * 3);
  const restR = new Float32Array(NB * 4);
  g.nodes.forEach((n, i) => {
    if (node[i] === undefined) return;
    restT.set(n.translation ?? [0, 0, 0], node[i] * 3);
    restR.set(n.rotation ?? [0, 0, 0, 1], node[i] * 4);
  });
  const clips = new Map<string, Clip>();
  for (const a of g.animations) {
    const info = CLIPS[a.name];
    if (!info) continue;
    const times = floats(a.samplers[0].input, 1);
    const n = times.length;
    const rot = new Int16Array(n * NB * 4);
    for (let b = 0; b < NB; b++) {
      for (let f = 0; f < n; f++) for (let k = 0; k < 4; k++) rot[(f * NB + b) * 4 + k] = Math.round(restR[b * 4 + k] * 32767);
    }
    let pos = new Float32Array(n * 3);
    for (const c of a.channels) {
      const b = node[c.target.node];
      const out = a.samplers[c.sampler].output;
      if (c.target.path === 'translation') pos = floats(out, 3).slice();
      else {
        const src = shorts(out);
        for (let f = 0; f < n; f++) for (let k = 0; k < 4; k++) rot[(f * NB + b) * 4 + k] = src[f * 4 + k];
      }
    }
    clips.set(a.name, { ...info, name: a.name, fps: n > 2 ? Math.round(1 / (times[1] - times[0])) : 60, n, rot, pos });
  }
  return { clips, restT, restR };
}

/** A body pose: local rotations and the pelvis position in Root space. */
export interface Pose {
  rot: Float32Array;
  pos: Float32Array;
}

export function makePose(): Pose {
  const p = { rot: new Float32Array(NB * 4), pos: new Float32Array(3) };
  for (let i = 0; i < NB; i++) p.rot[i * 4 + 3] = 1;
  return p;
}

export function copyPose(from: Pose, to: Pose): void {
  to.rot.set(from.rot);
  to.pos.set(from.pos);
}

/** The clip's pose at time t (clamped, or wrapped for loops). `mirror` swaps left and right. */
export function sampleClip(c: Clip, t: number, out: Pose, mirror = false): void {
  if (c.loop) t = ((t % c.dur) + c.dur) % c.dur;
  else t = Math.min(Math.max(t, 0), c.dur);
  const i = Math.min(Math.floor(t * c.fps), c.n - 2);
  const t0 = i / c.fps;
  const u = Math.min(1, Math.max(0, (t - t0) / (Math.min((i + 1) / c.fps, c.dur) - t0)));
  const a = i * NB * 4;
  const b = a + NB * 4;
  const { rot } = c;
  const o = out.rot;
  const m = mirror ? -1 : 1;
  for (let k = 0; k < NB; k++) {
    const p = a + k * 4;
    const q = b + k * 4;
    const x = rot[p] + (rot[q] - rot[p]) * u;
    const y = (rot[p + 1] + (rot[q + 1] - rot[p + 1]) * u) * m;
    const z = (rot[p + 2] + (rot[q + 2] - rot[p + 2]) * u) * m;
    const w = rot[p + 3] + (rot[q + 3] - rot[p + 3]) * u;
    const s = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
    const d = (mirror ? TWIN[k] : k) * 4;
    o[d] = x * s;
    o[d + 1] = y * s;
    o[d + 2] = z * s;
    o[d + 3] = w * s;
  }
  const pa = i * 3;
  for (let k = 0; k < 3; k++) out.pos[k] = c.pos[pa + k] + (c.pos[pa + 3 + k] - c.pos[pa + k]) * u;
  if (mirror) out.pos[0] = -out.pos[0];
}

// ---------------------------------------------------------------- timing

/**
 * Maps the time since a punch was thrown to a time in its clip, so that the glove arrives exactly after `travel`
 * seconds. The clip's own speed is kept around the impact; the wind-up absorbs the difference.
 */
export class PunchWarp {
  private from = 0;
  private impact = 0;
  private travel = 1;
  private m0 = 1;
  private m1 = 1;
  private after = 1;

  /** `from` is where in the clip the motion starts; `after` the playback speed once the punch has landed. */
  set(from: number, impact: number, travel: number, after = 1): this {
    const n = impact - from;
    this.from = from;
    this.impact = impact;
    this.travel = Math.max(travel, 1e-3);
    // Slopes at both ends in clip seconds per real second, kept in the range where the curve never runs backwards.
    const mean = n / this.travel;
    this.m1 = Math.min(Math.max(1, mean), mean * 3) / mean;
    this.m0 = Math.max(0, Math.min(3 - this.m1, 1));
    if (n <= 1e-6) this.m0 = this.m1 = 0;
    this.after = after;
    return this;
  }

  /** Clip time after `t` seconds. */
  at(t: number): number {
    if (t >= this.travel) return this.impact + (t - this.travel) * this.after;
    const u = Math.max(0, t) / this.travel;
    const u2 = u * u;
    const u3 = u2 * u;
    const w = (u3 - 2 * u2 + u) * this.m0 + (3 * u2 - 2 * u3) + (u3 - u2) * this.m1;
    return this.from + (this.impact - this.from) * w;
  }
}

/** What the clips of each kind already show, in the measure of Punch.swing: toward the midline and up. */
const TYPICAL = { jab: [0.3, 0.35], cross: [0.35, 0.35], hook: [1.1, 0.25], uppercut: [0.25, 1.2] } as const;

/**
 * What a person's own swing adds to the clip: how much wider or lower the glove travels (metres
 * outward and up at the middle of the way), and how quickly the arm comes back. Nothing for bots.
 */
export function swingOf(p: Punch): { bow: readonly [number, number]; back: number } {
  if (!p.swing) return { bow: [0, 0], back: 1 };
  const [dx, dy, speed] = p.swing, [x, y] = TYPICAL[punchKind(p.type)];
  const lim = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  return { bow: [lim((dx - x) * 0.16, 0.13), lim((y - dy) * 0.12, 0.12)], back: 0.85 + 0.35 * Math.max(0, Math.min(1, (speed - 6) / 14)) };
}

/** Where in the clip a punch with no wind-up starts, given how long it has until impact. */
export function quickStart(c: ClipInfo, travel: number): number {
  const i = c.impact ?? 0;
  // At most a quarter faster than drawn; what does not fit is anticipation nobody would see.
  return Math.max(0, Math.min(i - 0.03, i - travel * 1.25));
}

// ---------------------------------------------------------------- choosing

/** Picks variants at random but never the same one twice in a row. */
export class VariantPicker {
  private last = new Map<string, string>();
  private lists: Partial<Record<string, string>>;
  private rnd: () => number;

  /** `lists` maps a move to the variant letters a fighter uses; repeats make a letter more likely. */
  constructor(lists: Partial<Record<string, string>>, rnd: () => number = Math.random) {
    this.lists = lists;
    this.rnd = rnd;
  }

  pick(group: string): string {
    const letters = this.lists[group];
    const all = letters ? [...letters].map((l) => `${group}_${l}`) : variantsOf(group);
    if (!all.length) throw new Error(`no clip for ${group}`);
    const last = this.last.get(group);
    const free = all.filter((n) => n !== last);
    const list = free.length ? free : all;
    const name = list[Math.min(list.length - 1, Math.floor(this.rnd() * list.length))];
    this.last.set(group, name);
    return name;
  }
}

/**
 * The clip group for a punch. Clips are drawn for an orthodox fighter and mirrored for a southpaw, so what counts
 * is whether the lead or the rear hand throws it.
 */
export function punchGroup(p: Punch, southpaw: boolean): string {
  const lead: Hand = southpaw ? 'right' : 'left';
  const isLead = p.hand === lead;
  const kind = p.type.endsWith('Hook') ? 'hook' : p.type.endsWith('Uppercut') ? 'upper' : 'straight';
  const move = kind === 'straight' ? (isLead ? 'jab' : 'cross') : `${isLead ? 'l' : 'r'}${kind}`;
  return `${move}_${p.target}`;
}

/** The clip group for a hit. `side` is the fighter's own side in clip space (swapped for a southpaw). */
export function hitGroup(p: Punch, zone: Zone, strength: number, southpaw: boolean): string {
  const left = zone.endsWith('left') !== southpaw;
  const s = left ? 'l' : 'r';
  if (zone.startsWith('body')) return strength >= HEAVY ? 'hit_body_heavy' : `hit_body_${s}`;
  if (p.type.endsWith('Uppercut')) return 'hit_upper';
  return `hit_head_${s}_${strength >= HEAVY ? 'heavy' : 'light'}`;
}

/** Hits at least this strong take over the whole body; lighter ones are added on top of what it is doing. */
export const HEAVY = 0.55;

// ---------------------------------------------------------------- styles

export interface FighterStyle {
  /** Variant letters per move. A move that is not listed uses every variant. */
  use: Partial<Record<string, string>>;
  /** Playback speed of punches after impact and of defensive moves. */
  speed: number;
  /** Speed of the idle loop. */
  bounce: number;
  /** Feet and hips against the common stance: width and length factors, metres lower, degrees turned further side on. */
  stance: { width: number; length: number; crouch: number; blade: number };
  /** How far the hand that is not punching stays in the fighter's own guard instead of coming home to the cheek. */
  own: { lead: number; rear: number };
  /** How much a hit moves him. */
  give: number;
  /** Extra lift for lying poses, for bodies thicker than the one the clips were made on. */
  lie: { back: number; front: number };
  /** Knockdowns he tends to take, as clip names. */
  falls: string[];
}

export const STYLES: Record<FighterId, FighterStyle> = {
  // Walks forward behind a high guard, digs to the body, never far from a crouch.
  ortega: {
    use: { jab_head: 'ac', jab_body: 'ab', cross_head: 'cca', cross_body: 'ab', lhook_head: 'aac', lhook_body: 'abc', rhook_head: 'ab', rhook_body: 'ab', lupper_head: 'ab', rupper_head: 'ac', guard_high: 'aab', guard_low: 'aab', duck: 'cb', slipl: 'ca', slipr: 'ca', stagger: 'ab', tired: 'ab' },
    speed: 1.08, bounce: 1.1, stance: { width: 1.08, length: 0.95, crouch: 0.02, blade: -4 }, own: { lead: 0, rear: 0 }, give: 0.8, lie: { back: 0.029, front: 0.034 }, falls: ['ko_knees', 'ko_front', 'ko_spin'],
  },
  // Long, slow, upright. Straight punches, leans back rather than ducking.
  volkov: {
    use: { jab_head: 'ac', cross_head: 'bba', cross_body: 'ab', lhook_head: 'bd', lhook_body: 'ac', rhook_head: 'ac', lupper_head: 'ab', rupper_head: 'ab', guard_high: 'ab', guard_low: 'ba', duck: 'ab', slipl: 'ba', slipr: 'ba', stagger: 'ac', tired: 'ca' },
    speed: 0.86, bounce: 0.8, stance: { width: 1.0, length: 1.05, crouch: 0, blade: 3 }, own: { lead: 0.35, rear: 0 }, give: 0.7, lie: { back: 0.034, front: 0.034 }, falls: ['ko_back', 'ko_front', 'ko_knees'],
  },
  // Side on, lead hand low, everything off a slip.
  reed: {
    use: { jab_head: 'bbd', jab_body: 'ba', cross_head: 'cbc', cross_body: 'ba', lhook_head: 'ac', lhook_body: 'ba', rhook_head: 'ab', lupper_head: 'bc', rupper_head: 'cac', guard_high: 'cb', guard_low: 'ba', duck: 'cb', slipl: 'abc', slipr: 'bca', stagger: 'ca', tired: 'cb' },
    speed: 1.14, bounce: 1.0, stance: { width: 0.94, length: 1.06, crouch: 0, blade: 8 }, own: { lead: 0.75, rear: 0 }, give: 1.0, lie: { back: 0, front: 0.034 }, falls: ['ko_spin', 'ko_back', 'ko_knees'],
  },
  // Square, tight, in constant motion.
  tanaka: {
    use: { jab_head: 'ada', cross_head: 'cac', cross_body: 'ab', lhook_head: 'ac', lhook_body: 'ba', rhook_head: 'ba', lupper_head: 'bab', rupper_head: 'ca', guard_high: 'aac', guard_low: 'a', duck: 'ac', slipl: 'ac', slipr: 'ac', stagger: 'ba', tired: 'ab' },
    speed: 1.28, bounce: 1.12, stance: { width: 1.0, length: 0.86, crouch: 0.015, blade: -8 }, own: { lead: 0.2, rear: 0.2 }, give: 1.15, lie: { back: 0.011, front: 0.049 }, falls: ['ko_spin', 'ko_knees', 'ko_back'],
  },
  // Winds up from the floor and hopes.
  moretti: {
    use: { jab_head: 'cb', jab_body: 'ba', cross_head: 'dbd', cross_body: 'ba', lhook_head: 'dbd', lhook_body: 'cac', rhook_head: 'cbc', rhook_body: 'bba', lupper_head: 'cac', rupper_head: 'ba', lupper_body: 'ba', rupper_body: 'ba', guard_high: 'bc', guard_low: 'ab', duck: 'ba', slipl: 'ba', slipr: 'ba', stagger: 'cb', tired: 'bc' },
    speed: 0.84, bounce: 0.9, stance: { width: 1.12, length: 0.85, crouch: 0, blade: -10 }, own: { lead: 0.6, rear: 0.6 }, give: 0.85, lie: { back: 0.037, front: 0.14 }, falls: ['ko_back', 'ko_front', 'ko_knees'],
  },
  // By the book, sharp.
  okafor: {
    use: { jab_head: 'aad', jab_body: 'a', cross_head: 'cac', cross_body: 'ab', lhook_head: 'aba', lhook_body: 'ab', rhook_head: 'ab', lupper_head: 'ba', rupper_head: 'ca', guard_high: 'aca', guard_low: 'a', duck: 'ac', slipl: 'ac', slipr: 'acb', stagger: 'ab', tired: 'ac' },
    speed: 1.18, bounce: 1.05, stance: { width: 1.0, length: 1.0, crouch: 0, blade: 0 }, own: { lead: 0, rear: 0 }, give: 1.0, lie: { back: 0.004, front: 0.04 }, falls: ['ko_knees', 'ko_back', 'ko_spin'],
  },
  // Southpaw. Awkward on purpose.
  byrne: {
    use: { jab_head: 'bdb', jab_body: 'ba', cross_head: 'dad', cross_body: 'ba', lhook_head: 'cbc', lhook_body: 'cbc', rhook_head: 'cac', rhook_body: 'ba', lupper_head: 'cbc', rupper_head: 'bab', lupper_body: 'ba', rupper_body: 'ba', guard_high: 'cbc', guard_low: 'ba', duck: 'cb', slipl: 'bcb', slipr: 'cb', stagger: 'ca', tired: 'cb' },
    speed: 1.04, bounce: 1.0, stance: { width: 1.05, length: 1.12, crouch: 0.01, blade: 6 }, own: { lead: 0.55, rear: 0.3 }, give: 1.1, lie: { back: 0, front: 0.027 }, falls: ['ko_spin', 'ko_front', 'ko_back'],
  },
  // Sixty years old: short punches, small moves, always in time.
  cutler: {
    use: { jab_head: 'ada', jab_body: 'a', cross_head: 'cbc', cross_body: 'ab', lhook_head: 'ab', lhook_body: 'ba', rhook_head: 'ab', lupper_head: 'bab', rupper_head: 'cac', guard_high: 'bab', guard_low: 'ab', duck: 'ab', slipl: 'ab', slipr: 'ab', stagger: 'bc', tired: 'ba' },
    speed: 0.96, bounce: 0.85, stance: { width: 0.96, length: 0.94, crouch: 0, blade: 0 }, own: { lead: 0.35, rear: 0.35 }, give: 0.95, lie: { back: 0.01, front: 0.031 }, falls: ['ko_knees', 'ko_back', 'ko_front'],
  },
};

/** Letters without repeats, for lists that carry weights. */
export function lettersOf(id: FighterId, group: string): string[] {
  return [...new Set(STYLES[id].use[group] ?? variantsOf(group).map((n) => n.slice(group.length + 1)).join(''))];
}
