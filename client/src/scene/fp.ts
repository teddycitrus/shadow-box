import * as THREE from 'three';
import type { Hand, Outcome, PunchType } from '../../../shared/types.ts';
import type { Condition, Corner } from './contracts.ts';
import { GLOVE_TINT, loadArms } from './fighter-assets.ts';
import { leatherTexture } from './fx.ts';
import { LiveArm, STEP_IN, type Throwing } from './live-arm.ts';
import type { ArmLook } from '../tracking/arm-look.ts';

const HANDS: Hand[] = ['left', 'right'];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * One arm and glove. Poses are given as directions, so any model works whose rest pose is known:
 * which way its bones, its elbow and its thumb point.
 */
interface ArmModel {
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  hand: THREE.Object3D;
  /** Joints between the elbow, which cannot turn, and the forearm, which can: each takes its share of the turn. */
  rolls: { bone: THREE.Object3D; share: number }[];
  /** Shoulder to elbow and elbow to wrist, metres. */
  upperLength: number;
  length: number;
  /** Turn the rest frames (along the bone, toward the elbow or the thumb) into the bones' own frames. */
  upperRest: THREE.Quaternion;
  rollRest: THREE.Quaternion;
  lowerRest: THREE.Quaternion;
  handRest: THREE.Quaternion;
}

interface ArmsRig {
  root: THREE.Object3D;
  arms: Record<Hand, ArmModel>;
  setGloveColor(c: THREE.ColorRepresentation): void;
}

const mx = new THREE.Matrix4(), vx = V(0, 0, 0), vy = V(0, 0, 0), vz = V(0, 0, 0);

/** Puts every bone of an arm where its joints are. `bend` tips the hand back, in radians. */
function poseArm(m: ArmModel, side: number, s: THREE.Vector3, e: THREE.Vector3, w: THREE.Vector3, pole: THREE.Vector3, thumb: THREE.Vector3, bend: number): void {
  frame(vd.subVectors(e, s), pole, q1);
  m.upper.position.copy(s);
  m.upper.quaternion.copy(q1).multiply(m.upperRest);
  vd.subVectors(w, e);
  frame(vd, thumb, q1);
  m.lower.position.copy(e);
  m.lower.quaternion.copy(q1).multiply(m.lowerRest);
  frame(vd, pole, q3);
  q3.multiply(m.rollRest);
  for (const { bone, share } of m.rolls) {
    bone.position.copy(e);
    bone.quaternion.slerpQuaternions(q3, m.lower.quaternion, share);
  }
  // The hand is a child of the forearm: turn it in the forearm's frame.
  q2.setFromAxisAngle(vx.set(-side, 0, 0), bend);
  m.hand.quaternion.copy(q3.copy(m.lowerRest).invert()).multiply(q2).multiply(m.handRest);
}

/** Rotation with y along `dir` and x as close to `thumb` as it can be. */
function frame(dir: THREE.Vector3, thumb: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  vy.copy(dir).normalize();
  vx.copy(thumb).addScaledVector(vy, -thumb.dot(vy)).normalize();
  vz.crossVectors(vx, vy);
  return out.setFromRotationMatrix(mx.makeBasis(vx, vy, vz));
}

const v0 = V(0, 0, 0), vd = V(0, 0, 0), joints = Array.from({ length: 5 }, () => V(0, 0, 0));
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), level = new THREE.Quaternion();
const smooth = (x: number) => {
  const u = Math.min(1, Math.max(0, x));
  return u * u * (3 - 2 * u);
};

/** The player's own arms and gloves. Add `object` to the camera. */
export class FirstPersonArms {
  readonly object = new THREE.Group();
  private arm: Record<Hand, LiveArm> = { left: new LiveArm('left'), right: new LiveArm('right') };
  private rig: ArmsRig;
  /** What each punch goes for, in the world. */
  private aims: Record<Hand, THREE.Vector3> = { left: V(0, 1.5, -0.6), right: V(0, 1.5, -0.6) };
  /** Height added to a fist at full reach, so that a punch at the face meets the face of this opponent. */
  lift = 0;
  private corner: Corner = 'red';
  private tired = 0;

