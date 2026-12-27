import * as THREE from 'three';
import type { FighterId } from '../../../shared/roster.ts';
import { ROSTER } from '../../../shared/roster.ts';
import type { Punch, Zone } from '../../../shared/types.ts';
import { FRESH, type Condition, type Corner, type Fighter3D, type HitReaction, type VisibleDefense } from './contracts.ts';
import {
  BONE, BONES, CLIP_HIP, HEAVY, NB, PARENT, PunchWarp, STYLES, VariantPicker, copyPose, hitGroup, makePose, parseClips, punchGroup, swingOf,
  quickStart, sampleClip, type Clip, type ClipLibrary, type FighterStyle, type Pose,
} from './fighter-anim.ts';
import { GLOVE_TINT, loadFighter, type FighterModel } from './fighter-assets.ts';
import { clamp, ease, qAxis, qBetween, qDiv, qMix, qMul, qMulInv, qRot, qShare, smooth, type Arr } from './fighter-math.ts';

/** Shoulder width the tracker's head offsets are measured in, in metres. */
const SHOULDER = 0.38;
/** From the wrist to the front of the glove, in the hand bone's space on the skeleton the clips were made on. */
const KNUCKLE = 0.15;
const KNUCKLE_L = new Float32Array([0.111, 0.989, -0.097]);
/** The opponent's eye in the fighter's own space, as the first-person view places it. */
const EYE_Y = 1.6, EYE_Z = 1.24;
/** Furthest the head leaves the stance during wind-ups and punches, metres. Beyond that it would read as a dodge. */
const HEAD_DOWN = 0.18, HEAD_SIDE = 0.15;
/** Middle of the feet in the common stance. */
const STANCE_X = 0.017, STANCE_Z = 0.035;
const SIDES = [
  { sx: 1, cl: BONE.clavicle_l, up: BONE.upperarm_l, lo: BONE.lowerarm_l, ha: BONE.hand_l, th: BONE.thigh_l, ca: BONE.calf_l, fo: BONE.foot_l, ba: BONE.ball_l },
  { sx: -1, cl: BONE.clavicle_r, up: BONE.upperarm_r, lo: BONE.lowerarm_r, ha: BONE.hand_r, th: BONE.thigh_r, ca: BONE.calf_r, fo: BONE.foot_r, ba: BONE.ball_r },
] as const;
const IDENTITY = new Float32Array([0, 0, 0, 1]);
const RAD = Math.PI / 180;

type Kind = 'windup' | 'punch' | 'hit' | 'fall' | 'down' | 'getup' | 'show';

/** The one clip that owns the whole body right now. */
interface Act {
  kind: Kind;
  clip: Clip;
  /** Seconds since it started, and playback speed. */
  t: number;
  speed: number;
  /** How far it replaces what is underneath, for hits of different strength. */
  weight: number;
  /** Wind-up length in seconds. */
  ms: number;
}

interface Extra {
  clip: Clip | null;
  t: number;
  weight: number;
  /** Cancelled: fades out instead of finishing. */
  gone: boolean;
  first: Pose;
}

/** Angle of a rotation, radians. */
const turnOf = (q: Arr, i: number): number => 2 * Math.acos(Math.min(1, Math.abs(q[i + 3])));

let library: Promise<ClipLibrary> | null = null;

/** The shared clips, downloaded once. */
export function loadClips(): Promise<ClipLibrary> {
  library ??= fetch(`${import.meta.env.BASE_URL}fighters/anims.glb`).then(async (r) => {
    if (!r.ok) throw new Error(`anims.glb: ${r.status}`);
    return parseClips(await r.arrayBuffer());
  });
  library.catch(() => (library = null));
  return library;
}

/** Damped spring back to zero, for what a hit leaves shaking. */
class Shake {
  x = 0;
  private v = 0;
  constructor(private hz: number, private damp: number) {}

  push(v: number): void {
    this.v += v;
  }

  update(dt: number): number {
    const w = this.hz * 2 * Math.PI;
    const n = Math.max(1, Math.ceil(dt * 240));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (-w * w * this.x - 2 * this.damp * w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }

  clear(): void {
    this.x = this.v = 0;
  }
}

/**
 * A skinned fighter driven by the shared clips. Every frame one pose is put together in layers:
 * loop (guard, tired, hurt), held guard, duck or slip, the current action, then light hits, breath, balance and gaze
 * on top, and at the end inverse kinematics that plants the feet and carries a punching glove to its target.
 */
export class RiggedFighter implements Fighter3D {
  readonly object = new THREE.Group();
  readonly id: FighterId;
  readonly model: FighterModel;
  private lib: ClipLibrary;
  private style: FighterStyle;
  private southpaw: boolean;
  private picker: VariantPicker;
  private bones: THREE.Bone[];

  // Skeleton: rest offsets of this body, and what turns a clip rotation into one for its joints.
  private restT = new Float32Array(NB * 3);
  private fix = new Float32Array(NB * 4);
  private scale = 1;
  private legA = [0, 0];
  private legB = [0, 0];
  /** Height of the ball of the foot above that of the scaled clip skeleton: thicker soles. */
  private sole = 0;

  // Poses, reused every frame.
  private pose = makePose();
  private tmp = makePose();
  private tmp2 = makePose();
  /** What was shown last frame, before the additive layers. */
  private shown = makePose();
  private offset = makePose();
  private offT = 1;
  private offDur = 0;
  /** The punching arm goes from where it is straight to the target, so its own difference melts more slowly. */
  private armDur = 0;
  private W = new Float32Array(NB * 4);
  private P = new Float32Array(NB * 3);
  private base = new Float32Array(NB * 4);
  private baseP = new Float32Array(NB * 3);
  /** Upper body on the clips' own skeleton, to keep the gloves where the clip has them from the face. */
  private upW = new Float32Array(NB * 4);
  private upP = new Float32Array(NB * 3);
  private held = new Float32Array(2);
  /** Head in his own idle, and how that differs from the stance the punches start from. */
  private idleHead = new Float32Array(3);
  private tall = new Float32Array(2);
  private tallK = 0;
  private extra = new Float32Array(2);
  private clipHead = new Float32Array(2);
  private q = new Float32Array(16);
  private v = new Float32Array(24);

  // Feet: where the clip wants them, and what is left of the way there after a change of clip.
  private foot = new Float32Array(6);
  private ankle = new Float32Array(6);
  private footQ = new Float32Array(8);
  private footShown = new Float32Array(6);
  private footOff = new Float32Array(6);
  private footQShown = new Float32Array(8);
  private footQOff = new Float32Array(8);
  private footT = 1;

  // Loops.
  private loops: { clip: Clip | null; t: number; w: number }[];
  private cond: Condition = { ...FRESH };
  private want: Condition = { ...FRESH };
  // Held defense.
  private def: VisibleDefense = { guard: false, duck: false, slip: 'none' };
  private guard: Clip | null = null;
  private guardLow = false;
  private guardT = 0;
  private guardW = 0;
  private guardWas = false;
  private braceT = 9;
  /** Crouched behind a high guard: covers head and body. */
  private tuck = 0;
  private dodge: Clip | null = null;
  private dodgeKey = '';
  private dodgeT = 0;
  private dodgeHeld = false;
  private holdT = 0;
  // Action.
  private act: Act | null = null;
  private acts: Act = { kind: 'show', clip: null as unknown as Clip, t: 0, speed: 1, weight: 1, ms: 0 };
  private queued: (() => void) | null = null;
  private lying = 0;
  private lieOn: 'back' | 'front' = 'back';
  private warp = new PunchWarp();
  private punchSide = 0;
  private hasTarget = false;
  /** Way the glove still has to go at impact, split into what the hips and what the arm cover. */
  private lunge = new Float32Array(3);
  private armD = new Float32Array(3);
  /** How far the glove swings out and up on its way, on top of the clip, metres. */
  private swing: readonly [number, number] = [0, 0];
  /** The hips' and the feet's share as it is now; follows the plan and runs out softly when a punch is cut short. */
  private hip = new Float32Array(3);
  private stepped = new Float32Array(3);
  private travel = 0;

