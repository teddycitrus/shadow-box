import type { PunchKind } from '../../../shared/rules.ts';
import type { Outcome, Target } from '../../../shared/types.ts';
import { Vitals, vitals, type Breath } from '../scene/condition.ts';
import { FRESH, type Condition } from '../scene/contracts.ts';
import { Bank, type BankName } from './bank.ts';

export interface HitSound {
  kind: PunchKind;
  target: Target;
  /** 0 (a tap) to 1 (the hardest punch in the game). */
  strength: number;
  outcome: Outcome;
  /** -1 left to 1 right. */
  pan: number;
  /** It landed on the player (or went past the player's ear) and not on the opponent. */
  taken: boolean;
}

interface Voice {
  gain: number;
  rate?: number;
  pan?: number;
  /** Where the sound ends up, for something flying past. */
  panTo?: number;
  /** Seconds from now. */
  at?: number;
  low?: number;
  high?: number;
  /** Small colour change around this frequency, dB. */
  tint?: [number, number];
  /** Cut short after this many seconds. */
  length?: number;
  to?: AudioNode;
}

/** Loudest the ringing gets, before the master. Four partials, so about -31 dBFS together. */
const RING_GAIN = 0.02;
const RING = [3940, 3947, 5230, 6170];

/**
 * What the body hears: blows, its own breath and heart, ringing ears. `outer` is the room, which is
 * muffled when dazed; `inner` is heard from inside the head and never is.
 */
export class BodySound {
  readonly bank: Bank;
  /** The room goes in here and comes out muffled by the state of the player. */
  readonly room: GainNode;
  private inner: GainNode;
  private muffle: BiquadFilterNode;
  private roomLevel: GainNode;
  private crowdTone: BiquadFilterNode;
  private crowdLevel: GainNode;
  /** The crowd goes in here. */
  readonly crowd: AudioNode;
  private ring: GainNode;
  private ringing = false;
  private c: Condition = FRESH;
  private set = { dazed: 0, hurt: 0 };
  /** When the state was last set. Breath and heart stop when nobody sets it any more. */
  private setAt = -9;
  quiet = false;
  private them = new Vitals();
  private themTired = 0;
  private themAt = 0;

  constructor(private ctx: BaseAudioContext, out: AudioNode, private rand: () => number) {
    this.bank = new Bank(ctx);
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 20_000;
    this.muffle.Q.value = 0.4;
    this.roomLevel = ctx.createGain();
    this.room = ctx.createGain();
    this.room.connect(this.muffle).connect(this.roomLevel).connect(out);
    this.crowdTone = ctx.createBiquadFilter();
    this.crowdTone.type = 'lowpass';
    this.crowdTone.frequency.value = 18_000;
    this.crowdTone.Q.value = 0.3;
    this.crowdLevel = ctx.createGain();
    this.crowdTone.connect(this.crowdLevel).connect(this.room);
    this.crowd = this.crowdTone;
    this.inner = ctx.createGain();
    this.inner.connect(out);
    this.ring = ctx.createGain();
    this.ring.gain.value = 0;
    this.ring.connect(out);
    vitals.onBeat = (at, hurt) => this.heartbeat(at, hurt);
    vitals.onBreath = (b) => this.breath(b);
    this.them.onBreath = (b) => this.theirBreath(b);
  }

  private get live(): boolean {
    return this.ctx.currentTime - this.setAt < 0.5;
  }

  private play(name: BankName, v: Voice): void {
    if (v.gain < 0.003 || this.quiet) return;
    const ctx = this.ctx, t = ctx.currentTime + Math.max(0, v.at ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.bank.pick(name, this.rand);
    src.playbackRate.value = v.rate ?? 1;
    let node: AudioNode = src;
    const filter = (type: BiquadFilterType, freq: number, q: number, gain = 0) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      f.gain.value = gain;
      node = node.connect(f);
    };
    if (v.low) filter('lowpass', v.low, 0.5);
    if (v.high) filter('highpass', v.high, 0.5);
    if (v.tint) filter('peaking', v.tint[0], 0.9, v.tint[1]);
    const g = ctx.createGain();
    g.gain.setValueAtTime(v.gain, t);
    if (v.length) {
      g.gain.setValueAtTime(v.gain, t + v.length * 0.5);
      g.gain.linearRampToValueAtTime(0, t + v.length);
    }
    node = node.connect(g);
    if (v.pan || v.panTo) {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(v.pan ?? 0, t);
      if (v.panTo !== undefined) p.pan.linearRampToValueAtTime(v.panTo, t + src.buffer.duration * 0.7);
      node = node.connect(p);
    }
    node.connect(v.to ?? this.room);
    const last = node;
    src.onended = () => last.disconnect();
    src.start(t);
    if (v.length) src.stop(t + v.length + 0.02);
  }

  /** 1 give or take `by`. */
  private about(by: number): number {
    return 1 - by + 2 * by * this.rand();
  }