  constructor() {
    this.rig = standIn();
    this.object.add(this.rig.root);
    void loadArms().then((m) => {
      const rig = fromModel(m.scene, m.bones, (c) => m.setGloveColor(c));
      m.setSkinColor(SKIN);
      this.object.remove(this.rig.root);
      this.rig = rig;
      this.object.add(rig.root);
      this.setCorner(this.corner);
    }, () => undefined);
  }

  /** What the player's arms do. */
  setArms(a: Record<Hand, ArmLook>, rear: Hand): void {
    for (const h of HANDS) {
      this.arm[h].seen(a[h]);
      this.arm[h].setRear(h === rear);
    }
  }

  /** A hand was thrown at a point in the world. */
  throw(hand: Hand, m: Throwing, point: THREE.Vector3): void {
    this.aims[hand].copy(point);
    this.arm[hand].throw(m, this.fromEye(point, v0));
  }

  /** The punch has a name and its exact target. */
  settle(hand: Hand, type: PunchType, point: THREE.Vector3): void {
    this.aim(hand, point);
    this.arm[hand].settle(type);
  }

  /** The point a punch goes for has moved. */
  aim(hand: Hand, point: THREE.Vector3): void {
    this.aims[hand].copy(point);
  }

  /** What a punch met. */
  contact(outcome: Outcome, hand: Hand): void {
    this.arm[hand].contact(outcome);
  }

  /** The player's guard gave way, or holds again. */
  setBroken(on: boolean): void {
    for (const h of HANDS) this.arm[h].broken = on;
  }

  /** A punch landed on the gloves. */
  absorb(strength: number): void {
    for (const h of HANDS) this.arm[h].absorb(strength);
  }

  /** How far the body has to come forward for the punch under way to reach, metres, given how far it already is. */
  stepIn(now: number): number {
    const { left, right } = this.arm;
    return left.busy || right.busy ? Math.min(STEP_IN, now + Math.max(left.short, right.short)) : 0;
  }

  /** A point in the world, from the eyes and level with the floor. */
  private fromEye(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const eye = this.object.parent;
    return eye ? out.subVectors(p, eye.position) : out.copy(p);
  }

  /** Every joint of the arms, from the eyes, for measuring. */
  get joints(): Record<Hand, { shoulder: THREE.Vector3; elbow: THREE.Vector3; wrist: THREE.Vector3 }> {
    return this.arm;
  }

  /** The front of the glove in the world. */
  knuckles(hand: Hand, out: THREE.Vector3): THREE.Vector3 {
    const m = this.rig.arms[hand];
    out.set(0, 0, 0);
    m.hand.updateWorldMatrix(true, false);
    m.hand.getWorldPosition(out);
    m.lower.getWorldPosition(vz);
    return out.addScaledVector(vz.subVectors(out, vz).normalize(), 0.13);
  }

  setCondition(c: Condition): void {
    this.tired = c.tired;
  }

  setCorner(c: Corner): void {
    this.corner = c;
    this.rig.setGloveColor(GLOVE_TINT[c]);
  }

  update(dt: number): void {
    const { left, right } = this.arm;
    // The player's arms are level with the floor, the view may look up or down.
    const eye = this.object.parent, turn = level.identity();
    if (eye) turn.copy(eye.quaternion).invert();
    for (const a of [left, right]) {
      a.aim(this.fromEye(this.aims[a.hand], v0));
      a.setLengths(this.rig.arms[a.hand].upperLength, this.rig.arms[a.hand].length);
      a.update(dt, this.tired, (a === left ? right : left).turned);
      const m = this.rig.arms[a.hand], [s, e, w, pole, thumb] = [a.shoulder, a.elbow, a.wrist, a.pole, a.thumb].map((x, i) => joints[i].copy(x).applyQuaternion(turn));
      poseArm(m, a.hand === 'right' ? 1 : -1, s, e, w, pole, thumb, 0);
    }
  }
}

const lathe = (pts: number[][], n = 28) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n);
const SKIN = 0xb98263;

/** Upper arm of the stand-in. */
function upperArm(skin: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(lathe([[0, -0.04], [0.036, -0.02], [0.047, 0.06], [0.049, 0.14], [0.044, 0.22], [0.041, 0.27], [0.036, 0.322], [0, 0.341]], 24), skin);
  m.frustumCulled = false;
  return m;
}

/** The forearm's skin takes on the turn of the fist over this share of its length, in this many steps. */
const ROLL = { over: 0.55, steps: 3 };

