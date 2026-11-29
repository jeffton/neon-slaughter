# Touch viewport regression

From the repo root, build the candidate (`npm run build`) and run `node qa/touch-viewport.mjs`. `QA_DIST` selects a different build. The browser uses a temporary loopback server and a bot-free match.

For a full Chromium and WebKitGTK pass:

```sh
xvfb-run -a sh -c '
  WebKitWebDriver -p 19483 & driver=$!
  trap "kill $driver; wait $driver" EXIT
  sleep 1
  QA_VIEWPORT_WEBDRIVER=http://127.0.0.1:19483 node qa/touch-viewport.mjs
'
```

`QA_VIEWPORT_CHROMIUM=0` runs WebKitGTK only. WebKitGTK uses native mouse by default; use `QA_VIEWPORT_WEBKIT_TOUCH=1` only on a driver that delivers trusted W3C touchscreen events. On non-touch hosts the fixture sets `maxTouchPoints` before startup to reach the mobile guard, then dispatches synthetic, cancelable `gesturestart`/`gesturechange`. That verifies cancellation, not physical iOS pinching, Safari callouts, or device accessibility zoom. The callout rule is checked on engines that support it.

Chromium checks actual two-contact input, viewport scale (including resize events), long press, Invert Y and Play, two game fire intents inside the double-tap interval and one clean post-cooldown shot, and combined stick and jump. It uses a reduced backing-store DPR so headless software rendering does not stretch gesture intervals; CSS coordinates and viewport scale assertions are unchanged.
