<a id="readme-top"></a>

<!-- PROJECT SHIELDS -->
<div align="center">

[![Contributors][contributors-shield]][contributors-url]
[![Forks][forks-shield]][forks-url]
[![Stargazers][stars-shield]][stars-url]
[![Issues][issues-shield]][issues-url]
[![MIT License][license-shield]][license-url]

</div>

<!-- PROJECT LOGO -->
<br />
<div align="center">
  <h3 align="center">Keyboard Warrior</h3>
  <p align="center">
    A browser boxing game you play with your body, through your webcam
    <br />
    <a href="https://keyboard-warrior.johnmannul.workers.dev"><strong>Play it live &raquo;</strong></a>
    <br />
    <a href="https://github.com/teddycitrus/shadow-box"><strong>Explore the docs &raquo;</strong></a>
    <br />
    <br />
    <a href="https://github.com/teddycitrus/shadow-box/issues/new?labels=bug">Report Bug</a>
    &middot;
    <a href="https://github.com/teddycitrus/shadow-box/issues/new?labels=enhancement">Request Feature</a>
  </p>
</div>

<!-- TABLE OF CONTENTS -->
<details>
  <summary>Table of Contents</summary>
  <ol>
    <li>
      <a href="#about-the-project">About The Project</a>
      <ul>
        <li><a href="#built-with">Built With</a></li>
      </ul>
    </li>
    <li>
      <a href="#architecture">Architecture</a>
      <ul>
        <li><a href="#seeing-punches">Seeing Punches</a></li>
        <li><a href="#your-arms">Your Arms</a></li>
        <li><a href="#deciding-hits">Deciding Hits</a></li>
        <li><a href="#picture-and-sound">Picture And Sound</a></li>
        <li><a href="#accuracy">Accuracy</a></li>
      </ul>
    </li>
    <li>
      <a href="#getting-started">Getting Started</a>
      <ul>
        <li><a href="#prerequisites">Prerequisites</a></li>
        <li><a href="#installation">Installation</a></li>
        <li><a href="#production-build">Production Build</a></li>
        <li><a href="#play-over-the-internet">Play Over The Internet</a></li>
        <li><a href="#deploy-to-cloudflare">Deploy To Cloudflare</a></li>
      </ul>
    </li>
    <li>
      <a href="#usage">Usage</a>
      <ul>
        <li><a href="#setup">Setup</a></li>
        <li><a href="#punching">Punching</a></li>
        <li><a href="#not-getting-hit">Not Getting Hit</a></li>
        <li><a href="#fighters">Fighters</a></li>
        <li><a href="#rules">Rules</a></li>
        <li><a href="#urls">URLs</a></li>
        <li><a href="#flags">Flags</a></li>
        <li><a href="#keyboard-mode">Keyboard Mode</a></li>
      </ul>
    </li>
    <li><a href="#audio">Audio</a></li>
    <li>
      <a href="#development">Development</a>
      <ul>
        <li><a href="#checks">Checks</a></li>
        <li><a href="#evaluating-detection">Evaluating Detection</a></li>
        <li><a href="#art-pipeline">Art Pipeline</a></li>
        <li><a href="#project-layout">Project Layout</a></li>
      </ul>
    </li>
    <li><a href="#contributing">Contributing</a></li>
    <li><a href="#license">License</a></li>
    <li><a href="#contact">Contact</a></li>
  </ol>
</details>

<!-- ABOUT THE PROJECT -->
## About The Project

Keyboard Warrior is a browser boxing game you play with your body. A webcam tracks your punches, guard, ducks and slips, and turns them into a fight against one of eight fighters, or against another person online.

Key capabilities:

* **Punch at full speed**: strikes are caught while the arm is still going out, on the CPU, away from the thread and the GPU that draw the game. A guard held for a second and three punches at the opponent's face are the whole calibration.
* **Your own arms**: the gloves go where your hands go, all the time, and a punch leaves from where your hand is and comes back to it. No punch is a recorded animation, and the arm on screen can only do what a human arm can. What your glove goes at is what it hits.
* **Real dodging**: a punch goes to where your head was. Be somewhere else when it lands.
* **Eight fighters**: each with their own body, face, kit, stance, punches, habits, taunt and temper.
* **Three arenas**: a championship arena, an old brick gym and a rooftop at night.
* **You feel it**: panting, heartbeat, closing vision, double vision, ringing ears, swollen eyes and sagging arms follow health, stamina and hard shots.
* **Online 1v1 rooms**: 4-letter codes, an authoritative server, rejoin after a disconnect, and a spectator view at `/watch/CODE`.
* **Private**: the camera picture never leaves the browser.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

