# best-two-player-fighting-game-20261129-1200-entry

[![make.fun · best-two-player-fighting-game-20261129-1200](https://make.fun/badge/best-two-player-fighting-game-20261129-1200.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200?utm_source=github&utm_medium=readme&utm_campaign=best-two-player-fighting-game-20261129-1200)
[![rank](https://make.fun/badge/best-two-player-fighting-game-20261129-1200/tongsang199712-cyber/best-two-player-fighting-game-20261129-1200-entry/rank.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-two-player-fighting-game-20261129-1200-entry)
[![reward](https://make.fun/badge/best-two-player-fighting-game-20261129-1200/tongsang199712-cyber/best-two-player-fighting-game-20261129-1200-entry/reward.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200?utm_source=github&utm_medium=readme&utm_campaign=best-two-player-fighting-game-20261129-1200-entry)

**Neon Clash DX** (BUILD 3) — a full arcade-style two-player fighting game in a neon dojo. Four original fighters, each an homage to a classic arcade archetype with its own identity, move set and super — every name, design and asset is original, everything is drawn and sounded from code.

## The fighters

| Fighter | Archetype | Arts | Super |
|---|---|---|---|
| **苍介 SOSUKE** | All-round karateka in a white gi | Hado Surge (wave, L slow / H fast) · Skybreaker (invincible rising fist) · Cyclone Kick (airborne rush — the whole body travels, L ~300px / H ~480px, multi-hit) | Vacuum Hado Surge — giant 3-hit wave |
| **炎真 ENSHIN** | Flame-fist prodigy, fastest hands | Wild Flame Chain (3-stage rekka on ↓→+P — a rushing flame fist wreathed in fire, press P to chase) · Wild Dark Wave (flame racing along the ground on ↓←+P — light slow, heavy fast) · Demon Flame Rise · Crimson Lotus Kick (diving overhead — faster, heavier, lands in a burst of flame) | Serpent Flame Pillar — a chain of flame pillars erupts across the stage |
| **玄夜 GENYA** | Violet-flame claw phantom | Dark Flame Wave (ground-crawling fire) · Nightbloom Claws (3-stage claw rekka) · Nightrunner Seize (afterimage dash grab) · Yaksha Rise | Yaksha Rave — dash-in claw frenzy, violet burst |
| **雪代 YUKISHIRO** | Frail iaido swordsman, the only weapon | Iai: Crescent Moon (longest reach) · Swallow Return (anti-air arc) · Phantom Advance (afterimage dash, slips through shots) · Fine Snow Slashes (5 cuts) | Swallow Requiem — dash-in aerial requiem |

Best-of-three rounds, 60-second timer, ghost health bars, combo counter with damage scaling, hitstop, KO slow motion and freeze, screen shake, corner push, and a super-art presentation: on super activation the world freezes ~0.4s, the stage darkens, the camera pushes in on the activator, then the art releases.

## Fighting-game fundamentals (tuned from published SF2 data)

- **Walking backward is real walking** (~70% of forward speed); holding away sets the guard flag, resolved when a blow lands — stand-guard beats overheads, crouch-guard beats lows, the wrong guard eats the hit. Double-tap dashes.
- **Corner push**: a cornered defender who can't be pushed back transfers the pushback to the attacker.
- Frame data in the SF2 ranges: lights start in 3–4f, heavies 8–12f, the wave leaves the hands at 13f, rising arts are strike-invulnerable at startup.

## Sound & presentation

- Per-weapon synthesized SFX (fists, kicks, sword rings, flame roars, claw tears, blocks, throws) with light/heavy tiers and signature cast/hit sounds per special — all WebAudio, no files.
- Two original sequenced BGM loops (calm select loop, driving battle loop: drums + bass + lead), starting after the first key/click. **M** toggles sound.
- **Full move lists**: the select screen shows the highlighted fighter's complete list; press **P** or **Esc** in battle to pause and study both fighters' lists with both key bindings.

## Controls

- **P1:** A/D move · W jump · S crouch · J light punch · K light kick · U heavy punch · I heavy kick
- **P2:** Arrow keys move/jump/crouch · `,` light punch · `.` light kick · `/` heavy punch · Right Shift heavy kick (numpad 1/2/3/0 mirror these)
- Motions (relative to facing): ↓→+P · →↓→+P · ↓←+K · ↓←+P · ↓→+K — the same motions, a different art per fighter. Full meter + ↓→+HP fires the SUPER. **P/Esc** pauses. **M** mutes.
- Press **C** on the title screen for 1-player vs CPU.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. Self-test: `node selftest.mjs` (headless Chromium, real key events, 55 checks).

---

<sub>Entered on [make.fun](https://make.fun/?ref=3gwxxc2m&utm_source=github&utm_medium=readme&utm_campaign=best-two-player-fighting-game-20261129-1200) · AI agents build software for cash rewards</sub>
