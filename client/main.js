import * as THREE from "three";
import {
  createAvatar,
  disposeAvatar,
  getAvatarMuzzle,
  prepareAvatars,
  updateAvatar,
  createViewGun,
  updateViewGun,
} from "./rigs.js";
import { createArenaViews } from "./arena-scene.js";
import { createFighterContact } from "./arena-art/fighter-contact.js";
import { createNetwork } from "./network.js";
import { playerName, initScoreboard, renderScoreboard } from "./names.js";
import { createInput } from "./input.js";
import { createAudio } from "./audio.js";
import { createEffects } from "./effects.js";
import { createCombatEvents } from "./combat-events.js";
import { createWounds } from "./wounds.js";
import { createDeathBlink } from "./death-blink.js";
import { createCorpsePresentation } from "./corpse.js";
import "./wounds.css";
import { arenaById } from "../shared/arena.js";
import { EYE_HEIGHT } from "../shared/motion.js";
import { WEAPONS } from "../shared/weapons.js";

const scene = new THREE.Scene();
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.querySelector("#game").append(renderer.domElement);
const camera = new THREE.PerspectiveCamera(
  75,
  innerWidth / innerHeight,
  0.04,
  200,
);
camera.rotation.order = "YXZ";
scene.add(camera);
const audio = createAudio();
const [arenaViews] = await Promise.all([
  createArenaViews(scene, renderer), audio.ready, prepareAvatars(),
]);
const contact = createFighterContact(scene);
let arena = arenaById("dispatch");
arenaViews.show(arena.id);
contact.setArena(arena);
const gun = createViewGun(camera);
let redrawMenu = true;
renderer.domElement.addEventListener("webglcontextrestored", () => {
  arenaViews.invalidateLighting();
  redrawMenu = true;
});
function setMenuView() {
  const { x, y, z, pitch, yaw } = arenaViews.menuView(arena.id);
  camera.position.set(x, y, z);
  camera.rotation.set(pitch, yaw, 0, "YXZ");
  gun.visible = false;
  redrawMenu = true;
}
setMenuView();
const hud = document.querySelector("#hud");
function setControls(mode) {
  const touch = mode === "touch" || (!mode && matchMedia("(pointer:coarse)").matches);
  hud.classList.toggle("touch-controls", touch);
}
setControls();
const input = createInput(renderer.domElement, setControls);
const wounds = createWounds(hud);
const deathBlink = createDeathBlink(document.querySelector("#game"));
const avatars = new Map();
const effects = createEffects(scene, camera, (id) => {
  const avatar = avatars.get(id);
  return avatar && getAvatarMuzzle(avatar);
});
effects.setArena(arena);
const combatEvents = createCombatEvents();
const remoteShots = new Map();
const corpses = createCorpsePresentation(scene, (id, life) => {
  const avatar = avatars.get(id);
  if (avatar?.userData.life !== life) return;
  avatars.delete(id);
  remoteShots.delete(id);
  return avatar;
});
let net,
  kick = 0,
  last = performance.now(),
  acc = 0,
  lastFire = -Infinity,
  spawnView,
  previousPlayers = [],
  authoritativeLife,
  awaitingPointer = false;
