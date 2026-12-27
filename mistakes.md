# Mistakes, failed approaches and scrapped ideas

Read this before designing a feature or changing a threshold. Add an entry whenever something is tried and dropped, or turns out wrong. Each entry says what was tried, what happened (with the number that showed it) and the rule to follow from it.

## Tracking and detection

- **k-NN with a "none" class as the final judge of a punch.** In the recorded play session of 2026-11-18 the taught model rejected 134 motions that had already passed the travel and speed gate, against 54 punches it let through. The non-punch examples taught during calibration (wind-ups, fidgets, half reps) sit next to real fast punches in feature space, so real punches read as "none". Rule: a learned model may name a punch, it may not veto one.
- **Pose detection on the main thread, on the GPU that renders the game.** Same session: 33 to 49 ms per detection, 17 to 27 of 30 camera frames tracked, 40% of frame gaps over 60 ms (5% on 2026-11-14 with a lighter scene). A jab lasts 5 to 8 camera frames, so losing half of them loses the punch. Rule: measure tracking with the real scene rendering, never on an idle page.
- **MediaPipe GPU delegate in a Web Worker.** 47 ms against 29 ms per frame on the main thread on an Intel Arc 140V. Moving GPU work to another thread does not remove contention for the GPU.
- **World depth and the 3D elbow angle as features for fast punches.** MediaPipe gets them wrong too often when the wrist is blurred. On-screen motion is the reliable signal.
- **Tuning smoothing on time-warped clips only.** A smoothing change that scored better on sped-up replays scored clearly worse on the real teach session. Rule: simulated speed is a hint, real recordings decide.
- **Requiring the hand to settle for 350 ms after a punch.** It swallowed every quick second punch until the return logic was reworked.

- **Rules tuned on one player.** The stroke detector found 59 of 60 punches in the owner's recordings and looked finished. On seven strangers it found 65%, with 23 false strikes a minute. Rule: never call detection done on data from one person or one camera; hold out whole people.
- **Joints alone for punches at the lens.** From a tight guard the wrist moves 0.2 to 0.4 shoulder widths on screen while the fist doubles in size, and the shoulder width collapses to a third as the body turns. Rule: look at the picture around the player as well, and never rescale by the shoulder width of the current frame.
- **More threads for the pose model.** Four were no faster than two on the Core Ultra 7 (13.7 against 13.9 ms) and took cores from the game. The float model was 2.5 times slower than int8 with no visible gain.
- **Loading the threaded runtime in a module worker as it comes.** Its loader starts threads from what it thinks is its own address, which there is the worker module. It has to be told (see `pose-worker.ts`).
- **Posting every camera frame to the worker.** When the machine was busy the frames queued up and tracking ran 1.6 s behind. Rule: one frame in flight, and the newest one waits.
- **A personal teaching step.** Three minutes of drills before the first fight, and its examples then rejected real punches. Rule: no setup beyond standing in guard for a second.
- **Scoring punch names on whole punches.** 85% right when the full path is known, 69% at the moment the game names them. Waiting longer (120 ms) does not help: straights that swing across read as hooks. Rule: score every part at the moment and on the data it has in the game.
- **Quoting the network and the rules separately.** The README said 13 false strikes a minute on strangers; the two together, as in the game, made 47. Rule: measure the whole detector.
- **Depth of the wrist to tell a punch from a hand coming back.** The rebuilt depth separates them hardly better than a coin (0.57 where 0.5 is chance): a fast hand is blurred, and depth is the first thing lost. What helped: a strike in which the network sees next to nothing (under 0.15) is dropped, and no hand strikes twice within 220 ms. Together 12 to 36% fewer false strikes for one real punch in 251.
- **Naming punches with the strike network, or with a fit on real punches alone.** 65% and 70% against 66% for the rule. There are only 164 labelled ones; the 3,554 synthetic ones, whose names are certain, made the difference.
- **Starting the guard hold over for every bad picture.** At the distance the owner stands about one picture in five shows a hand or a shoulder in the wrong place, so holding still for 1.2 s in a row could take a minute, and one of three test people never got into a fight. Rule: judge a stretch of time as a whole. And test the whole way from a camera file (guard, warm-up, countdown, round), not only the parts.
- **Tuning on strangers and never labelling the player's own live rounds.** Half a night went into networks and rules measured on seven strangers. Twenty minutes of labelling the owner's last two rounds showed at once that five of eight false strikes in one of them were the same thing: hands that had rested low going back up into the guard, whose place the game knows from calibration. False strikes fell from 16 to 6 a minute on the round the rule had never seen, with every punch still found. A second look at what was left found hands at the waist that the camera could hardly make out; asking the network about those brought both rounds to 4 a minute. Rule: label the player's own recordings first, blind, tune on one and judge on the other.
- **Teaching the strike network the phases of a punch.** Extra outputs for winding up, coming back and the other hand's turn, with and without drawing more of those moments, alone and averaged with the old recipe: eleven combinations at eight thresholds, six people held out. All lie on one curve (about 85 of 98 punches at 50 to 55 false ones a minute while boxing). One of them looked good until it was averaged. Rule: the recipe is exhausted; only more real recordings, above all of the player at their own distance and in their own light, will move this.
- **Judging a new model by its average.** The first naming model scored 77% against 62% on strangers and would have made the game worse for its owner, who stands twice as close: straights read as hooks, 1 of 11 right on the only other person that close. The hint was that it suddenly called half of the owner's punches hooks. Rule: look at the scores of the people most like the player, and at what a model says about the player's own recordings, before shipping it.
- **Calling a punch off at the second look.** 80 ms after the detection there are one or two more pictures, but they separate real from false only moderately (0.81): dropping a fifth of the false ones cost 3 in 100 real ones.
- **Rules against counting one punch twice.** Watching the false strikes on video showed that most belong to a real punch: the same swing seen early and again, or the other hand. Asking the hand to come back first, or the network to prefer one hand, removed 1 to 4 a minute and lost 2 to 6 real punches. It needs a network that knows the phase of a punch.
- **Slip and duck as thresholds on a drifting neutral position.** Slips were ignored for 300 ms after any hand movement, because punching moves the head too. Rule: compare the head with where it was when the punch was aimed; nothing else matters.
- **Long jobs on a page of the dev server.** Any edit to an imported file reloads the page and starts the job over. Rule: bundle the page first and run the bundle.
- **Letting a refused download count.** Five test clips came from retrying after the site had answered 403. They were removed. Rule: when a site says no, leave the clip out.