/** The delivered model: whole arms and gloves in the rest pose of the fighters' rig. */
function fromModel(scene: THREE.Object3D, bones: Record<string, THREE.Bone>, setGloveColor: ArmsRig['setGloveColor']): ArmsRig {
  scene.updateMatrixWorld(true);
  let skin: THREE.SkinnedMesh | undefined;
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh && (m.material as THREE.Material).name === 'skin') skin = m;
  });
  const arm = (h: Hand): ArmModel => {
    const suffix = h === 'left' ? 'l' : 'r';
    const upper = bones[`upperarm_${suffix}`], lower = bones[`lowerarm_${suffix}`], hand = bones[`hand_${suffix}`];
    const [s, e, w] = [upper, lower, hand].map((b) => b.getWorldPosition(V(0, 0, 0)));
    const turn = (b: THREE.Object3D) => b.getWorldQuaternion(new THREE.Quaternion());
    const rest = (dir: THREE.Vector3, to: THREE.Vector3, b: THREE.Object3D) => frame(dir, to, new THREE.Quaternion()).invert().multiply(turn(b));
    // In that rig the z axis of the hand points to the thumb, and the arm is never quite straight.
    const thumb = V(0, 0, 1).applyQuaternion(turn(hand)), a = w.clone().sub(s).normalize();
    const pole = e.clone().sub(s);
    pole.addScaledVector(a, -pole.dot(a)).normalize();
    const along = e.clone().sub(s), fore = w.clone().sub(e);
    const rolls = Array.from({ length: ROLL.steps }, (_, i) => ({ bone: new THREE.Bone(), share: i / ROLL.steps }));
    for (const { bone } of rolls) {
      scene.add(bone);
      lower.matrixWorld.decompose(bone.position, bone.quaternion, bone.scale);
      scene.worldToLocal(bone.position);
    }
    return {
      upper, lower, hand, rolls, upperLength: along.length(), length: fore.length(),
      upperRest: rest(along, pole, upper), rollRest: rest(fore, pole, lower), lowerRest: rest(fore, thumb, lower), handRest: rest(fore, thumb, hand),
    };
  };
  const arms = { left: arm('left'), right: arm('right') };
  if (skin) spread(skin, [arms.left, arms.right]);
  // From here on they are posed directly in the camera's space.
  for (const a of [arms.left, arms.right]) for (const b of [a.lower, a.upper]) scene.attach(b);
  return { root: scene, arms, setGloveColor };
}

/** Hands the skin between elbow and mid forearm over to the roll joints. */
function spread(mesh: THREE.SkinnedMesh, arms: ArmModel[]): void {
  // The loaded geometry is shared with every other copy of the arms.
  const g = (mesh.geometry = mesh.geometry.clone());
  const { bones, boneInverses } = mesh.skeleton, all = [...bones], inverses = [...boneInverses];
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const index = new Uint16Array(pos.count * 4), weight = new Float32Array(pos.count * 4);
  const si = g.getAttribute('skinIndex') as THREE.BufferAttribute, sw = g.getAttribute('skinWeight') as THREE.BufferAttribute;
  const byLower = new Map(arms.map((a) => {
    const lower = bones.indexOf(a.lower as THREE.Bone), first = all.length;
    for (const { bone } of a.rolls) {
      all.push(bone as THREE.Bone);
      inverses.push(boneInverses[lower].clone());
    }
    const e = a.lower.getWorldPosition(V(0, 0, 0)), dir = a.hand.getWorldPosition(V(0, 0, 0)).sub(e).normalize();
    return [lower, { e, dir, chain: [...a.rolls.map((_, i) => first + i), lower], over: a.length * ROLL.over }];
  }));
  const p = V(0, 0, 0);
  for (let i = 0; i < pos.count; i++) {
    const w: [number, number][] = [];
    for (let k = 0; k < 4; k++) {
      const v = sw.getComponent(i, k), b = si.getComponent(i, k), roll = byLower.get(b);
      if (v <= 0) continue;
      if (!roll) {
        w.push([b, v]);
        continue;
      }
      p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).sub(roll.e);
      const u = THREE.MathUtils.clamp(p.dot(roll.dir) / roll.over, 0, 1) * ROLL.steps, n = Math.min(ROLL.steps - 1, Math.floor(u));
      w.push([roll.chain[n], v * (1 - (u - n))], [roll.chain[n + 1], v * (u - n)]);
    }
    w.sort((a, b) => b[1] - a[1]).slice(0, 4).forEach(([b, v], k) => {
      index[i * 4 + k] = b;
      weight[i * 4 + k] = v;
    });
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
  mesh.normalizeSkinWeights();
  mesh.bind(new THREE.Skeleton(all, inverses), mesh.bindMatrix);
}