  // Additive.
  private extras: Extra[] = Array.from({ length: 5 }, () => ({ clip: null, t: 0, weight: 0, gone: false, first: makePose() }));
  private shake = { yaw: new Shake(3.6, 0.32), pitch: new Shake(3.2, 0.34), roll: new Shake(3.9, 0.3), chest: new Shake(2.4, 0.42), hipX: new Shake(1.9, 0.5), hipZ: new Shake(1.9, 0.5) };
  private breath = Math.random() * 6;
  private time = Math.random() * 100;
  private leanGoal = { x: 0, y: 0 };
  private lean = { x: 0, y: 0 };
  private look: THREE.Vector3 | null = null;
  /** The camera that drew him last. Up close and in front it is the player's face, so he looks at it. */
  private eye = new THREE.Vector3(0, 0, -1e3);
  private gazeYaw = 0;
  private gazePitch = 0;

  // Face.
  private blinkIn = 2;
  private blinkT = -1;
  private pain = 0;
  private snarl = 0;
  private smile = 0;
  private mouth = 0;
  private swell = [0, 0];

  private mInv = new THREE.Matrix4();
  private vec = new THREE.Vector3();

  static async load(id: FighterId, corner: Corner): Promise<RiggedFighter> {
    const [model, lib] = await Promise.all([loadFighter(id), loadClips()]);
    return new RiggedFighter(id, corner, model, lib);
  }

  constructor(id: FighterId, corner: Corner, model: FighterModel, lib: ClipLibrary) {
    this.id = id;
    this.model = model;
    this.lib = lib;
    this.style = STYLES[id];
    this.southpaw = ROSTER[id].stance === 'southpaw';
    this.picker = new VariantPicker(this.style.use);
    this.object.add(model.scene);
    this.bones = BONES.map((n) => model.bones[n]);
    this.measure();
    this.loops = [
      { clip: this.clip(`idle_${id}`), t: Math.random() * 3, w: 1 },
      { clip: null, t: 0, w: 0 },
      { clip: null, t: 0, w: 0 },
    ];
    this.stanceHead();
    this.setCorner(corner);
    this.watchCamera();
    this.update(0);
  }

  private watchCamera(): void {
    let mesh: THREE.Mesh | undefined;
    this.model.scene.traverse((o) => {
      if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
    });
    if (!mesh) return;
    const before = mesh.onBeforeRender;
    mesh.onBeforeRender = (r, s, camera, g, m, group) => {
      before.call(mesh!, r, s, camera, g, m, group);
      this.eye.setFromMatrixPosition(camera.matrixWorld);
    };
  }

  setCorner(c: Corner): void {
    this.model.setGloveColor(GLOVE_TINT[c]);
  }

  setDefense(def: VisibleDefense): void {
    this.def.guard = def.guard;
    this.def.duck = def.duck;
    this.def.slip = def.slip;
    this.def.low = def.low;
  }

  setLean(x: number, y: number): void {
    this.leanGoal.x = x;
    this.leanGoal.y = y;
  }

  setCondition(c: Condition): void {
    this.want.hurt = c.hurt;
    this.want.tired = c.tired;
    this.want.dazed = c.dazed;
  }

  /** What he looks at, in world space; null for the camera when it stands where an opponent would, else straight ahead. */
  lookAt(p: THREE.Vector3 | null): void {
    this.look = p;
  }

  windup(punch: Punch, ms: number): void {
    if (this.floored()) return;
    this.punchSide = this.sideOf(punch);
    this.play('windup', this.clip(this.picker.pick(punchGroup(punch, this.southpaw))), 0.12);
    this.act!.ms = Math.max(0.05, ms / 1000);
  }

  punch(punch: Punch, ms: number, target?: THREE.Vector3): void {
    if (this.floored()) return;
    const group = punchGroup(punch, this.southpaw);
    const travel = Math.max(0.05, ms / 1000);
    let from: number;
    let clip: Clip;
    if (this.act?.kind === 'windup' && this.act.clip.group === group) {
      clip = this.act.clip;
      from = Math.min(this.windupTime(this.act), clip.impact! - 0.05);
      this.act.kind = 'punch';
      this.act.t = 0;
    } else {
      clip = this.clip(this.picker.pick(group));
      from = quickStart(clip, travel);
      this.play('punch', clip, 0.07);
    }
    this.punchSide = this.sideOf(punch);
    const own = swingOf(punch);
    this.swing = own.bow;
    this.warp.set(from, clip.impact!, travel, this.style.speed * own.back * (1 - 0.28 * this.cond.tired));
    this.travel = travel;
    this.snarl = 1;
    this.aim(clip, target);
  }

  react(r: HitReaction): void {
    if (r.outcome === 'dodge') return;
    const k = clamp(r.strength, 0, 1) * this.style.give;
    const left = r.zone.endsWith('left');
    const head = r.zone.startsWith('head');
    if (r.outcome === 'block') {
      const g = head ? `blockhit_${left !== this.southpaw ? 'l' : 'r'}` : 'blockhit_body';
      this.addExtra(this.clip(this.picker.pick(g)), 0.75 + 0.6 * k);
      this.shake.chest.push(-1.2);
      return;
    }
    this.pain = Math.max(this.pain, 0.45 + 0.55 * k);
    const up = r.punch.type.endsWith('Uppercut');
    const side = left ? -1 : 1;
    const j = 0.75 + Math.random() * 0.5;
    if (head) {
      this.blinkT = 0;
      this.shake.yaw.push(side * (up ? 1 : 5) * k * j);
      this.shake.pitch.push(-(up ? 7 : 3.2) * k * j);
      this.shake.roll.push(-side * 4 * k * j);
      const i = left ? 0 : 1;
      this.swell[i] = Math.min(1, this.swell[i] + 0.1 * k);
    } else this.shake.pitch.push(2.4 * k * j);
    this.shake.chest.push((head ? -2 : 2.6) * k);
    this.shake.hipX.push(side * 0.5 * k);
    this.shake.hipZ.push(-0.7 * k);
    if (this.lying > 0.05 || this.act?.kind === 'fall' || this.act?.kind === 'getup') return;
    if (r.stagger) {
      this.play('hit', this.clip(this.picker.pick('stagger')), 0.05);
      return;
    }
    const clip = this.clip(this.picker.pick(hitGroup(r.punch, r.zone, r.strength, this.southpaw)));
    if (r.strength >= HEAVY) {
      this.play('hit', clip, 0.045);
      this.act!.weight = clamp(0.72 + 0.4 * k, 0, 1);
    } else {
      // A hit during a wind-up breaks it; a punch already on its way goes through.
      if (this.act?.kind === 'windup') this.stop(0.12);
      this.addExtra(clip, 0.85 + 0.9 * k);
    }
  }

  knockdown(from: Zone): void {
    if (this.act && (this.act.kind === 'fall' || this.act.kind === 'down')) return;
    const left = from.endsWith('left') !== this.southpaw;
    let name = from.startsWith('body') ? 'ko_knees' : this.style.falls[Math.min(2, Math.floor(Math.random() ** 1.4 * 3))];
    // He can only be spun away from the punch.
    if (name === 'ko_spin' && !left) name = 'ko_back';
    this.guardW = 0;
    this.dodge = null;
    this.queued = null;
    for (const e of this.extras) e.gone = true;
    this.play('fall', this.clip(name), 0.05);
    this.lieOn = this.act!.clip.down === 'front' ? 'front' : 'back';
    this.pain = 1;
  }

  getUp(): void {
    const up = () => this.play('getup', this.clip(`getup_${this.lieOn}`), 0.25);
    if (this.act?.kind === 'fall') this.queued = up;
    else if (this.act?.kind === 'down') up();
  }

  perform(what: 'intro' | 'taunt' | 'win' | 'lose'): number {
    const clip = this.clip(what === 'lose' ? this.picker.pick('lose') : `${what}_${this.id}`);
    if (this.floored()) return clip.dur;
    this.play('show', clip, what === 'intro' ? 0.12 : 0.22);
    if (what === 'win' || what === 'taunt') this.smile = 1;
    return clip.dur;
  }

  reset(): void {
    const floored = this.lying > 0.02;
    this.act = null;
    this.queued = null;
    this.dodge = null;
    this.dodgeKey = '';
    this.lying = 0;
    this.guardW = 0;
    this.pain = this.snarl = this.smile = 0;
    for (const e of this.extras) e.gone = true;
    if (this.want.hurt < 0.05) this.swell[0] = this.swell[1] = 0;
    if (floored) {
      for (const e of this.extras) e.clip = null;
      for (const s of Object.values(this.shake)) s.clear();
      this.offT = 1;
      this.offDur = 0;
      this.footT = 1;
    } else this.rebase(0.25);
    this.update(0);
  }

