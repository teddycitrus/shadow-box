// Loads every labelled recording as BodyFrames plus ground truth, for the strike evaluations.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import type { Hand, PunchType } from '../shared/types.ts';
import { handFor } from '../client/src/tracking/names.ts';
import { JOINTS, type BodyFrame, type Joint, type Pt } from '../client/src/tracking/keypoints.ts';
import { FIXTURE_REPS, TEACH_REPS, TEACH_SESSION } from './eval-gt.ts';
import { PLAY_LABELS } from './play-gt.ts';

export interface Truth {
  hand: Hand;
  /** Full extension, seconds from the first frame. */
  t: number;
  type?: 'straight' | 'hook' | 'uppercut' | 'unclear';
}

export interface Clip {
  name: string;
  group: 'fixture' | 'teach' | 'play' | 'external';
  frames: BodyFrame[];
  /** Fully labelled span, seconds from the first frame. */
  from: number;
  to: number;
  truth: Truth[];
  unclear: Truth[];
  defense: { from: number; to: number; type: string }[];
}

const kind = (t: PunchType): Truth['type'] => (t === 'jab' || t === 'cross' ? 'straight' : t.endsWith('Hook') ? 'hook' : 'uppercut');
const FIXTURE_TYPE: Record<string, PunchType> = {
  'jab-head': 'jab', 'jab-body': 'jab', 'cross-head': 'cross', 'cross-body': 'cross',
  'lhook-head': 'leftHook', 'rhook-head': 'rightHook', luppercut: 'leftUppercut', ruppercut: 'rightUppercut',
};
const COCO: Record<Joint, number> = { nose: 0, lEar: 3, rEar: 4, lShoulder: 5, rShoulder: 6, lElbow: 7, rElbow: 8, lWrist: 9, rWrist: 10, lHip: 11, rHip: 12 };
const MP: Record<Joint, number> = { nose: 0, lEar: 7, rEar: 8, lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16, lHip: 23, rHip: 24 };

interface Lm {
  x: number;
  y: number;
  v: number;
}

/** A recorded MediaPipe Pose frame as a BodyFrame. */
function fromPoseFrame(f: { t: number; img: Lm[] }): BodyFrame {
  const p = {} as Record<Joint, Pt>;
  for (const j of JOINTS) {
    const q = f.img[MP[j]];
    p[j] = { x: q.x, y: q.y, c: q.v };
  }
  return { t: f.t, p };
}

/** The recordings hold 66 landmarks per frame; the evaluations need 11 points, so keep a small copy next to them. */
function bodyFrames(path: string): BodyFrame[] {
  const dir = 'tests/fixtures/sessions/compact', small = `${dir}/${path.split('/').pop()}`;
  if (existsSync(small) && statSync(small).mtimeMs > statSync(path).mtimeMs) {
    return (JSON.parse(readFileSync(small, 'utf8')) as number[][]).map((a) => {
      const p = {} as Record<Joint, Pt>;
      JOINTS.forEach((j, i) => (p[j] = { x: a[1 + i * 3], y: a[2 + i * 3], c: a[3 + i * 3] }));
      return { t: a[0], p };
    });
  }
  const frames = (JSON.parse(readFileSync(path, 'utf8')).frames as Parameters<typeof fromPoseFrame>[0][]).map(fromPoseFrame);
  mkdirSync(dir, { recursive: true });
  const r = (v: number) => Math.round(v * 1e5) / 1e5;
  writeFileSync(small, JSON.stringify(frames.map((f) => [r(f.t), ...JOINTS.flatMap((j) => [r(f.p[j].x), r(f.p[j].y), r(f.p[j].c)])])));
  return frames;
}

export function recorded(): Clip[] {
  const out: Clip[] = [];
  const dir = 'tests/fixtures/';
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const frames = bodyFrames(dir + f);
    const id = f.replace('orthodox-', '').replace('.json', '');
    const type = FIXTURE_TYPE[id];
    const truth = (FIXTURE_REPS[id] ?? []).map((t) => ({ hand: handFor(type!, 'orthodox'), t, type: kind(type!) }));
    out.push({ name: id, group: 'fixture', frames, from: 0.8, to: (frames.at(-1)!.t - frames[0].t) / 1000, truth, unclear: [], defense: [] });
  }
  const s = `${dir}sessions/`;
  if (existsSync(s + TEACH_SESSION)) {
    out.push({
      name: 'teach-1114', group: 'teach', frames: bodyFrames(s + TEACH_SESSION), from: 36.5, to: 65.5,
      truth: TEACH_REPS.map((p) => ({ hand: handFor(p.type, 'orthodox'), t: p.t, type: kind(p.type) })), unclear: [], defense: [],
    });
  }
  for (const p of PLAY_LABELS) {
    if (!existsSync(s + p.file)) continue;
    out.push({
      name: p.file.slice(8, 23), group: 'play', frames: bodyFrames(s + p.file), from: p.from, to: p.to,
      truth: p.punches.map(([hand, t]) => ({ hand, t })), unclear: p.unclear.map(([hand, t]) => ({ hand, t })), defense: [],
    });
  }
  return out;
}

/** External clips: landmark files written by the extractor (one per clip and model) with tests/fixtures/external/labels.json. */
export function external(lmDir: string, model: string): Clip[] {
  const path = 'tests/fixtures/external/labels.json';
  if (!existsSync(path)) return [];
  const out: Clip[] = [];
  for (const c of JSON.parse(readFileSync(path, 'utf8')).clips) {
    const id = c.file.replace(/\.\w+$/, '');
    const p = `${lmDir}/${id}.${model}.json`;
    if (!existsSync(p)) continue;
    const lm = JSON.parse(readFileSync(p, 'utf8'));
    const frames: BodyFrame[] = [];
    lm.frames.forEach((f: { img?: number[][]; kp?: number[][] } | null, i: number) => {
      if (!f) return;
      const src = f.img ?? f.kp!, map = f.img ? MP : COCO;
      const q = {} as Record<Joint, Pt>;
      for (const j of JOINTS) {
        const a = src[map[j]];
        q[j] = { x: a[0], y: a[1], c: a[3] };
      }
      frames.push({ t: (i * 1000) / lm.fps, p: q });
    });
    if (!frames.length) continue;
    const ps = (c.punches ?? []) as { t: number; hand: Hand; type: Truth['type'] }[];
    // Labels count from the clip's start; frames may begin later when the first ones had no pose.
    const t0 = frames[0].t / 1000;
    const shift = (x: Truth): Truth => ({ ...x, t: x.t - t0 });
    out.push({
      name: id, group: 'external', frames, from: (c.from ?? 0) - t0, to: (c.to ?? 1e9) - t0,
      truth: ps.filter((x) => !(x as { unsure?: boolean }).unsure).map(shift), unclear: ps.filter((x) => (x as { unsure?: boolean }).unsure).map(shift),
      defense: (c.defense ?? []).map((d: { from: number; to: number; type: string }) => ({ ...d, from: d.from - t0, to: d.to - t0 })),
    });
  }
  return out;
}
