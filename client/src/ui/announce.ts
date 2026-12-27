import { punchKind, RULES } from '../../../shared/rules.ts';
import type { FighterId } from '../../../shared/roster.ts';
import type { MatchEvent, MatchSnapshot, Phase } from '../../../shared/types.ts';
import { lineText, sound, type LineKey } from '../audio/sound.ts';
import { exciteCrowd } from '../scene/arena.ts';
import type { Hud } from './hud.ts';
import { resultText } from './hud.ts';
import type * as THREE from 'three';

/** Swoosh level per punch kind, so jabs whisper and hooks cut the air. */
const THROW_GAIN = { jab: 0.65, cross: 0.85, hook: 1, uppercut: 1 } as const;

/** How often a punch is thrown with a grunt; jabs mostly go out on a breath. */
const GRUNT = { jab: 0.25, cross: 0.65, hook: 0.8, uppercut: 0.9 } as const;
/** The glove arrives this long after the grunt begins, seconds. */
const GRUNT_LEAD = 0.14;

/**
 * The fighters' own voices. `ids` names who is heard: null for the player, who has a breath of their
 * own, or for nobody. `tired` is how worn out each of them is.
 */
export function fighterVoices(ev: MatchEvent, ids: [FighterId | null, FighterId | null], tired: [number, number], pan: [number, number] = [0, 0]): void {
  if (ev.e === 'throw') {
    const id = ids[ev.slot], kind = punchKind(ev.punch.type);
    if (id && sound.rand() < GRUNT[kind]) sound.voice(id, 'effort', { strength: GRUNT[kind], tired: tired[ev.slot], pan: pan[ev.slot], delay: Math.max(0, ev.ms / 1000 - GRUNT_LEAD) });
  } else if (ev.e === 'land' && ev.outcome === 'hit') {
    const slot = ev.attacker === 0 ? 1 : 0, id = ids[slot], strength = Math.min(1, ev.damage / 10);
    // A touch is taken in silence, a hard one never is.
    if (id && sound.rand() < 0.25 + strength) sound.voice(id, ev.punch.target === 'body' ? 'body' : 'pain', { strength, tired: tired[slot], pan: pan[slot], delay: 0.06 });
  } else if (ev.e === 'knockdown') {
    const id = ids[ev.slot];
    if (id) sound.voice(id, 'down', { strength: 0.8, tired: tired[ev.slot], pan: pan[ev.slot], delay: 0.25 });
  }
}

/** The round is announced this long before it starts, so nothing covers the opponent once punches count. */
const ROUND_CALL_MS = 1_900;
let called = 0;

/** Announces the coming round near the end of the countdown or the break. Call it with every snapshot. */
export function callRound(s: MatchSnapshot, hud: Hud): void {
  const waiting = s.phase === 'countdown' || s.phase === 'break';
  if (!waiting || s.clockMs > ROUND_CALL_MS) called = 0;
  else if (!called && !s.paused) {
    called = s.round + 1;
    const k: LineKey = called === 1 ? 'round1' : called === 2 ? 'round2' : 'round3';
    sound.announce(k);
    hud.say(lineText(k));
    hud.show(called === RULES.rounds ? 'Final round' : `Round ${called}`, 1300, 'round');
  }
}

