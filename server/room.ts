import { Match } from '../shared/match.ts';
import { RULES, punchKind } from '../shared/rules.ts';
import { FIGHTER_IDS, type FighterId } from '../shared/roster.ts';
import { decodeBody, decodeOff, decodeSwing, encodeBody, encodeSnapshot, snapshotKey } from '../shared/wire.ts';
import {
  other,
  type ClientMsg, type LobbyPlayer, type ServerMsg, type Slot, type Stance, type WireBody,
} from '../shared/types.ts';

export interface Conn {
  send(m: ServerMsg): void;
  /** Sends an already serialized message, so a broadcast is stringified once for everyone. */
  sendRaw?(json: string): void;
  /** Ends a connection that has gone silent, so its owner notices and connects again. */
  drop?(): void;
}

interface Player {
  token: string;
  conn: Conn | null;
  calibrated: boolean;
  ready: boolean;
  stance: Stance;
  fighter: FighterId;
  /** Last body received, for anyone who joins later. */
  body: WireBody | null;
  leftAt: number;
  /** When this player was last heard from; null until the first ping, which starts the watch. */
  heardAt: number | null;
}

const PUNCHES = new Set<string>(['jab', 'cross', 'leftHook', 'rightHook', 'leftUppercut', 'rightUppercut']);
const ACTIVE = new Set(['countdown', 'round', 'break']);
/** Snapshot rate cap, and the longest gap between snapshots while a match runs. */
const STATE_MS = 100;
const STATE_HEARTBEAT_MS = 1_000;
/** Clients ping every three seconds. One that is silent this long in a fight has lost its line, though nobody hung up. */
export const SILENT_MS = 8_000;

/** Web Crypto works in Node and in Workers, so the room runs unchanged in both. */
function randomHex(bytes: number): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** One 1v1 room: two player slots, any number of spectators, one authoritative Match. */
export class Room {
  readonly players: [Player | null, Player | null] = [null, null];
  readonly spectators = new Set<Conn>();
  match: Match | null = null;
  lastActivity: number;
  /** Last snapshot sent, and last time one was considered. */
  private lastState = -Infinity;
  private lastCheck = -Infinity;
  private lastKey = '';
  private seq = 1;

  constructor(readonly code: string, private now: () => number) {
    this.lastActivity = now();
  }

  /** True while the match clock, a pause timeout or pending events need tick() calls. */
  get needsTick(): boolean {
    return !!this.match && this.match.phase !== 'ended' && this.match.phase !== 'lobby';
  }

  get empty(): boolean {
    return this.spectators.size === 0 && this.players.every((p) => !p?.conn);
  }

  /** `token` always gets its seat back. The `old` ones only do while nobody sits there, so two windows of one browser can fight each other. */
  join(conn: Conn, token?: string, ...old: string[]): Slot | null {
    let slot = this.players.findIndex((p) => p && token && p.token === token);
    if (slot < 0) slot = this.players.findIndex((p) => p && !p.conn && old.includes(p.token));
    if (slot >= 0) return this.attach(slot as Slot, conn);
    let free = this.players.findIndex((p) => p === null);
    // Outside a live match, a seat whose player has left can go to someone new.
    if (free < 0 && !(this.match && ACTIVE.has(this.match.phase))) {
      free = this.players.findIndex((p) => !p?.conn);
      // The old result belongs to the player who left, so the newcomer starts from the lobby.
      if (free >= 0) this.match = null;
    }
    if (free < 0) return null;
    this.players[free] = {
      token: randomHex(12), conn: null, calibrated: false, ready: false,
      stance: 'orthodox', fighter: free === 0 ? 'ortega' : 'reed', body: null, leftAt: 0, heardAt: null,
    };
    return this.attach(free as Slot, conn);
  }

  private attach(slot: Slot, conn: Conn): Slot {
    const p = this.players[slot]!;
    p.conn = conn;
    p.heardAt = null;
    conn.send({ t: 'joined', code: this.code, role: 'player', slot, token: p.token });
    if (this.match?.paused && this.players.every((x) => x?.conn)) this.match.resume(this.now());
    this.sendLobby();
    this.sendState(true);
    this.catchUp(conn);
    this.sendBody(conn, other(slot));
    return slot;
  }

  watch(conn: Conn): void {
    this.spectators.add(conn);
    conn.send({ t: 'joined', code: this.code, role: 'spectator', slot: null, token: null });
    this.sendLobby();
    this.sendState(true);
    this.catchUp(conn);
    this.sendBody(conn, 0);
    this.sendBody(conn, 1);
  }

  private sendBody(conn: Conn, slot: Slot): void {
    const b = this.players[slot]?.body;
    if (b) conn.send({ t: 'body', slot, b });
  }

  /** Replays the event a late joiner needs to show the right screen (pause banner or result). */
  private catchUp(conn: Conn): void {
    const m = this.match;
    if (m?.paused) conn.send({ t: 'event', ev: { e: 'paused', reason: 'disconnect' } });
    else if (m?.result) conn.send({ t: 'event', ev: { e: 'matchEnd', result: m.result } });
  }

  leave(conn: Conn): void {
    this.spectators.delete(conn);
    const slot = this.players.findIndex((p) => p?.conn === conn);
    if (slot >= 0) {
      const p = this.players[slot]!;
      p.conn = null;
      p.ready = false;
      p.leftAt = this.now();
      if (this.match && ACTIVE.has(this.match.phase)) this.match.pause(this.now(), 'disconnect');
    }
    this.sendLobby();
    this.flush();
  }

