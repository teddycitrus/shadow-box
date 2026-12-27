import * as THREE from 'three';
import { defenseOf } from '../../../shared/hit.ts';
import { ROSTER, type FighterId } from '../../../shared/roster.ts';
import { RULES, punchKind } from '../../../shared/rules.ts';
import { other, type LandEvent, type MatchEvent, type MatchSnapshot, type Slot } from '../../../shared/types.ts';
import { sound } from '../audio/sound.ts';
import { GUESS_WINDUP_MS, type MatchLink } from '../net/link.ts';
import type { ArenaId } from '../scene/arena.ts';
import { ConditionTracker } from '../scene/condition.ts';
import type { Fighter3D } from '../scene/contracts.ts';
import { RiggedFighter } from '../scene/fighter.ts';
import { Sparks } from '../scene/fp.ts';
import { HEAD_GAIN, Stage } from '../scene/stage.ts';
import { callRound, commonEvent, fighterVoices } from '../ui/announce.ts';
import { h } from '../ui/dom.ts';
import { Hud } from '../ui/hud.ts';
import { wordFor, Words } from '../ui/words.ts';
import { CameraDirector } from './cameras.ts';

/** Half the distance between the fighters. */
const APART = 0.52;
const MAX_DAMAGE = 13;

export interface SpectatorOptions {
  code?: string;
  demo?: boolean;
  arena?: ArenaId;
}