  zonePosition(zone: Zone, out: THREE.Vector3): THREE.Vector3 {
    const { v, W, P } = this;
    const head = zone.startsWith('head');
    const sx = zone.endsWith('left') ? 1 : -1;
    const b = head ? BONE.head : BONE.spine_02;
    const s = this.scale;
    v[0] = sx * (head ? 0.07 : 0.115) * s;
    v[1] = (head ? 0.07 : 0.06) * s;
    v[2] = (head ? 0.095 : 0.12) * s;
    // The rest frames of head and trunk look forward along their own +z closely enough for a marker.
    qRot(v, 0, W, b * 4, v, 0);
    out.set(P[b * 3] + v[0], P[b * 3 + 1] + v[1], P[b * 3 + 2] + v[2]);
    this.object.updateWorldMatrix(true, false);
    return this.object.localToWorld(out);
  }

  /** World position of the front of a glove, for checks. */
  knuckles(side: 'left' | 'right', out: THREE.Vector3): THREE.Vector3 {
    this.knuckleAt(side === 'left' ? 0 : 1, this.v, 0);
    out.set(this.v[0], this.v[1], this.v[2]);
    this.object.updateWorldMatrix(true, false);
    return this.object.localToWorld(out);
  }

  /** What is playing, for the viewer. */
  get status(): string {
    const a = this.act;
    const extra = this.extras.filter((e) => e.clip).map((e) => e.clip!.name).join(' ');
    return `${a ? `${a.kind} ${a.clip.name} ${this.actTime(a).toFixed(2)}` : this.dodge ? `${this.dodge.name} ${this.dodgeT.toFixed(2)}` : this.guardW > 0.5 ? this.guard?.name : this.loops[0].clip?.name} ${extra}`;
  }

  /** Plays one clip as it is, for the viewer. */
  playClip(name: string): number {
    const clip = this.clip(name);
    this.lying = 0;
    this.hasTarget = false;
    this.play(name.startsWith('down') ? 'down' : name.startsWith('ko_') ? 'fall' : name.startsWith('getup') ? 'getup' : 'show', clip, 0.1);
    if (/^(ko|down|getup)/.test(name)) this.lieOn = clip.down === 'front' || name.endsWith('front') ? 'front' : 'back';
    return clip.dur;
  }

  update(dt: number): void {
    dt = clamp(dt, 0, 0.1);
    this.time += dt;
    this.cond.hurt = ease(this.cond.hurt, this.want.hurt, 2.5, dt);
    this.cond.tired = ease(this.cond.tired, this.want.tired, 1.5, dt);
    this.cond.dazed = ease(this.cond.dazed, this.want.dazed, 6, dt);
    this.advance(dt);
    this.layer();
    this.planFeet(dt);
    this.settle(dt);
    copyPose(this.pose, this.shown);
    this.additive(dt);
    this.stand(dt);
    this.write();
    this.face(dt);
  }

  // ---------------------------------------------------------------- skeleton

  private measure(): void {
    const { restT, fix } = this;
    const rl = new Float32Array(NB * 4);
    const w = new Float32Array(NB * 4);
    const p = new Float32Array(NB * 3);
    const bw = new Float32Array(NB * 4);
    const bp = new Float32Array(NB * 3);
    this.bones.forEach((b, i) => {
      b.position.toArray(restT, i * 3);
      b.quaternion.toArray(rl, i * 4);
    });
    this.fk(rl, restT, restT, w, p);
    this.fk(this.lib.restR, this.lib.restT, this.lib.restT, bw, bp);
    // Limbs keep the direction the clip gives them. Trunk, head, hands and feet keep their turn from rest, because
    // their bones lie at slightly different angles in bodies of different shape.
    for (let b = 0; b < NB; b++) {
      if (/^(clavicle|upperarm|lowerarm|thigh|calf)/.test(BONES[b])) fix.set(IDENTITY, b * 4);
      else qMulInv(fix, b * 4, bw, b * 4, w, b * 4);
    }
    this.scale = p[BONE.pelvis * 3 + 1] / (CLIP_HIP || bp[BONE.pelvis * 3 + 1]);
    const len = (b: number) => Math.hypot(restT[b * 3], restT[b * 3 + 1], restT[b * 3 + 2]);
    SIDES.forEach((s, i) => {
      this.legA[i] = len(s.ca);
      this.legB[i] = len(s.fo);
    });
    this.sole = p[BONE.ball_l * 3 + 1] - bp[BONE.ball_l * 3 + 1] * this.scale;
  }

  /** Forward kinematics into world arrays. `pel` gives the pelvis position, `t` the offsets of the other bones. */
  private fk(rot: Arr, t: Arr, pel: Arr, W: Arr, P: Arr, pelAt = pel === t ? BONE.pelvis * 3 : 0, upto: number = NB): void {
    const v = this.v;
    for (let b = 0; b < upto; b++) {
      const p = PARENT[b];
      if (p < 0) {
        for (let i = 0; i < 4; i++) W[i] = rot[i];
        P[0] = t[0];
        P[1] = t[1];
        P[2] = t[2];
        continue;
      }
      if (b === BONE.pelvis) qRot(v, 0, W, p * 4, pel, pelAt);
      else qRot(v, 0, W, p * 4, t, b * 3);
      P[b * 3] = P[p * 3] + v[0];
      P[b * 3 + 1] = P[p * 3 + 1] + v[1];
      P[b * 3 + 2] = P[p * 3 + 2] + v[2];
      qMul(W, b * 4, W, p * 4, rot, b * 4);
    }
  }

  /** Where the head is on average while he stands in his guard. */
  private stanceHead(): void {
    const { tmp, base, baseP, idleHead, tall } = this;
    const h = BONE.head * 3;
    const idle = this.loops[0].clip!;
    idleHead.fill(0);
    for (let i = 0; i < 12; i++) {
      sampleClip(idle, (idle.dur * i) / 12, tmp, this.southpaw);
      this.fk(tmp.rot, this.lib.restT, tmp.pos, base, baseP, 0, BONE.head + 1);
      for (let j = 0; j < 3; j++) idleHead[j] += (baseP[h + j] * this.scale) / 12;
    }
    sampleClip(this.clip('jab_head_a'), 0, tmp, this.southpaw);
    this.fk(tmp.rot, this.lib.restT, tmp.pos, base, baseP, 0, BONE.head + 1);
    tall[0] = idleHead[0] - baseP[h] * this.scale;
    tall[1] = idleHead[1] - baseP[h + 1] * this.scale;
  }

  private clip(name: string): Clip {
    const c = this.lib.clips.get(name);
    if (!c) throw new Error(`missing clip ${name}`);
    return c;
  }

  /** 0 for the arm on +x (his left), 1 for the other. */
  private sideOf(p: Punch): number {
    return p.hand === 'left' ? 0 : 1;
  }

  private floored(): boolean {
    const k = this.act?.kind;
    return k === 'fall' || k === 'down' || k === 'getup';
  }

  // ---------------------------------------------------------------- what plays

  private play(kind: Kind, clip: Clip, fade: number): void {
    const a = this.acts;
    a.kind = kind;
    a.clip = clip;
    a.t = 0;
    a.speed = 1;
    a.weight = 1;
    a.ms = 0;
    this.act = a;
    if (kind !== 'punch' && kind !== 'windup') this.hasTarget = false;
    this.rebase(fade);
  }

  private stop(fade: number): void {
    this.act = null;
    this.rebase(fade);
  }

  /** The next pose starts from what is on screen and the difference melts away over `dur` seconds. */
  private rebase(dur: number): void {
    this.offDur = -dur;
  }

  private windupTime(a: Act): number {
    // Coils fast, then keeps creeping, so the pose is readable early and never frozen.
    const u = a.t / a.ms;
    const l = a.clip.load ?? 0;
    const k = u < 0.7 ? smooth(u, 0, 0.7) * 0.92 : 0.92 + 0.08 * Math.min(1, (u - 0.7) / 0.3);
    return l * k + 0.012 * Math.min(u, 1.3);
  }

  private actTime(a: Act): number {
    return a.kind === 'windup' ? this.windupTime(a) : a.kind === 'punch' ? this.warp.at(a.t) : a.t * a.speed;
  }

