import type { FighterId } from '../../../shared/roster.ts';
import type { Body, ClientMsg, Hand, Punch, PunchType, ServerMsg, Slot, Stance, WireBody } from '../../../shared/types.ts';
import { decodeBody, decodeSnapshot, encodeBody } from '../../../shared/wire.ts';
import { sound } from '../audio/sound.ts';
import { noopHandlers, type MatchLink } from './link.ts';

/**
 * Spectators see and hear everything this long after the server sent it, whatever their connection,
 * so several screens in one room stay together. Players get it at once: a hit has to feel like one.
 */
const WATCH_DELAY_MS = 180;

export type Connect = { create: true } | { join: string } | { watch: string };

/** No answer to a ping for this long and the line counts as dead, even if the browser has not noticed. */
const DEAD_MS = 6_000;

/** The window's own seat is kept for the window; other windows of the browser only see that there was one. */
const tokenKey = (code: string) => `shadowbox:token:${code}`;
const oldKey = (code: string, slot: Slot) => `${tokenKey(code)}:${slot}`;

/** WebSocket link to the authoritative server, with clock sync and automatic reconnect. */
export class OnlineLink implements MatchLink {
  slot: Slot | null = null;
  code: string | null = null;
  handlers = noopHandlers();
  onJoined: (code: string, slot: Slot | null) => void = () => {};
  onError: (msg: string) => void = () => {};
  onConnection: (up: boolean) => void = () => {};
  private ws: WebSocket | null = null;
  private offset = 0;
  private bestRtt = Infinity;
  private lastReady: Extract<ClientMsg, { t: 'ready' }> | null = null;
  /** Last body sent, so a still player sends nothing. */
  private sent: WireBody | null = null;
  private closed = false;
  /** When the first ping went out that has not been answered. */
  private unanswered: number | null = null;

  constructor(private mode: Connect) {
    this.open();
    setInterval(() => this.ping(), 3000);
  }

  /** Converts a performance.now() timestamp into server time. */
  serverTime(local: number): number {
    return local + this.offset;
  }

  private open(): void {
    // The query routes the socket to its room's Durable Object on Cloudflare; the first message
    // below still names the room, which is all the Node server needs.
    const m0 = this.mode;
    const code = this.code ?? ('join' in m0 ? m0.join : 'watch' in m0 ? m0.watch : null);
    const query = code ? `code=${encodeURIComponent(code)}` : 'create=1';
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?${query}`);
    this.ws = ws;
    ws.onopen = () => {
      this.onConnection(true);
      const m = this.mode;
      if ('create' in m && !this.code) this.send({ t: 'create' });
      else if ('watch' in m) this.send({ t: 'watch', code: m.watch });
      else {
        const code = this.code ?? (m as { join: string }).join;
        const old = [oldKey(code, 0), oldKey(code, 1)].map((k) => localStorage.getItem(k)).filter((x) => x !== null);
        this.send({ t: 'join', code, token: sessionStorage.getItem(tokenKey(code)) ?? undefined, old });
      }
      for (let i = 0; i < 5; i++) setTimeout(() => this.ping(), i * 120);
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      const m = JSON.parse(e.data as string) as ServerMsg;
      const hold = 'watch' in this.mode && m.t !== 'pong' ? WATCH_DELAY_MS - Math.min(WATCH_DELAY_MS, this.bestRtt / 2) : 0;
      // The best round trip only ever gets shorter, so no message overtakes another.
      if (hold > 0) setTimeout(() => this.receive(m), hold);
      else this.receive(m);
    };
    ws.onclose = () => this.lost(ws);
  }

  private lost(ws: WebSocket): void {
    if (this.ws !== ws) return;
    this.ws = null;
    this.unanswered = null;
    if (this.closed) return;
    this.onConnection(false);
    setTimeout(() => this.open(), 1500);
  }

  private receive(m: ServerMsg): void {
    switch (m.t) {
      case 'joined':
        this.code = m.code;
        this.slot = m.slot;
        this.sent = null;
        if (m.token && m.slot !== null) {
          sessionStorage.setItem(tokenKey(m.code), m.token);
          localStorage.setItem(oldKey(m.code, m.slot), m.token);
        }
        if (this.lastReady) this.send(this.lastReady);
        this.onJoined(m.code, m.slot);
        break;
      case 'error':
        this.closed = m.msg.startsWith('Room');
        this.onError(m.msg);
        break;
      case 'pong': {
        this.unanswered = null;
        const now = performance.now();
        const rtt = now - m.c;
        if (rtt <= this.bestRtt * 1.2 || rtt < 60) {
          this.bestRtt = Math.min(this.bestRtt, rtt);
          this.offset = m.s - (m.c + rtt / 2);
        }
        break;
      }
      case 'lobby':
        this.handlers.lobby(m.players, m.spectators);
        break;
      case 'body':
        this.handlers.body(m.slot, decodeBody(m.b));
        break;
      case 'launch':
        this.handlers.windup(m.slot, { type: m.type, hand: m.hand, target: 'head' }, m.ms, true);
        break;
      case 'state': {
        const s = decodeSnapshot(m.s);
        // The fight has begun: being ready is used up, and must not be repeated after a reconnect.
        if (this.lastReady && s.phase !== 'lobby' && s.phase !== 'ended') this.lastReady.ready = false;
        this.handlers.state(s, m.r ?? null);
        break;
      }
      case 'event':
        // The same random choices for everybody, so all screens in a room make the same sounds.
        sound.cue(0, m.id, () => this.handlers.event(m.ev));
        break;
    }
  }

  private send(m: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private ping(): void {
    const now = performance.now(), ws = this.ws;
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (this.unanswered !== null && now - this.unanswered > DEAD_MS) {
      this.lost(ws);
      ws.close();
      return;
    }
    this.unanswered ??= now;
    this.send({ t: 'ping', c: Math.round(performance.now() * 10) / 10 });
  }

  launch(type: PunchType, hand: Hand, at: number): void {
    this.send({ t: 'launch', type, hand, at: Math.round(this.serverTime(at)) });
  }

  punch(punch: Punch, at: number): void {
    this.send({ t: 'punch', punch, at: Math.round(this.serverTime(at)) });
  }

  body(b: Body, at: number): void {
    const w = encodeBody(b);
    const p = this.sent;
    if (p && p[2] === w[2] && Math.abs(p[0] - w[0]) < 2 && Math.abs(p[1] - w[1]) < 2) return;
    this.sent = w;
    this.send({ t: 'body', b: w, at: Math.round(this.serverTime(at)) });
  }

  ready(ready: boolean, calibrated: boolean, stance: Stance, fighter: FighterId): void {
    this.lastReady = { t: 'ready', ready, calibrated, stance, fighter };
    this.send(this.lastReady);
  }
}
