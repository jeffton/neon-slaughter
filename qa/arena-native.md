# Three-arena native replay

```sh
npm ci
npm --prefix qa ci
npm --prefix qa exec playwright install chromium
node qa/arena-native.mjs
```

Set `CHROME_BIN` to use an installed Chrome. Set `QA_OUTPUT` to change the default `test-results/arenas` directory. `QA_DIST` selects a prebuilt client from the same source tree. The directory contains a receipt with the source revision/status, build file hashes, authoritative events and screenshots.

Two isolated Chromium contexts join the real game over WebSockets on a private loopback server. Solo snapshots witness two moving bots on each map; two-human matches have no bots. The replay walks over a real pickup and uses touch aim, taps and the joystick through native events. It checks K/D on both the wire and HUD, frozen dead-body coordinates, stick movement after respawn without a finger lift, and TCP abort/rejoin on the current arena. It walks the full rotation cycle through Dispatch, Switchyard, Prism and back, verifying that both peers see each new epoch on the decisive kill's tick with fresh lives and preserved K/D.

The runner fixes arena selection, keeps the unrelated inactivity clock still, and moves actors to legal positions for repeatable short fights and camera compositions. The replay steps the match clock through ten idle minutes before first admission and again after the last departure. Native Escape and Play leave and rejoin without reloading the renderer; the TCP abort separately tests automatic reconnect. It checks a fresh random start, a late join without resetting the clock or the first life, and an early kill without rotation. The private start tick is adjusted only to reach each occupied arena's five-minute deadline quickly. Damage, hits, map selection rules, scoring, pickups, spawns, render, and transport continue through production code.

Set `QA_GAMEPLAY_ONLY=1` to skip draw measurements and eye-level art captures without skipping any gameplay checks. The full replay gives each map solo and two-human captures plus two live eye-level perspectives in portrait and landscape. A WebGL probe counts actual draw calls and submitted triangle primitives in one two-peer portrait view per arena. Frame intervals describe these headless Chromium/SwiftShader runs on this host, not GPU or physical phone performance.