## Aiming and rules

- **Head or body from raw fist height.** It depends on camera height and arm length, so the same punch flipped between targets. Measured against the player's own punches at the face it works (29 of 31 labelled drills). Rule: a height on camera means nothing without a reference from the same player in the same place.
- **A marker plus crouching to choose the target.** It was meant as the clear version of the above. The player who asked for clearer aiming found it "still really weird and confusing": it was a rule to learn, the fist on screen went somewhere else, and the ring that warned of punches looked like a second marker. Rule: the glove is the aim; if a rule about aiming needs explaining on screen, change the rule.
- **Learning the reference from whatever came first.** In the first live round the first three "punches" were the player reaching down to the laptop. Face height was off by 40 cm, and since later punches were only believed near the reference, it could never recover. Rule: samples for a calibration have to agree with each other, and there must be a way back.
- **Removing the camera's lean by turning or shearing the arm.** Large corrections spoiled the reach, and scaling height with reach turned depth noise into height noise (right hooks fell to the body). Rule: a plain shift of the height, learned from exactly the number the game decides on.
- **"Round 1" over the opponent's face while the clock ran.** Rule: announcements happen before the bell.
- **Punches that fail silently.** Punches rejected for exhaustion, thrown at a protected opponent, or dodged showed nothing on screen, so they felt like random misses. Rule: every thrown punch shows what happened to it and why.
- **Draining stamina while guarding.** Camera players rest at guard, so they ended up exhausted for good.
- **A resting guard that blocks, with opponents who ignore it.** They landed 0 to 7% of their punches and the player won everything. Rule: a stronger defense needs an answer from the opponents (going under a high guard, wearing it down) in the same change, and a run of `scripts/sim-fights.ts`.
- **Damage numbers from before punches were detected.** With nearly every punch counted, a fight lasted five seconds. Rule: rerun `scripts/sim-fights.ts` after any change to damage, stamina or bots.
- **Body hooks nobody could stop.** The simulation showed that a hook to the body could be neither dodged nor blocked. Rule: every punch needs an answer the player can do with their body; crouching behind the guard now covers both levels.
- **A resting stance that looks like a guard.** Some fighters stood with their gloves at the face while the rules said open. Rule: what the rules call open has to look open from the player's eye.

## Animation

