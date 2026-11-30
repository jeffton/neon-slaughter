# Native fighter motion and LOD

```sh
npm --prefix qa ci
npm --prefix qa exec playwright install chromium ffmpeg
QA_VIDEO=1 node qa/fighter-native.mjs SOURCE EVIDENCE
```

`SOURCE` is a clean game checkout with its root dependencies installed. `EVIDENCE` must be a fresh directory outside the source checkout. Run the same harness against both revisions one at a time under comparable host load. `QA_FIGHTER_LAYOUT=desktop|mobile` selects one layout. `CHROME_BIN` selects a system Chrome. `QA_FIGHTER_PREVIEW=1` allows an uncommitted preview; do not use it for release evidence.

Two Chromium contexts enter a real loopback match through Play. The fixture fixes the Dispatch camera and actor positions; it does not change movement, animation, gameplay ticks or weapon logic. Native keyboard and Chromium touch separately drive forward/backward movement, both strafes and a jump. The receipt records authoritative snapshots and the actual remote scene's poses and leg quaternions. The baseline has no appearance field; builds with a roster exercise each look and check near/far geometry from the portrait viewer. Draw calls, triangles and frame intervals describe SwiftShader on the test host, not a phone or GPU.

The receipt identifies the source revision and hashes the Vite output with the read-only pose observer installed. The observer is inactive during draw/interval samples. A label on the loaded rig confirms which model traversed the production scene. Motion PNGs come from exact rendered frames inside the movement and airborne phases; `QA_VIDEO=1` retains the primary viewer's WebM.

The portrait impairment pass delays the viewer's incoming snapshots and outgoing neutral inputs by 90 ms each way and drops every fifth such message. It shows remote travel without a new connection, not smoothness or impaired actor controls. This is not TCP packet loss. For kernel-level impairment, run the existing `bash qa/impaired-link.sh` from each source revision with its QA dependencies installed; this uses a private network namespace, actual jitter/loss and TCP retransmissions.
