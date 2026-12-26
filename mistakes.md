# Mistakes, failed approaches and scrapped ideas

Read this before designing a feature or changing a threshold. Add an entry whenever something is tried and dropped, or turns out wrong. Each entry says what was tried, what happened (with the number that showed it) and the rule to follow from it.

## Tracking and detection

- **k-NN with a "none" class as the final judge of a punch.** In the recorded play session of 2026-11-18 the taught model rejected 134 motions that had already passed the travel and speed gate, against 54 punches it let through. The non-punch examples taught during calibration (wind-ups, fidgets, half reps) sit next to real fast punches in feature space, so real punches read as "none". Rule: a learned model may name a punch, it may not veto one.
- **Pose detection on the main thread, on the GPU that renders the game.** Same session: 33 to 49 ms per detection, 17 to 27 of 30 camera frames tracked, 40% of frame gaps over 60 ms (5% on 2026-11-14 with a lighter scene). A jab lasts 5 to 8 camera frames, so losing half of them loses the punch. Rule: measure tracking with the real scene rendering, never on an idle page.
- **MediaPipe GPU delegate in a Web Worker.** 47 ms against 29 ms per frame on the main thread on an Intel Arc 140V. Moving GPU work to another thread does not remove contention for the GPU.
- **World depth and the 3D elbow angle as features for fast punches.** MediaPipe gets them wrong too often when the wrist is blurred. On-screen motion is the reliable signal.
- **Tuning smoothing on time-warped clips only.** A smoothing change that scored better on sped-up replays scored clearly worse on the real teach session. Rule: simulated speed is a hint, real recordings decide.
- **Requiring the hand to settle for 350 ms after a punch.** It swallowed every quick second punch until the return logic was reworked.

## Aiming and rules

- **Head or body from fist height.** It depends on camera height and arm length, so the same punch flipped between targets.
- **Punches that fail silently.** Punches rejected for exhaustion, thrown at a protected opponent, or dodged showed nothing on screen, so they felt like random misses. Rule: every thrown punch shows what happened to it and why.
- **Draining stamina while guarding.** Camera players rest at guard, so they ended up exhausted for good.
