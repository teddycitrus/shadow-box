# Audio sources

`fight.mp3` is a strip of 50 short takes. `client/src/audio/bank.ts` holds where each one starts. Every source is CC0 1.0 (public domain); the licence was checked on each page on 2026-12-26 and the public preview file was used.

| Takes | Source | Author |
| --- | --- | --- |
| slap, part of heavy and thud | [boxing glove punches close quick](https://freesound.org/people/kyles/sounds/637254/) | kyles |
| smack, part of thud | [boxing mitt punches strike thud whack](https://freesound.org/people/rsellick/sounds/545523/) | rsellick |
| part of heavy | [Punching Bag](https://freesound.org/people/aidansamuel/sounds/540131/) | aidansamuel |
| gasp, pantOut, pantIn | [Breathing](https://freesound.org/people/scarbelly25/sounds/33939/) | scarbelly25 |
| softOut, softIn | [Heavy Breathing Man/Boy](https://freesound.org/people/darranambler/sounds/321669/) | darranambler |

Each take was cut at its onset, high-passed, brought to equal loudness over its first 60 ms (hits) or its whole length (breaths), and faded out. Heartbeat, ear ringing, air, sweat and the low end of every hit are synthesized in `client/src/audio/dsp.ts` and `body.ts`.

`voice_<id>.mp3` (the fighters' grunts), `announcer_*.mp3`, the music and the other effects were generated with ElevenLabs by `scripts/gen-voices.ts` and `scripts/gen-audio.ts`. The fighters and the announcer are invented; no real person's voice was cloned.
