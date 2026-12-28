import type { Body, Hand, PunchType, Stance, Target } from '../../../shared/types.ts';
import { ArmWatch, type ArmLook } from './arm-look.ts';
import { ArmSolver, type P3 } from './arms3d.ts';
import type { BodyFrame } from './keypoints.ts';
import { Namer, punchType } from './names.ts';
import { BodyReader, type Stance2D } from './reader.ts';

export interface Thrown {
  type: PunchType;
  hand: Hand;
  /** When the strike was seen. */
  at: number;
  /** Shoulder widths per second. */
  speed: number;
  /** Where the fist went, in metres from the eyes, for a tracked arm. */
  fist: P3 | null;
  /** Head or body, for a key press. */
  target: Target;
  /** Travel toward the midline and up in shoulder widths, for a tracked arm. */
  swing: [dx: number, dy: number] | null;
}

/** A hand that just left for a punch, before it has a name. */
export interface Launched {
  hand: Hand;
  /** A first guess; the certain name follows with the punch. */
  type: PunchType;
  /** Capture time of the frame that showed it. */
  at: number;
  /** Travel so far in shoulder widths, toward the midline and up, and the speed in shoulder widths per second. */
  dx: number;
  dy: number;
  speed: number;
  /** Where the fist is, in metres from the eyes, for a tracked arm. */
  fist: P3 | null;
  /** Head or body, for a key press. */
  target: Target;
}

export interface InputTick {
  /** Capture time of the frame this came from, in performance.now() milliseconds. */
  t: number;
  body: Body;
  launched: Launched[];
  /** Hands really held up by the face; a body in guard only needs hands that are not out. */
  handsUp: boolean;
  punches: Thrown[];
  arms: Record<Hand, ArmLook>;
}

/**
 * Everything the game knows about a player who has shown their guard, one camera picture at a time:
 * where the head is, what the arms do, when a hand is thrown and what the punch is called.
 */
export class PlayerReader {
  readonly solver = new ArmSolver();
  private body: BodyReader;
  private namer = new Namer();
  private watch: ArmWatch;

  constructor(private shown: Stance2D) {
    this.body = new BodyReader(shown);
    this.watch = new ArmWatch(shown.guard);
  }

  read(f: BodyFrame, stance: Stance): InputTick {
    const r = this.body.update(f);
    for (const s of r.strikes) this.solver.threw(s.t);
    const at = this.solver.update(f);
    const arms = this.watch.update(f, this.solver, this.body.strikes.scale, r.strikes);
    // Hands that are neither out nor hanging down protect the head, and that is where the gloves on screen are.
    const guard = !this.watch.home(f.t) ? 'none' : r.crouched ? 'full' : 'high';
    const named = this.namer.update(f, at, r.strikes, this.body.strikes.scale);
    const launched = r.strikes.map((s): Launched => ({
      hand: s.hand, type: punchType(this.namer.guess(s), s.hand, stance), at: s.t, dx: s.dx, dy: s.dy, speed: s.speed, fist: this.solver.peek(s.hand, s.startT), target: 'head',
    }));
    const punches = named.map(({ strike, kind }): Thrown => ({
      type: punchType(kind, strike.hand, stance), hand: strike.hand, target: 'head', at: strike.t, speed: strike.speed,
      fist: this.solver.fist(strike.hand, strike.startT), swing: [strike.dx, strike.dy],
    }));
    return { t: f.t, body: { ...r.body, guard }, handsUp: r.body.guard !== 'none', launched, punches, arms };
  }

  /** The player is out of sight: their arms are taken to be in guard. */
  lost(): void {
    this.watch = new ArmWatch(this.shown.guard);
  }
}
