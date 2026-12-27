import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { startServer } from '../server/index.ts';
import { RULES } from '../shared/rules.ts';
import type { Body, ClientMsg, FighterSnapshot, MatchEvent, MatchSnapshot, Punch, ServerMsg, Slot } from '../shared/types.ts';
import { decodeSnapshot, encodeBody } from '../shared/wire.ts';

/** Server messages with state snapshots decoded, as the client's OnlineLink sees them. */
type Msg = Exclude<ServerMsg, { t: 'state' }> | { t: 'state'; s: MatchSnapshot; rejoinMs: number | null };

interface Client {
  ws: WebSocket;
  log: Msg[];
  send(m: ClientMsg): void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const UPPERCUT: Punch = { type: 'rightUppercut', hand: 'right', target: 'head' };
const COST = RULES.punchCost.uppercut;

let server: Awaited<ReturnType<typeof startServer>>;
let a: Client;
let b: Client;
let offset = 0;
let pings: ReturnType<typeof setInterval> | undefined;

function connect(port: number): Promise<Client> {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const c: Client = { ws, log: [], send: (m) => ws.send(JSON.stringify(m)) };
  ws.on('message', (d) => {
    const m = JSON.parse(String(d)) as ServerMsg;
    c.log.push(m.t === 'state' ? { t: 'state', s: decodeSnapshot(m.s), rejoinMs: m.r ?? null } : m);
  });
  return new Promise((ok, fail) => {
    ws.once('open', () => ok(c));
    ws.once('error', fail);
  });
}

/** Resolves with the log index of the first message at or after `since` matching `pred`. */
async function waitFor(c: Client, pred: (m: Msg) => boolean, ms = 5_000, since = 0): Promise<number> {
  const deadline = performance.now() + ms;
  for (;;) {
    for (let i = since; i < c.log.length; i++) if (pred(c.log[i])) return i;
    since = c.log.length;
    if (performance.now() > deadline) throw new Error(`timed out after ${ms} ms`);
    await sleep(5);
  }
}

async function event(c: Client, pred: (e: MatchEvent) => boolean, ms = 5_000, since = 0) {
  const i = await waitFor(c, (m) => m.t === 'event' && pred(m.ev), ms, since);
  return { i, ev: (c.log[i] as Extract<Msg, { t: 'event' }>).ev };
}

async function stateAfter(c: Client, since: number, pred: (s: MatchSnapshot) => boolean = () => true, ms = 5_000) {
  const i = await waitFor(c, (m) => m.t === 'state' && pred(m.s), ms, since + 1);
  return (c.log[i] as Extract<Msg, { t: 'state' }>).s;
}

function latest(c: Client, slot: Slot): FighterSnapshot {
  for (let i = c.log.length - 1; i >= 0; i--) {
    const m = c.log[i];
    if (m.t === 'state') return m.s.fighters[slot];
  }
  throw new Error('no state yet');
}

const serverNow = () => performance.now() + offset;
const mark = (c: Client) => c.log.length - 1;
const punch = (p: Punch = UPPERCUT) => a.send({ t: 'punch', punch: p, at: serverNow() });
const DAMAGE = 8.5;
const CHIP = Math.round(DAMAGE * RULES.chipFraction * 10) / 10;
const defend = (c: Client, guard: Body['guard']) => c.send({ t: 'body', b: encodeBody({ x: 0, y: 0, guard }), at: serverNow() });

/** Throws uppercuts from A, pacing for stamina, until B is knocked down. */
async function knockDownB(n: number) {
  for (;;) {
    const s = latest(a, 0);
    if (s.stamina < RULES.gassedBelow + COST) {
      await sleep(200);
      continue;
    }
    const since = mark(a);
    punch();
    const { ev } = await event(a, (e) => e.e === 'land' && e.attacker === 0, 2_000, since);
    if (ev.e === 'land') expect(ev.outcome).toBe('hit');
    const kd = a.log.slice(since + 1).find((m) => m.t === 'event' && m.ev.e === 'knockdown');
    if (kd) {
      expect(kd).toMatchObject({ ev: { e: 'knockdown', slot: 1, n } });
      return;
    }
    await sleep(50);
  }
}

beforeAll(async () => {
  server = await startServer(0);
  a = await connect(server.port);
  b = await connect(server.port);
});

afterAll(async () => {
  clearInterval(pings);
  a?.ws.terminate();
  b?.ws.terminate();
  await server?.close();
});

test('two clients play a match to a KO over the websocket', async () => {
  a.send({ t: 'create' });
  const joined = a.log[await waitFor(a, (m) => m.t === 'joined')];
  expect(joined).toMatchObject({ t: 'joined', slot: 0, role: 'player' });
  if (joined.t !== 'joined') return;
  expect(joined.token).toBeTruthy();

  b.send({ t: 'join', code: joined.code });
  expect(b.log[await waitFor(b, (m) => m.t === 'joined')]).toMatchObject({ slot: 1, code: joined.code });
  const both = (m: Msg) => m.t === 'lobby' && m.players.every((p) => p?.connected);
  await waitFor(a, both);
  await waitFor(b, both);

  const t0 = performance.now();
  a.send({ t: 'ping', c: t0 });
  // Like the real client, which is taken for gone when it stops.
  pings = setInterval(() => [a, b].forEach((c) => c.send({ t: 'ping', c: performance.now() })), 3_000);
  const pong = a.log[await waitFor(a, (m) => m.t === 'pong' && m.c === t0)];
  if (pong.t === 'pong') offset = pong.s - (t0 + performance.now()) / 2;

  for (const c of [a, b]) c.send({ t: 'ready', ready: true, calibrated: true, stance: 'orthodox', fighter: 'volkov' });
  await waitFor(a, (m) => m.t === 'state' && m.s.phase === 'countdown');
  await waitFor(a, (m) => m.t === 'state' && m.s.phase === 'round', RULES.countdownMs + 2_000);
  expect(latest(a, 0).stamina).toBe(RULES.maxStamina);

  let since = mark(a);
  punch();
  let land = await event(a, (e) => e.e === 'land', 2_000, since);
  expect(land.ev).toMatchObject({ outcome: 'hit', damage: DAMAGE, attacker: 0 });
  let s = await stateAfter(a, land.i);
  expect(s.fighters[1].hp).toBe(RULES.maxHp - DAMAGE);

  defend(b, 'high');
  // Past the stagger of the first uppercut, which leaves the guard open.
  await sleep(RULES.staggerMs);
  since = mark(a);
  punch();
  land = await event(a, (e) => e.e === 'land', 2_000, since);
  expect(land.ev).toMatchObject({ outcome: 'block', damage: CHIP });
  s = await stateAfter(a, land.i);
  expect(s.fighters[1].hp).toBeCloseTo(RULES.maxHp - DAMAGE - CHIP);
  expect(s.fighters[1].stamina).toBeLessThan(RULES.maxStamina);

  defend(b, 'none');
  await sleep(RULES.guardGraceMs + 100);

  // Thrown at where the head was a moment ago: it misses, and the other side is told how far off it went.
  const sinceB = mark(b);
  since = mark(a);
  a.send({ t: 'punch', punch: { type: 'jab', hand: 'left', target: 'head', off: { x: -0.7, y: 0 } }, at: performance.now() + offset });
  const seen = await event(b, (e) => e.e === 'throw', 2_000, sinceB);
  expect(seen.ev).toMatchObject({ slot: 0, punch: { off: { x: -0.7, y: 0 } } });
  land = await event(a, (e) => e.e === 'land', 2_000, since);
  expect(land.ev).toMatchObject({ outcome: 'dodge', miss: 'slip', damage: 0 });
  since = mark(a);
  await knockDownB(1);
  expect(latest(a, 1).status).toBe('down');
  await event(a, (e) => e.e === 'count' && e.slot === 1 && e.n === 1, 2_000, since);

  defend(b, 'high');
  const up = await event(a, (e) => e.e === 'getUp' && e.slot === 1, RULES.getUpHoldMs[0] + 1_500, since);
  expect(a.log.slice(since, up.i).some((m) => m.t === 'event' && m.ev.e === 'count' && m.ev.n === 2)).toBe(true);
  s = await stateAfter(a, up.i);
  expect(s.fighters[1].hp).toBe(RULES.getUpRestoreHp[0]);

  defend(b, 'none');
  await sleep(RULES.getUpAnimMs + RULES.protectAfterGetUpMs + 200);
  expect(latest(a, 1)).toMatchObject({ status: 'up', protectedMs: 0 });
  since = mark(a);
  await knockDownB(2);

  const end = await event(a, (e) => e.e === 'matchEnd', RULES.countMax * RULES.countStepMs + 2_000, since);
  expect(end.ev).toMatchObject({ result: { kind: 'ko', winner: 0 } });
  expect(a.log.slice(since).some((m) => m.t === 'event' && m.ev.e === 'count' && m.ev.n === RULES.countMax)).toBe(true);
}, 60_000);
