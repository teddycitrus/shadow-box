// Gives every fighter a voice: effort, pain, a hard one to the body, going down. Made with the
// ElevenLabs sound API, cut to one clean sound each, brought to equal loudness and packed into one
// strip per fighter (client/public/audio/voice_<id>.mp3), with the cuts in client/src/audio/voices.json.
// Nobody listens to a hundred takes, so each is measured: too short, too quiet or in the wrong
// register for the fighter means another try. Then speech recognition listens to each set with pauses in
// between: whatever it takes for laughter, a scream or a word is made again with other words. The game
// works without these files.
//
// Usage: npm run gen:voices [-- --only=reed,okafor] [-- --takes=<folder>]   (needs ffmpeg and ELEVENLABS_API_KEY in .env)
// Raw takes are kept in the folder, so a second run only cuts them again.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FIGHTER_IDS, type FighterId } from '../shared/roster.ts';

/** Who it is, and where the voice may lie in Hz when a take has a pitch at all. */
const WHO: Record<FighterId, { who: string; pitch: [number, number] }> = {
  ortega: { who: 'compact aggressive middle-aged Mexican man, rough chesty voice', pitch: [90, 330] },
  volkov: { who: 'enormous Russian heavyweight man, extremely deep booming bass voice', pitch: [55, 190] },
  reed: { who: 'lean athletic young American man, smooth controlled baritone voice, sharp breath', pitch: [85, 330] },
  tanaka: { who: 'small very fast young Japanese man, bright high energetic voice', pitch: [120, 520] },
  moretti: { who: 'big overweight older Italian American man, gravelly hoarse wheezing voice', pitch: [70, 300] },
  okafor: { who: 'powerful athletic young Nigerian woman, strong clear female voice', pitch: [170, 700] },
  byrne: { who: 'wiry cocky young Irish man, raspy tenor voice', pitch: [100, 420] },
  cutler: { who: 'tough old man in his sixties, dry raspy worn voice', pitch: [75, 320] },
};
const KINDS = {
  effort: { n: 4, text: 'one single short explosive grunt with a sharp exhale while throwing a punch', ask: 0.6, max: 0.5 },
  pain: { n: 3, text: 'one single short pained grunt from being punched in the face', ask: 0.7, max: 0.65 },
  body: { n: 2, text: 'one single winded oof, all the air knocked out by a punch to the stomach', ask: 0.8, max: 0.8 },
  down: { n: 1, text: 'one long exhausted groan while collapsing to the floor, knocked down', ask: 1.6, max: 1.5 },
} as const;
type Kind = keyof typeof KINDS;

/** Other ways to ask, for when a set came out wrong. */
const AGAIN: Record<Kind, string[]> = {
  effort: ['one single short hard forceful exhale through clenched teeth, tss, while throwing a punch', 'one single low strained effort grunt, like lifting something heavy, very short', 'one single sharp huff of breath, forceful, very short'],
  pain: ['one single low hurt grunt, ugh, mouth closed, hit hard', 'one single short groan of pain, low and rough', 'one single stifled grunt of pain, very short'],
  body: ['one single low ugh with the breath forced out, hit in the belly', 'one single heavy strained exhale and groan, bent over', 'one single winded grunt, breathless'],
  down: ['one single low weary moan fading into a breath', 'one single deep groan of pain, slowly fading out', 'one single long heavy tired sigh with a groan'],
};
/** What a boxer may be heard as, and what never. */
const FINE = /grunt|groan|gasp|moan|sigh|exhal|pant|growl|breath|strain|\b(u+g*h+|a+r*g*h+|o+h*|o+f+|h+u*h+|h[aeu]h?|a+h*|e+h+|u+h+|hm+|mm+|ts+|hu[hp]?)\b/i;
const NEVER = /laugh|giggl|chuckl|scream|cry|cough|sneez|music|applau|speak|sing|burp|bark|hello|bloop|\bgo\b|\bboo\b|ta-da/i;

const RATE = 44_100, OUT = 'client/public/audio', INDEX = 'client/src/audio/voices.json', TRIES = 3;
const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1];
const takes = arg('takes') ?? join(tmpdir(), 'boxing-voices'), key = process.env.ELEVENLABS_API_KEY?.trim();
mkdirSync(takes, { recursive: true });