  /** A ping came in. */
  alive(conn: Conn): void {
    const p = this.players.find((x) => x?.conn === conn);
    if (p) p.heardAt = this.now();
  }

  handle(conn: Conn, slot: Slot, m: ClientMsg): void {
    const p = this.players[slot];
    if (!p || p.conn !== conn) return;
    const now = this.now();
    this.lastActivity = now;
    if (p.heardAt !== null) p.heardAt = now;
    switch (m.t) {
      case 'body': {
        const body = decodeBody(m.b);
        p.body = encodeBody(body);
        this.match?.setBody(slot, body, Number(m.at) || now, now);
        this.broadcast({ t: 'body', slot, b: p.body }, conn);
        break;
      }
      case 'launch': {
        if (!PUNCHES.has(m.type) || !this.match?.canPunch(slot)) return;
        const at = Math.max(now - RULES.maxPunchAgeMs, Math.min(Number(m.at) || now, now));
        const ms = Math.max(0, Math.round(at + RULES.travelMs[punchKind(m.type)] + RULES.duelTravelMs - now));
        this.broadcast({ t: 'launch', slot, type: m.type, hand: m.hand === 'left' ? 'left' : 'right', ms }, conn);
        break;
      }
      case 'punch':
        if (!PUNCHES.has(m.punch?.type)) return;
        this.match?.punch(slot, { type: m.punch.type, hand: m.punch.hand === 'left' ? 'left' : 'right', target: m.punch.target === 'body' ? 'body' : 'head', ...decodeOff(m.punch.off), ...decodeSwing(m.punch.swing) }, Number(m.at) || now, now);
        this.flush();
        break;
      case 'ready':
        // A client repeats its last word when it reconnects; in a fight that is not a wish for the next one.
        p.ready = m.ready && !(this.match && ACTIVE.has(this.match.phase));
        p.calibrated = m.calibrated;
        p.stance = m.stance === 'southpaw' ? 'southpaw' : 'orthodox';
        if (FIGHTER_IDS.includes(m.fighter)) p.fighter = m.fighter;
        this.maybeStart();
        this.sendLobby();
        break;
    }
  }

  private maybeStart(): void {
    if (this.match && this.match.phase !== 'ended') return;
    if (!this.players.every((p) => p?.conn && p.ready && p.calibrated)) return;
    this.match = new Match();
    const now = this.now();
    this.match.start(now);
    for (const slot of [0, 1] as const) {
      const p = this.players[slot]!;
      p.ready = false;
      // Clients only send a body when it changes.
      if (p.body) this.match.setBody(slot, decodeBody(p.body), now, now);
    }
    this.sendState(true);
  }

  tick(): void {
    const now = this.now();
    const m = this.match;
    if (m) {
      for (const p of this.players) {
        const c = p?.conn;
        if (!c || p.heardAt === null || now - p.heardAt < SILENT_MS || !ACTIVE.has(m.phase)) continue;
        this.leave(c);
        c.drop?.();
      }
      if (m.paused) {
        for (const [i, p] of this.players.entries()) {
          if (p && !p.conn && now - p.leftAt > RULES.rejoinMs) m.forfeit(i as Slot);
        }
      }
      m.tick(now);
      this.flush();
    }
    if (now - this.lastCheck >= STATE_MS) this.sendState();
  }

  private rejoinMs(): number | null {
    if (!this.match?.paused) return null;
    const gone = this.players.filter((p) => p && !p.conn).map((p) => p!.leftAt);
    return gone.length ? Math.max(0, RULES.rejoinMs - (this.now() - Math.min(...gone))) : null;
  }

  private flush(): void {
    if (!this.match) return;
    const evs = this.match.drain();
    if (!evs.length) return;
    const at = Math.round(this.now());
    for (const ev of evs) this.broadcast({ t: 'event', ev, at, id: this.seq++ });
    this.sendState(true);
  }

  /**
   * Sends a snapshot when something a viewer can see has changed (see snapshotKey), at most every
   * STATE_MS and at least every STATE_HEARTBEAT_MS. Forced sends go out regardless.
   */
  private sendState(force = false): void {
    if (!this.match) return;
    if (!force && this.match.phase === 'ended') return;
    const now = this.now();
    this.lastCheck = now;
    const s = encodeSnapshot(this.match.snapshot());
    const rejoin = this.rejoinMs();
    const key = snapshotKey(s, rejoin);
    if (!force && key === this.lastKey && now - this.lastState < STATE_HEARTBEAT_MS) return;
    this.lastState = now;
    this.lastKey = key;
    this.broadcast(rejoin === null ? { t: 'state', s } : { t: 'state', s, r: Math.round(rejoin) });
  }

  sendLobby(): void {
    const view = (p: Player | null): LobbyPlayer | null =>
      p && { connected: !!p.conn, calibrated: p.calibrated, ready: p.ready, stance: p.stance, fighter: p.fighter };
    this.broadcast({ t: 'lobby', players: [view(this.players[0]), view(this.players[1])], spectators: this.spectators.size });
  }

  private broadcast(m: ServerMsg, except?: Conn): void {
    let json: string | null = null;
    const out = (c: Conn) => {
      if (c === except) return;
      if (c.sendRaw) c.sendRaw((json ??= JSON.stringify(m)));
      else c.send(m);
    };
    for (const p of this.players) if (p?.conn) out(p.conn);
    for (const s of this.spectators) out(s);
  }

  opponentOf(slot: Slot): Player | null {
    return this.players[other(slot)];
  }
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function newCode(taken: (c: string) => boolean): string {
  for (;;) {
    const c = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
    if (!taken(c)) return c;
  }
}
