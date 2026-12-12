# Native browser regression

```sh
npm ci
npm --prefix qa ci
npm --prefix qa exec playwright install chromium
npm --prefix qa run native
```

Set `CHROME_BIN` to use an already installed Chrome instead of downloading Chromium. Set `QA_VIDEO=1` to retain WebM videos; install Playwright's `ffmpeg` if the local cache does not already have it: `npm --prefix qa exec playwright install ffmpeg`. `QA_OUTPUT` defaults to `test-results/native`; use a fresh directory per revision. `QA_DIST` can point to an existing Vite build from the same checkout. `QA_ART_ONLY=1` runs the first-person art route; `QA_COMBAT_ONLY=1` runs just the deterministic two-peer fight. For example:

```sh
QA_ART_ONLY=1 QA_VIDEO=1 QA_OUTPUT=test-results/arena npm --prefix qa run native
```

Use `QA_PRESENTATION_ONLY=1` for start, gameplay and desktop resume captures, including separate 320×568 portrait and 568×320 landscape emulations. Use `QA_MOTION_ONLY=1 QA_VIDEO=1` for the in-game weapon motion and local death-blink fixture (`QA_BOB_ONLY=1` skips the blink fixture). The default presentation is NEON SLAUGHTER; a previous comparison build can opt into `QA_PRESENTATION=bruiseworks` or `QA_PRESENTATION=arc-spool`.

Use `QA_AWAY_ONLY=1` to exercise the inactivity timeout through two native browser sessions. Only the private server's idle clock is advanced; the real tick and socket traffic continue normally. Use `QA_CORPSE_ONLY=1 QA_VIDEO=1` for human and loader collapse footage from real renderer views, alongside the authoritative old-life and spawn timeline.

Arena-specific seeded fixtures explicitly use the original Dispatch map (`Game({ random: () => 0 })`) when a test depends on its geometry; generic behavior tests use the active map. `node scripts/profile-simulation.js [human-count ...]` profiles Dispatch, Switchyard and Prism separately (default: 6 and 8 humans firing) and prints the map on each result row.

Every server binds an ephemeral loopback port and uses the production HTTP and WebSocket code. Browser contexts have independent storage and connections. The default match covers the title screen, choosing and saving a display name, solo bots, peer arrival, pointer lock, keyboard and mouse, controller, touch, viewport changes, frame loss/delay/reconnect and leaving the match. A separate match uses two known spawns in the real arena to make the pickup, hit, frag, score and respawn repeatable. It doesn't change movement, damage, pickup timing, rendering, or match transport. The art route uses fixed initial spawn points, then real pointer/keyboard input through the underpass and both office exits.

## Prism spawn and circulation

Run `node qa/prism-playability.mjs /path/to/baseline /path/to/candidate` from the checkout containing the script. It accepts any number of checkouts (default `.`), hashes the simulation sources, and writes one JSON array. No browser, dependencies, network, or deployed match needed.

The local server replays 30 seconds from each spawn order at four fixed bot clock phases, with the original two Loaders. The human idles, runs a shortest-path side-pad circuit, or follows that same circuit while returning fire at a visible opponent. All damage comes from the game’s normal weapon simulation. `deadBefore2` and `deadBefore4` report deaths and eligible lives (the life must start with the full observation window remaining); `loopCount` counts adjacent sub-four-second deaths in the same replay. Orb impacts are recorded separately from hitscan origins; they do not count toward range or elevated-origin metrics. The movement and aim policies are controls for comparisons, not estimates of player skill.

The isolated probes place a stationary opponent at sampled platform, mid-flank, end-gallery, and weapon-pad points and fire a real Stitch round at the spawn. Side and end comparisons use the same grid on both layouts and skip obstructed locations. The 4/6/8-human runs use normal sequential admission and route players simultaneously to all three weapon pads without firing. Every directed graph link is walked with game collision and no jumping, and each of the four physical staircases is checked for a usable ascent and descent. Multiple open movement bearings indicate initial movement options, not independent exits.

## Controller and touch feedback

After `npm run build`, run `node qa/gamepad.mjs` for lifecycle, mixed input, aim and vibration cancellation, then `node qa/haptics.mjs` for a native Chromium and WebKit match against a local WebSocket peer. The latter records screenshots under `QA_OUTPUT` (default `test-results/haptics`). It uses a simulated standard pad at slot 2 alongside an idle pad, a real browser touch and keyboard, and records the browser vibration calls, not physical motor output. `QA_DIST` selects a build; `QA_EXPECT_BASELINE=1` reproduces the visible touch controls and missing feedback on `5b12307`.

## Jump input

Run `QA_DIST=dist QA_VIDEO=1 node qa/jump.mjs` for real Chromium keyboard and CDP-touch input plus a simulated standard gamepad. The local match records every authoritative takeoff and landing and all outgoing browser jump pulses. It covers a single Space release, held and repeated Space, actual blur/refocus while held, touch cancel and fresh presses. The two between-sample cases pause only the browser clock to prove the trusted events happened without a gameplay send in between. Use `QA_JUMP_CASE=single` to reproduce the old runaway jump; `QA_JUMP_ENGINE=webkit` runs just the independent WPE keyboard check by default (same local WPE paths as below).

