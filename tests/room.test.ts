import { describe, expect, it } from 'vitest';
import { RULES } from '../shared/rules.ts';
import type { ServerMsg } from '../shared/types.ts';
import { Room, SILENT_MS, type Conn } from '../server/room.ts';
import { decodeBody, decodeSnapshot, encodeBody, encodeSnapshot } from '../shared/wire.ts';

function conn(): Conn & { msgs: ServerMsg[] } {
  const msgs: ServerMsg[] = [];
  return { msgs, send: (m) => msgs.push(m) };
}

function setup() {
  let t = 0;
  const clock = { advance: (ms: number) => (t += ms) };
  const room = new Room('ABCD', () => t);
  const a = conn(), b = conn();
  room.join(a);
  room.join(b);
  const ready = { t: 'ready', ready: true, calibrated: true, stance: 'orthodox', fighter: 'okafor' } as const;
  return { room, a, b, clock, ready };
}

describe('room', () => {
  it('assigns two slots, rejects a third, and starts when both are ready', () => {
    const { room, a, b, ready } = setup();
    expect(room.join(conn())).toBeNull();
    room.handle(a, 0, ready);
    expect(room.match).toBeNull();
    room.handle(b, 1, ready);
    expect(room.match?.phase).toBe('countdown');
  });

  it('relays bodies to the opponent and spectators but not the sender', () => {
    const { room, a, b } = setup();
    const s = conn();
    room.watch(s);
    room.handle(a, 0, { t: 'body', b: [12, -4, 1], at: 0 });
    expect(b.msgs).toContainEqual({ t: 'body', slot: 0, b: [12, -4, 1] });
    expect(s.msgs.some((m) => m.t === 'body')).toBe(true);
    expect(a.msgs.some((m) => m.t === 'body')).toBe(false);
    const late = conn();
    room.watch(late);
    expect(late.msgs).toContainEqual({ t: 'body', slot: 0, b: [12, -4, 1] });
  });

  it('ignores junk and shares the chosen fighter', () => {
    const { room, a, b, ready } = setup();
    room.handle(a, 0, { t: 'body', b: ['x', 1e9, 9], at: 'soon' } as never);
    expect(b.msgs).toContainEqual({ t: 'body', slot: 0, b: [0, 300, 0] });
    room.handle(a, 0, ready);
    room.handle(b, 1, { ...ready, fighter: 'nobody' } as never);
    const lobby = b.msgs.filter((m) => m.t === 'lobby').at(-1) as Extract<ServerMsg, { t: 'lobby' }>;
    expect(lobby.players.map((p) => p?.fighter)).toEqual(['okafor', 'reed']);
    room.handle(a, 0, { t: 'punch', punch: { type: 'headbutt', hand: 'left', target: 'head' }, at: 0 } as never);
  });

  it('pauses on disconnect, resumes on rejoin with the token', () => {
    const { room, a, b, ready, clock } = setup();
    room.handle(a, 0, ready);
    room.handle(b, 1, ready);
    const token = (b.msgs.find((m) => m.t === 'joined') as Extract<ServerMsg, { t: 'joined' }>).token!;
    room.leave(b);
    expect(room.match?.paused).toBe(true);
    clock.advance(30_000);
    room.tick();
    const b2 = conn();
    expect(room.join(b2, token)).toBe(1);
    expect(room.match?.paused).toBe(false);
  });

  it('gives a seat left in the lobby to a new player, but not one left mid-match', () => {
    const { room, a, b, ready } = setup();
    room.leave(b);
    const c = conn();
    expect(room.join(c)).toBe(1);
    room.handle(a, 0, ready);
    room.handle(c, 1, ready);
    room.leave(c);
    expect(room.join(conn())).toBeNull();
  });

  it('tells late joiners about a pause and about the result', () => {
    const { room, a, b, ready, clock } = setup();
    room.handle(a, 0, ready);
    room.handle(b, 1, ready);
    room.leave(b);
    const s = conn();
    room.watch(s);
    expect(s.msgs).toContainEqual({ t: 'event', ev: { e: 'paused', reason: 'disconnect' } });
    clock.advance(RULES.rejoinMs + 10);
    room.tick();
    const s2 = conn();
    room.watch(s2);
    expect(s2.msgs).toContainEqual({ t: 'event', ev: { e: 'matchEnd', result: { kind: 'forfeit', winner: 0 } } });
  });

  it('knows how both stand when the fight begins, even if they have not moved since', () => {
    const { room, a, b, ready } = setup();
    room.handle(a, 0, { t: 'body', b: [0, 0, 1], at: 0 });
    room.handle(a, 0, ready);
    room.handle(b, 1, ready);
    expect(room.match!.bodyOf(0).guard).toBe('high');
  });

  it('never starts a rematch for a player who only reconnected during the last fight', () => {
    const { room, a, b, ready, clock } = setup();
    room.handle(a, 0, ready);
    room.handle(b, 1, ready);
    const token = (b.msgs.find((m) => m.t === 'joined') as Extract<ServerMsg, { t: 'joined' }>).token!;
    room.leave(b);
    const b2 = conn();
    room.join(b2, token);
    // The client repeats its last word after every reconnect.
    room.handle(b2, 1, ready);
    room.match!.forfeit(1);
    clock.advance(20);
    room.tick();
    room.handle(a, 0, ready);
    expect(room.match!.phase).toBe('ended');
    room.handle(b2, 1, ready);
    expect(room.match!.phase).toBe('countdown');
  });

  it('gives a second window of the same browser its own seat', () => {
    let t = 0;
    const room = new Room('ABCD', () => t);
    const a = conn(), b = conn(), c = conn();
    room.join(a);
    const token = (a.msgs[0] as Extract<ServerMsg, { t: 'joined' }>).token!;
    // It only knows the token from the shared storage: good for an empty seat, not for one in use.
    expect(room.join(b, undefined, token)).toBe(1);
    room.leave(a);
    expect(room.join(c, undefined, token)).toBe(0);
    // The window that sat there itself always gets its seat back, also from a dead connection.
    expect(room.join(conn(), token)).toBe(0);
  });

  it('warns the other side of a punch the moment it starts, and only in a fight', () => {
    const { room, a, b, ready, clock } = setup();
    const launch = { t: 'launch', type: 'cross', hand: 'right' } as const;
    room.handle(a, 0, { ...launch, at: 0 });
    room.handle(a, 0, ready);
    room.handle(b, 1, ready);
    expect(b.msgs.some((m) => m.t === 'launch')).toBe(false);
    clock.advance(RULES.countdownMs + 10);
    room.tick();
    clock.advance(1000);
    const now = RULES.countdownMs + 1010;
    room.handle(a, 0, { ...launch, at: now - 30 });
    expect(b.msgs.at(-1)).toEqual({ t: 'launch', slot: 0, type: 'cross', hand: 'right', ms: RULES.travelMs.cross + RULES.duelTravelMs - 30 });
    expect(a.msgs.some((m) => m.t === 'launch')).toBe(false);
    // A warning is not a punch: it costs nothing and never lands.
    expect(room.match!.snapshot().fighters[0].stamina).toBe(100);
    room.handle(a, 0, { ...launch, type: 'headbutt', at: now } as never);
    expect(b.msgs.filter((m) => m.t === 'launch')).toHaveLength(1);
  });

  it('pauses when a player falls silent without hanging up, and lets them back in', () => {
    const { room, a, b, ready, clock } = setup();
    room.handle(a, 0, ready);
    room.handle(b, 1, ready);
    const run = (ms: number, who: Conn[]) => {
      for (let n = 0; n < ms / 1000; n++) {
        clock.advance(1000);
        for (const w of who) room.alive(w);
        room.tick();
      }
    };
    run(6_000, [a, b]);
    expect(room.match!.paused).toBe(false);
    run(SILENT_MS + 2_000, [a]);
    expect(room.match!.paused).toBe(true);
    const token = (b.msgs.find((m) => m.t === 'joined') as Extract<ServerMsg, { t: 'joined' }>).token!;
    expect(room.join(conn(), token)).toBe(1);
    expect(room.match!.paused).toBe(false);
  });

  it('forfeits after the rejoin window', () => {
    const { room, a, b, ready, clock } = setup();
    room.handle(a, 0, ready);
    room.handle(b, 1, ready);
    room.leave(b);
    clock.advance(RULES.rejoinMs + 10);
    room.tick();
    expect(room.match?.result).toEqual({ kind: 'forfeit', winner: 0 });
  });

  it('serializes a broadcast once and sends the same string to everyone', () => {
    const { room, a } = setup();
    const raws: string[][] = [[], []];
    const r1: Conn = { send: () => {}, sendRaw: (j) => raws[0].push(j) };
    const r2: Conn = { send: () => {}, sendRaw: (j) => raws[1].push(j) };
    room.watch(r1);
    room.watch(r2);
    raws[0].length = raws[1].length = 0;
    room.handle(a, 0, { t: 'body', b: [1, 2, 0], at: 0, junk: 'x'.repeat(100) } as never);
    expect(raws[0]).toHaveLength(1);
    expect(raws[0][0]).toBe(raws[1][0]);
    expect(JSON.parse(raws[0][0])).toEqual({ t: 'body', slot: 0, b: [1, 2, 0] });
  });

  it('sends snapshots only when something visible changes, with a heartbeat', () => {
    const { room, a, b, ready, clock } = setup();
    room.handle(a, 0, ready);
    room.handle(b, 1, ready);
    for (let t = 0; t < RULES.countdownMs + 200; t += 16) {
      clock.advance(16);
      room.tick();
    }
    expect(room.match?.phase).toBe('round');
    const before = a.msgs.length;
    // Idle at full stamina: only the clock's whole seconds change.
    for (let t = 0; t < 3_000; t += 16) {
      clock.advance(16);
      room.tick();
    }
    const states = a.msgs.slice(before).filter((m) => m.t === 'state');
    expect(states.length).toBeGreaterThanOrEqual(3);
    expect(states.length).toBeLessThanOrEqual(4);
    const last = decodeSnapshot((states.at(-1) as Extract<ServerMsg, { t: 'state' }>).s);
    expect(last.phase).toBe('round');
    expect(Number.isInteger(last.clockMs)).toBe(true);
  });
});

describe('wire encoding', () => {
  it('round-trips snapshots and bodies', () => {
    const s = {
      phase: 'round', paused: true, round: 2, clockMs: 12_345,
      fighters: [
        { hp: 81, stamina: 42.5, gassed: false, exhausted: true, knockdowns: 1, status: 'down', count: 3, getUpProgress: 0.25, protectedMs: 0, guardBroken: true, counterMs: 0 },
        { hp: 100, stamina: 12, gassed: true, exhausted: false, knockdowns: 0, status: 'gettingUp', count: 0, getUpProgress: 0, protectedMs: 900, guardBroken: false, counterMs: 450 },
      ],
      result: { kind: 'tko', winner: 1 },
    } as const;
    expect(decodeSnapshot(encodeSnapshot(structuredClone(s) as never))).toEqual(s);
    expect(decodeSnapshot(encodeSnapshot({ ...structuredClone(s), result: { kind: 'draw', winner: null } } as never)).result).toEqual({ kind: 'draw', winner: null });
    for (const guard of ['none', 'high', 'low', 'full'] as const) {
      const b = { x: -0.42, y: 0.37, guard };
      expect(decodeBody(encodeBody(b))).toEqual(b);
    }
  });
});
