# ARC SPOOL

A drop-in first-person deathmatch inside a magnetic freight exchange. The exchange stays open between kills. Your score is eliminations minus deaths for the current connection. A lone operator faces the exchange's machines; a second human switches the floor to human opponents.

## Run locally

```sh
npm ci
npm run build
HOST=127.0.0.1 PORT=3218 npm start
```

Open `http://localhost:3218`. For client development, leave the server running and run `npm run dev` in another terminal. `npm test` runs the Node suite. Public play uses HTTPS and same-origin WebSockets.

The shared VPS runs one arena with 64 player seats. Measured p99 simulation ticks were 12.03 ms at 64 players and 22.9 ms at 72, against a 16.67 ms tick budget. The client retries at staggered intervals when the arena is full.

## Controls

| | Move and aim | Fire | Jump |
| --- | --- | --- | --- |
| Mouse and keyboard | WASD and mouse | Primary button | Space |
| Controller | Left and right sticks | Right trigger | South face button |
| Touch | Left stick and drag on right side | Tap the play area | Jump pad |

Walk over a lit weapon pad to equip its tool. New lives start with the Stitch. The server chooses each spawn and resolves all damage, deaths and pickup races.

## Stack

Three.js renders the exchange; a Node process owns the shared arena simulation. The static client is built with Vite. Dependency versions are pinned in `package-lock.json`. Release references: [Three.js r187](https://github.com/mrdoob/three.js/releases/tag/r187), [ws 8.23.1](https://github.com/websockets/ws/releases/tag/8.23.1), [Vite 8.4.0](https://github.com/vitejs/vite/releases/tag/v8.4.0).