## First-person hands

`QA_DIST=dist QA_VIDEO=1 node qa/hands.mjs` captures the four foreground weapons in 393×695 portrait and 695×393 landscape (DPR 3), in open space and next to a wall. It uses real touch fire and verifies the authoritative shot and rendered recoil; `after-tap` stills may be after recoil has settled, so use the WebMs for peak motion. Open-lane samples also drive actual touch walking in Chromium or keyboard walking in WebKit. `QA_HANDS_CASE` selects one of `portrait-open`, `portrait-wall`, `landscape-open`, `landscape-wall`; `QA_HANDS_WEAPON` selects one weapon. Set `QA_HANDS_ENGINE=webkit` for WebKit, with `QA_WEBKIT_ROOT` and `QA_WEBKIT_COMPAT` for an existing compatible WPE installation, when needed.

The isolated `QA_HANDS_CONTROL=tan-tag|ordinary-depth` comparison requires `QA_HANDS_CASE=portrait-open`. These diagnostic renders tag a vertex color or remove foreground projection compression in the browser; they are not stock game captures. The receipt hashes all supplied build files.

## Audio playback and recovery

Build the target revision first (`npm run build`). Run `node qa/audio.mjs` from the repo root (`QA_DIST` selects another build directory). Include native WebKitGTK by starting `WebKitWebDriver` and setting `AUDIO_WEBKIT_WEBDRIVER` to its loopback URL in the same X11 session, or under Xvfb:

```sh
xvfb-run -a sh -c '
  WebKitWebDriver -p 19482 & driver=$!
  trap "kill $driver; wait $driver" EXIT
  sleep 1
  AUDIO_WEBKIT_WEBDRIVER=http://127.0.0.1:19482 node qa/audio.mjs
'
```

Set `AUDIO_CHROMIUM=0` to run only WebKit. WebKitGTK defaults to trusted WebDriver mouse actions for Play and XTest clicks for pointer-locked fire (Python 3, libX11 and libXtst). `AUDIO_WEBKIT_TOUCH=1` requires trusted W3C touch. For headless WPE, start `WPEWebDriver` instead and set `AUDIO_WPE_BIN=/usr/lib/wpe-webkit-2.0/MiniBrowser`; this runs W3C touch without X11. Chromium uses native touchscreen actions. `QA_EXPECT_BASELINE=1` asserts the original interruption bug against a build of `e144e79`.

A silent AudioWorklet tap samples realtime PCM from the final compressor; the original output is still connected to the real AudioContext destination. The harness verifies that the local shot is distinguishable from the ambient bed and the match server accepted it. It drives the actual production visibility handler with a simulated visibility event, and interrupts the real AudioContext with a simulated gesture-required resume policy and a 300 ms wake delay. The first accepted fire gesture must render exactly one shot, including after the delay. The test also checks that M only acts during gameplay and muting does not survive a page reload. It does not exercise iPad hardware, the iOS silent switch, audio routing, or speakers.

## Input and transport

After `npm run build`, run `bash qa/scoreboard-ping-native.sh` (Linux with `unshare`, `ip` and `tc`). Two independent Chromium contexts connect to an ephemeral server in an isolated network namespace. The kernel delays packets from one client by 45 ms outbound and 95 ms inbound. The test verifies both players see the same server-measured PING, removal of delay without a reconnect, bots and departures, kills/deaths, and touch, Tab and controller access. The optional directory argument selects where to save screenshots and the receipt; `SCOREBOARD_PING_DIST` selects the built client.

Run `node qa/touch-respawn.mjs` after building to verify held, redirected and released touch movement across authoritative deaths in Chromium. Chromium defers delivery of the new-life snapshot so native drag/release can be tested during the client's dead phase even on slow renderers. `node qa/wpe-touch-respawn.mjs` uses WPEWebDriver (`WPEWebDriver -p 19488`) and one trusted W3C touch pointer over the ordinary live death window, with a CSS-only override to show the production stick when headless WPE reports a fine pointer. Both use a second actual match socket for the lethal hits. Set `QA_DIST` to use an existing build and `QA_OUTPUT` for screenshots and receipts.

After building, run `node qa/invert-y.mjs` to verify keyboard and touch toggling, reload persistence, and authoritative look deltas from Chromium mouse, native touch, and a simulated standard controller. It also verifies that Invert Y works for the session when the browser denies storage access. Set `CHROME_BIN` for a system browser and `QA_OUTPUT` for screenshots and the JSON receipt.

Input uses native Chromium events except for the standard controller, which the test exposes through `navigator.getGamepads()`. WebSocket interception forwards real messages in both directions; the network test delays input and snapshot frames by 90 ms each way, drops every fifth such application frame, then cuts and reconnects the mobile socket. It proves movement and gameplay traffic while impaired and recovery, not physical packet-loss behavior or visual prediction quality. `native.json` contains the source HEAD/status, build hashes, checkpoints, browser errors and frame timings. The frame timings describe that Chromium renderer and machine; headless SwiftShader timings do not predict device frame rates.