async function make(id: FighterId, kind: Kind, file: string, text: string = KINDS[kind].text): Promise<void> {
  if (!key) throw new Error('ELEVENLABS_API_KEY is not set');
  const k = KINDS[kind];
  const res = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
    method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: `Boxer: ${WHO[id].who}, ${text}. One vocal sound only, dry close microphone, no words, no music, no impact, no background.`, duration_seconds: k.ask, prompt_influence: 0.6 }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

/** What speech recognition hears in the takes, with a pause after each. */
async function listen(parts: Float32Array[]): Promise<string> {
  const pause = Math.round(RATE * 1.6), all = new Float32Array(parts.reduce((n, p) => n + p.length + pause, pause));
  let i = pause >> 1;
  for (const p of parts) {
    all.set(p, i);
    i += p.length + pause;
  }
  const mp3 = spawnSync('ffmpeg', ['-v', 'error', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-f', 'mp3', '-'], { input: Buffer.from(all.buffer), maxBuffer: 1 << 26 }).stdout;
  const form = new FormData();
  for (const [k, v] of [['model_id', 'scribe_v1'], ['tag_audio_events', 'true'], ['language_code', 'en']]) form.append(k, v);
  form.append('file', new Blob([new Uint8Array(mp3)], { type: 'audio/mpeg' }), 'takes.mp3');
  const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': key! }, body: form });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return ((await res.json()) as { text: string }).text.trim();
}

function decode(file: string): Float32Array {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length >> 2).slice();
}

/** The first whole sound in a take: from its onset to the first real pause. */
function cut(x: Float32Array, max: number): Float32Array {
  const step = Math.round(RATE * 0.005), env: number[] = [];
  for (let i = 0; i + step <= x.length; i += step) env.push(Math.sqrt(x.subarray(i, i + step).reduce((s, v) => s + v * v, 0) / step));
  const top = Math.max(...env), from = Math.max(0, env.findIndex((e) => e > top * 0.06) - 1);
  let to = from, quiet = 0;
  for (let i = from; i < env.length && i - from < max / 0.005; i++) {
    quiet = env[i] < top * 0.05 ? quiet + 1 : 0;
    if (quiet > 16 && i - from > 24) break;
    to = i;
  }
  const y = x.slice(from * step, (to + 1) * step), out = Math.min(y.length, Math.round(RATE * 0.05));
  for (let i = 0; i < out; i++) y[y.length - 1 - i] *= i / out;
  return y;
}

/** Equal loudness over the loud part, peaks rounded off. */
function level(y: Float32Array): Float32Array {
  const top = y.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9), loud = y.filter((v) => Math.abs(v) > top * 0.05);
  const rms = Math.sqrt(loud.reduce((s, v) => s + v * v, 0) / Math.max(1, loud.length));
  return y.map((v) => Math.tanh((v * 0.16) / rms));
}

/** Played at another speed, and faded out where it gets too long. */
function tuned(y: Float32Array, rate: number, max: number): Float32Array {
  if (rate === 1) return y;
  const n = Math.min(Math.floor(y.length / rate) - 1, Math.round(RATE * max * 1.25)), out = new Float32Array(n), fade = Math.round(RATE * 0.05);
  for (let i = 0; i < n; i++) {
    const p = i * rate, a = Math.floor(p);
    out[i] = (y[a] + (y[a + 1] - y[a]) * (p - a)) * Math.min(1, (n - i) / fade);
  }
  return out;
}

/** Pitch of the strongest voiced 60 ms, or null for pure breath. */
function pitch(y: Float32Array): number | null {
  const n = Math.round(RATE * 0.06);
  let best = 0, hz: number | null = null;
  for (let a = 0; a + 2 * n < y.length; a += n >> 1) {
    const w = y.subarray(a, a + 2 * n), e = w.subarray(0, n).reduce((s, v) => s + v * v, 0);
    if (e < 1e-3) continue;
    for (let lag = Math.floor(RATE / 750); lag < Math.min(n, RATE / 50); lag++) {
      let c = 0, e2 = 0;
      for (let i = 0; i < n; i += 2) {
        c += w[i] * w[i + lag];
        e2 += w[i + lag] * w[i + lag];
      }
      const r = (2 * c) / Math.sqrt(e * 2 * e2 + 1e-9);
      // The first strong peak, not an octave below it.
      if (r * Math.sqrt(e) > best * 1.08 && r > 0.55) [best, hz] = [r * Math.sqrt(e), RATE / lag];
    }
  }
  return hz;
}