const LENGTH = 0.25;

/** Plain forearms and gloves for as long as the model has not loaded. */
function standIn(): ArmsRig {
  const root = new THREE.Group();
  const leather = new THREE.MeshStandardMaterial({ color: GLOVE_TINT.red, roughness: 0.48, bumpMap: leatherTexture(), bumpScale: 0.12 });
  leather.bumpMap!.repeat.set(6, 5);
  const trim = new THREE.MeshStandardMaterial({ color: 0xe9e6de, roughness: 0.7 });
  const skin = new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.58 });
  const part = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D) => {
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    parent.add(m);
    return m;
  };
  // y runs from the elbow to the wrist, x toward the thumb.
  const arm = lathe([[0, -0.03], [0.036, -0.02], [0.046, 0.03], [0.047, 0.08], [0.041, 0.14], [0.033, 0.2], [0.029, 0.26]], 20);
  const mitt = new THREE.SphereGeometry(1, 48, 36);
  sculpt(mitt, (p) => {
    // Rounded box, widest at the knuckles, fingers curled under on the palm side (+z).
    const e = 2.35;
    p.multiplyScalar(Math.pow(Math.abs(p.x) ** e + Math.abs(p.y) ** e + Math.abs(p.z) ** e, -1 / e));
    const y = p.y, wide = 0.8 + 0.2 * smooth((y + 1) / 1.3);
    p.x *= 0.064 * wide;
    p.z *= (p.z > 0 ? 0.062 : 0.05) * (0.78 + 0.22 * smooth((y + 1) / 1.1));
    p.y = 0.07 + y * 0.083;
    if (y > 0) p.z += 0.016 * y * y;
  });
  const thumb = new THREE.SphereGeometry(1, 28, 20);
  sculpt(thumb, (p) => {
    const y = p.y;
    p.set(p.x * 0.024 * (1 - 0.12 * y), y * 0.047, p.z * 0.026);
    p.x -= 0.012 * y * Math.abs(y);
  });
  const cuff = lathe([[0.03, -0.085], [0.045, -0.084], [0.05, -0.074], [0.051, -0.03], [0.047, 0.0], [0.05, 0.03], [0.03, 0.05]]);
  const band = lathe([[0.051, -0.068], [0.0545, -0.066], [0.0545, -0.03], [0.0505, -0.028]]);
  const make = (h: Hand): ArmModel => {
    const s = h === 'right' ? 1 : -1;
    const lower = new THREE.Group(), hand = new THREE.Group();
    const upper = upperArm(skin);
    root.add(lower, upper);
    lower.add(hand);
    hand.position.y = LENGTH;
    part(arm, skin, lower).scale.set(1, 1, 0.9);
    // The palm is on opposite sides of the two forearms.
    part(mitt, leather, hand).scale.z = s;
    part(cuff, leather, hand);
    part(band, trim, hand);
    const t = part(thumb, leather, hand);
    t.position.set(0.058, 0.052, s * 0.018);
    t.rotation.set(s * 0.12, 0, 0.12);
    const none = new THREE.Quaternion();
    return { upper, lower, hand, rolls: [], upperLength: 0.3, length: LENGTH, upperRest: none, rollRest: none, lowerRest: none, handRest: none };
  };
  return { root, arms: { left: make('left'), right: make('right') }, setGloveColor: (c) => leather.color.set(c) };
}

function sculpt(g: THREE.BufferGeometry, fn: (p: THREE.Vector3) => void): void {
  const a = g.getAttribute('position') as THREE.BufferAttribute, p = V(0, 0, 0);
  for (let i = 0; i < a.count; i++) {
    fn(p.fromBufferAttribute(a, i));
    a.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
}

export { Sparks, type SparkKind, type SparkOptions } from './sparks.ts';
