# Game design contract

Shared decisions for detection, rules, fighters, animation, arenas and feel. Read `mistakes.md` first. Change this file when a decision changes.

## Principles

1. **What you throw always counts.** A strike the camera saw is never dropped because a model was unsure of its name. Uncertain strikes are named as the closest punch.
2. **What you see is what you get.** A punch is judged against the defense that was visible on the attacker's screen when it was thrown. No dice rolls, no hidden state.
3. **Every outcome explains itself.** Hit, blocked, ducked, slipped, down: each has its own animation, sound and short word at the contact point.
4. **Tracking owns the frame budget.** Rendering must leave the pose tracker enough time to see every camera frame on an Intel Arc 140V laptop on battery.

## Aim

- The gloves follow the player's hands all the time, also when they only float about. A steady filter takes out the shaking, never the movement. No recorded punch plays for a player with a camera.
- In the rules every hand that is neither out nor hanging at the waist is a guard; nobody has to hold a textbook one.
- An arm on screen has bones of fixed length and human joint limits, whatever the tracker says. The body steps in for what the arm cannot reach.
- A fist hits what it goes at: high the head, low the body. Nothing else decides the target, and no marker is needed to explain it.
- An opponent who stands still is always met, however wide the punch. One who has slipped or ducked is met where the head is now, not where it was.
- Heights are measured against the player's own punches at the face, taken during the warm-up.

## Defense table

| Defense | Stops | Beaten by |
| --- | --- | --- |
| High guard, held whenever no arm is out | every head punch (20% chip, stamina cost) | body punches, and punches timed with one's own |
| Crouched guard | every punch (20% chip, 1.6 times the stamina cost) | running out of stamina |
| Low guard (bot fighters only) | every body punch (20% chip) | head punches |
| Duck | head jab, cross and hooks | uppercuts, body punches |
| Slip left or right | jab, cross and uppercuts, head or body, from either hand | hooks |

- A dodge is an event with a minimum active time: once the head moves it counts at once and stays active at least 350 ms, longer while held.
- A dodge that beats a punch opens a counter window (900 ms): the next punch that lands deals x1.5.
- A gassed fighter still throws and lands. Punches are slower to watch and weaker, never refused.

## Punch timeline

- `t0` strike detected (during extension, before full reach). `t0 + travel` impact. Travel by kind: jab 130 ms, cross 140, hook and uppercut 160; 170 ms more between two camera players. The defender is warned when the hand leaves, not when the punch has its name; that is 100 ms more to react in.
- Bot punches have a wind-up before `t0` that differs by fighter and punch, readable from the body.
- Measured in practice on a recorded round of the owner (23 punches that took health), from the camera frame that showed the punch, medians: heard after 171 ms, result on screen after 195 ms. The glove is then 0.21 m from the middle of the head.

## Fighters

Eight original fighters. No real person's likeness, name or trademark. Each differs in body, face, hair, kit, stance, guard, punch variants, defense habits, taunt, intro and victory.

| id | Name | Read |
| --- | --- | --- |
| `ortega` | Rafael Ortega | Compact Mexican pressure fighter, thick neck, moustache, green and white trunks. Crowds you, lives on body hooks. |
| `volkov` | Dmitri Volkov | Two metre heavyweight, pale, shaved head, full beard, black and red trunks. Upright, long jab, slow heavy cross. |
| `reed` | Marcus Reed | Lean Black American counter-puncher, short fade, black and gold trunks. Low lead hand, shoulder roll, slips everything. |
| `tanaka` | Kenji Tanaka | Small, fast Japanese flyweight, bleached hair, white and blue trunks. Peek-a-boo guard, constant bounce, flurries. |
| `moretti` | Sal Moretti | Heavy-bellied old-school brawler, hairy chest, big moustache, high burgundy trunks. Wide looping hooks, drops his hands. |
| `okafor` | Amara Okafor | Tall Nigerian champion, woman, braided hair tied back, athletic, purple and orange top and trunks. Perfect form, sharp combinations. |
| `byrne` | Connor Byrne | Wiry Irish southpaw, red hair and beard, tattoos, freckles, emerald trunks. Awkward angles, overhand left, taunts. |
| `cutler` | Walt Cutler | Sixty-year-old veteran, grey beard, scarred brows, faded grey sweat shorts and tank top. Minimal movement, perfect timing, uppercuts. |

## Rig

- MPFB2 "game_engine" rig, fingers merged into the hands: `Root pelvis spine_01 spine_02 spine_03 neck_01 head clavicle_l/r upperarm_l/r lowerarm_l/r hand_l/r thigh_l/r calf_l/r foot_l/r ball_l/r`. `_l` is the fighter's own left.
- Metres, y up in the GLB, facing +z, feet at y = 0, rest pose as MPFB exports it.
- Morph targets on the head: `mouthOpen`, `blink`, `pain`, `snarl`, `smile`, `swellL`, `swellR`.
- One GLB per fighter: `client/public/fighters/<id>.glb`. Shared clips: `client/public/fighters/anims.glb`.

## Clip names

`<group>_<name>_<variant>`: a letter per variant, `ortega` and so on for clips only one fighter uses. Punch clips carry their impact time in `client/src/scene/clips.json` (`impact`, seconds from the start), along with `loop`, `group` and `fighters`.

- `idle_*` one guard loop per fighter, `tired_a/b/c`, `hurt_a/b`
- `jab_head`, `jab_body`, `cross_head`, `cross_body`, `lhook_head`, `lhook_body`, `rhook_head`, `rhook_body`, `lupper_head`, `rupper_head`, `lupper_body`, `rupper_body`: at least three variants for head punches, two for body
- `guard_high_a/b/c`, `guard_low_a/b`, `blockhit_l/r/body`, `duck_a/b/c`, `slipl_a/b/c`, `slipr_a/b/c`
- `hit_head_l/r` light and heavy, `hit_upper`, `hit_body_l/r`, `hit_body_heavy`, `stagger_a/b/c`
- `ko_back`, `ko_front`, `ko_knees`, `ko_spin`, `down_back`, `down_front`, `getup_back`, `getup_front`
- `taunt_<id>`, `intro_<id>`, `win_<id>`, `lose_a/b`

## Arenas

- `grand`: championship arena, packed crowd, lighting rig, big screens.
- `gym`: old brick boxing gym, heavy bags, posters, daylight through high windows. Practice default.
- `rooftop`: city rooftop at night, neon signs, string lights, rain-wet floor.

Static geometry with baked light, one draw call per material where possible.

## Budgets

| Thing | Limit |
| --- | --- |
| Fighter | 30k triangles, 3 materials, 2048 px textures (WebP or KTX2), 5 MB |
| Arena | 120k triangles visible, 60 draw calls, 12 MB |
| Clips file | 3 MB |
| GPU time for a frame at 1080p on the Arc 140V | 7 ms |

## Condition

Health and stamina drive one `Condition` value set (0 to 1 each): `hurt`, `tired`, `dazed`. Picture, sound, first-person arms and fighter animation all read the same values.