/** The best of a few tries at one sound. */
async function one(id: FighterId, kind: Kind, n: number, round: number): Promise<{ y: Float32Array; note: string }> {
  const [lo, hi] = WHO[id].pitch;
  let pick: { y: Float32Array; hz: number | null; off: number } | null = null;
  for (let t = 0; t < TRIES; t++) {
    const file = join(takes, `${id}-${kind}${n}-${round * TRIES + t}.mp3`);
    if (!existsSync(file)) await make(id, kind, file, round ? AGAIN[kind][round - 1] : undefined);
    const y = level(cut(decode(file), KINDS[kind].max)), hz = pitch(y);
    const off = (y.length / RATE < 0.11 ? 10 : 0) + (hz === null ? 0.2 : hz < lo ? lo / hz - 1 : hz > hi ? hz / hi - 1 : 0);
    if (!pick || off < pick.off) pick = { y, hz, off };
    if (off <= 0.2) break;
  }
  // Still too high or too low for this body: slower and deeper, or quicker and lighter, as bodies are.
  const { hz } = pick!, want = hz === null ? 1 : Math.max(0.62, Math.min(1.3, hz > hi ? (hi * 0.92) / hz : hz < lo ? (lo * 1.1) / hz : 1));
  const y = tuned(pick!.y, want, KINDS[kind].max);
  return { y, note: `${(y.length / RATE).toFixed(2)}s ${hz ? `${Math.round(hz * want)}Hz` : 'breath'}` };
}

const index = existsSync(INDEX) ? (JSON.parse(readFileSync(INDEX, 'utf8')) as Record<string, Record<Kind, [number, number][]>>) : {};
for (const id of FIGHTER_IDS) {
  if (arg('only') && !arg('only')!.split(',').includes(id)) continue;
  const parts: Float32Array[] = [], cuts = { effort: [], pain: [], body: [], down: [] } as Record<Kind, [number, number][]>, report: string[] = [];
  let at = 0;
  for (const kind of Object.keys(KINDS) as Kind[]) {
    let best: { set: Float32Array[]; notes: string[]; heard: string; bad: number } | null = null;
    for (let round = 0; round <= AGAIN[kind].length; round++) {
      const set: Float32Array[] = [], notes: string[] = [];
      for (let n = 0; n < KINDS[kind].n; n++) {
        const take = await one(id, kind, n, round);
        set.push(take.y);
        notes.push(take.note);
      }
      const heard = await listen(set), bad = NEVER.test(heard) ? 2 : FINE.test(heard) ? 0 : 1;
      if (!best || bad < best.bad) best = { set, notes, heard, bad };
      if (!bad) break;
    }
    const gap = Math.round(RATE * 0.12);
    // Better no sound than a wrong one.
    for (const y of best!.bad === 2 ? [] : best!.set) {
      cuts[kind].push([Math.round((at / RATE) * 1e4) / 1e4, Math.round((y.length / RATE) * 1e4) / 1e4]);
      parts.push(y, new Float32Array(gap));
      at += y.length + gap;
    }
    report.push(`${kind} [${best!.notes.join(', ')}] heard as ${JSON.stringify(best!.heard)}${best!.bad === 2 ? ' (left out)' : best!.bad ? ' (!)' : ''}`);
  }
  const all = new Float32Array(at);
  let i = 0;
  for (const p of parts) {
    all.set(p, i);
    i += p.length;
  }
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-q:a', '5', `${OUT}/voice_${id}.mp3`], { input: Buffer.from(all.buffer) });
  if (r.status !== 0) throw new Error(String(r.stderr));
  index[id] = cuts;
  writeFileSync(INDEX, `${JSON.stringify(index)}\n`);
  console.log(`${id}\n  ${report.join('\n  ')}`);
}
