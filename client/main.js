import * as THREE from "three";
import {
  buildArena,
  createAvatar,
  updateAvatar,
  createViewGun,
  updateViewGun,
} from "./art.js";
import { createNetwork } from "./network.js";
import { createInput } from "./input.js";
import { createAudio } from "./audio.js";
import { createEffects } from "./effects.js";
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
buildArena(scene);
const gun = createViewGun(camera);
const input = createInput(renderer.domElement);
const audio = createAudio();
const effects = createEffects(scene);
const avatars = new Map();
const seen = new Set();
let net,
  kick = 0,
  last = performance.now(),
  acc = 0,
  lastFire = 0,
  lastLife,
  lastDeaths;
let weapon = "stitch";
const fireRates = Object.fromEntries(
  Object.entries(WEAPONS).map(([id, value]) => [id, value.cooldown * 1000]),
);
const overlay = document.querySelector("#overlay");
const notice = document.querySelector("#notice");
const crosshair = document.querySelector("#crosshair");
let noticeUntil = 0;
function flash(text, duration = 900) {
  notice.textContent = text;
  noticeUntil = performance.now() + duration;
}
function disconnect() {
  net?.close();
  net = null;
  effects.reset();
  input.clear();
  document.exitPointerLock?.();
  overlay.classList.remove("hidden");
  document.querySelector("#start").firstChild.textContent =
    "RETURN TO THE EXCHANGE ";
  for (const obj of avatars.values()) scene.remove(obj);
  avatars.clear();
  lastLife = lastDeaths = undefined;
  seen.clear();
  document.querySelector("#health").textContent = "—";
  document.querySelector("#score").innerHTML = "— <span>NET FRAGS</span>";
}
document.querySelector("#start").onclick = () => {
  if (!net)
    net = createNetwork({
      onStatus(status) {
        if (status !== "connected") {
          input.clear();
          effects.reset();
          seen.clear();
          for (const obj of avatars.values()) scene.remove(obj);
          avatars.clear();
          lastLife = lastDeaths = undefined;
          document.querySelector("#health").textContent = "—";
          document.querySelector("#score").innerHTML =
            "— <span>NET FRAGS</span>";
        }
        if (status === "disconnected") flash("CONNECTION LOST", 3000);
      },
    });
  input.start();
  overlay.classList.add("hidden");
  audio.start();
};
addEventListener("keydown", (e) => {
  if (e.code === "Escape" && net) disconnect();
});
document.addEventListener("pointerlockchange", () => {
  if (
    net &&
    !document.pointerLockElement &&
    matchMedia("(pointer:fine)").matches
  ) {
    input.clear();
    overlay.classList.remove("hidden");
    document.querySelector("#start").firstChild.textContent =
      "RESUME THE EXCHANGE ";
  }
});
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  acc += dt;
  while (acc >= 1 / 60) {
    if (net) {
      const initial =
        lastLife === undefined &&
        net.sample()?.players.find((p) => p.id === net.id);
      if (initial) input.setAngles(initial.yaw, initial.pitch);
      const command = input.sample();
      net.step(command);
      if (net.sample() && command.fire && now - lastFire >= fireRates[weapon]) {
        lastFire = now;
        kick = 1;
        audio.shot(weapon);
      }
    }
    acc -= 1 / 60;
  }
  const state = net?.sample();
  if (state) {
    const me = state.players.find((p) => p.id === net.id);
    if (me) {
      if (lastLife === undefined || me.life !== lastLife) {
        if (lastLife !== undefined && me.deaths > lastDeaths) {
          audio.death();
          flash("REASSEMBLED");
        }
        input.setAngles(me.yaw, me.pitch);
      }
      lastLife = me.life;
      lastDeaths = me.deaths;
      camera.position.set(me.x, me.y + EYE_HEIGHT, me.z);
      camera.rotation.y = input.angles.yaw;
      camera.rotation.x = input.angles.pitch;
      weapon = me.weapon;
      document.querySelector("#health").textContent = me.hp;
      document.querySelector("#score").innerHTML =
        `${me.kills - me.deaths} <span>NET FRAGS</span>`;
      document.querySelector("#weapon").textContent = weapon.toUpperCase();
      updateViewGun(gun, weapon, now / 1000, kick);
    }
    const ids = new Set();
    for (const p of state.players) {
      if (p.id === net.id) continue;
      ids.add(p.id);
      if (!avatars.has(p.id)) {
        const avatar = createAvatar(p.bot);
        scene.add(avatar);
        avatars.set(p.id, avatar);
      }
      updateAvatar(avatars.get(p.id), p, now / 1000);
    }
    for (const [id, obj] of avatars)
      if (!ids.has(id)) {
        scene.remove(obj);
        avatars.delete(id);
      }
    for (const shot of state.shots || []) {
      if (seen.has(shot.id)) continue;
      seen.add(shot.id);
      if (seen.size > 1000) seen.delete(seen.values().next().value);
      effects.shot(shot);
      if (shot.player === net.id && shot.hit && shot.hit !== net.id) {
        audio.hit(shot.kill);
        crosshair.classList.remove("hit", "kill");
        void crosshair.offsetWidth;
        crosshair.classList.add(shot.kill ? "kill" : "hit");
        if (shot.kill) flash("FRAG CONFIRMED");
      }
    }
    effects.update(state, dt, now / 1000);
  }
  if (!state)
    effects.update({ pickups: [], projectiles: [], time: 0 }, dt, now / 1000);
  if (noticeUntil && now > noticeUntil) {
    notice.textContent = "";
    noticeUntil = 0;
  }
  kick = Math.max(0, kick - dt * 5);
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