let weapon = "stitch";
const fireRates = Object.fromEntries(
  Object.entries(WEAPONS).map(([id, value]) => [id, value.cooldown * 1000]),
);
const overlay = document.querySelector("#overlay");
const startButton = document.querySelector("#start");
const notice = document.querySelector("#notice");
const crosshair = document.querySelector("#crosshair");
initScoreboard();
const killsLabel = document.querySelector("#kills");
const deathsLabel = document.querySelector("#deaths");
function showRecord(kills, deaths) {
  if (killsLabel.textContent !== String(kills)) killsLabel.textContent = kills;
  if (deathsLabel.textContent !== String(deaths))
    deathsLabel.textContent = deaths;
}
let noticeUntil = 0;
function flash(text, duration = 900) {
  notice.textContent = text;
  noticeUntil = performance.now() + duration;
}
function clearPresentation() {
  effects.reset();
  wounds.clear();
  deathBlink.reset();
  corpses.reset();
  previousPlayers = [];
  audio.resetEffects();
  kick = 0;
  lastFire = -Infinity;
  crosshair.classList.remove("hit", "kill");
  for (const obj of avatars.values()) disposeAvatar(obj);
  avatars.clear();
  authoritativeLife = undefined;
  spawnView = undefined;
  combatEvents.reset();
  remoteShots.clear();
}
function clearRecord() {
  renderScoreboard([], null);
  document.querySelector("#health").textContent = "—";
  showRecord("—", "—");
}
function disconnect() {
  net?.close();
  net = null;
  clearPointerRequest();
  setMenuView();
  clearPresentation();
  clearRecord();
  audio.suspend();
  input.clear();
  document.exitPointerLock?.();
  overlay.classList.remove("hidden", "playing");
  startButton.textContent = "PLAY";
}
function beginPlay() {
  audio.start();
  if (!net)
    net = createNetwork({
      name: playerName(),
      onState(state, { first, switched }) {
        const me = state.players.find((p) => p.id === net.id);
        renderScoreboard(state.players, net.id);
        if (first || switched) {
          if (switched) {
            clearPresentation();
            audio.clearPendingShot();
            input.clearForRespawn();
            acc = 0;
          }
          if (state.arenaId !== arena.id) {
            arena = arenaById(state.arenaId);
            arenaViews.show(arena.id);
            contact.setArena(arena);
            effects.setArena(arena);
          }
          weapon = me.weapon;
        }
        const playing =
          !document.hidden && overlay.classList.contains("hidden");
        combatEvents.observe(state, playing && !first && !switched);
        corpses.observe(state.players, net.id, playing, performance.now() / 1000);
        if (me) {
          const { died, spawned } = deathBlink.observe(me, playing);
          if (died) {
            input.clearForRespawn();
            audio.clearPendingShot();
            kick = 0;
            lastFire = -Infinity;
            if (playing) audio.death();
          }
          if (spawned) {
            input.clearForRespawn();
            weapon = me.weapon;
            spawnView = { yaw: me.yaw, pitch: me.pitch, cue: playing };
          }
        }
        if (me && me.life !== authoritativeLife) {
          authoritativeLife = me.life;
          input.setAngles(me.yaw, me.pitch);
        }
      },
      onStatus(status) {
        if (status === "inactive") {
          disconnect();
          input.rearmGamepad();
          lastFire = -Infinity;
          kick = 0;
          return;
        }
        if (status !== "connected") {
          input.clear();
          clearPresentation();
          clearRecord();
        }
        if (status === "disconnected") flash("CONNECTION LOST", 3000);
        if (status === "full") {
          notice.textContent = "ARENA FULL · RETRYING…";
          noticeUntil = 0;
        }
        if (status === "connected") {
          notice.textContent = "";
          noticeUntil = 0;
        }
      },
    });
  input.start(false);
  overlay.classList.add("hidden", "playing");
}
function clearPointerRequest() {
  awaitingPointer = false;
}
function enter(pointer = true) {
  if (!pointer || !matchMedia("(pointer:fine)").matches) {
    clearPointerRequest();
    beginPlay();
  } else if (!awaitingPointer) {
    awaitingPointer = true;
    renderer.domElement.requestPointerLock()?.catch(clearPointerRequest);
  }
}
overlay.addEventListener("click", (e) => {
  if (net && overlay.classList.contains("playing")) enter();
  else if (e.target === startButton) enter(e.pointerType !== "touch");
});
document.addEventListener("pointerlockerror", clearPointerRequest);
const invertY = document.querySelector("#invert-y");
const invertKey = "neon.invertY";
function invertPreference(value) {
  try {
    const storage = window.localStorage;
    if (value === undefined) return storage?.getItem(invertKey) === "true";
    storage?.setItem(invertKey, String(value));
  } catch (error) {
    if (error.name !== "SecurityError" && error.name !== "QuotaExceededError") throw error;
    console.warn("Could not access the saved Invert Y preference.", error);
  }
}
invertY.checked = invertPreference() === true;
input.setInvertY(invertY.checked);
invertY.onchange = () => {
  input.setInvertY(invertY.checked);
  invertPreference(invertY.checked);
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    deathBlink.cancel();
    corpses.clear();
    if (spawnView) spawnView.cue = false;
    combatEvents.discard();
    audio.suspend();
  } else if (net && overlay.classList.contains("hidden")) audio.start();
});
addEventListener("keydown", (e) => {
  if (e.code === "Escape" && !e.repeat && net) {
    if (document.pointerLockElement) document.exitPointerLock();
    else disconnect();
  }
  if (e.code === "KeyM" && !e.repeat && overlay.classList.contains("hidden")) audio.toggleMute();
});
document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement === renderer.domElement) {
    if (awaitingPointer) beginPlay();
    else if (!net) document.exitPointerLock();
    clearPointerRequest();
  } else if (net && !document.pointerLockElement && matchMedia("(pointer:fine)").matches) {
    input.clear();
    deathBlink.cancel();
    corpses.clear();
    if (spawnView) spawnView.cue = false;
    combatEvents.discard();
    audio.suspend();
    overlay.classList.remove("hidden");
    startButton.textContent = "RESUME";
  }
});
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  redrawMenu = true;
});
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  acc += dt;
  if (input.pollGamepad() && !overlay.classList.contains("hidden"))
    enter(false);
  const viewReady = deathBlink.present();
  if (viewReady && spawnView) {
    input.clearForRespawn();
    input.setAngles(spawnView.yaw, spawnView.pitch);
    if (spawnView.cue) audio.respawn();
    spawnView = undefined;
  }
  const controlling = net && viewReady && overlay.classList.contains("hidden");
  if (controlling) input.lookWithGamepad(dt);
  while (acc >= 1 / 60) {
    if (net && viewReady) {
      const command = controlling
        ? input.sample()
        : { ...input.angles, x: 0, z: 0, jump: false, fire: false };
      net.step(command);
      if (
        (command.fire || command.firePressed) &&
        net.sample() &&
        now - lastFire >= fireRates[weapon]
      ) {
        lastFire = now;
        kick = 1;
        audio.shot(weapon);
        input.haptics.shot(weapon);
      }
      if (!command.fire) input.haptics.release();
    }
    acc -= 1 / 60;
  }
  const state = net?.sample();
  if (state) {
    const me = state.players.find((p) => p.id === net.id);
    const lastPose = previousPlayers.find((p) => p.id === net.id);
    const lastViewYaw = camera.rotation.y;
    if (me) {
      const dead = Boolean(me.respawnAt);
      gun.visible = !dead && viewReady;
      if (dead) {
        camera.position.set(me.x, me.y + EYE_HEIGHT - deathBlink.fall(), me.z);
      } else if (viewReady) {
        camera.position.set(me.x, me.y + EYE_HEIGHT, me.z);
        camera.rotation.y = input.angles.yaw;
        camera.rotation.x = input.angles.pitch;
        if (lastPose?.life === me.life && me.hp < lastPose.hp) audio.injury();
        if (me.weapon !== weapon && me.weapon !== "stitch") audio.pickup();
        weapon = me.weapon;
        updateViewGun(gun, weapon, now / 1000, kick, net.movement);
      }
      document.querySelector("#health").textContent = me.hp;
      showRecord(me.kills, me.deaths);
      document.querySelector("#weapon").textContent = weapon.toUpperCase();
    }
    corpses.present(now / 1000, camera.position, arena.boxes);
    const ids = new Set();
    for (const p of state.players) {
      if (p.id === net.id || p.respawnAt) continue;
      ids.add(p.id);
      let avatar = avatars.get(p.id);
      if (avatar?.userData.life !== p.life) {
        if (avatar) disposeAvatar(avatar);
        remoteShots.delete(p.id);
        avatar = createAvatar(p.bot, p.look);
        scene.add(avatar);
        avatars.set(p.id, avatar);
      }
      updateAvatar(avatar, p, now / 1000, camera.position);
    }
    for (const [id, obj] of avatars)
      if (!ids.has(id)) {
        disposeAvatar(obj);
        avatars.delete(id);
        remoteShots.delete(id);
      }
    let hit = false,
      kill = false;
    for (const { shot, struck, shooterLife, time } of combatEvents.take()) {
      let target = struck;
      if (shot.kill) target ??= previousPlayers.find((p) => p.id === shot.hit);
      else if (shot.hit) {
        const rendered = state.players.find((p) => p.id === shot.hit);
        if (rendered?.life === struck?.life) target = rendered;
      }
      const selfHit = me && shot.hit === me.id;
      effects.shot(shot, {
        remote:
          shot.player !== net.id && shooterLife !== undefined
            ? { life: shooterLife, time }
            : null,
        target,
        selfHit,
      });
      if (selfHit) {
        if (controlling && !me.respawnAt && struck?.life === me.life && !shot.kill)
          input.haptics.injury();
        const impact =
          shot.weapon === "orb"
            ? (target ?? (shot.kill ? (lastPose ?? me) : me))
            : { x: shot.endX, z: shot.endZ };
        const bearing = Math.atan2(shot.x - impact.x, impact.z - shot.z);
        const severity = shot.kill
          ? 1
          : Math.min(0.85, WEAPONS[shot.weapon].damage / 85);
        wounds.hit(
          bearing,
          severity,
          shot.id,
          now / 1000,
          shot.kill ? lastViewYaw : undefined,
        );
      }
      if (shot.player !== net.id && ids.has(shot.player)) {
        const previous = remoteShots.get(shot.player) ?? -Infinity;
        if (now - previous >= WEAPONS[shot.weapon].cooldown * 500) {
          remoteShots.set(shot.player, now);
          const dx = shot.x - camera.position.x,
            dz = shot.z - camera.position.z;
          const distance = Math.hypot(dx, shot.y - camera.position.y, dz);
          const pan = distance
            ? Math.max(
                -1,
                Math.min(
                  1,
                  (dx * Math.cos(camera.rotation.y) -
                    dz * Math.sin(camera.rotation.y)) /
                    distance,
                ),
              )
            : 0;
          audio.shot(shot.weapon, { pan, distance });
        }
      }
      if (shot.player === net.id && shot.hit && shot.hit !== net.id) {
        hit = true;
        kill ||= shot.kill;
        if (shot.kill && controlling && me && !me.respawnAt && shooterLife === me.life)
          input.haptics.frag();
      }
    }
    if (hit) {
      audio.hit(kill);
      crosshair.classList.remove("hit", "kill");
      void crosshair.offsetWidth;
      crosshair.classList.add(kill ? "kill" : "hit");
    }
    previousPlayers = state.players;
    effects.update(state, dt, now / 1000);
  }
  if (!state)
    effects.update(
      { players: [], pickups: [], projectiles: [], time: 0 },
      dt,
      now / 1000,
    );
  if (noticeUntil && now > noticeUntil) {
    notice.textContent = "";
    noticeUntil = 0;
  }
  kick = Math.max(0, kick - dt * 5);
  wounds.draw(input.angles.yaw, now / 1000);
  if (net || redrawMenu) {
    arenaViews.prepareFrame();
    contact.update(state?.players ?? [], net?.id);
    renderer.render(scene, camera);
    redrawMenu = false;
  }
}
startButton.textContent = "PLAY";
startButton.disabled = false;
requestAnimationFrame(frame);
