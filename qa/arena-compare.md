# Native arena visual A/B

Build both revisions from clean checkouts. Run this script from a checkout with the QA dependencies installed:

```sh
node qa/arena-compare.mjs SOURCE DIST EVIDENCE qa/arena-compare-poses.json
```

Use `qa/fixture-light-poses.json` for the Dispatch gallery, Switchyard platform and Prism soffit. The Dispatch pose matches the gallery lighting issue; its idle peer is outside the camera.

`SOURCE` supplies the real map and WebSocket server; `DIST` is its built client. Run baseline and candidate sequentially with the same browser, CPU affinity, and pose file. The receipt contains the source revision, build hashes, renderer, camera poses, submitted draw calls/triangles, and frame interval distributions. SwiftShader timings compare software runs on this host, not GPU or device performance.

Two separate browser contexts connect to a private loopback match for each pose and orientation. The fixture places them at standable positions on join and records the normal player camera, opponent, and HUD. The desktop camera enters through the game's controller menu path without pointer lock. Designated portrait views fire a native tap and record the authoritative hit, victim health, and post-hit HUD, not the timing of transient splat effects. The replay in `arena-native.mjs` separately validates bots, pickups, score, respawn, held joystick, arena rotation, and reconnect. For release evidence, match the complete `dist` hashes in both receipts and the pose file hash across both comparison runs.