  private advance(dt: number): void {
    const a = this.act;
    if (a) {
      a.t += dt;
      const t = this.actTime(a);
      const end = a.clip.dur;
      if (a.kind === 'windup') {
        if (a.t > a.ms + 0.25) this.stop(0.25);
      } else if (a.kind === 'fall') {
        if (t >= end - 0.05) {
          if (this.queued) this.queued();
          else this.play('down', this.clip(`down_${this.lieOn}`), 0.3);
          this.queued = null;
        }
      } else if (a.kind !== 'down' && !a.clip.loop && t >= end - 0.03 && a.clip.end !== 'hold') this.stop(0.24);
    }
    const goal = this.act && (this.act.kind === 'down' || (this.act.kind === 'fall' && this.act.t > 0.35) || (this.act.kind === 'getup' && this.act.t < this.act.clip.dur * 0.45)) ? 1 : 0;
    this.lying = ease(this.lying, goal, 7, dt);

    // Loops underneath.
    const tired = smooth(this.cond.tired, 0.3, 0.85);
    const hurt = smooth(this.cond.hurt, 0.35, 0.9) * 0.85;
    const idle = this.loops[0], tl = this.loops[1], hl = this.loops[2];
    if (tired > 0.01 && tl.w < 0.02) tl.clip = this.clip(this.picker.pick('tired'));
    if (hurt > 0.01 && hl.w < 0.02) hl.clip = this.clip(this.picker.pick('hurt'));
    tl.w = tired;
    hl.w = hurt * (1 - tired * 0.4);
    idle.t += dt * this.style.bounce * (1 - 0.45 * tired) * (1 - 0.25 * hurt);
    tl.t += dt * (0.85 + 0.35 * this.cond.tired);
    hl.t += dt;

    // Guard. The rules count it as soon as it is up, so it has to be readable within 90 ms.
    const g = (this.def.guard || !!this.def.low) && !this.floored();
    const low = !this.def.guard;
    if (g && this.act && !this.guardWas) {
      // Whatever is left of a finished punch, a hit or a taunt gives way to it.
      const a = this.act;
      if ((a.kind === 'punch' && a.t > this.travel + 0.05) || (a.kind === 'hit' && a.t > 0.3) || a.kind === 'show') this.stop(0.1);
    }
    if (g && (!this.guard || this.guardW < 0.02 || low !== this.guardLow)) {
      if (this.guardW > 0.3) this.rebase(0.1);
      this.guard = this.clip(this.picker.pick(low ? 'guard_low' : 'guard_high'));
      this.guardLow = low;
      this.guardT = 0;
    }
    if (g && !this.guardWas) this.braceT = 0;
    this.guardWas = g && !this.act;
    this.guardT += dt;
    this.braceT += dt;
    this.guardW = clamp(this.guardW + (g ? dt / 0.1 : -dt / 0.16), 0, 1);
    this.tuck = ease(this.tuck, g && this.def.guard && this.def.low ? 1 : 0, 20, dt);

    // Ducks and slips: in at once, held as long as he holds, out from the end of the held stretch.
    const key = this.floored() ? '' : this.def.duck ? 'duck' : this.def.slip === 'none' ? '' : (this.def.slip === 'left') !== this.southpaw ? 'slipl' : 'slipr';
    if (key && key !== this.dodgeKey) {
      const a = this.act;
      if (a && ((a.kind === 'punch' && a.t > this.travel + 0.05) || a.kind === 'show')) this.act = null;
      this.dodge = this.clip(this.picker.pick(key));
      this.dodgeT = 0;
      this.holdT = 0;
      this.rebase(this.dodgeKey ? 0.18 : 0.08);
    }
    this.dodgeKey = key;
    this.dodgeHeld = !!key;
    if (this.dodge) {
      const h0 = this.dodge.hold![0], h1 = this.dodge.hold![1];
      // The head has to be off the line within about 150 ms.
      const fast = Math.max(1.05, h0 / 0.155) * (1 - 0.15 * this.cond.tired);
      if (this.dodgeT < h0) this.dodgeT = Math.min(h0, this.dodgeT + dt * fast);
      else if (this.dodgeHeld) {
        // Held: drifts back and forth through the held stretch instead of freezing.
        this.holdT += dt;
        this.dodgeT = h0 + (h1 - h0) * (0.5 - 0.5 * Math.cos(this.holdT * 1.7)) * 0.8;
      } else this.dodgeT += dt * this.style.speed * (1 - 0.2 * this.cond.tired) * (this.dodgeT < h1 ? 1.8 : 1);
      if (this.dodgeT >= this.dodge.dur - 0.03) {
        this.dodge = null;
        this.rebase(0.24);
      }
    }
    for (const e of this.extras) {
      if (!e.clip) continue;
      e.t += dt;
      if (e.gone) e.weight -= dt * 9;
      if (e.t >= e.clip.dur || e.weight <= 0) e.clip = null;
    }
  }

  /** Mixes `from` into the working pose. */
  private mix(from: Pose, w: number, b0 = 1, b1 = NB): void {
    const a = this.pose;
    for (let b = b0; b < b1; b++) qMix(a.rot, b * 4, a.rot, b * 4, from.rot, b * 4, w);
    if (b0 <= BONE.pelvis) for (let i = 0; i < 3; i++) a.pos[i] += (from.pos[i] - a.pos[i]) * w;
  }

  private layer(): void {
    const m = this.southpaw;
    const { pose, tmp } = this;
    const idle = this.loops[0];
    const act = this.act;
    const full = act && act.weight >= 1 && act.kind !== 'punch' && act.kind !== 'windup';
    if (!full) {
      sampleClip(idle.clip!, idle.t, pose, m);
      for (let i = 1; i < 3; i++) {
        const l = this.loops[i];
        if (l.w < 0.01 || !l.clip) continue;
        sampleClip(l.clip, l.t, tmp, m);
        this.mix(tmp, l.w);
      }
    }
    if (act) {
      if (act.kind === 'punch' || act.kind === 'windup') copyPose(pose, this.tmp2);
      const t = this.actTime(act);
      if (act.weight >= 1) sampleClip(act.clip, t, pose, m);
      else {
        sampleClip(act.clip, t, tmp, m);
        this.mix(tmp, act.weight);
      }
      if (act.kind === 'punch' || act.kind === 'windup') {
        const i = act.clip.impact!;
        this.ownArm(1 - this.punchSide, 1 - 0.45 * smooth(t, i - 0.18, i) * (1 - smooth(t, i + 0.05, i + 0.3)));
      }
      return;
    }
    if (this.dodge) {
      copyPose(pose, this.tmp2);
      sampleClip(this.dodge, this.dodgeT, pose, m);
      this.ownArm(0, 0.65);
      this.ownArm(1, 0.65);
      return;
    }
    if (this.guardW > 0.001 && this.guard) {
      sampleClip(this.guard, this.guardT, tmp, m);
      const u = this.guardW;
      this.mix(tmp, u * u * (3 - 2 * u));
    }
  }

  /** A hand that is not busy stays partly where this fighter likes to carry it; tmp2 holds his own guard. */
  private ownArm(side: number, k: number): void {
    const own = this.style.own;
    const w = k * (side === (this.southpaw ? 1 : 0) ? own.lead : own.rear);
    if (w <= 0) return;
    const s = SIDES[side];
    for (let b = s.cl; b <= s.ha; b++) qMix(this.pose.rot, b * 4, this.pose.rot, b * 4, this.tmp2.rot, b * 4, w);
  }

  // ---------------------------------------------------------------- transitions