- **Measuring the elbow against one fixed "down" direction.** A hand at the cheek lies almost exactly opposite to it, so the elbow plane was undefined in the most common pose and forearms twisted by up to 343 degrees on the way back to the guard. Rule: carry the reference along with the direction of the hand, so it is only undefined for a hand straight behind the back.
- **Trusting the bend direction of a straight mocap limb.** Knee swivel jumped from -31 to 57 degrees within three frames of a fall while the leg was nearly straight, and the calf jumped 30 cm. Rule: average swivel over time, weighted by how bent the limb is.
- **Setting a punch's speed only through the speed at the target.** The curve pushed all the travel into the last 60 ms, peaking at 12 to 13 m/s before contact. Rule: keys give the path, a separate clock gives the pace along it.
- **Capture data as it is for punches.** The CMU boxers throw from the waist, hands low, half a metre from any target. The trunk and hips are worth keeping, the arms are not. Rule: body from the take, hands keyed, feet planted.
- **Callbacks that read loop variables later.** Every guard loop ran on the last fighter's rhythm and had a seam of 4 to 7 cm. The contact sheets looked fine, the seam number did not. Rule: measure first against last frame for every loop.
- **Fixed blend times between clips.** 45 ms from a deep duck into a heavy hit moved the head 40 cm in two frames. Rule: the blend time grows with the distance between the poses. Random switching of moves in a test finds these jumps, watching single clips does not.
- **Pulling the glove onto the target with a weight that reaches 1 before impact.** The miss fell from 1 cm to 0.6 cm, but the glove arrived early and crept: 1.3 m/s at contact instead of 10. Rule: shift the whole path by what is missing at impact.
- **Planning feet by the ankle.** When the angle of the foot blended differently from its position, the toes went 0.8 cm through the floor. Rule: plan the ball of the foot, derive the ankle.
- **Driving a held pose from the global clock.** Entering a held duck jumped up to 30 cm to wherever the sway happened to be. Rule: a hold starts its own clock at zero.
- **A textbook stance with the gloves at the cheeks.** From the player's eye it covered up to 69% of the face, while the "closed" guard covered 55%, so nobody could tell open from guarding. Rule: gloves in front of the face mean a guard and nothing else. Idle, tired, hurt and wind-ups keep them under the chin, and tests measure both through the player's camera.
- **Gloves placed by joint angles alone.** Longer arms or a lower head opened a gap of several centimetres in a guard that was closed on the body it was drawn on. Rule: gloves near the face are placed relative to the face and to the line of sight.
- **Selling a body punch with a deep dip.** Wind-ups dropped the head by up to 41 cm and moved it 41 cm sideways, which read as a duck or a slip the rules did not know about. Rule: head within 0.2 m of the stance while punching; shoulder, hip, elbow and glove show the punch.

- **Playing a punch animation for a detected punch.** Twenty drawn paths with variants and jitter still read as "the exact same punch over and over", because none of them was the player's own movement. Rule: whatever the player's body does is shown as it is; the game may complete a movement the camera missed, never replace it.
- **Hanging a new movement on a correction that comes in late.** A person's swing was added inside the step that steers the glove to its target, which only starts partway through a punch: the glove jumped 13 cm in 5 ms. The pictures looked fine, the comparison with the plain clip did not. Rule: anything that shapes a whole motion starts at zero with the motion, and is measured against the motion without it.
- **Drawing the hands wherever the camera sees them.** At rest the tracked wrist moves 2 to 3 cm between two pictures and up to 19, so the gloves never held still, and arms stretched and folded in ways no arm can. The player called it choppy and unnatural. Rule: the camera decides what the arm is meant to do, a model of an arm decides how it looks doing it.
- **An elbow made of two meshes pushed into each other.** Rounded caps, matched colours and matched textures still showed a seam. Rule: skin that bends is one mesh with weights; forearm twist is spread over several joints.
- **View smoothing tuned at 30 pictures a second.** The webcam delivered 20. The view carried on for 26 ms, stopped, and jumped at the next picture: kinks of 17 mm per frame, 3 mm after adapting to the real rate. Rule: measure the camera rate and test at 15, 20 and 30.
- **A guard on screen that the rules did not know.** Resting hands counted as a guard 31 to 52% of the time and flickered. Rule: picture and rules ask the same question in the same place.
- **A forearm model that runs on past the elbow.** Fine while the arm was stretched, a stump as soon as real bent arms were shown. Rule: look at every model in poses the player can take, not only in the ones an animator chose.

## Arenas

