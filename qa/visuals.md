# NEON SLAUGHTER visual evidence

Run both gates against the same exact build:

```sh
QA_OUTPUT=test-results/neon-native npm --prefix qa run native
QA_PRESENTATION_ONLY=1 QA_OUTPUT=test-results/neon-screens npm --prefix qa run native
QA_MOTION_ONLY=1 QA_VIDEO=1 QA_OUTPUT=test-results/neon-motion npm --prefix qa run native
QA_VISUALS=1 QA_VIDEO=1 QA_OUTPUT=test-results/neon-visual npm --prefix qa run native
```

For a matching comparison against an older title, set `QA_DIST` to its build and choose `QA_PRESENTATION=arc-spool` or `QA_PRESENTATION=bruiseworks`. Use `QA_VISUAL_POSES=1` with `QA_VISUALS=1` for desktop and mobile matched human poses at 2 m, solo bot, and menu. `QA_WEAPON_POSES=1` with `QA_VISUALS=1` captures all four local and remote weapons at rest at 2 m; use `QA_WEAPON=stitch|fan|lance|orb` for one weapon. Optional `CHROME_BIN` selects a local Chrome executable.

The two-duelist fixtures supply fixed spawns and a starting weapon using the production Game, then use real browser inputs, authoritative snapshots, real damage/death/respawn, and ordinary rendering. Review the paired videos before accepting visual quality. The first-person canvas measurement is taken when the local health changes and verifies directional ink placement and empty center; it does not by itself prove how the composite looks. Isolated WebAudio observation logs actual non-silent decoded asset starts per cue, not speaker output or subjective quality. `native.json` identifies source and exact hashed built assets. The independent full native gate also tests actual pickup timing, neutral/modal controls, touch, peer continuity, impairment and recovery.
