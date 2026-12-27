import * as THREE from 'three';
import { Cue, wordFor, Words } from '../ui/words.ts';
import { defenseOf } from '../../../shared/hit.ts';
import { ROSTER, type FighterId } from '../../../shared/roster.ts';
import { RULES, punchKind } from '../../../shared/rules.ts';
import { NEUTRAL, other, type Body, type Hand, type LandEvent, type MatchEvent, type MatchSnapshot, type Punch, type PunchType, type Slot, type Target } from '../../../shared/types.ts';
import { sound } from '../audio/sound.ts';
import { GUESS_WINDUP_MS, type MatchLink } from '../net/link.ts';
import { LEVELS, type Level } from '../practice/styles.ts';
import type { ArenaId } from '../scene/arena.ts';
import { ConditionTracker } from '../scene/condition.ts';
import type { Fighter3D } from '../scene/contracts.ts';
import { RiggedFighter } from '../scene/fighter.ts';
import { FirstPersonArms, Sparks } from '../scene/fp.ts';
import { HEAD_GAIN, Stage } from '../scene/stage.ts';
import { FACE_BELOW_EYE, type P3 } from '../tracking/arms3d.ts';
import type { InputSource, Thrown } from '../tracking/input.ts';
import type { SessionLog } from '../tracking/session.ts';
import { callRound, commonEvent, fighterVoices } from '../ui/announce.ts';
import { initialNotice, noticeCopy, noticeDebug, noticeIssue, stepNotice } from '../ui/camera-notice.ts';
import { button, flag, go, h } from '../ui/dom.ts';
import { Hud } from '../ui/hud.ts';
import { markBeaten, Setup } from '../ui/setup.ts';
import { WebcamBox } from '../ui/webcam.ts';
import { aimAt, type Aimed } from './aim.ts';

const EYE = new THREE.Vector3(0, 1.6, 0.54);
const OPP_Z = -0.62;
/** The gaze rests this far below the opponent's head, within these heights. */
const GAZE = { below: 0.05, min: 1.18, max: 1.6 };
/** The hardest punch in the game, for scaling reactions (a countered uppercut to the head). */
const MAX_DAMAGE = 13;

export interface PlayerOptions {
  practice: boolean;
  code?: string;
  opponent?: FighterId;
  level?: Level;
  arena?: ArenaId;
}