  /** The balls of the feet from the clip on the skeleton it was made on, scaled to this body and set to his stance. */
  private planFeet(dt: number): void {
    const { base, baseP, foot, footQ, footShown, footOff, footQShown, footQOff, q } = this;
    const { rot, pos } = this.pose;
    this.fk(rot, this.lib.restT, pos, base, baseP, 0);
    const s = this.scale;
    this.clipHead[0] = baseP[BONE.head * 3] * s;
    this.clipHead[1] = baseP[BONE.head * 3 + 1] * s;
    const up = 1 - this.lying;
    const st = this.style.stance;
    const kw = 1 + (st.width - 1) * up;
    const kl = 1 + (st.length - 1) * up;
    const m = this.southpaw ? -1 : 1;
    for (let i = 0; i < 2; i++) {
      const b = SIDES[i].ba, a = SIDES[i].fo;
      foot[i * 3] = ((baseP[b * 3] - STANCE_X * m) * kw + STANCE_X * m) * s;
      foot[i * 3 + 1] = baseP[b * 3 + 1] * s + this.sole;
      foot[i * 3 + 2] = ((baseP[b * 3 + 2] - STANCE_Z) * kl + STANCE_Z) * s;
      qMul(footQ, i * 4, base, a * 4, this.fix, a * 4);
    }
    if (this.offDur < 0) {
      // A change of clip: remember how far the feet are from where the new one has them.
      for (let k = 0; k < 6; k++) footOff[k] = footShown[k] - foot[k];
      for (let i = 0; i < 2; i++) qDiv(footQOff, i * 4, footQShown, i * 4, footQ, i * 4);
      this.footT = 0;
    }
    this.footT = Math.min(1, this.footT + dt / 0.24);
    const u = this.footT;
    const k = 1 - u * u * (3 - 2 * u);
    for (let i = 0; i < 2; i++) {
      const dx = footOff[i * 3], dz = footOff[i * 3 + 2];
      // Far apart: he takes a small step there. Close: the foot just settles.
      const step = Math.min(0.05, Math.max(0, Math.hypot(dx, dz) - 0.012) * 0.5) * up;
      foot[i * 3] += dx * k;
      foot[i * 3 + 1] += footOff[i * 3 + 1] * k + Math.sin(Math.PI * u) * (u < 1 ? step : 0);
      foot[i * 3 + 2] += dz * k;
      if (k > 0) {
        qShare(q, 0, footQOff, i * 4, k);
        qMul(footQ, i * 4, q, 0, footQ, i * 4);
      }
    }
    footShown.set(foot);
    footQShown.set(footQ);
  }

  private settle(dt: number): void {
    const { pose, shown, offset, q } = this;
    if (this.offDur < 0) {
      for (let b = 0; b < NB; b++) qDiv(offset.rot, b * 4, shown.rot, b * 4, pose.rot, b * 4);
      for (let i = 0; i < 3; i++) offset.pos[i] = shown.pos[i] - pose.pos[i];
      // The asked time is for poses that are close. A long way takes longer: nobody crosses it in two frames.
      let trunk = 0, arms = 0;
      for (let b = BONE.pelvis; b <= BONE.spine_03; b++) trunk += turnOf(offset.rot, b * 4);
      for (let i = 0; i < 2; i++) arms = Math.max(arms, turnOf(offset.rot, SIDES[i].up * 4) + 0.6 * turnOf(offset.rot, SIDES[i].lo * 4));
      const way = Math.max(trunk / 7, arms / 15, Math.hypot(offset.pos[0], offset.pos[1], offset.pos[2]) / 2.2);
      const punch = this.act?.kind === 'punch';
      const cap = punch ? this.travel * 0.7 : this.guardWas ? 0.13 : 0.32;
      this.offDur = Math.min(Math.max(-this.offDur, way), cap);
      this.armDur = punch ? Math.max(this.offDur, this.travel * 0.8) : this.offDur;
      this.offT = 0;
    }
    if (this.offT >= Math.max(this.offDur, this.armDur)) return;
    this.offT += dt;
    const u = Math.min(1, this.offT / this.offDur);
    const k = (1 - u) * (1 - u) * (1 + 2 * u);
    const w = Math.min(1, this.offT / this.armDur);
    const ka = (1 - w) * (1 - w) * (1 + 2 * w);
    const arm = SIDES[this.punchSide];
    for (let b = 0; b < NB; b++) {
      qShare(q, 0, offset.rot, b * 4, b >= arm.cl && b <= arm.ha ? ka : k);
      qMul(pose.rot, b * 4, q, 0, pose.rot, b * 4);
    }
    for (let i = 0; i < 3; i++) pose.pos[i] += offset.pos[i] * k;
  }

  private addExtra(clip: Clip, weight: number): void {
    let slot = this.extras[0];
    for (const e of this.extras) {
      if (!e.clip) {
        slot = e;
        break;
      }
      if (e.t > slot.t) slot = e;
    }
    slot.clip = clip;
    slot.t = 0;
    slot.gone = false;
    slot.weight = Math.min(1.35, weight);
    sampleClip(clip, 0, slot.first, this.southpaw);
  }

  /** Light hits as the change they make to their own first frame, stacked on whatever he is doing. */
  private additive(dt: number): void {
    const { pose, tmp, q } = this;
    for (const e of this.extras) {
      if (!e.clip) continue;
      sampleClip(e.clip, e.t, tmp, this.southpaw);
      for (let b = BONE.pelvis; b < BONE.thigh_l; b++) {
        qMulInv(q, 0, e.first.rot, b * 4, tmp.rot, b * 4);
        // Past full strength the extra goes in as a second, smaller helping.
        qShare(q, 4, q, 0, Math.min(1, e.weight));
        qMul(pose.rot, b * 4, pose.rot, b * 4, q, 4);
        if (e.weight > 1) {
          qShare(q, 4, q, 0, e.weight - 1);
          qMul(pose.rot, b * 4, pose.rot, b * 4, q, 4);
        }
      }
      for (let i = 0; i < 3; i++) pose.pos[i] += (tmp.pos[i] - e.first.pos[i]) * e.weight;
    }
    // Breath on the chest: faster and deeper as he tires, calmer inside loops that already breathe.
    const t = this.cond.tired;
    this.breath += dt * 2 * Math.PI * (0.32 + 0.75 * t);
    const depth = (this.act?.kind === 'down' ? 0 : 0.5 + 2.2 * t * (1 - this.loops[1].w * (this.act || this.dodge ? 0.2 : 1))) * RAD;
    const br = Math.sin(this.breath) + 0.25 * Math.sin(2 * this.breath + 0.6);
    qAxis(q, 0, 1, 0, 0, -br * depth * 0.6);
    for (let b = BONE.spine_02; b <= BONE.spine_03; b++) qMul(pose.rot, b * 4, pose.rot, b * 4, q, 0);
    qAxis(q, 0, 1, 0, 0, Math.sin(this.breath - 0.6) * depth * 0.7);
    qMul(pose.rot, BONE.neck_01 * 4, pose.rot, BONE.neck_01 * 4, q, 0);
  }

  // ---------------------------------------------------------------- world space

  /** Works out how the hips and the arm share the way from the clip's impact to the real target. */
  private aim(clip: Clip, target?: THREE.Vector3): void {
    this.hasTarget = !!target;
    this.lunge.fill(0);
    this.armD.fill(0);
    if (!target) return;
    this.object.updateWorldMatrix(true, false);
    const g = this.vec.copy(target).applyMatrix4(this.mInv.copy(this.object.matrixWorld).invert());
    // Where the glove would be at impact without help, on this body.
    const { tmp, v } = this;
    sampleClip(clip, clip.impact!, tmp, this.southpaw);
    this.bodyFrame(tmp, 0, 0, 0);
    for (let b = BONE.spine_01; b < BONE.thigh_l; b++) this.child(tmp, b);
    this.knuckleAt(this.punchSide, v, 0);
    const dx = g.x - v[0], dy = g.y - v[1], dz = g.z - v[2];
    const far = Math.hypot(dx, dy, dz);
    // A target he cannot mean (behind him, across the ring) is ignored beyond what a body can do.
    const s = this.scale;
    const l = this.lunge;
    l[0] = clamp(dx * 0.45, -0.06 * s, 0.06 * s);
    l[1] = clamp(dy * 0.45, -0.06 * s, 0.05 * s);
    l[2] = clamp(dz * 0.92, -0.22 * s, 0.42 * s);
    const rest = far > 0.9 ? 0.9 / far : 1;
    this.armD[0] = dx * rest - l[0];
    this.armD[1] = dy * rest - l[1];
    this.armD[2] = dz * rest - l[2];
  }

  private knuckleAt(side: number, o: Arr, oi: number): void {
    const b = SIDES[side].ha;
    const k = KNUCKLE * this.scale;
    const { v } = this;
    v[21] = KNUCKLE_L[0] * SIDES[side].sx * k;
    v[22] = KNUCKLE_L[1] * k;
    v[23] = KNUCKLE_L[2] * k;
    qRot(v, 18, this.W, b * 4, v, 21);
    o[oi] = this.P[b * 3] + v[18];
    o[oi + 1] = this.P[b * 3 + 1] + v[19];
    o[oi + 2] = this.P[b * 3 + 2] + v[20];
  }

