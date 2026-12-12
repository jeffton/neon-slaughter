import { bindGamepad } from "./gamepad.js";
import { createHaptics } from "./haptics.js";
import { bindTouch } from "./touch.js";
import { WALK_DEAD_ZONE } from "../shared/motion.js";

const PAD_YAW_SPEED = 4.8;
const PAD_PITCH_SPEED = 3.8;

export function createInput(canvas, onMode) {
  const gamepad = bindGamepad();
  const haptics = createHaptics();
  let mode, shown, shotSource;
  function select(next) {
    if (mode !== next) haptics.cancel();
    mode = next;
  }
  function feedbackDevice() {
    if (mode === "touch") return navigator;
    if (mode === "gamepad") return gamepad.current;
  }
  addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") select("touch");
  }, true);
  addEventListener("gamepaddisconnected", ({ gamepad: departed }) => {
    haptics.disconnect(departed);
    if (mode === "gamepad" && !gamepad.current) select(undefined);
  });
  const keys = new Set();
  let yaw = 0,
    pitch = 0,
    fire = false,
    firePulse = false,
    touchShot = false,
    jumpPulse = false,
    touchJumpPulse = false,
    active = false,
    tx = 0,
    tz = 0,
    pitchDirection = -1;
  function movePitch(delta) {
    pitch = Math.max(-1.45, Math.min(1.45, pitch + pitchDirection * delta));
  }
  addEventListener("keydown", (e) => {
    if (e.repeat || !document.querySelector("#overlay").classList.contains("hidden"))
      return;
    keys.add(e.code);
    if (["KeyW", "KeyA", "KeyS", "KeyD", "Space"].includes(e.code)) select("desktop");
    if (e.code === "Space") {
      e.preventDefault();
      jumpPulse = true;
    }
  });
  addEventListener("keyup", (e) => keys.delete(e.code));
  addEventListener("mousemove", (e) => {
    if (document.pointerLockElement === canvas) {
      if (e.movementX || e.movementY) select("desktop");
      yaw -= e.movementX * 0.0025;
      movePitch(e.movementY * 0.0025);
    }
  });
  addEventListener("mousedown", (e) => {
    if (e.button === 0 && document.pointerLockElement === canvas) {
      select("desktop");
      fire = true;
      firePulse = true;
    }
  });
  addEventListener("mouseup", () => (fire = false));
  const touch = bindTouch(canvas, {
    aim(dx, dy) {
      yaw -= dx * 0.006;
      movePitch(dy * 0.006);
    },
    shoot() { touchShot = true; },
    move(x, z) { tx = x; tz = z; },
    jump(down, cancelled) {
      if (down || cancelled) touchJumpPulse = down;
    },
  });
  function clearInputs(keepWalking) {
    haptics.stop();
    touch.clear(keepWalking);
    keys.clear();
    fire = touchJumpPulse = jumpPulse = firePulse = touchShot = false;
  }
  const clear = () => clearInputs(false);
  addEventListener("blur", clear);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clear();
  });
  return {
    clear,
    shot(weapon) { haptics.shot(weapon, shotSource); },
    release: haptics.release,
    frag() { haptics.play("frag", feedbackDevice()); },
    injury() { haptics.play("injury", feedbackDevice()); },
    clearForRespawn() {
      clearInputs(true);
      gamepad.clearActions();
    },
    rearmGamepad: gamepad.suspend,
    setInvertY(inverted) {
      pitchDirection = inverted ? 1 : -1;
    },
    setAngles(y, p) {
      yaw = y;
      pitch = p;
    },
    start(pointer = true) {
      active = true;
      if (pointer && matchMedia("(pointer:fine)").matches)
        canvas.requestPointerLock();
    },
    get angles() {
      return { yaw, pitch };
    },
    pollGamepad() {
      const start = gamepad.poll();
      if (touchShot) select("touch");
      else if (gamepad.hasIntent || mode === "gamepad")
        select(gamepad.current ? "gamepad" : undefined);
      const controls = touch.held ? "touch" : mode;
      if (controls !== shown) {
        shown = controls;
        onMode?.(controls);
      }
      if (gamepad.jumpPressed && document.querySelector("#overlay").classList.contains("hidden")) jumpPulse = true;
      return start;
    },
    lookWithGamepad(dt) {
      const [, , lookX = 0, lookY = 0] = gamepad.controls;
      yaw -= lookX * PAD_YAW_SPEED * dt;
      movePitch(lookY * PAD_PITCH_SPEED * dt);
    },
    sample() {
      const [walkX = 0, walkY = 0, , , , padFire] = gamepad.controls;
      let x =
          tx +
          (keys.has("KeyD") ? 1 : 0) -
          (keys.has("KeyA") ? 1 : 0) +
          walkX,
        z =
          tz +
          (keys.has("KeyW") ? 1 : 0) -
          (keys.has("KeyS") ? 1 : 0) -
          walkY;
      const magnitude = Math.hypot(x, z);
      const n = Math.max(1, magnitude);
      if (touchShot) shotSource = navigator;
      else if (firePulse || fire) shotSource = undefined;
      else if (padFire) shotSource = gamepad.player;
      const result = {
        yaw,
        pitch,
        x: magnitude > WALK_DEAD_ZONE ? x / n : 0,
        z: magnitude > WALK_DEAD_ZONE ? z / n : 0,
        jump: active && (jumpPulse || touchJumpPulse),
        fire: active && (fire || !!padFire),
        firePressed: active && (firePulse || touchShot),
      };
      touchJumpPulse = jumpPulse = firePulse = touchShot = false;
      return result;
    },
  };
}