/** Sounds, crowd, announcer and banners shared by player and spectator views. */
export function commonEvent(ev: MatchEvent, hud: Hud, names: [string, string], scene: THREE.Scene, ids: [FighterId | null, FighterId | null] = [null, null]): void {
  const say = (k: LineKey) => {
    sound.announce(k);
    hud.say(lineText(k));
  };
  const excite = (k: number) => {
    exciteCrowd(scene, k);
    sound.excite(k);
  };
  switch (ev.e) {
    case 'roundStart':
      sound.stopMusic();
      sound.sfx('hype');
      sound.sfx('bell', { delay: 0.25 });
      excite(ev.round === 3 ? 0.8 : 0.5);
      hud.show('Fight!', 450, 'fight');
      sound.announce('fight');
      break;
    case 'roundEnd':
      sound.sfx('bell_end');
      sound.sfx('cheer', { delay: 0.2 });
      excite(0.5);
      say('time');
      sound.playMusic('music_break', 1.4);
      hud.show('Time', 1500, 'time');
      break;
    case 'throw':
      sound.sfx('swoosh', { gain: THROW_GAIN[punchKind(ev.punch.type)] });
      break;
    // The impact itself is played by sound.hit in the views; this is the room's reaction to it.
    case 'land': {
      const kind = punchKind(ev.punch.type);
      if (ev.outcome === 'hit') {
        const big = ev.stagger || ev.counter;
        if (big) {
          sound.duck(0.35, 700);
          sound.sfx('ooh', { cooldownMs: 900 });
        } else if (ev.damage >= 6) sound.sfx(sound.rand() < 0.5 ? 'cheer' : 'ooh', { gain: 0.6, cooldownMs: 1500 });
        excite(ev.damage / (big ? 12 : 30));
        if (ev.stagger) say(kind === 'uppercut' ? 'uppercut' : 'big_shot');
      } else if (ev.outcome === 'block') {
        if (sound.rand() < 0.35) sound.sfx('crowd_murmur', { cooldownMs: 2500 });
        excite(0.05);
      } else if (ev.outcome === 'dodge' && kind !== 'jab' && sound.rand() < 0.45) {
        sound.sfx('ooh', { gain: 0.55, delay: 0.1, cooldownMs: 2000 });
        excite(0.2);
      }
      break;
    }
    case 'knockdown':
      sound.duck(0.25, 1100);
      sound.sfx('ko_slam');
      sound.sfx('roar', { delay: 0.15 });
      excite(1);
      say(ev.slot === 0 ? 'down_red' : 'down_blue');
      hud.show('Down!', 1200, 'down');
      break;
    case 'count':
      if (ev.n > 1) {
        sound.sfx('count_tick');
        // The crowd stomps along with the referee, louder as the count climbs.
        sound.sfx('stomp', { gain: 0.45 + 0.05 * ev.n, delay: 0.05 });
        if (ev.n === 2 || ev.n === 6) sound.sfx('chant', { gain: 0.6 + 0.04 * ev.n });
        excite(0.2 + 0.05 * ev.n);
      }
      break;
    case 'getUp':
      say('up');
      sound.sfx('cheer');
      excite(0.7);
      break;
    case 'matchEnd': {
      const r = ev.result;
      sound.sfx('bell');
      sound.playMusic('music_victory', r.kind === 'ko' || r.kind === 'tko' ? 3 : 2);
      if (r.kind === 'ko' || r.kind === 'tko') {
        sound.duck(0.2, 1500);
        sound.sfx('ko_stinger');
        sound.sfx('roar', { delay: 0.5 });
        excite(1);
      } else {
        sound.sfx('cheer');
        excite(0.7);
      }
      if (r.winner !== null) sound.sfx('fanfare', { delay: r.kind === 'ko' || r.kind === 'tko' ? 1.6 : 0.8 });
      say(r.kind === 'draw' ? 'draw' : r.kind);
      if (r.winner !== null) {
        const id = ids[r.winner];
        // After the verdict, so the two never talk over each other.
        setTimeout(() => say(id ? `wins_${id}` : r.winner === 0 ? 'red_wins' : 'blue_wins'), id ? (r.kind === 'decision' ? 3_300 : 1_500) : 300);
      }
      hud.show(resultText(r, names), 0, `result ${r.kind}`);
      break;
    }
    case 'paused':
      hud.show('Paused', 0);
      break;
    case 'resumed':
      hud.show('Resume', 900);
      break;
  }
}

let lastClockMs = Infinity;
let lastPhase: Phase | null = null;
let clapArmed = true;

/**
 * Plays the timekeeper's clapper once when the round clock crosses 10 seconds. Call it every
 * frame (or on each clock update) with the displayed remaining time and the current phase.
 */
export function clockTick(remainingMs: number, phase: Phase): void {
  const prevMs = lastClockMs;
  const prevPhase = lastPhase;
  lastClockMs = remainingMs;
  lastPhase = phase;
  if (phase !== 'round' || prevPhase !== 'round') {
    clapArmed = true;
    return;
  }
  // Re-arm only on a fresh round clock, so snapshot jitter around 10 s cannot clap twice.
  if (remainingMs > 20_000) clapArmed = true;
  if (clapArmed && prevMs > 10_000 && remainingMs <= 10_000 && remainingMs > 0) {
    clapArmed = false;
    sound.sfx('clapper');
    sound.excite(0.35);
  }
}