/** First-person fight view for a player, used by both practice and online matches. */
export function startPlayer(app: HTMLElement, link: MatchLink, input: InputSource, opts: PlayerOptions): { setSlot(s: Slot | null): void } {
  let mySlot: Slot = link.slot ?? 0;
  let foeId: FighterId = opts.opponent ?? 'reed';
  const names = (): [string, string] => {
    const n: [string, string] = ['You', 'You'];
    n[other(mySlot)] = ROSTER[foeId].short;
    return n;
  };

  const host = h('div', { class: 'stage' });
  app.append(host);
  const stage = new Stage(host, { arena: opts.arena ?? (opts.practice ? 'gym' : 'grand'), firstPerson: true });
  const hud = new Hud(names());
  const words = new Words();
  const cue = new Cue(LEVELS[opts.level ?? 'normal'].lock, opts.level !== 'hard');
  hud.rehearse();
  // Building the sound takes a tenth of a second: now, not when the bell rings.
  if (!sound.muted) void sound.unlock();
  app.append(hud.root, words.root, cue.root);

  let foe: Fighter3D | null = null;
  let loading: FighterId | null = null;
  const loadFoe = async (id: FighterId) => {
    if (loading === id) return;
    loading = foeId = id;
    hud.setNames(names());
    const f = await RiggedFighter.load(id, mySlot === 0 ? 'blue' : 'red');
    if (loading !== id) return;
    if (foe) stage.scene.remove(foe.object);
    foe = f;
    f.object.position.set(0, 0, OPP_Z);
    stage.scene.add(f.object);
  };
  void loadFoe(foeId);

  let introduced: FighterId | null = null;
  /** The announcer names the opponent once, before the fight. */
  const introduce = async (id: FighterId) => {
    if (introduced === id || sound.muted) return;
    introduced = id;
    await sound.unlock();
    await sound.prepare([id]);
    if (foeId === id && (!snap || snap.phase === 'lobby' || snap.phase === 'ended')) sound.announce(`${mySlot === 0 ? 'blue' : 'red'}_${id}`);
  };
  if (opts.practice) void introduce(foeId);
  /** Whose voice belongs to which corner; the player has no voice but their own. */
  const heard = (): [FighterId | null, FighterId | null] => (mySlot === 0 ? [null, foeId] : [foeId, null]);

  const arms = new FirstPersonArms();
  stage.camera.add(arms.object);
  const sparks = new Sparks();
  stage.scene.add(sparks.object);
  stage.cameraBase.position.copy(EYE);
  stage.cameraBase.target.set(0, 1.45, OPP_Z);

  const webcam = new WebcamBox(input.video);
  if (input.video) app.append(webcam.root);

  const setup = new Setup(input, {
    practice: opts.practice, code: opts.code, title: opts.practice ? `Against ${ROSTER[foeId].name}` : 'Fight lobby',
    onReady(ready, stance, fighter) {
      if (ready && !sound.muted) void sound.unlock().then(() => sound.startCrowd());
      link.ready(ready, input.calibrated, stance, fighter);
    },
  });
  app.append(setup.root);
  const endPanel = h('div', { class: 'panel end' });
  app.append(endPanel);

  const debug = flag('debug') ? h('pre', { class: 'debug' }) : null;
  if (debug) app.append(debug);
  const log = 'log' in input ? (input as { log: SessionLog | null }).log : null;
  if (log) {
    const note = h('span', { class: 'save-note' });
    app.append(h('div', { class: 'panel sessionbar' }, button('Save session', async () => {
      note.textContent = 'Saving...';
      const name = await log.save('play', { stance: input.stance });
      note.textContent = name ? `Saved ${name}` : 'Save failed';
    }), note));
  }

  let snap: MatchSnapshot | null = null;
  let me: Body = NEUTRAL;
  let foeBody: Body = NEUTRAL;
  let downK = 0;
  /** Height the player looks at; follows how tall the opponent stands, not every duck. */
  let gaze = 1.45;
  /** Where the opponent's head is when they stand still. */
  const home = new THREE.Vector3(0, 1.5, OPP_Z);
  let lastSent = '';
  const mine = new ConditionTracker(), theirs = new ConditionTracker();
  const spot = new THREE.Vector3(), tmp = new THREE.Vector3();
  /** Middle of the opponent's head or body. */
  const centre = (at: Target) => foe!.zonePosition(`${at}-left`, new THREE.Vector3()).add(foe!.zonePosition(`${at}-right`, tmp)).multiplyScalar(0.5);
  const fighting = () => snap?.phase === 'round' && !snap.paused;

  /** What a tracked fist goes at, as the opponent looks right now; `spot` is set to that point. */
  function find(fist: P3, type: PunchType, hand: Hand): Aimed | null {
    if (!foe) return null;
    const eye = stage.camera.position, head = centre('head').clone(), body = centre('body');
    const a = aimAt({ x: eye.x + fist.x, y: eye.y + fist.y + arms.lift }, type, hand, { home, head, body, at: foeBody });
    spot.set(a.point.x, a.point.y, a.target === 'head' ? head.z : body.z);
    return a;
  }

  const glued: Record<Hand, { target: Target; from: THREE.Vector3 } | null> = { left: null, right: null };

  /** The punch as the rules get it. The glove goes exactly there. */
  function measured(p: Thrown): Punch {
    const punch: Punch = { type: p.type, hand: p.hand, target: p.target };
    const a = p.fist && find(p.fist, p.type, p.hand);
    if (!a) {
      if (foe) arms.settle(p.hand, p.type, centre(p.target));
      return punch;
    }
    arms.settle(p.hand, p.type, spot);
    // What is going to land stays on its spot while they move; a miss passes where they were.
    glued[p.hand] = a.miss ? null : { target: a.target, from: spot.clone().sub(centre(a.target)) };
    return { ...punch, target: a.target, off: a.off, ...(p.swing ? { swing: [p.swing[0], p.swing[1], p.speed] as Punch['swing'] } : {}) };
  }

  /** After a fight: the guard held for a moment asks for the next one, without a walk to the laptop. */
  const again = { bar: h('i'), from: 0, since: 0, asked: false, foeAsked: false, foeHere: true };
  const againText = h('p', { class: 'again', role: 'status' }), againBar = h('div', { class: 'progress' }, again.bar);
  const REMATCH = { afterMs: 3_000, holdMs: 1_600 };

  function holdForRematch(up: boolean): void {
    if (input.kind !== 'camera' || snap?.phase !== 'ended' || again.asked || !again.foeHere) return;
    const now = performance.now();
    if (!up || now - again.from < REMATCH.afterMs) again.since = now;
    const k = Math.min(1, (now - again.since) / REMATCH.holdMs);
    again.bar.style.width = `${Math.round(k * 100)}%`;
    if (k < 1) return;
    again.from = again.since = now;
    rematch();
  }

  function rematch(): void {
    again.asked = !opts.practice;
    drawAgain();
    setup.setReady(true);
  }

  function drawAgain(): void {
    const { asked, foeAsked, foeHere } = again, camera = input.kind === 'camera';
    const how = opts.practice ? 'Hold your guard to fight again' : foeAsked ? 'They want a rematch. Hold your guard to accept' : 'Hold your guard for a rematch';
    againText.textContent = !foeHere ? 'Your opponent has left' : asked ? 'Waiting for your opponent' : camera ? how : foeAsked ? 'They want a rematch' : '';
    againText.hidden = !againText.textContent;
    againBar.hidden = !camera || asked || !foeHere;
  }

  input.onTick = (t) => {
    me = t.body;
    holdForRematch(t.handsUp);
    stage.head.x = t.body.x;
    stage.head.y = t.body.y;
    arms.setArms(t.arms, input.stance === 'orthodox' ? 'right' : 'left');
    // On the canvas only hands that are really up count as getting up.
    const down = snap?.fighters[mySlot].status === 'down';
    link.body(down && !t.handsUp ? { ...t.body, guard: 'none' } : t.body, t.t);
    for (const l of t.launched) {
      if (fighting()) link.launch(l.type, l.hand, l.at);
      if (!foe) continue;
      if (!l.fist || !find(l.fist, 'jab', l.hand)) spot.copy(centre(l.target));
      glued[l.hand] = null;
      arms.throw(l.hand, l, spot);
    }
    for (const p of t.punches) {
      const { at, speed } = p;
      const punch = measured(p);
      sound.breathOut(Math.min(1, speed / 18));
      if (fighting()) link.punch(punch, at);
      lastSent = `${p.type} ${punch.target}${punch.off?.x || punch.off?.y ? ' at the old spot' : ''} speed ${speed.toFixed(1)}, seen ${(performance.now() - at).toFixed(0)} ms ago`;
    }
  };

  link.handlers = {
    lobby(ps, spectators) {
      setup.lobby(ps, spectators, mySlot);
      const them = ps[other(mySlot)];
      if (!opts.practice) {
        Object.assign(again, { asked: ps[mySlot]?.ready ?? false, foeAsked: them?.ready ?? false, foeHere: them?.connected ?? false });
        drawAgain();
      }
      if (them && !opts.practice) {
        void loadFoe(them.fighter);
        void introduce(them.fighter);
      }
    },
    state(s, rejoinMs) {
      const first = !snap || snap.phase === 'lobby' || snap.phase === 'ended';
      snap = s;
      hud.setState(s);
      callRound(s, hud);
      const my = s.fighters[mySlot];
      const live = s.phase !== 'lobby' && s.phase !== 'ended';
      document.body.classList.toggle('fighting', s.phase !== 'lobby');
      if (live && first) {
        endPanel.classList.remove('on');
        hud.hideBanner();
        mine.reset();
        stage.resetDamage();
        theirs.reset();
        foe?.reset();
        foe?.perform('intro');
      }
      if (my.status === 'down' && s.phase !== 'ended') hud.setSub(`Hold your guard to get up  ${Math.round(my.getUpProgress * 100)}%`);
      else if (s.paused) hud.setSub(`Opponent disconnected. Waiting ${Math.ceil((rejoinMs ?? 0) / 1000)} s for them to rejoin.`);
      else if (s.phase === 'break') hud.setSub(`Rest. Round ${s.round + 1} in ${Math.ceil(s.clockMs / 1000)}`);
      else hud.setSub('');
      hud.setCounter(fighting() ? my.counterMs : 0);
    },
    body(slot, b) {
      if (slot === mySlot) return;
      foeBody = b;
      foe?.setDefense(defenseOf(b));
      foe?.setLean(b.x, b.y);
    },
    windup(slot, punch, ms, guess) {
      if (slot === mySlot) return;
      foe?.windup(punch, guess ? GUESS_WINDUP_MS : ms);
      if (guess) cue.hint(punch.hand, ms, performance.now());
      else cue.show(punch, ms, performance.now());
    },
    cancel(slot) {
      if (slot !== mySlot) cue.hide();
    },
    event: onEvent,
  };

  function onEvent(ev: MatchEvent): void {
    commonEvent(ev, hud, names(), stage.scene, heard());
    const worn = theirs.now.tired;
    fighterVoices(ev, heard(), [worn, worn]);
    const foeSlot = other(mySlot);
    switch (ev.e) {
      case 'throw':
        if (ev.slot === mySlot) break;
        // The glove goes for where the head is now; moving away from there is the dodge.
        spot.copy(stage.camera.position);
        if (ev.punch.target === 'body') spot.y -= 0.45;
        spot.z -= 0.12;
        // A person online may have thrown at where the head was a moment ago: then it goes past, for all to see.
        if (ev.punch.off) {
          spot.x -= ev.punch.off.x * HEAD_GAIN.x;
          spot.y -= ev.punch.off.y * HEAD_GAIN.y;
        }
        foe?.punch(ev.punch, ev.ms, spot);
        if (!opts.practice) cue.show(ev.punch, ev.ms, performance.now());
        break;
      case 'land':
        if (ev.attacker === mySlot) landed(ev);
        else taken(ev);
        break;
      case 'knockdown':
        if (ev.slot === foeSlot) {
          foe?.knockdown(lastZone);
          stage.impact({ side: 0, up: 0, strength: 1, kind: 'landed' });
        }
        cue.hide();
        stage.setMood('knockdown');
        break;
      case 'getUp':
        if (ev.slot === foeSlot) foe?.getUp();
        stage.setMood(snap?.round === RULES.rounds ? 'final' : 'normal');
        break;
      case 'roundStart':
        foe?.reset();
        stage.setMood(ev.round === RULES.rounds ? 'final' : 'normal');
        break;
      case 'roundEnd':
        cue.hide();
        break;
      case 'matchEnd':
        finish(ev.result.winner);
        break;
    }
  }

  let lastZone: LandEvent['zone'] = 'head-left';

  function landed(ev: LandEvent): void {
    lastZone = ev.zone;
    const strength = Math.min(1, ev.damage / MAX_DAMAGE);
    const at = foe ? foe.zonePosition(ev.zone, tmp) : tmp.set(0, 1.5, OPP_Z);
    const word = wordFor(ev, true);
    if (word) words.say(word.text, word.kind, at, stage.camera);
    if (ev.outcome !== 'dodge' && ev.outcome !== 'whiff') arms.knuckles(ev.punch.hand, at);
    arms.contact(ev.outcome, ev.punch.hand);
    const pan = ev.zone.endsWith('left') ? 0.25 : -0.25;
    sound.hit({ kind: punchKind(ev.punch.type), target: ev.punch.target, strength: ev.outcome === 'block' ? 0.35 : strength, outcome: ev.outcome, pan, taken: false });
    if (ev.outcome === 'hit' || ev.outcome === 'block') {
      foe?.react({ outcome: ev.outcome, zone: ev.zone, punch: ev.punch, strength, stagger: ev.stagger || ev.broke });
      const hit = ev.outcome === 'hit';
      sparks.spawn(at, hit ? 0xffd27a : 0x9fc6ff, hit ? 30 : 12, { kind: !hit ? 'block' : strength > 0.55 ? 'heavy' : 'hit' });
      stage.impact({ side: ev.punch.hand === 'left' ? -1 : 1, up: 0, strength: hit ? strength : 0.2, kind: hit ? 'landed' : 'blocked' });
      if (hit) theirs.hit(strength, ev.zone, ev.stagger);
    }
  }

  function taken(ev: LandEvent): void {
    const strength = Math.min(1, ev.damage / MAX_DAMAGE);
    // The right hand of the opponent lands on the player's left.
    const side = ev.zone.endsWith('left') ? -1 : 1;
    const word = wordFor(ev, false);
    if (word) words.say(word.text, word.kind, tmp.set(side * 0.12, stage.camera.position.y - 0.05, stage.camera.position.z - 0.6), stage.camera);
    sound.hit({ kind: punchKind(ev.punch.type), target: ev.punch.target, strength: ev.outcome === 'block' ? 0.4 : strength, outcome: ev.outcome, pan: side * 0.7, taken: true });
    if (ev.outcome === 'whiff') return;
    stage.impact({
      side: side as -1 | 1, up: punchKind(ev.punch.type) === 'uppercut' ? 1 : ev.punch.target === 'body' ? -0.6 : 0.1,
      strength: ev.outcome === 'hit' ? Math.max(0.25, strength) : ev.outcome === 'block' ? 0.3 : 0.4,
      kind: ev.outcome === 'hit' ? 'taken' : ev.outcome === 'block' ? 'blocked' : 'dodged',
    });
    if (ev.outcome === 'hit') {
      mine.hit(strength, ev.zone, ev.stagger);
      hud.marker(ev.zone, 'hit');
    } else if (ev.outcome === 'block') {
      hud.marker(ev.zone, 'block');
      arms.absorb(Math.min(1, ev.damage / (MAX_DAMAGE * RULES.chipFraction)));
    }
  }

  function finish(winner: Slot | null): void {
    cue.hide();
    const won = winner === mySlot;
    if (winner !== null) foe?.perform(won ? 'lose' : 'win');
    if (won && opts.practice && opts.level) markBeaten(foeId, opts.level);
    endPanel.className = `panel end ${winner === null ? 'draw' : won ? 'win' : 'lose'}`;
    again.from = again.since = performance.now();
    again.bar.style.width = '0%';
    drawAgain();
    endPanel.replaceChildren(
      h('h2', {}, winner === null ? 'Draw' : won ? 'You win' : 'You lose'),
      againText, againBar,
      h('div', { class: 'row' },
        button(opts.practice ? 'Fight again' : 'Rematch', rematch, 'primary'),
        opts.practice ? button('Other opponent', () => go('/practice'), 'ghost') : null,
        button('Title', () => go('/'), 'ghost')),
    );
    endPanel.classList.add('on');
  }

  // Dev server only: lets scripted checks measure how the arms move.
  if (import.meta.env.DEV) (globalThis as { __view?: () => object }).__view = () => {
    const j = arms.joints, a = (v: THREE.Vector3) => v.toArray().map((x) => Math.round(x * 1e4) / 1e4);
    return {
      cam: a(stage.camera.position), step: stage.step.now, programs: stage.renderer.info.programs?.map((x) => `${x.name} ${x.cacheKey.length}`) ?? [], head: foe ? a(centre('head')) : null, home: a(home),
      arms: Object.fromEntries((['left', 'right'] as const).map((h) => [h, { s: a(j[h].shoulder), e: a(j[h].elbow), w: a(j[h].wrist), g: a(arms.knuckles(h, new THREE.Vector3())) }])),
    };
  };

  let camNotice = initialNotice;
  let nextNoticeAt = 0;
  stage.onUpdate((dt) => {
    const now = performance.now();
    hud.tick();
    foe?.update(dt);
    for (const h of ['left', 'right'] as const) {
      const g = glued[h];
      if (g && foe) arms.aim(h, spot.copy(centre(g.target)).add(g.from));
    }
    arms.update(dt);
    stage.step.goal = arms.stepIn(stage.step.now);
    sparks.update(dt);
    cue.update(now);

    const my = snap?.fighters[mySlot], them = snap?.fighters[other(mySlot)];
    const live = !!snap && snap.phase !== 'lobby';
    if (my && live) {
      const c = mine.update(dt, my);
      stage.setCondition(c);
      arms.setCondition(c);
      arms.setBroken(my.guardBroken);
      sound.setCondition(c);
    }
    if (them && live) {
      const c = theirs.update(dt, them);
      foe?.setCondition(c);
      sound.setOpponent(c);
    }

    // Down on the canvas looking up at the lights, or back on the feet.
    const down = my?.status === 'down' ? 1 : 0;
    downK += (down - downK) * Math.min(1, dt * (down ? 3 : 1.6));
    stage.cameraBase.position.set(EYE.x, EYE.y - downK * 1.2, EYE.z + downK * 0.35);
    if (foe && them?.status !== 'down') {
      const want = Math.min(GAZE.max, Math.max(GAZE.min, centre('head').y - GAZE.below));
      gaze += (want - gaze) * (1 - Math.exp(-dt / (live ? 2.5 : 0.4)));
      if (Math.abs(foeBody.x) < 0.15 && foeBody.y < 0.12) home.lerp(centre('head'), 1 - Math.exp(-dt / (live ? 0.8 : 0.3)));
      arms.lift = home.y - EYE.y + FACE_BELOW_EYE;
    }
    stage.cameraBase.target.set(0, gaze + downK * (2.85 - gaze), OPP_Z);
    arms.object.visible = downK < 0.5;

    if (input.kind === 'camera') {
      webcam.draw(input.frame, input.video, input.calibrated);
      if (now >= nextNoticeAt) {
        nextNoticeAt = now + 1000;
        const hl = input.health;
        if (hl) stage.setTracking(hl);
        camNotice = stepNotice(camNotice, hl, now);
        const issue = noticeIssue(camNotice);
        webcam.notice(issue && noticeCopy(issue));
      }
    }
    if (!live || snap?.phase === 'ended') setup.update();
    if (debug) debug.textContent = [
      `input: ${input.stats}`, `me ${me.x.toFixed(2)} ${me.y.toFixed(2)} ${me.guard}  them ${foeBody.x.toFixed(2)} ${foeBody.y.toFixed(2)} ${foeBody.guard}`,
      `last: ${lastSent || '-'}`, noticeDebug(camNotice),
      snap ? `${snap.phase} ${snap.round}  hp ${snap.fighters.map((f) => f.hp).join('/')}  stamina ${snap.fighters.map((f) => f.stamina.toFixed(0)).join('/')}` : '',
    ].join('\n');
  });

  function setSlot(s: Slot | null): void {
    if (s === null) return;
    mySlot = s;
    foe?.setCorner(s === 0 ? 'blue' : 'red');
    arms.setCorner(s === 0 ? 'red' : 'blue');
    hud.setNames(names());
  }
  setSlot(mySlot);
  return { setSlot };
}

