// Writes the recordings that hold joints only as extra training data for the strike network.
// Usage: npx tsx assets/strike-net/joints.ts <out.json>
import { writeFileSync } from 'node:fs';
import { recorded } from '../../scripts/strike-data.ts';

const J = ['nose', 'lEar', 'rEar', 'lShoulder', 'rShoulder', 'lElbow', 'rElbow', 'lWrist', 'rWrist'] as const;
writeFileSync(process.argv[2], JSON.stringify(recorded().map((c) => ({
  name: `owner-${c.name}`, person: c.group === 'play' ? 'owner-play' : 'owner-drills', from: c.from, to: c.to, punches: c.truth, unclear: c.unclear,
  t: c.frames.map((f) => (f.t - c.frames[0].t) / 1000), kp: c.frames.map((f) => J.map((j) => [f.p[j].x, f.p[j].y, f.p[j].c])),
}))));