  /** Root and pelvis in the fighter's space, with his stance and a shift of the hips. */
  private bodyFrame(p: Pose, x: number, y: number, z: number): void {
    const { W, P, q, v } = this;
    const up = 1 - this.lying;
    const st = this.style.stance;
    const lie = this.style.lie[this.lieOn] * this.lying;
    for (let i = 0; i < 4; i++) W[i] = p.rot[i];
    P[0] = P[1] = P[2] = 0;
    qRot(v, 0, W, 0, p.pos, 0);
    const b = BONE.pelvis;
    P[b * 3] = v[0] * this.scale + x;
    P[b * 3 + 1] = v[1] * this.scale + y + lie - st.crouch * up;
    P[b * 3 + 2] = v[2] * this.scale + z;
    qMul(W, b * 4, W, 0, p.rot, b * 4);
    if (st.blade) {
      qAxis(q, 12, 0, 1, 0, st.blade * RAD * up * (this.southpaw ? 1 : -1));
      qMul(W, b * 4, q, 12, W, b * 4);
    }
    qMul(W, b * 4, W, b * 4, this.fix, b * 4);
  }

  /** World transform of one bone from its parent and the pose. */
  private child(p: Pose, b: number): void {
    const { W, P, v, q, fix } = this;
    const a = PARENT[b];
    qRot(v, 0, W, a * 4, this.restT, b * 3);
    P[b * 3] = P[a * 3] + v[0];
    P[b * 3 + 1] = P[a * 3 + 1] + v[1];
    P[b * 3 + 2] = P[a * 3 + 2] + v[2];
    // Undo the parent's correction, turn as the clip says, apply this bone's own.
    qDiv(q, 8, W, a * 4, fix, a * 4);
    qMul(q, 8, q, 8, p.rot, b * 4);
    qMul(W, b * 4, q, 8, fix, b * 4);
  }

  /** Turns a bone's world rotation by `a` radians about a world axis. */
  private turn(b: number, x: number, y: number, z: number, a: number): void {
    if (a === 0) return;
    qAxis(this.q, 12, x, y, z, a);
    qMul(this.W, b * 4, this.q, 12, this.W, b * 4);
  }

  private stand(dt: number): void {
    const { pose, v, shake, cond } = this;
    const up = 1 - this.lying;
    const act = this.act;
    const s = this.scale;
    // Head offset of a camera player, on top of anything that is not already a duck or a slip.
    const free = this.dodge || this.floored() ? 0 : act ? 0.35 : 1;
    this.lean.x = ease(this.lean.x, clamp(this.leanGoal.x, -1.2, 1.2) * free, 22, dt);
    this.lean.y = ease(this.lean.y, clamp(this.leanGoal.y, -0.4, 1.4) * free, 22, dt);
    const lx = this.lean.x * SHOULDER * s;
    const ly = this.lean.y * SHOULDER * s;

    // Balance: small shifts of weight, larger when dazed.
    const t = this.time;
    const daze = cond.dazed * up;
    const sway = (0.004 + 0.035 * daze) * up * s;
    const hx = Math.sin(t * 0.9) * sway + Math.sin(t * 2.3 + 1) * sway * 0.5 + shake.hipX.update(dt) * 0.12 * up;
    const hz = Math.sin(t * 0.7 + 2) * sway * 0.8 + shake.hipZ.update(dt) * 0.12 * up;

    let lunge = 0;
    let armK = 0;
    let stepK = 0;
    let air = 0;
    if (act?.kind === 'punch' && this.hasTarget) {
      const u = act.t, T = this.travel;
      lunge = u < T ? smooth(u, 0, T) : 1 - smooth(u, T + 0.06, T + 0.42);
      const r = Math.min(0.13, T * 0.75);
      armK = u < T ? smooth(u, T - r, T) : 1 - smooth(u, T + 0.03, T + 0.2);
      stepK = u < T ? smooth(u, 0, T * 0.9) : 1 - smooth(u, T + 0.12, T + 0.4);
      air = u < T ? Math.sin(Math.PI * clamp(u / (T * 0.9), 0, 1)) : Math.sin(Math.PI * clamp((u - T - 0.12) / 0.28, 0, 1));
    }
    const L = this.lunge, hip = this.hip, stepped = this.stepped;
    const rate = lunge > 0 || stepK > 0 ? 45 : 13;
    for (let j = 0; j < 3; j++) {
      hip[j] = ease(hip[j], L[j] * lunge, rate, dt);
      stepped[j] = ease(stepped[j], L[j] * stepK, rate, dt);
    }
    // Punches are drawn from the common stance: thrown at his own height, and with the head kept near where it stood.
    const extra = this.extra;
    const own = act?.kind === 'windup' || act?.kind === 'punch';
    this.tallK = ease(this.tallK, own ? 1 : 0, 12, dt);
    let ex = this.tall[0] * 0.7 * this.tallK, ey = this.tall[1] * 0.8 * this.tallK;
    if (own) {
      const ox = this.clipHead[0] + ex + hip[0] - this.idleHead[0];
      const oy = this.clipHead[1] + ey + hip[1] - this.idleHead[1];
      ex += clamp(ox, -HEAD_SIDE, HEAD_SIDE) - ox;
      ey += Math.max(oy, -HEAD_DOWN) - oy;
    }
    extra[0] = ease(extra[0], ex, 30, dt);
    extra[1] = ease(extra[1], ey, 30, dt);
    // Setting a guard: a short brace, shoulders up behind the gloves. Crouched behind it, he folds over his ribs.
    const brace = this.braceT < 0.26 ? Math.sin((Math.PI * this.braceT) / 0.26) * this.guardW : 0;
    const tuck = this.tuck * this.guardW * (act ? 0 : 1);
    this.bodyFrame(pose, lx * 0.5 + hx + hip[0] + extra[0], -Math.max(0, ly) * 0.85 + hip[1] + extra[1] - (0.022 * brace + 0.1 * tuck) * s, hz + hip[2]);
    const pel = BONE.pelvis;
    this.turn(pel, 0, 0, 1, -lx * 0.35);
    const yawB = this.style.stance.blade * RAD * up * (this.southpaw ? 1 : -1);
    const cy = Math.cos(yawB), sy = Math.sin(yawB);
    const leadFoot = this.southpaw ? 1 : 0;
    const { foot, ankle, P } = this;
    let sink = 0;
    for (let i = 0; i < 2; i++) {
      const lead = i === leadFoot;
      const x = foot[i * 3], z = foot[i * 3 + 2];
      const share = lead ? 0.8 : 0.5;
      ankle[i * 3] = x * cy + z * sy + stepped[0] * share;
      ankle[i * 3 + 1] = foot[i * 3 + 1] + air * Math.min(0.045, Math.abs(L[2]) * 0.3) * (lead ? 1 : 0.5);
      ankle[i * 3 + 2] = -x * sy + z * cy + stepped[2] * share;
      // From the ball of the foot to the ankle.
      qAxis(this.q, 0, 0, 1, 0, yawB);
      qMul(this.q, 4, this.q, 0, this.footQ, i * 4);
      qRot(v, 6, this.q, 4, this.restT, SIDES[i].ba * 3);
      for (let j = 0; j < 3; j++) ankle[i * 3 + j] -= v[6 + j];
      // The hips come down before a leg has to stretch past what a raised heel can make up.
      this.child(pose, SIDES[i].th);
      const h = SIDES[i].th * 3;
      const d = Math.hypot(ankle[i * 3] - P[h], ankle[i * 3 + 1] - P[h + 1], ankle[i * 3 + 2] - P[h + 2]);
      sink = Math.max(sink, d - (this.legA[i] + this.legB[i]) * 0.992 - 0.035 * s);
    }
    this.sunk = clamp(sink * 1.15, 0, 0.13) * up;
    P[pel * 3 + 1] -= this.sunk;

    // Spine: lean, wobble and what a hit left in the chest.
    const chest = shake.chest.update(dt) * 0.11;
    const roll = -lx * 1.1 / s + Math.sin(t * 1.7) * 0.05 * daze;
    const pitch = Math.max(0, ly) * 0.25 / s + chest + Math.sin(t * 1.3 + 1) * 0.04 * daze - Math.min(0, ly) * -0.2 + 0.07 * brace + 0.24 * tuck;
    for (let b = BONE.spine_01; b <= BONE.spine_03; b++) {
      this.child(pose, b);
      this.turn(b, 0, 0, 1, roll / 3);
      this.turn(b, 1, 0, 0, pitch / 3);
    }

    // Neck and head: hits, then the gaze.
    const yaw = shake.yaw.update(dt) * 0.16;
    const nod = shake.pitch.update(dt) * 0.16;
    const tip = shake.roll.update(dt) * 0.13;
    this.child(pose, BONE.neck_01);
    this.gaze(dt, act);
    this.turn(BONE.neck_01, 0, 1, 0, yaw * 0.4 + this.gazeYaw * 0.45);
    this.turn(BONE.neck_01, 1, 0, 0, nod * 0.4 + this.gazePitch * 0.45);
    this.child(pose, BONE.head);
    this.turn(BONE.head, 0, 1, 0, yaw * 0.6 + this.gazeYaw * 0.55);
    this.turn(BONE.head, 1, 0, 0, nod * 0.6 + this.gazePitch * 0.55);
    this.turn(BONE.head, 0, 0, 1, tip - roll * 0.5);

    // Arms.
    this.fk(pose.rot, this.lib.restT, pose.pos, this.upW, this.upP, 0, BONE.thigh_l);
    for (let i = 0; i < 2; i++) {
      const a = SIDES[i];
      for (let b = a.cl; b <= a.ha; b++) {
        this.child(pose, b);
        if (b === a.cl && brace > 0) this.turn(b, 0, 0, 1, a.sx * 0.14 * brace);
      }
      const busy = this.floored() || (i === this.punchSide && own);
      this.held[i] = ease(this.held[i], busy ? 0 : 1, 14, dt);
      if (this.held[i] > 0.01) this.byTheFace(i, this.held[i]);
      // A person's swing shapes the whole way, the correction toward the target only its end.
      if (i === this.punchSide && (armK > 0.001 || this.swinging)) this.reach(i, armK);
    }

    // Legs: ankles are given, the knees follow.
    for (let i = 0; i < 2; i++) {
      const a = SIDES[i];
      this.child(pose, a.th);
      this.child(pose, a.ca);
      this.child(pose, a.fo);
      for (let j = 0; j < 3; j++) v[j] = ankle[i * 3 + j];
      this.leg(i, yawB);
    }
  }

