import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANNOUNCER_LINES, lineText, NAME_LINES, type LineKey } from '../client/src/audio/sound.ts';
import { FIGHTER_IDS, ROSTER } from '../shared/roster.ts';

const AUDIO = 'client/public/audio';
const voices = JSON.parse(readFileSync('client/src/audio/voices.json', 'utf8')) as Record<string, Record<string, [number, number][]>>;

describe('voices', () => {
  it('every fighter can be heard throwing, getting hit and losing their breath', () => {
    for (const id of FIGHTER_IDS) {
      expect(existsSync(`${AUDIO}/voice_${id}.mp3`), id).toBe(true);
      expect(voices[id].effort.length, id).toBeGreaterThanOrEqual(4);
      expect(voices[id].pain.length, id).toBeGreaterThanOrEqual(3);
      expect(voices[id].body.length, id).toBeGreaterThanOrEqual(2);
      // One after the other in the strip, short enough not to drag behind a fight.
      const cuts = Object.values(voices[id]).flat().sort((a, b) => a[0] - b[0]);
      cuts.forEach(([from, long], i) => {
        expect(long, id).toBeGreaterThan(0.1);
        expect(long, id).toBeLessThan(2);
        if (i) expect(from, id).toBeGreaterThanOrEqual(cuts[i - 1][0] + cuts[i - 1][1]);
      });
    }
  });

  it('no two fighters share a voice file', () => {
    const sizes = FIGHTER_IDS.map((id) => readFileSync(`${AUDIO}/voice_${id}.mp3`).toString('base64'));
    expect(new Set(sizes).size).toBe(FIGHTER_IDS.length);
  });

  it('the announcer has a recording for every line and every name', () => {
    const keys = [...Object.keys(ANNOUNCER_LINES), ...Object.keys(NAME_LINES).flatMap((w) => FIGHTER_IDS.map((id) => `${w}_${id}`))] as LineKey[];
    for (const k of keys) expect(existsSync(`${AUDIO}/announcer_${k}.mp3`), k).toBe(true);
    expect(lineText('blue_moretti')).toBe(`In the blue corner... ${ROSTER.moretti.name}!`);
    expect(lineText('blue_wins')).toBe(ANNOUNCER_LINES.blue_wins);
  });
});