  hit(h: HitSound, at = 0): void {
    const s = Math.min(1, Math.max(0, h.strength)), r = () => this.rand();
    const { kind, taken, pan } = h;
    if (h.outcome === 'dodge' || h.outcome === 'whiff') {
      const heavy = kind === 'jab' ? 0 : kind === 'cross' ? 0.45 : 1;
      if (taken) {
        // Past the ear: from in front to behind one side.
        this.play(heavy > 0.3 ? 'gust' : 'air', { gain: 0.2 + 0.09 * heavy, rate: (1.1 - 0.2 * heavy) * this.about(0.07), pan: pan * 0.25, panTo: Math.sign(pan || 1) * 0.95, at });
        this.play('air', { gain: 0.09, rate: 1.35 * this.about(0.1), pan: pan * 0.5, panTo: Math.sign(pan || 1), at: at + 0.02, high: 700 });
      } else this.play(heavy > 0.3 ? 'gust' : 'air', { gain: 0.13 + 0.07 * heavy, rate: 1.05 * this.about(0.1), pan: pan * 0.4, at });
      return;
    }
    const tint: [number, number] = [450 + 1900 * r(), -4 + 8 * r()];
    /** Bigger, slower punches sound lower. */
    const size = { jab: 1.1, cross: 1, hook: 0.94, uppercut: 0.9 }[kind] * (1.06 - 0.14 * s);
    const inside = taken ? this.inner : this.room;
    /** Steep, because the limiter takes back part of the difference at the top. */
    const level = 0.1 + 0.8 * Math.pow(s, 1.2);
    if (h.outcome === 'block') {
      const k = (taken ? 0.36 : 0.26) + 0.3 * s;
      this.play('smack', { gain: k, rate: size * 1.04 * this.about(0.07), pan: pan * 0.8, tint, high: 90, at });
      if (r() < 0.6) this.play('slap', { gain: k * 0.35, rate: 0.85 * this.about(0.08), pan: pan * 0.8, low: 3200, high: 160, at: at + 0.004 * r() });
      this.play('low', { gain: k * (taken ? 0.22 : 0.13), rate: 1.25 * this.about(0.08), at, to: inside });
      // The player's own gloves are pressed against the face.
      if (taken) this.play('knock', { gain: 0.07 + 0.12 * s, rate: 0.7 * this.about(0.1), low: 900, at, to: this.inner });
      return;
    }
    const hard = Math.max(0, (s - 0.35) / 0.65);
    const side = Math.max(-1, Math.min(1, pan * (taken ? 1.15 : 0.9)));
    if (h.target === 'body') {
      this.play('thud', { gain: 0.62 * level, rate: size * this.about(0.07), pan: side, tint: [180 + 500 * r(), -3 + 6 * r()], low: taken ? 2600 : 4200, at });
      this.play('smack', { gain: 0.3 * level, rate: 0.8 * size * this.about(0.08), pan: side, low: 1900, at: at + 0.005 * r() });
      if (hard > 0) this.play('heavy', { gain: 0.4 * hard, rate: 0.78 * this.about(0.06), pan: side, low: 1300, at });
      this.play('deep', { gain: 0.2 * level, rate: 1.1 * size * this.about(0.07), at, to: inside });
      return;
    }
    // Light punches are mostly leather, hard ones mostly weight.
    this.play('slap', { gain: (0.95 - 0.35 * hard) * level, rate: size * 1.06 * this.about(0.07), pan: side, tint, low: taken ? 5200 : undefined, high: 130 - 60 * hard, at });
    if (s > 0.2) this.play('smack', { gain: 0.38 * level, rate: size * 0.92 * this.about(0.08), pan: side, high: 80, at: at + 0.005 * r() });
    if (hard > 0) this.play('heavy', { gain: 0.25 + 0.6 * hard, rate: size * this.about(0.05), pan: side * 0.9, tint: [300 + 900 * r(), -3 + 6 * r()], at });
    this.play(hard > 0.35 ? 'deep' : 'low', { gain: (taken ? 0.24 : 0.15) * level, rate: size * 1.12 * this.about(0.07), at, to: inside });
    if (taken) this.play(kind === 'uppercut' ? 'jaw' : 'knock', { gain: 0.34 * level, rate: this.about(0.12) * (1 - 0.15 * hard), at, to: this.inner });
    else if (kind === 'uppercut' && s > 0.3) this.play('jaw', { gain: 0.05 + 0.1 * s, rate: this.about(0.1), pan: side, at });
    if (s > 0.3) this.play('spray', { gain: 0.03 + 0.12 * hard, rate: this.about(0.15), pan: side, at: at + 0.012 + 0.012 * r() });
    if (taken && s > 0.35) this.play('gasp', { gain: 0.08 + 0.16 * hard, rate: 1.25 * this.about(0.08), length: 0.2, low: 2600, at: at + 0.05, to: this.inner });
  }

