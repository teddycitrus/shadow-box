# Sources

Every clip is cut from a YouTube video that its uploader published under the "Creative Commons Attribution license (reuse allowed)", which is CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/). The licence of each video was read from its metadata on 2026-12-26. Changes made: trimmed, scaled to at most 720 lines, two clips cropped, audio removed. No clip was slow motion, none was sped up.

The videos are not kept. The joints of the players and the scores of the strike network were read from them, then the videos were deleted. Those numbers are used for private testing only and are git-ignored.

| Clip | Video | Author | Span in the source (s) | Licence |
| --- | --- | --- | --- | --- |
| `kitchen-webcam.mp4` | [Practicing Boxing / Muay Thai at Home (2)](https://www.youtube.com/watch?v=0x9gsEIpoO8) | [Eitan P](https://www.youtube.com/@oistagoimp) | 1 to 24.4 | CC BY |
| `hangout-slips.mp4` | [FREE Live Virtual Boxing Sparring Online Workout](https://www.youtube.com/watch?v=Y8TGlMLvlD8) | [My Fight Gym](https://www.youtube.com/@Myfightgym) | 2221.2 to 2230 | CC BY |
| `low-camera-wraps.mp4` | [Shadow boxing! #shadowboxing #boxing #boxeo #fitboxing #over40fitness #entrenamientodeboxeo](https://www.youtube.com/watch?v=YnLUVtWYZSc) | [Novice Boxing 40y+](https://www.youtube.com/@PheasantT) | 0 to 23.1 | CC BY |
| `home-gloves.mp4` | [Virtual Sparring (2024-03-25) (Southpaw)](https://www.youtube.com/watch?v=bd8wwUIRuFs) | [Gyrodyssey](https://www.youtube.com/@Gyrodyssey) | 8 to 19.4 | CC BY |
| `wall-combos.mp4` | [SOMBRA DE PUOS ~~ BOXEO, KICKBOXING (con lastre y libre)](https://www.youtube.com/watch?v=aeyRWUyunGM) | [KettleWarrior](https://www.youtube.com/@KettleWarrior) | 40.1 to 56.8 | CC BY |
| `terrace-straights.mp4` | [Exercise Women's / PUNCHES 30 SECONDS](https://www.youtube.com/watch?v=YfklgPxZqjo) | [Both Workout](https://www.youtube.com/@genilsongonalves) | 13 to 20.6 | CC BY |
| `uppercuts-60fps.mp4` | [Boxing Punches 1-8 #jonnydowers](https://www.youtube.com/watch?v=z11FdCmioCk) | [Jonny Dowers](https://www.youtube.com/@JonnyDowers) | 201 to 216.7 | CC BY |
| `dorm-webcam.mp4` | [7 Minutes Of Boxing Practice at dorm / Jab, Cross, Hook, Uppercut / #EJSport 106](https://www.youtube.com/watch?v=W6e64iSHRw4) | [Easy Jokes](https://www.youtube.com/@Primordius1) | 477 to 486.6 | CC BY |
| `neg-dorm-talk.mp4` | [7 Minutes Of Boxing Practice at dorm / Jab, Cross, Hook, Uppercut / #EJSport 106](https://www.youtube.com/watch?v=W6e64iSHRw4) | [Easy Jokes](https://www.youtube.com/@Primordius1) | 552 to 566.6 | CC BY |
| `neg-cap-and-glove.mp4` | [FREE Live Virtual Boxing Sparring Online Workout](https://www.youtube.com/watch?v=Y8TGlMLvlD8) | [My Fight Gym](https://www.youtube.com/@Myfightgym) | 2576.2 to 2593 | CC BY |
| `neg-hands-talk.mp4` | [FREE Live Virtual Boxing Sparring Online Workout](https://www.youtube.com/watch?v=Y8TGlMLvlD8) | [My Fight Gym](https://www.youtube.com/@Myfightgym) | 60 to 82 | CC BY |
| `neg-arm-sweeps.mp4` | [Snappy Upper-Body Pops & Arc / Live-Action Animation Reference / Cue-Motion #shorts](https://www.youtube.com/watch?v=x0HhFLENVcE) | [Cue-Motion](https://www.youtube.com/@cue-motion) | 3.4 to 23.4 | CC BY |
| `neg-arm-wave.mp4` | [Street Dance Tutorials #4 (Arm Wave)](https://www.youtube.com/watch?v=qeCJeATNEVo) | [KANINE](https://www.youtube.com/@KANINEOFFICIAL) | 145 to 159.5 | CC BY |
| `neg-signing.mp4` | ["Paul" #50 Bible Stories signed in ASL. (America Sign Language)](https://www.youtube.com/watch?v=3siOfcl76rc) | [Lance McWilliams](https://www.youtube.com/@LanceMcWilliamsDeaf) | 63.75 to 80.35 | CC BY |

`uppercuts-60fps.mp4` is cropped to the phone picture inside the letterbox, `neg-signing.mp4` to the signer.

`fetch.mjs` downloads each source with plain `yt-dlp`, cuts the same spans and deletes the download. When the site refuses a download, leave that clip out; do not retry it another way. Run `fetch.mjs --discard` as soon as the extraction is done.