/** Both fighters in the ring with a per-viewer camera choice. Spectators send no input. */
export function startSpectator(app: HTMLElement, link: MatchLink, opts: SpectatorOptions = {}): { setPair(a: FighterId, b: FighterId): void } {
  const host = h('div', { class: 'stage' });
  app.append(host);
  const stage = new Stage(host, { arena: opts.arena ?? 'grand' });
  let ids: [FighterId | null, FighterId | null] = [null, null];
  const names = (): [string, string] => [ids[0] ? ROSTER[ids[0]].short : 'Red', ids[1] ? ROSTER[ids[1]].short : 'Blue'];
  const hud = new Hud(names());
  const words = new Words();
  if (opts.demo) hud.audible = false;
  else app.append(hud.root, words.root);

  // Corners exist before the models load, so cameras and events always have something to hold.
  const spots = [-1, 1].map((s) => {
    const g = new THREE.Group();
    g.position.set(s * APART, 0, 0);
    g.rotation.y = (-s * Math.PI) / 2;
    stage.scene.add(g);
    return g;
  });
  const fighters: [Fighter3D | null, Fighter3D | null] = [null, null];
  const conds = [new ConditionTracker(), new ConditionTracker()];
  const sparks = new Sparks();
  stage.scene.add(sparks.object);
  const cams = new CameraDirector(stage.camera, spots, !opts.demo);
  if (opts.demo) cams.set('broadcast');
  else app.append(cams.el);
  let snap: MatchSnapshot | null = null;
  const lastZone: LandEvent['zone'][] = ['head-left', 'head-left'];
  const tmp = new THREE.Vector3(), aside = new THREE.Vector3(), turn = new THREE.Quaternion();

  const load = async (slot: Slot, id: FighterId) => {
    if (ids[slot] === id) return;
    ids[slot] = id;
    hud.setNames(names());
    const f = await RiggedFighter.load(id, slot === 0 ? 'red' : 'blue');
    if (ids[slot] !== id) return;
    const old = fighters[slot];
    if (old) spots[slot].remove(old.object);
    fighters[slot] = f;
    spots[slot].add(f.object);
  };

  let introduced = '';
  /** Both corners, once both fighters are in the room and somebody is listening. */
  const introduce = async () => {
    const [red, blue] = ids;
    if (opts.demo || !red || !blue || !sound.on || introduced === red + blue) return;
    introduced = red + blue;
    await sound.prepare([red, blue]);
    if (snap && snap.phase !== 'lobby') return;
    sound.announce(`red_${red}`);
    setTimeout(() => (!snap || snap.phase === 'lobby') && sound.announce(`blue_${blue}`), 2_700);
  };
  if (!opts.demo) sound.onChange(() => void introduce());

  if (!opts.demo) {
    app.append(h('div', { class: 'panel watch' },
      h('h2', {}, `Watching ${opts.code ?? ''}`),
      h('p', { class: 'watch-status' }, 'Waiting for the fighters...'),
    ));
    document.body.classList.add('spectating');
    // Browsers keep audio silent until a click; make that obvious for viewers.
    const tap = h('div', { class: 'tapsound', role: 'status' }, 'Tap anywhere for sound');
    app.append(tap);
    const sync = () => tap.classList.toggle('on', !sound.on && !sound.muted);
    sound.onChange(sync);
    sync();
  }

  link.handlers = {
    lobby(ps, spectators) {
      ps.forEach((p, i) => p && void load(i as Slot, p.fighter));
      void introduce();
      if (sound.on) void sound.prepare(ids.filter((id) => id !== null));
      const el = app.querySelector('.watch-status');
      if (!el) return;
      const ready = ps.filter((p) => p?.ready).length;
      const joined = ps.filter((p) => p?.connected).length;
      el.textContent = `${joined}/2 fighters in the room, ${ready} ready. ${spectators} watching.`;
    },
    state(s) {
      if (s.phase === 'countdown' && snap?.phase !== 'countdown') {
        hud.hideBanner();
        conds.forEach((c) => c.reset());
        fighters.forEach((f) => {
          f?.reset();
          f?.perform('intro');
        });
      }
      snap = s;
      hud.setState(s);
      if (!opts.demo) callRound(s, hud);
      document.body.classList.toggle('fighting', s.phase !== 'lobby');
    },
    body(slot, b) {
      fighters[slot]?.setDefense(defenseOf(b));
      fighters[slot]?.setLean(b.x, b.y);
    },
    windup(slot, punch, ms, guess) {
      fighters[slot]?.windup(punch, guess ? GUESS_WINDUP_MS : ms);
    },
    cancel() {},
    event: onEvent,
  };

  function onEvent(ev: MatchEvent): void {
    cams.event(ev);
    if (!opts.demo) {
      commonEvent(ev, hud, names(), stage.scene, ids);
      fighterVoices(ev, ids, [conds[0].now.tired, conds[1].now.tired], [-0.25, 0.25]);
    }
    switch (ev.e) {
      case 'throw': {
        const d = fighters[other(ev.slot)];
        const side = ev.punch.hand === 'right' ? 'left' : 'right';
        const at = d?.zonePosition(`${ev.punch.target}-${side}`, tmp);
        // Thrown at where the head was: it goes past there. The defender's own left is their +x.
        if (at && d && ev.punch.off) at.add(aside.set(ev.punch.off.x * HEAD_GAIN.x, 0, 0).applyQuaternion(d.object.getWorldQuaternion(turn))).setY(at.y - ev.punch.off.y * HEAD_GAIN.y);
        fighters[ev.slot]?.punch(ev.punch, ev.ms, at);
        break;
      }
      case 'land': {
        const slot = other(ev.attacker);
        const d = fighters[slot];
        if (!d) break;
        lastZone[slot] = ev.zone;
        const strength = Math.min(1, ev.damage / MAX_DAMAGE);
        const at = d.zonePosition(ev.zone, tmp);
        const hit = ev.outcome === 'hit';
        if (!opts.demo) {
          const word = wordFor(ev, true);
          if (word) words.say(word.text, word.kind, at, stage.camera);
          sound.hit({ kind: punchKind(ev.punch.type), target: ev.punch.target, strength: hit ? strength : 0.35, outcome: ev.outcome, pan: 0, taken: false });
        }
        if (!hit && ev.outcome !== 'block') break;
        d.react({ outcome: ev.outcome as 'hit' | 'block', zone: ev.zone, punch: ev.punch, strength, stagger: ev.stagger || ev.broke });
        sparks.spawn(at, hit ? 0xffd27a : 0x9fc6ff, hit ? 30 : 12, { kind: !hit ? 'block' : strength > 0.55 ? 'heavy' : 'hit' });
        if (hit) conds[slot].hit(strength, ev.zone, ev.stagger);
        break;
      }
      case 'knockdown':
        fighters[ev.slot]?.knockdown(lastZone[ev.slot]);
        stage.setMood('knockdown');
        break;
      case 'getUp':
        fighters[ev.slot]?.getUp();
        stage.setMood('normal');
        break;
      case 'roundStart':
        fighters.forEach((f) => f?.reset());
        stage.setMood(ev.round === RULES.rounds ? 'final' : 'normal');
        break;
      case 'matchEnd':
        if (ev.result.winner !== null) {
          fighters[ev.result.winner]?.perform('win');
          fighters[other(ev.result.winner)]?.perform('lose');
        }
        break;
    }
  }

  stage.onUpdate((dt, t) => {
    hud.tick();
    fighters.forEach((f, i) => {
      if (snap) f?.setCondition(conds[i].update(dt, snap.fighters[i]));
      f?.update(dt);
    });
    sparks.update(dt);
    cams.update(dt, t);
    // The title sits on the left, so the fight behind it moves over to the right.
    if (opts.demo && innerWidth > 800) stage.camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.17, 0, innerWidth, innerHeight);
  });

  return {
    setPair(a, b) {
      void load(0, a);
      void load(1, b);
    },
  };
}