  /** Turns head and neck toward what he looks at, as far as the moment allows. */
  private gaze(dt: number, act: Act | null): void {
    const { v, P, W, pose } = this;
    const k = act?.kind;
    const want = this.lying > 0.3 ? 0 : k === 'hit' ? 0.15 : k === 'show' ? (act!.clip.group === 'taunt' ? 0.3 : 0) : k === 'getup' || k === 'fall' ? 0 : 0.6 - 0.35 * this.cond.dazed;
    let yaw = 0, pitch = 0;
    if (want > 0) {
      const n = BONE.neck_01;
      const s = this.scale;
      // Direction from the head to the target in his own space.
      let tx = 0, ty = P[n * 3 + 1] + 0.12 * s, tz = 1.6 * s;
      const g = this.vec.copy(this.look ?? this.eye).applyMatrix4(this.mInv.copy(this.object.matrixWorld).invert());
      if (this.look || (g.z > 0.5 && g.z < 2.4 && Math.abs(g.x) < 1.1)) {
        tx = g.x;
        ty = g.y;
        tz = g.z;
      }
      tx -= P[n * 3];
      ty -= P[n * 3 + 1] + 0.12 * s;
      tz = Math.max(0.3, tz - P[n * 3 + 2]);
      // Where the clip points the head.
      const h = BONE.head;
      qDiv(this.q, 8, W, n * 4, this.fix, n * 4);
      qMul(this.q, 8, this.q, 8, pose.rot, h * 4);
      qMul(this.q, 8, this.q, 8, this.fix, h * 4);
      v[3] = 0;
      v[4] = 0;
      v[5] = 1;
      qRot(v, 3, this.q, 8, v, 3);
      yaw = clamp(Math.atan2(tx, tz) - Math.atan2(v[3], v[5]), -0.7, 0.7) * want;
      pitch = clamp(Math.asin(clamp(v[4], -1, 1)) - Math.atan2(ty, Math.hypot(tx, tz)), -0.4, 0.4) * want;
    }
    this.gazeYaw = ease(this.gazeYaw, yaw, 12, dt);
    this.gazePitch = ease(this.gazePitch, pitch, 12, dt);
  }

  /** On the way to the target with a swing of its own. */
  private get swinging(): boolean {
    return this.act?.kind === 'punch' && this.act.t < this.travel && (this.swing[0] !== 0 || this.swing[1] !== 0);
  }

  /** Bends one arm so that the glove covers the rest of the way to the target. */
  private reach(i: number, k: number): void {
    const { P, v, armD } = this;
    const H = SIDES[i].ha * 3;
    this.knuckleAt(i, v, 3);
    // The clip's own path, shifted by what was missing at impact, so the glove arrives at full speed.
    for (let j = 0; j < 3; j++) v[3 + j] += (armD[j] + this.lunge[j] - this.hip[j]) * k;
    // The way there bows as the person behind him swung it; start and target stay where they are.
    if (this.swinging) {
      const bow = Math.sin(Math.PI * smooth(this.act!.t / this.travel, 0, 1));
      v[3] += SIDES[i].sx * this.swing[0] * bow;
      v[4] += this.swing[1] * bow;
    }
    v[3] -= this.extra[0] * k;
    v[4] += (this.sunk - this.extra[1]) * k;
    for (let it = 0; it < 3; it++) {
      this.knuckleAt(i, v, 6);
      // Move the wrist by what the knuckles are off.
      this.bend(i, P[H] + v[3] - v[6], P[H + 1] + v[4] - v[7], P[H + 2] + v[5] - v[8]);
    }
  }

  /**
   * Gloves keep the place the clip gives them in front of the face, whatever the proportions of this body, turned
   * toward the eye of the opponent: a closed guard has to be closed and an open one open from where he stands.
   */
  private byTheFace(i: number, w: number): void {
    const { P, upP, q, v } = this;
    const h = BONE.head * 3, a = SIDES[i].ha * 3;
    v[12] = upP[a] - upP[h];
    v[13] = upP[a + 1] - upP[h + 1];
    v[14] = upP[a + 2] - upP[h + 2];
    // Heads and gloves hardly differ in size between bodies, so close to the face the distance stays as drawn.
    const far = smooth(Math.hypot(v[12], v[13], v[14]), 0.4, 0.65);
    const k = 1 + (this.scale - 1) * (0.25 + 0.75 * far);
    const f = 0.1;
    qBetween(q, 0, -upP[h], EYE_Y - upP[h + 1], EYE_Z - upP[h + 2] - f, -P[h], EYE_Y - P[h + 1], EYE_Z - P[h + 2] - f);
    qShare(q, 4, q, 0, (1 - far) * (1 - this.lying));
    qRot(v, 12, q, 4, v, 12);
    w *= 1 - 0.7 * far;
    // Folded over behind the shell the chin sinks, and the gloves with it.
    let x = P[h] + v[12] * k - P[a], y = P[h + 1] + v[13] * k - 0.03 * this.tuck * this.guardW - P[a + 1], z = P[h + 2] + v[14] * k - P[a + 2];
    const d = Math.hypot(x, y, z);
    const m = (d > 0.2 ? 0.2 / d : 1) * w;
    x *= m;
    y *= m;
    z *= m;
    this.bend(i, P[a] + x, P[a + 1] + y, P[a + 2] + z);
  }