- **Boxes, cylinders and capsule people under live lights.** Read as a tech demo at any light setting. Rule: a place needs scanned or modelled clutter, baked bounce light and people with faces; spend triangles on what stands behind the opponent.
- **Rendering spectators with one bright front light.** 190 W clipped the light pass, so every face in the crowd was flat and 126 frames had to be rendered again at 78 W. Rule: check the histogram of one person before starting an hour of renders.
- **MakeHuman outfits as they come.** Eight of twelve are the same blue shirt and several print a logo; the stands looked like a staff outing. Shirts are now grey with a tint mask and each seat picks a colour.
- **Only two standing frames for the standing crowd.** On the rooftop all ninety people filmed with a phone in the same pose. Rule: every group needs at least two calm poses of its own.
- **Ring lights as narrow spots aimed at the centre.** The canvas was right but ropes, pads and crew at the edge went black, and exposing for the canvas (mean 2.8, wanted 0.92) crushed the stands to 0.003. A soft box over the whole ring plus weaker spots fixed it. Exposure is now set from the canvas in `lib.py`.
- **Shadow as a plain multiplier on baked light.** Fighters cast dark shadows inside areas that were already in shade. The lightmap is now cut down to the room's remaining light, so a shadow only shows where there was light to block.
- **A closed gym ceiling at 4.6 m.** The director's overhead camera sits at 7.2 m, above it. Rule: check every camera in `views/cameras.ts` against the geometry; the gym got a roof lantern over the ring.
- **Uniform crowd phones, halos and light shafts at full strength.** Each looked good alone and burned out the picture together. Rule: tune additive layers last, all switched on.
- **Features keyed on glTF material names.** Blender exported `roof.001`, so the wet floor, LED scroll, neon flicker and light shafts silently never ran, and I tuned their strength for an hour against plain quads. Rule: strip number suffixes, and check one moving feature per material before tuning looks.
- **Animating by `time * speed` when speed changes.** Crowd spotlights would have jumped across the stands at every big hit. Rule: add up `dt * speed`.
- **Bakes at 64 samples and 2048 px on 3 busy threads.** 40 minutes per arena. 16 to 32 samples with the denoiser look the same outside thin, brightly lit things such as ropes.
- **Soft shadows from a wide radius.** three's PCF takes five dithered taps, so 6 texels (5 cm) of radius drew a dotted weave on skin at every soft shadow edge. It looks like self-shadow acne but `normalBias` did nothing for it. Rule: keep `shadow.radius` at one texel and get softness from the texel size (512 map, 8 mm on the fighters).
- **Decimating a scanned prop without looking at it.** The gym clock, right behind the opponent's head, had collapsed into a holed hexagon showing the prop atlas. Rule: shoot a close-up of every prop near the middle of the player's view.

## Feel

- **Antialiasing the canvas as well as the render target.** With a multisampled target the canvas only ever receives one full-screen quad, yet `antialias: true` on it added about 1 ms a frame at 1080p on the Arc 140V. Turning it off paid for the whole effects pass.
- **Switching effects on with uniforms inside one big shader.** Direct3D flattens such ifs and runs both sides, so an idle frame paid for all 18 texture reads (0.9 ms). Rule: one compiled variant per level of effects (calm 0.33 ms, worn 0.60 ms, battered 1.0 ms), compiled at start and not during the first hard hit.
- **Clearing a render target to a colour with alpha 0.** three multiplies the clear colour by its alpha, so the neutral (0.5, 0.5) of the lens drops became 0 and the whole picture slid by 6% whenever a drop was visible. Rule: clear with alpha 1 and store the cover inverted.
- **A white-out mixed toward white.** It looked like fog. Raising the exposure before clipping reads as a flash. At most one a second, because quick repeats are dangerous for some people.
- **Double vision and smear over the whole picture.** For half a second after a stagger the opponent could not be read. Rule: the middle of the view stays nearly sharp, everything else may swim.
- **First-person fists aimed at fixed points of the picture.** The camera looks slightly down, so punches to the head landed on the chest. Rule: aim at a point in the world and follow it while the punch is under way.
- **Judging the mix by peak level.** The first impact mix had 90% of its energy under 150 Hz and hit the limiter on a light jab, so light and hard punches were equally loud and small speakers played next to nothing. Rule: compare loudness above 200 Hz, and keep a tap at least 8 dB under the hardest punch.

## Tools

- **A linked `node_modules` in a temporary worktree.** `git worktree remove --force` followed the link and emptied the real folder. Rule: install in the copy, or remove the link itself first.

