# Test recordings

Punch detection is measured on three kinds of recordings, all labelled by hand. Labels never come from the detector.

| Kind | Where | What it holds |
| --- | --- | --- |
| Drills | `tests/fixtures/*.json` | 12 clips of one player: 8 punch drills, guard, duck, slips. Joints only (MediaPipe Pose), no picture. In git. |
| Play sessions | `tests/fixtures/sessions/` | Real fights and a drill session of the same player, joints only. Not in git. |
| External clips | `tests/fixtures/external/` | 14 clips of other people. Joints and network scores only, no picture. Labels in git, numbers not. |

`scripts/strike-data.ts` loads all of them into one shape: `BodyFrame` frames, the span that is fully labelled, and the punches in it.

## Labels

- **Drills and the drill session:** `scripts/eval-gt.ts`, the time of full extension of every real rep.
- **Play sessions:** `scripts/play-gt.ts`, hand and time of every punch, read from plots of each wrist's path. `unclear` marks motions that may or may not be a punch; they count neither way. The live rounds also have the kind of each punch, read from the joints drawn as stick figures, where that leaves no doubt.
- **External clips:** `tests/fixtures/external/labels.json`, see below.

A strike belongs to a labelled punch when it fires for the same hand between 420 ms before and 200 ms after its full extension. Anything else inside the labelled span is a false strike.

## External clips

14 real videos of other people were used for testing everything from the picture on: 7 clips with punches, 1 slip drill and 6 clips of people moving their hands without punching. The videos are not kept. `joints/<clip>.json` has what is left of each: 11 joints per frame, and per frame and hand what a strike network that never saw this person made of the picture. These files are git-ignored; `labels.json`, `SOURCES.md` (links, authors, licences, all CC BY) and `fetch.mjs` are tracked.

Only training the strike network on pictures again, or running another pose model, needs the videos. `node tests/fixtures/external/fetch.mjs [filter] [--force]` brings them back with `yt-dlp` and `ffmpeg` and cuts the same frames every time; when the site refuses a download, leave that clip out. Extract what is needed, then delete them with `fetch.mjs --discard`, and the extracted grey pictures (`.u8`) after the training.

`labels.json` has 130 punches and 16 ducks and slips, labelled by eye from frame sheets. Per clip:

- `fps` is the frame rate of the file. `effectiveFps` is lower when the source repeats frames; the kitchen webcam really runs at about 15 fps.
- `mirrored` is true when the picture is flipped. `notes` says when that could not be checked.
- `kind` is `punches` for every clip with a punch, even if it also has ducks or slips, else `defense` or `negative`.
- `from` and `to` are the labelled span. A fast hand inside it with no label is not a punch.
- `punches`: `t` is the time of the frame where the fist is furthest out (`t * fps` is the frame number). For a hook that is the end of the forward swing. `hand` is the person's own hand.
- `defense`: `from` when the head leaves its place, `to` when it is back. Leans that are part of a punch are not labelled. A slip often dips far enough to read as a duck too.
- `ignore`: spans that could be read either way, such as slow feints. Score nothing there. `what` is `punch`, `defense` or `both`.

Peak times are good to about 1 frame, 2 in the clips that really run at 15 fps. In a second pass over 49 punches, 48 were within 1 frame, one was 3 frames off at 60 fps, and no punch, hand or type was wrong. The same labeller did both passes, so real errors are probably a little higher.

## Recording your own

1. Run `npm run dev` and open http://localhost:5173/practice?debug=1.
2. Choose an opponent, get ready and box. **Save session** writes the last two minutes to `tests/fixtures/sessions/`: the joints of every frame and every punch that was read. No picture is stored.
3. To check a video instead, put an mp4 into `tests/fixtures/external/` and open `/dev/track.html?replay=/__clips/<name>.mp4`. Every strike is listed as it is seen. Delete the video afterwards if it shows someone else.
4. Add labels to `scripts/play-gt.ts` or `labels.json`. Label by looking, not from what the detector said.

## Evaluating

```sh
npx tsx scripts/eval-strikes.ts --verbose        # joints only: every drill and session
npx tsx scripts/eval-strikes.ts --external       # other people: joints and network scores
npx tsx scripts/eval-live.ts --verbose           # live rounds through the game's own chain: found, made up, named
npx vitest run tests/strikes.test.ts             # the limits that must hold
```

`eval-strikes.ts` takes any setting of `STRIKE` in `client/src/tracking/strike.ts` as `name=value`, for example `minSpeed=5`, to try it without editing.

## The strike network

`client/public/models/strike.bin` is trained by `assets/strike-net/train.py`; the steps are at the top of that file. Its data are the external clips, the recordings above, and films of the game's own fighters. Without the pictures of the external clips it trains on their joints alone.

- `/dev/clips.html` sends the external clips through the same cropping, pose model and shrinking code as the game and saves the small grey pictures and joints.
- `/dev/synth.html` films the game's fighters from where a webcam stands, in random rooms, light, distance and frame rate, with motion blur and with the exact time of every punch.
- `--cv` holds out every person in turn and scores the network on them. Only those numbers count; the shipped network is trained on everything and cannot be scored on it.