  /** Two-bone arm: puts the wrist at a point, elbow on the side where it already is; the hand turns with the forearm. */
  private bend(i: number, gx: number, gy: number, gz: number): void {
    const { P, W, q } = this;
    const a = SIDES[i];
    const S = a.up * 3, E = a.lo * 3, H = a.ha * 3;
    const la = Math.hypot(P[E] - P[S], P[E + 1] - P[S + 1], P[E + 2] - P[S + 2]);
    const lb = Math.hypot(P[H] - P[E], P[H + 1] - P[E + 1], P[H + 2] - P[E + 2]);
    let dx = gx - P[S], dy = gy - P[S + 1], dz = gz - P[S + 2];
    const d0 = Math.hypot(dx, dy, dz) || 1e-6;
    const d = clamp(d0, Math.abs(la - lb) + 0.13, (la + lb) * 0.997);
    dx /= d0;
    dy /= d0;
    dz /= d0;
    let px = P[E] - P[S], py = P[E + 1] - P[S + 1], pz = P[E + 2] - P[S + 2];
    const along = px * dx + py * dy + pz * dz;
    px -= dx * along;
    py -= dy * along;
    pz -= dz * along;
    let pl = Math.hypot(px, py, pz);
    if (pl < 1e-4) {
      py = -1;
      pl = 1;
    }
    const ca = clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1);
    const sa = Math.sqrt(1 - ca * ca) * la / pl;
    const ex = P[S] + dx * ca * la + px * sa, ey = P[S + 1] + dy * ca * la + py * sa, ez = P[S + 2] + dz * ca * la + pz * sa;
    const wx = P[S] + dx * d, wy = P[S + 1] + dy * d, wz = P[S + 2] + dz * d;
    qBetween(q, 0, P[E] - P[S], P[E + 1] - P[S + 1], P[E + 2] - P[S + 2], ex - P[S], ey - P[S + 1], ez - P[S + 2]);
    qMul(W, a.up * 4, q, 0, W, a.up * 4);
    qBetween(q, 0, P[H] - P[E], P[H + 1] - P[E + 1], P[H + 2] - P[E + 2], wx - ex, wy - ey, wz - ez);
    qMul(W, a.lo * 4, q, 0, W, a.lo * 4);
    qMul(W, a.ha * 4, q, 0, W, a.ha * 4);
    P[E] = ex;
    P[E + 1] = ey;
    P[E + 2] = ez;
    P[H] = wx;
    P[H + 1] = wy;
    P[H + 2] = wz;
  }

  /** Two-bone leg to the ankle in v[0..2]; the heel comes up when the hips are too far away. */
  private leg(i: number, yaw: number): void {
    const { P, W, v, q, footQ, restT } = this;
    const a = SIDES[i];
    const S = a.th * 3, K = a.ca * 3, F = a.fo * 3;
    const la = this.legA[i], lb = this.legB[i];
    qAxis(q, 0, 0, 1, 0, yaw);
    qMul(q, 4, q, 0, footQ, i * 4);
    let dx = v[0] - P[S], dy = v[1] - P[S + 1], dz = v[2] - P[S + 2];
    let d = Math.hypot(dx, dy, dz);
    const max = (la + lb) * 0.992;
    if (d > max) {
      // Roll the foot over its ball: ankle up and forward, sole tipping with it.
      qRot(v, 6, q, 4, restT, a.ba * 3);
      const lever = Math.max(0.06, Math.hypot(v[6], v[7], v[8]));
      const tip = clamp((d - max) * 1.25 / lever, 0, 1.0);
      const fl = Math.hypot(v[6], v[8]) || 1;
      const ax = v[8] / fl, az = -v[6] / fl;
      const bx = v[0] + v[6], by = v[1] + v[7], bz = v[2] + v[8];
      qAxis(q, 8, ax, 0, az, tip);
      qMul(q, 4, q, 8, q, 4);
      qRot(v, 6, q, 8, v, 6);
      v[0] = bx - v[6];
      v[1] = by - v[7];
      v[2] = bz - v[8];
      dx = v[0] - P[S];
      dy = v[1] - P[S + 1];
      dz = v[2] - P[S + 2];
      d = Math.hypot(dx, dy, dz);
      this.toe = -tip;
    } else this.toe = 0;
    const dd = clamp(d, Math.abs(la - lb) + 0.05, (la + lb) * 0.999);
    dx /= d;
    dy /= d;
    dz /= d;
    // Knee over the toes when the clip's own leg is too straight to tell.
    v[9] = 0;
    v[10] = 0;
    v[11] = 0.05;
    qRot(v, 9, W, BONE.pelvis * 4, v, 9);
    let px = P[K] - P[S] + v[9], py = P[K + 1] - P[S + 1] + v[10], pz = P[K + 2] - P[S + 2] + v[11];
    const along = px * dx + py * dy + pz * dz;
    px -= dx * along;
    py -= dy * along;
    pz -= dz * along;
    const pl = Math.hypot(px, py, pz) || 1;
    const ca = clamp((la * la + dd * dd - lb * lb) / (2 * la * dd), -1, 1);
    const sa = Math.sqrt(1 - ca * ca) * la / pl;
    const kx = P[S] + dx * ca * la + px * sa, ky = P[S + 1] + dy * ca * la + py * sa, kz = P[S + 2] + dz * ca * la + pz * sa;
    const fx = P[S] + dx * dd, fy = P[S + 1] + dy * dd, fz = P[S + 2] + dz * dd;
    qBetween(q, 0, P[K] - P[S], P[K + 1] - P[S + 1], P[K + 2] - P[S + 2], kx - P[S], ky - P[S + 1], kz - P[S + 2]);
    qMul(W, a.th * 4, q, 0, W, a.th * 4);
    qBetween(q, 0, P[F] - P[K], P[F + 1] - P[K + 1], P[F + 2] - P[K + 2], fx - kx, fy - ky, fz - kz);
    qMul(W, a.ca * 4, q, 0, W, a.ca * 4);
    P[K] = kx;
    P[K + 1] = ky;
    P[K + 2] = kz;
    P[F] = fx;
    P[F + 1] = fy;
    P[F + 2] = fz;
    for (let j = 0; j < 4; j++) W[a.fo * 4 + j] = q[4 + j];
    this.child(this.pose, a.ba);
    if (this.toe) {
      qRot(v, 6, q, 4, restT, a.ba * 3);
      const fl = Math.hypot(v[6], v[8]) || 1;
      this.turn(a.ba, v[8] / fl, 0, -v[6] / fl, this.toe);
    }
  }
  private toe = 0;
  private sunk = 0;

  /** World transforms back to the bones. */
  private write(): void {
    const { W, P, q, bones } = this;
    const v = this.v;
    for (let b = 1; b < NB; b++) {
      const a = PARENT[b];
      qMulInv(q, 0, W, a * 4, W, b * 4);
      bones[b].quaternion.set(q[0], q[1], q[2], q[3]);
    }
    // Pelvis in Root space.
    const p = BONE.pelvis * 3;
    v[0] = P[p] - P[0];
    v[1] = P[p + 1] - P[1];
    v[2] = P[p + 2] - P[2];
    q[4] = -W[0];
    q[5] = -W[1];
    q[6] = -W[2];
    q[7] = W[3];
    qRot(v, 0, q, 4, v, 0);
    bones[BONE.pelvis].position.set(v[0], v[1], v[2]);
  }

  // ---------------------------------------------------------------- face

  private face(dt: number): void {
    const m = this.model.morphs;
    const { cond, act } = this;
    this.pain = Math.max(0, this.pain - dt * 1.6);
    this.snarl = Math.max(0, this.snarl - dt * 2.4);
    if (act?.kind !== 'show') this.smile = Math.max(0, this.smile - dt * 1.5);
    const out = act?.kind === 'fall' || act?.kind === 'down';
    this.blinkIn -= dt;
    if (this.blinkIn < 0) {
      this.blinkT = 0;
      this.blinkIn = 1.6 + Math.random() * 3.6;
    }
    let lid = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      lid = this.blinkT < 0.05 ? this.blinkT / 0.05 : 1 - (this.blinkT - 0.05) / 0.11;
      if (this.blinkT > 0.16) this.blinkT = -1;
    }
    lid = Math.max(lid, cond.dazed * 0.4, cond.tired * 0.12, out ? 1 : 0);
    const inhale = 0.5 + 0.5 * Math.sin(this.breath + 0.5);
    const gape = Math.max(cond.tired * (0.25 + 0.5 * inhale), this.pain * 0.45, out ? 0.4 : 0, act?.kind === 'punch' ? this.snarl * 0.18 : 0);
    this.mouth = ease(this.mouth, gape, 16, dt);
    m.set('blink', clamp(lid, 0, 1));
    m.set('mouthOpen', this.mouth);
    m.set('pain', clamp(Math.max(this.pain, cond.hurt * 0.35), 0, 1));
    m.set('snarl', this.snarl * 0.7 * (1 - this.pain));
    m.set('smile', this.smile * 0.8);
    m.set('swellL', clamp(this.swell[0] * (0.3 + cond.hurt), 0, 1));
    m.set('swellR', clamp(this.swell[1] * (0.3 + cond.hurt), 0, 1));
  }
}