  /** Short sharp breath out with the player's own punch; a tired one becomes a grunt. */
  breathOut(strength: number): void {
    const s = Math.min(1, Math.max(0, strength)), tired = this.c.tired;
    vitals.exhale(0.2 + 0.12 * tired);
    this.play('pantOut', { gain: 0.13 + 0.17 * s, rate: 1.5 * this.about(0.08), high: 900, length: 0.13 + 0.05 * s, to: this.inner });
    this.play('air', { gain: 0.05 + 0.05 * s, rate: 1.9 * this.about(0.1), high: 2400, length: 0.1, to: this.inner });
    if (tired > 0.3) this.play('gasp', { gain: (0.1 + 0.2 * s) * tired, rate: 1.12 * this.about(0.08), length: 0.24, at: 0.015, to: this.inner });
  }

  /** A hard one to the body: everything leaves at once. The gasp for air comes from Vitals. */
  winded(strength: number, at = 0): void {
    this.play('gasp', { gain: 0.3 + 0.25 * strength, rate: 0.84 * this.about(0.05), at: at + 0.03, to: this.inner });
  }

  private breath(b: Breath): void {
    if (!this.live || (b.depth < 0.12 && !b.gasp)) return;
    const d = b.depth, out = b.kind === 'out';
    const name: BankName = b.gasp ? 'pantIn' : d < 0.38 ? (out ? 'softOut' : 'softIn') : out ? (d > 0.72 && this.rand() < 0.6 ? 'gasp' : 'pantOut') : 'pantIn';
    // Recordings are about a third of a second; slow breaths stretch them a little.
    const rate = b.gasp ? 0.72 : Math.min(1.25, Math.max(0.78, 0.36 / b.seconds)) * this.about(0.05);
    const gain = b.gasp ? 0.62 : (out ? 0.09 : 0.06) + (out ? 0.42 : 0.3) * Math.pow(d, 1.35);
    this.play(name, { gain: gain * this.about(0.12), rate, low: 2200 + 5200 * d, tint: [700 + 600 * this.rand(), -2 + 4 * this.rand()], to: this.inner });
  }

  private heartbeat(at: number, hurt: number): void {
    if (!this.live || hurt < 0.08) return;
    const g = Math.min(1, 0.12 + 0.8 * hurt);
    this.play('lub', { gain: 0.34 * g, at, to: this.inner });
    this.play('dub', { gain: 0.24 * g, at: at + 0.19, to: this.inner });
  }

  private theirBreath(b: Breath): void {
    const k = Math.max(0, this.themTired - 0.4) / 0.6;
    if (k <= 0) return;
    const out = b.kind === 'out';
    this.play(out ? (k > 0.6 ? 'gasp' : 'pantOut') : 'pantIn', { gain: (out ? 0.2 : 0.12) * k, rate: 0.86 * this.about(0.07), low: 2800, high: 260, pan: 0.12 * (this.rand() - 0.5) });
  }

  /** The opponent's state, once a frame. Only its breathing is heard, and only when it is badly tired. */
  setOpponent(c: Condition): void {
    const t = this.ctx.currentTime;
    const dt = Math.min(0.1, Math.max(0, t - this.themAt));
    this.themAt = t;
    this.themTired = c.tired;
    this.them.set(c);
    this.them.update(dt);
  }

  setCondition(c: Condition): void {
    this.setAt = this.ctx.currentTime;
    this.c = c;
    // Filters only move when it can be heard, not on every frame.
    if (Math.abs(c.dazed - this.set.dazed) > 0.015 || (c.dazed < 0.01 && this.set.dazed !== 0)) {
      this.set.dazed = c.dazed < 0.01 ? 0 : c.dazed;
      const d = this.set.dazed;
      const depth = Math.pow(d, 0.6);
      this.glide(this.muffle.frequency, 20_000 * Math.pow(480 / 20_000, depth), 0.07);
      this.glide(this.roomLevel.gain, 1 - 0.5 * depth, 0.07);
      if (d > 0 && !this.ringing) this.startRing();
      this.glide(this.ring.gain, RING_GAIN * Math.pow(d, 1.3), 0.12);
    }
    if (Math.abs(c.hurt - this.set.hurt) > 0.015) {
      this.set.hurt = c.hurt;
      this.glide(this.crowdTone.frequency, 18_000 * Math.pow(620 / 18_000, Math.min(1, c.hurt * 1.05)), 0.25);
      this.glide(this.crowdLevel.gain, 1 - 0.45 * c.hurt, 0.25);
    }
  }

  private glide(p: AudioParam, to: number, seconds: number): void {
    const t = this.ctx.currentTime;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(to, t, seconds);
  }

  private startRing(): void {
    this.ringing = true;
    RING.forEach((f, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.frequency.value = f;
      g.gain.value = [1, 0.85, 0.4, 0.22][i];
      o.connect(g).connect(this.ring);
      o.start();
    });
  }
}