### Built With

| layer | tools |
|---|---|
| language | ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white) |
| tracking | ![TensorFlow Lite](https://img.shields.io/badge/MoveNet_on_LiteRT-FF6F00?style=flat-square&logo=tensorflow&logoColor=white) |
| rendering | ![Three.js](https://img.shields.io/badge/Three.js-000000?style=flat-square&logo=threedotjs&logoColor=white) |
| art | ![Blender](https://img.shields.io/badge/Blender-E87D0D?style=flat-square&logo=blender&logoColor=white) |
| client build | ![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white) |
| server | ![Node.js](https://img.shields.io/badge/Node.js_24-339933?style=flat-square&logo=nodedotjs&logoColor=white) ![ws](https://img.shields.io/badge/ws-1f2937?style=flat-square) |
| hosting | ![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white) |
| tests | ![Vitest](https://img.shields.io/badge/Vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white) |

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- ARCHITECTURE -->
## Architecture

The server owns the match. Clients track the player, recognize punches locally, and send only small messages: where the head is and whether the guard is up, and punches with the moment they were seen. Practice mode and the title screen run the same `Match` class from `shared/` in the browser.

```mermaid
flowchart LR
  subgraph PA["Player client"]
    Cam(["Webcam"])
    PW["Pose worker<br/><sub>MoveNet and strike network,<br/>CPU, own thread</sub>"]
    BR["Body reader<br/><sub>head, guard, strikes,<br/>both arms in 3D</sub>"]
    Link["OnlineLink<br/><sub>clock sync, reconnect</sub>"]
    View["Three.js view<br/><sub>fighter, arms, effects, sound</sub>"]
  end
  subgraph SV["Server :3000"]
    HTTP["HTTP static<br/><sub>serves dist/client</sub>"]
    Room["Room<br/><sub>2 slots, spectators, lobby</sub>"]
    Match["Match (shared/)<br/><sub>authoritative rules</sub>"]
  end
  PB(["Second player<br/><sub>same as Player client</sub>"])
  Spec(["Spectators<br/><sub>/watch/CODE</sub>"])
  Bot["PracticeLink and Bot<br/><sub>Match in the browser</sub>"]

  Cam -->|"camera frames"| PW
  PW -->|"joints, strike readings"| BR
  BR -->|"head offset, arms, fists"| View
  BR -->|"body, punches"| Link
  Link -->|"ws messages"| Room
  Room <--> Match
  Room -->|"state, events, bodies"| Link
  Link --> View
  PB <-->|"same protocol"| Room
  Room --> Spec
  HTTP -->|"page, models, art"| View
  BR -.->|"practice mode"| Bot
  Bot -.->|"state, events, wind-ups"| View
```

The same `Room` and `Match` code also runs serverless on Cloudflare (`worker/index.ts`, `wrangler.jsonc`). Workers Static Assets serves `dist/client`, and each room is one Durable Object named by its code. The client connects to `/ws?create=1` or `/ws?code=CODE` so the Worker can route the socket before the first message; the Node server ignores the query. Both share the per-socket logic in `server/session.ts`.

One punch in an online match:

```mermaid
sequenceDiagram
  participant Cam as Camera
  participant PW as Pose worker
  participant BR as Body reader
  participant AV as Attacker view
  participant M as Room and Match
  participant DV as Defender client

  Cam->>PW: camera frame
  PW->>BR: joints and strike readings
  BR->>AV: both arms, on every frame
  BR->>AV: strike seen, still on its way out
  AV->>M: launch, with a first guess at the name
  M-->>DV: launch, that side of the screen lights up
  Note over BR: 80 ms later: a name, and where the fist went
  BR->>AV: punch and fist
  Note over AV: what does the fist go at,<br/>as the opponent looks right now?
  AV->>M: punch, when it was seen, how far off the head<br/>it went, how it was swung
  M-->>AV: throw, lands in 300 to 330 ms
  M-->>DV: throw, arrows show how to dodge it
  DV->>M: head positions, 30 times a second
  Note over M: at the impact plus 110 ms, compare the head<br/>with where the punch was aimed
  M-->>AV: land: hit, blocked, ducked or slipped
  M-->>DV: the same result
```

### Seeing Punches

```mermaid
flowchart LR
  F(["Camera frame"])
  Y["Crop around the player<br/><sub>from camera memory, no GPU</sub>"]
  MN["MoveNet Lightning<br/><sub>int8, 192 x 192, 2 threads</sub>"]
  H[("Last 170 ms<br/><sub>small grey pictures, joints</sub>")]
  SN["Strike network<br/><sub>one hand at a time</sub>"]
  ST["Stroke detector<br/><sub>joints only</sub>"]
  J{"Either sees<br/>a strike?"}
  N["Name<br/><sub>straight, hook, uppercut</sub>"]
  P(["Punch"])

  F --> Y --> MN --> H --> SN --> J
  MN --> ST --> J
  J -->|"yes, at once"| N --> P
```

1. **Frames** go from the camera to a worker without passing through the page. The newest frame wins; a frame that arrives while the model is busy replaces the one waiting.
2. **MoveNet** finds 17 joints in about 13 ms on two CPU threads, so tracking never waits for the graphics card and drawing never waits for tracking. Now and then it takes the left side for the right for a picture; a player faces the camera, so that is noticed and put right before anything else looks at it.
3. **The stroke detector** (`strike.ts`) cuts every hand's path into strokes at the points where it rests or turns. A stroke that goes out at least 0.45 shoulder widths and reaches 6 shoulder widths per second is a strike. Strokes that bring the hand home, drop it, lift it back into the player's own guard, or move both hands together are not.
4. **The strike network** (`strike-net.ts`) looks at the picture itself. A fist coming straight at the lens hardly moves on screen, it grows; joints alone miss that. It is a small convolutional network over five 48 x 48 crops from the last 170 ms plus the joints. A stroke only counts while the network agrees, on the same picture or the next, and while the wrist or elbow does at least 3.4 shoulder widths per second over a tenth of a second. An arm on its way back, or one that is slowly waved about, is no punch.
5. **Naming** (`names.ts`) waits 80 ms for the fist to show where it is going. Three tiny networks vote on 73 numbers that describe the punch: its path, the bend of the arm, both again in metres because up close perspective slides a straight punch sideways across the picture, and the wind-up, since a hook swings out wide first and an uppercut dips. A strike always gets a name; nothing can turn it down.
6. **The head** is the average of nose and ears. Its offset is sent as it is, with no threshold in between, so a dodge counts as fast as the camera sees it.

### Your Arms

The gloves are never a played animation when a camera is watching:

1. **Where the hand is** (`arm-look.ts`). Every picture gives the distance of each hand from where the player holds it in guard, in metres, sideways and up. A wrist the camera can hardly make out is not followed, and one that jumps across the picture is believed only when the next picture agrees. Whether an arm is stretched out at the camera shows in the elbow, which comes up to the shoulder, and in the strike network's reading.
2. **A human arm** (`live-arm.ts`). Two bones of fixed length on a shoulder that turns as far as a shoulder turns. The glove follows the hand through six numbers (reach, two directions, elbow, forearm twist, shoulder), each kept within what a person can do, so noise can neither stretch nor bend the arm wrongly. A hand that only shakes is followed calmly, one that moves at once: about 35 ms behind the picture. Hands that sink or swing far out stay in sight at the edge of the view.
3. **A punch** starts from where the hand is and takes the shape of a straight, hook or uppercut from the first picture on, with the player's own swing, speed and elbow. The glove meets its target and goes back to the hand. What the arm is too short for, a step forward of up to 13 cm covers.
   Online the others see a full-body punch of your fighter that lands where and when yours does, on a path as wide or tight as you swung it.
4. **Depth and height** (`arms3d.ts`). For aiming, elbow and wrist are rebuilt in 3D: an upper arm and a forearm do not change length, so how short they look says how much they point at the camera. The lean of the screen, the lens and the height of the camera are unknown, so three punches at the opponent's face set what "face height" means for this player. They have to agree with each other. Later face punches refine it; body punches cannot move it.
5. **What a fist hits** (`aim.ts`). High is the head, low the body. An opponent who stands still is always met. One who has slipped or ducked is met by a fist that goes closer to where the head is than to where it was.

### Deciding Hits

`shared/match.ts` decides every punch once, for everyone:

1. **Down or protected:** the punch meets nobody.
2. **Dodged:** the head is at least 0.4 shoulder widths to the side or 0.35 below where the punch went (see [Not Getting Hit](#not-getting-hit)). This opens a counter window of 900 ms.
3. **Blocked:** a guard covered that level: 20% of the damage, and stamina. Hands that are neither out nor hanging at the waist are in guard. When the stamina is gone the guard breaks open for 1.2 s.
4. **Hit.** Full damage, x0.6 when tired, x1.5 as a counter.

Bots are judged by what was on the player's screen when the punch was thrown. They cannot react to a punch that is already on its way. Camera players are judged by where the head really is when the punch arrives, 70 ms either way.

Hard limits:

- A punch takes 130 (jab) to 160 ms (hook, uppercut) from being seen to its impact, 170 ms more between two camera players.
- The other player is warned the moment a hand leaves, about 320 ms before the impact, less the delay of the connection. The dodge arrows follow once the punch has its name, about 100 ms later.
- Punch timestamps older than 400 ms are clamped to 400 ms, future ones to now.
- WebSocket messages are capped at 64 KB. State goes out only when it changes (at most 10 Hz, with a 1 s heartbeat) and right after any event.
- A disconnect mid-match pauses it for up to 60 s, then forfeits. A player whose line goes dead without hanging up counts as disconnected after 8 s of silence (clients ping every 3 s), and both sides are told. Rooms with nobody connected are dropped after 10 minutes.

### Picture And Sound

* **Fighters** share one skeleton and a library of 120 animation clips, part motion capture, part keyed. `fighter.ts` blends stance, defense, punches and hit reactions, warps each punch so the glove arrives exactly on time, and bends the arm so it touches its target. Every fighter picks from its own set of variants and never repeats the last one.
* **Arenas** carry baked light, so a whole arena costs little more than its texture reads. One light casts live shadows.
* **Condition** is three numbers per fighter, `hurt`, `tired` and `dazed`. Picture, sound, the player's arms and the opponent's body all read the same ones.
* **Frame governor:** when frames run long or the tracker skips camera frames, the render resolution drops in steps, then effects switch off. Tracking has priority over looks.

### Accuracy

Measured on recordings of eight people: the owner's sessions and drills, and published webcam and phone clips of seven strangers (130 labelled punches). Of the strangers only joints and network scores are kept, no pictures. Sources are in `tests/fixtures/external/SOURCES.md`.

| What | Score |
| --- | --- |
| The owner's latest three rounds, 133 s | 87 of 88 clear punches found, 4 false strikes a minute |
| Punches of strangers, joints and network together | 110 of 130 found, 29 false strikes a minute |
| The owner's fights | 59 of 60 found, 4 false strikes a minute |
| The owner's drills | 38 of 39 found, 3 false strikes a minute |
| People who wave, talk or weave and never punch | 6 false strikes a minute |
| Ducks and slips of strangers | 16 of 16 seen, 66 ms after they begin (median) |
| Time of detection | 100 ms before the arm is fully out (median) |
| Straight, hook or uppercut, the owner's latest rounds | 58 of 65 |
| Straight, hook or uppercut, strangers | 77% |
| Straight, hook or uppercut, the owner's drills | 72% |
| Head or body, from the fist alone (one person, eight clips) | 29 of 31 |

Every person (for names: every clip and every round) was held out of the training of the network that judged them. For strikes that was one network; the game averages three, trained on all recordings, which have not been scored on held-out people. The latest rounds were labelled by hand from the drawn joints, before looking at any detection; movements that could be either count as neither, and names only where the joints leave no doubt. Twenty pictures of the last round had left and right swapped and were put right first, as the game now does; the thresholds for a stroke were chosen on these rounds. False strikes on strangers are mostly the same hand winding up or coming back.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- GETTING STARTED -->
## Getting Started

### Prerequisites

* Node.js 24
* [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) on your PATH, only for `npm run tunnel`

### Installation

1. Clone the repo
   ```sh
   git clone https://github.com/teddycitrus/shadow-box.git
   cd shadow-box
   ```

2. Install dependencies
   ```sh
   npm install
   ```

3. Start the dev servers
   ```sh
   npm run dev
   ```

   `npm run dev` copies the pose runtime into `client/public/litert`, starts the game server on :3000 (with `tsx watch`) and opens Vite on http://localhost:5173, which proxies `/ws` to the server. Camera access works on `localhost` without HTTPS.

### Production Build

Everything served by the Node server on :3000:

```sh
npm run build && npm start
```

Pages are sent with `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy` headers, which browsers require before the pose model may use more than one thread. Behind your own proxy, keep both. Without them the game still runs, with one thread.

### Play Over The Internet

To play with someone on another machine, run the production build and then:

```sh
npm run tunnel
```

This starts a cloudflared quick tunnel to http://localhost:3000 and prints a public HTTPS URL. Browsers only allow the camera over HTTPS (or on localhost), so share that URL rather than a LAN address.

### Deploy To Cloudflare

The game can run on Cloudflare's free Workers plan with no server of your own. Log in once, then deploy:

```sh
npx wrangler login
npm run deploy
```

`npm run deploy` builds the client, writes `dist/client/audio-manifest.json` and runs `wrangler deploy`, which prints a `https://keyboard-warrior.<your-subdomain>.workers.dev` URL. `npm run cf:dev` runs the same Worker and Durable Objects locally on http://localhost:8787 without a login.

Free plan limits, reset daily at 00:00 UTC: 100,000 Worker requests and 100,000 Durable Object requests (each socket connect is one; incoming WebSocket messages count 20 to 1), and 13,000 GB-s of Durable Object duration, which is about 29 hours of open rooms. Static asset requests are free. Over a limit, new requests fail until the reset. The Node server with `npm run tunnel` remains an option.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- USAGE -->
## Usage

### Setup

1. Put the laptop at chest height and stand 1 to 2 m away, so your head, shoulders and fists stay in the picture.
2. Use good light in front of you, not behind you. Turn off low light compensation in your camera settings: in a dim room many webcams drop to 15 fps, and a fast punch then fits between two pictures. The webcam preview says so when the camera or tracking runs slow, and if your camera allows it the setup panel then offers **Faster camera**, which trades brightness for speed.
3. Hold your hands up by your face for a second. The game measures your shoulders and where your guard sits.
4. Punch the opponent in the face three times. This tells the game how high and how far you punch. The countdown starts by itself. If your punches are not recognized, **Start without** appears after a few seconds.
5. After a fight, hold your guard for a moment to fight again. Online, the rematch starts when both have done so.

### Punching

Punch at the camera, as fast as you like. Jab and cross are the straight punches of your lead and rear hand, set by your stance.

The gloves are your fists, and they hit what they go at. Punch high for the head and low for the body. Gloves in front of the face block head punches, so go low; gloves at the stomach block body punches, so go high. When the head slips to a side or ducks, punch where it went: a fist at the old spot finds air.

Every punch that does not land clean says why at the point of contact: Blocked, Ducked, Slipped, Down.

### Not Getting Hit

The edge of the picture fills with red on the side a punch comes from, and arrows show the ways out. They turn yellow when the punch stops following your head. From then on, be somewhere else.

| Punch | Beaten by |
| --- | --- |
| Jab, cross | slipping to either side, or ducking |
| Hook | ducking |
| Uppercut | slipping to either side |
| Straight or uppercut to the body | slipping, or crouching behind the guard |
| Hook to the body | crouching behind the guard |

Whenever your arms are not out you are in guard, which stops every head punch for some stamina. Hands hanging at your waist protect nothing. Opponents know, and go to the body. Crouched behind the guard you cover that as well, for more stamina. A guard that has taken too much breaks open. Staying in a slip does not help, since the next punch is aimed at where you are now.

Make a punch miss and the next one you land within 900 ms hits half as hard again.

### Fighters

| Fighter | Style |
| --- | --- |
| Sal Moretti | Wide, slow, heavy hooks. Drops his hands. |
| Kenji Tanaka | Fast flurries, light hands, always bouncing. |
| Walt Cutler | Barely moves, punishes misses, sharp uppercuts. |
| Rafael Ortega | Crowds you and works the body. |
| Connor Byrne | Southpaw, odd angles, overhand left. |
| Marcus Reed | Slips and counters. |
| Dmitri Volkov | Long jab, heavy cross, hard to hurt. |
| Amara Okafor | The champion. Long, clean combinations. |

Three levels change how early a punch shows, how often they attack, and how hard both sides hit. Hit a fighter at the same level a few times and they cover it, which opens the other.

### Rules

All numbers come from `shared/rules.ts`.

- **Format:** 3 rounds of 60 s, 8 s breaks, 3 s countdown. Each fighter has 100 health. The clock stops while someone is down.
- **Damage:** jab 2, cross 4.5, hook 5.5, uppercut 6.5; to the head x1.3.
- **Stagger:** a head shot worth 8 or more leaves the other open for 0.9 s.
- **Body shots** take 1.6 stamina per point of damage.
- **Stamina:** 100. Punches cost 2 to 6. It comes back at 6 per second while boxing, 14 at rest and 7 in a guard. Below 30, punches do x0.6. Being tired never stops a punch.
- **Guard break:** blocking until the stamina is gone opens the guard for 1.2 s.
- **Knockdown:** at 0 health the referee counts. Hold your guard to get up: 2 s the first time, 3.5 s after that. You come back with 40 health, 28 the second time.
- **KO** at the count of ten, **TKO** at the third knockdown, otherwise a **decision** on health after three rounds.

### URLs

| Path | Page |
| --- | --- |
| `/` | Title screen with a bot fight behind the menu |
| `/practice` | Choose an opponent and a level |
| `/practice?vs=reed&level=hard` | Straight into that fight. `&arena=grand`, `gym` or `rooftop` picks the place. |
| `/create` | Create a room, then share the opponent and viewer links |
| `/join/CODE` | Invite link for the opponent; opens the spectator view if the room is full |
| `/play/CODE` | Your own seat in room `CODE`; reloading it rejoins the same corner, a second window of the same browser gets the other one |
| `/watch/CODE` | Watch room `CODE` |

### Flags

| Flag | Effect |
| --- | --- |
| `?keys=1` | Keyboard mode, no camera. Keys below. |
| `?debug=1` | Tracker health (frames tracked, detection time, delay), head offset, guard, what was learned from the warm-up, and the last punch. On the dev server it also records the session, joints only, for `Save session`. |
| `?replay=<url>` | Tracks a video file instead of the camera. On the dev server, `/__clips/<name>.mp4` serves videos put into `tests/fixtures/external/`. `?replayRate=` sets the speed. |
| `?exposure=<ms>` | Sets a manual camera exposure (for example `8`) to cut motion blur, if the camera supports it; the picture gets darker. Auto exposure is restored when the page closes. |

### Keyboard Mode

| Key | Action |
| --- | --- |
| J / K | Jab / cross |
| U / I | Left / right hook |
| N / M | Left / right uppercut |
| S (hold) | Duck, and punch at the body |
| Space (hold) | Get up from the canvas |
| A / D (hold) | Slip left / right |

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- AUDIO -->
## Audio

Effects, crowd, announcer and music are files in `client/public/audio/`; anything missing falls back to the synthesizer in `client/src/audio/synth.ts`, and the announcer to the browser's speech. Sources are in `client/public/audio/CREDITS.md`.

* **Impacts** are layered from recorded glove and body takes and differ by punch, target, strength and block, so no two sound alike (`bank.ts`).
* **The body** (`body.ts`): panting follows stamina, a heartbeat follows health and drives the pulse at the edge of the picture, and a heavy head shot rings the ears while the whole mix goes dull and comes back.
* **The fighters** each have a voice of their own: effort on their punches, pain, the air going out on a body shot. The announcer calls both corners and the winner by name. `npm run gen:voices` and `npm run gen:audio` made them with ElevenLabs (key in `.env`, `ffmpeg` on the path); the first measures pitch and length and has speech recognition check that every take sounds like a boxer.
* **The room** reacts through `ui/announce.ts`: crowd swells, stamps with the referee's count, and ducks under big moments.
* Online, players hear a hit the moment they see it. Spectators get picture and sound together, 180 ms after the server sent them on any connection, so several screens in one room stay together. Everybody makes the same random choices.

Optionally, `npm run gen:audio` generates announcer lines and effects with the ElevenLabs API. Put `ELEVENLABS_API_KEY=...` in `.env` (see `.env.example`). It is never needed to play.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- DEVELOPMENT -->
## Development

### Checks

```sh
npm test          # Vitest: detection, dodging, match rules, bots, rooms, animation, condition
npm run typecheck # tsc for the client, server and shared code, then for worker/ with Workers types
```

### Evaluating Detection

```sh
npx tsx scripts/eval-strikes.ts --verbose   # strikes found, missed and false on every labelled recording
npx tsx scripts/eval-live.ts --verbose      # the owner's rounds through all of the game's tracking, names included
npx tsx scripts/sim-fights.ts               # win rates of stand-in players against every fighter and level
```

`/dev/track.html` on the dev server shows the camera, or a clip with `?replay=/__clips/<name>.mp4`, with every strike as it is seen. `/dev/anim.html` plays and films the animation clips, `/dev/feel.html` the effects. Recordings, labels and how to add your own are described in [FIXTURES.md](FIXTURES.md).

`npx tsx scripts/eval-aim.ts` prints how high and how far the fists of the labelled drills go, and how many are read as head or body correctly.

### Training The Strike Network

`assets/strike-net/train.py` holds the steps in its header: export pictures of the labelled clips and of the game's own fighters filmed as a webcam would see them, add the recordings that hold joints only, then train. `--cv` holds out every person in turn, `--final` writes `client/public/models/strike.bin`. `describe.ts` and `names.py` in the same folder train the naming of punches on the same data.

### Art Pipeline

Fighters, animations and arenas are built by scripts with Blender 4.5; each folder's main script names its one build command.

| Folder | Builds |
| --- | --- |
| `assets/blender/characters/` | `client/public/fighters/<id>.glb`, `arms.glb`, portraits |
| `assets/blender/anims/` | `anims.glb` and `client/src/scene/clips.json` |
| `assets/blender/arenas/` | `client/public/arenas/` with baked light and the crowd |

Sources and licences of everything borrowed are in the `CREDITS.md` next to each result. The design contract (roster, rig, clip names, budgets) is [docs/design.md](docs/design.md).

### Project Layout

```
client/src/tracking   camera, pose worker, strike detection, head, guard, arms in 3D
client/src/scene      stage, fighters, arms, arenas, effects
client/src/audio      sound engine, impacts, breath, heartbeat, ringing
client/src/practice   bots, their styles, practice and demo matches
client/src/ui         HUD, incoming punches, setup screens
client/src/views      player and spectator views, what a fist hits
client/dev            development pages, not in the build
shared                match rules, roster, wire format (client and server)
server, worker        Node server and Cloudflare Worker
scripts               evaluation, balance simulation, asset copying
assets/blender        sources of the art
tests                 unit and integration tests, labelled recordings
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- CONTRIBUTING -->
## Contributing

Contributions are welcome. If you have a suggestion, fork the repo and open a pull request, or open an issue with the tag "enhancement". Labelled recordings of real punches (see [FIXTURES.md](FIXTURES.md)) are especially useful. Read [mistakes.md](mistakes.md) before changing detection, rules, animation or art: it lists what was tried and why it failed.

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
3. Commit your Changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the Branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- LICENSE -->
## License

Distributed under the MIT License. See `LICENSE` for more information.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- CONTACT -->
## Contact

teddycitrus

Project Link: [https://github.com/teddycitrus/shadow-box](https://github.com/teddycitrus/shadow-box)

Live: [https://keyboard-warrior.johnmannul.workers.dev](https://keyboard-warrior.johnmannul.workers.dev)

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- MARKDOWN LINKS & BADGES -->
[contributors-shield]: https://img.shields.io/github/contributors/teddycitrus/shadow-box.svg?style=for-the-badge&cacheSeconds=60
[contributors-url]: https://github.com/teddycitrus/shadow-box/graphs/contributors
[forks-shield]: https://img.shields.io/github/forks/teddycitrus/shadow-box.svg?style=for-the-badge&cacheSeconds=60
[forks-url]: https://github.com/teddycitrus/shadow-box/network/members
[stars-shield]: https://img.shields.io/github/stars/teddycitrus/shadow-box.svg?style=for-the-badge&cacheSeconds=60
[stars-url]: https://github.com/teddycitrus/shadow-box/stargazers
[issues-shield]: https://img.shields.io/github/issues/teddycitrus/shadow-box.svg?style=for-the-badge&cacheSeconds=60
[issues-url]: https://github.com/teddycitrus/shadow-box/issues
[license-shield]: https://img.shields.io/badge/license-MIT-blue.svg?style=for-the-badge
[license-url]: https://github.com/teddycitrus/shadow-box/blob/master/LICENSE
