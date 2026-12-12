# NEON SLAUGHTER

[Play NEON SLAUGHTER](https://neonslaughter.roybot.se/), a drop-in first-person deathmatch across three compact, cover-rich arenas: Dispatch, Switchyard and Prism. A match starts on a random arena; after five minutes, the next death rotates everyone to the next arena with full health. Kills and deaths are counted separately for the current connection. Two bots join a lone player; they leave when a second human arrives.

## Run locally

```sh
npm ci
npm run build
HOST=127.0.0.1 PORT=3218 npm start
```

Open `http://localhost:3218`. For client development, leave the server running and run `npm run dev` in another terminal. `npm test` runs the Node suite. Public play uses HTTPS and same-origin WebSockets.

Matches run independently with up to eight players per arena. The server splits and merges matches as people join and leave. Bots accompany the only player online; an empty server does not advance the simulation.

## Controls

| | Move and aim | Fire | Jump |
| --- | --- | --- | --- |
| Mouse and keyboard | WASD and mouse | Primary button | Space |
| Controller | Left and right sticks | Right trigger | South face button |
| Touch | Left stick and swipe anywhere outside the controls | Tap the play area | Jump pad |

The stick and jump button hide when you use a controller or keyboard and return on touch. On supported controllers and touchscreens, you feel the start of a burst, incoming damage and a frag.

Tap the K/D display, press Tab, or use the controller’s View/Select button for the names and scores in your match. Your name is saved on this device; your score lasts for the connection, including transfers between arenas.

Walk over a lit weapon pad to equip its tool. New lives start with the Stitch. The server chooses each spawn and resolves all damage, deaths and pickup races.

## Fixture lighting

Glowing signs and trim are decorative. Fixtures that light nearby surfaces register their rendered shape and emitting face. After moving a fixture or editing opaque arena geometry, regenerate the checked-in fields with `node scripts/bake-lightfield.mjs`; `--check` verifies the bake. The directional key-light shadows are separate.

## Stack

Three.js renders the exchange; a Node process owns the shared arena simulation. The static client is built with Vite. Dependency versions are pinned in `package-lock.json`. Release references: [Three.js r187](https://github.com/mrdoob/three.js/releases/tag/r187), [ws 8.23.1](https://github.com/websockets/ws/releases/tag/8.23.1), [Vite 8.4.0](https://github.com/vitejs/vite/releases/tag/v8.4.0).