- **A step without a way out.** The warm-up hid every button until three punches agreed, so an unlucky camera angle meant a reload; and a reference taken from a bad guess could never be corrected again. Rule: for every state ask how the player leaves it when nothing works, and never treat a guess like a measurement.
- **Animating a blur on the big lettering.** "Round 1" and "Fight!" flew in with a 14 px blur at 2.6 times their size: 50 to 80 ms a frame, half a dozen times, right when the first punch is thrown. Rule: animate position and opacity only.
- **First use during the fight.** Compiled shaders still cost 40 ms on their first draw, and building the sound took 117 ms at the bell. Rule: draw every effect and every kind of lettering once while loading, and look for frames over 40 ms in a whole recorded round, not at the average.
- **Measuring the player before they stand still.** The arm solver kept the body size from while they walked up to the camera; the warm-up then took up to 8 seconds longer. Rule: start measuring when the guard is held.

## Online

- **Reviewing only the path that was being worked on.** Dozens of checks of camera and practice, and the online lobby was only ever tested with two separate browser profiles. A second window of the same browser took over the first one's seat, a line that died without hanging up left the other player boxing a statue, a reconnect counted as agreeing to the next rematch, and a player who stood still started the fight without a guard. Rule: after a big change, read every way into and out of a fight, and write the failing test before the fix.
- **A fake that is not broken enough.** The first check of a dead line still let new connections through and passed without testing anything. Rule: see the check fail, or see the thing it checks for on screen, before believing it.
- **Help text that outlives the feature.** How to play explained the target marker for hours after it was gone. Rule: removing a feature includes searching for its name in every text the player can read.

## Voices

- **Trusting a prompt for a voice.** Asked for the grunt of a giant with a deep bass, the generator gave 300 Hz; five of eight fighters were heard as laughing, one said "Hello". Nobody can check a hundred takes by ear at night. Rule: measure pitch and length, let speech recognition say what it hears with real pauses in between, make the bad ones again, and leave out what still fails.
- **An invented name that sounds like a real one.** The announcer's "Connor Byrne" was understood as a real boxer. Rule: listen back to every name.
- **Measuring sound at time zero.** An offline render that starts a punch on its first sample came out 15 dB too quiet, and the voices looked far too loud. Rule: start the clock, then play.

## Fighter models

- **WebP and masks in the alpha channel.** The first glove maps kept the tint mask in alpha down to 0. WebP throws away the colour of fully clear texels, so black palms came back as blocks. Rule: keep a mask in alpha at 0.2 or above and rescale it in the shader.
- **MakeHuman's mouth helpers as teeth.** The upper arch sits behind the upper lip, so an open mouth showed only lower teeth, and a scalloped gum line read as fangs. Rule: look at every morph from the front, and move the arches until both rows show.
- **Kit laid over skin.** Skin kept 5 cm inside the glove cuff and the boot came through as soon as a wrist or an ankle bent. Rule: delete skin to within 3 cm of the edge of what covers it, and measure the limb before sizing a cuff.
- **Short hair from cellular noise.** Shells made of round cells looked like lizard skin at 0.6 m. Drawing 30 000 short strokes that follow the hair's growth into the shell texture fixed it.
- **Few, wide beard cards.** 17 mm cards with a straight root edge looked like stuck-on leaves. Rule: narrow cards (about 10 mm), ragged roots, twice as many with one segment each, over painted stubble in three tones.
- **Eyebrows as cards.** Rectangular ends showed at any width. Painted strokes hold up at 1 m; only the two bushy fighters keep cards.
- **Smoothing a garment after cutting it.** Necklines came out as a zigzag. Splitting triangles along the cut and straightening the cut's formula did not help; the smoothing pass was sliding the edge vertices sideways. Rule: after a cut, move cloth only along its normals.
- **Blender calls on worker threads.** Drawing text from a painter that runs in a thread pool crashed Blender with an access violation. Rule: make every Blender datablock before the threads start.
- **Strong brow targets on an East Asian face.** Angled brows, fuller lips and rounder cheeks together turned Tanaka into a caricature. Rule: check every face for stereotypes before polishing it; his is built on bone (cheek, jaw, nose bridge) with flat brows.
- **Bones turned to fit each body.** Hands and feet were 6 to 13 degrees off when shared clips played, because every fighter's rest pose was fitted on its own. Rule: hand, foot, ball and head bones copy their rest orientation from the base rig (`rest.json`).
- **Tools and assets in the temp folder.** Windows cleaned out files with old dates after the laptop woke, including Blender's own Python library, in the middle of a build. Rule: unpack with fresh dates (`unzip -DD`) or outside the temp folder.
