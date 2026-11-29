export function createInput(canvas) {
  const keys = new Set();
  let yaw = 0,
    pitch = 0,
    fire = false,
    jump = false,
    firePulse = false,
    jumpPulse = false,
    active = false,
    tx = 0,
    tz = 0,
    look = null;
  addEventListener("keydown", (e) => {
    if (!document.querySelector("#overlay").classList.contains("hidden"))
      return;
    keys.add(e.code);
    if (e.code === "Space") {
      e.preventDefault();
      jump = true;
      jumpPulse = true;
    }
  });
  addEventListener("keyup", (e) => keys.delete(e.code));
  addEventListener("blur", () => {
    keys.clear();
    fire = false;
    tx = tz = 0;
  });
  addEventListener("mousemove", (e) => {
    if (document.pointerLockElement === canvas) {
      yaw -= e.movementX * 0.0025;
      pitch = Math.max(-1.45, Math.min(1.45, pitch - e.movementY * 0.0025));
    }
  });
  addEventListener("mousedown", (e) => {
    if (e.button === 0 && document.pointerLockElement === canvas) {
      fire = true;
      firePulse = true;
    }
  });
  addEventListener("mouseup", () => (fire = false));
  const stick = document.querySelector("#stick"),
    knob = stick.querySelector("i");
  function moveStick(e) {
    const r = stick.getBoundingClientRect(),
      dx = (e.clientX - r.left - r.width / 2) / (r.width / 2),
      dy = (e.clientY - r.top - r.height / 2) / (r.height / 2),
      n = Math.max(1, Math.hypot(dx, dy));
    tx = dx / n;
    tz = -dy / n;
    knob.style.transform = `translate(${tx * 40}px,${-tz * 40}px)`;
  }
  stick.addEventListener("pointerdown", (e) => {
    stick.setPointerCapture(e.pointerId);
    moveStick(e);
  });
  stick.addEventListener("pointermove", (e) => {
    if (stick.hasPointerCapture(e.pointerId)) moveStick(e);
  });
  function releaseStick() {
    tx = tz = 0;
    knob.style.transform = "";
  }
  stick.addEventListener("pointerup", releaseStick);
  stick.addEventListener("pointercancel", releaseStick);
  stick.addEventListener("lostpointercapture", releaseStick);
  for (const [id, fn] of [
    [
      "fire",
      (v) => {
        fire = v;
        if (v) firePulse = true;
      },
    ],
    [
      "jump",
      (v) => {
        jump = v;
        if (v) jumpPulse = true;
      },
    ],
  ]) {
    const el = document.getElementById(id);
    el.addEventListener("pointerdown", (e) => {
      el.setPointerCapture(e.pointerId);
      fn(true);
    });
    el.addEventListener("pointerup", () => fn(false));
    el.addEventListener("pointercancel", () => fn(false));
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch" && e.clientX > innerWidth / 2)
      look = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  addEventListener("pointermove", (e) => {
    if (look?.id === e.pointerId) {
      yaw -= (e.clientX - look.x) * 0.006;
      pitch = Math.max(
        -1.45,
        Math.min(1.45, pitch - (e.clientY - look.y) * 0.006),
      );
      look.x = e.clientX;
      look.y = e.clientY;
    }
  });
  addEventListener("pointerup", (e) => {
    if (look?.id === e.pointerId) look = null;
  });
  addEventListener("pointercancel", (e) => {
    if (look?.id === e.pointerId) look = null;
  });
  return {
    clear() {
      keys.clear();
      fire = false;
      jump = false;
      firePulse = jumpPulse = false;
      tx = tz = 0;
      look = null;
      knob.style.transform = "";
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
    sample() {
      const g = navigator.getGamepads?.()[0],
        axis = (v) => (Math.abs(v || 0) > 0.14 ? v : 0);
      if (g) {
        yaw -= axis(g.axes[2]) * 0.045;
        pitch = Math.max(
          -1.45,
          Math.min(1.45, pitch - axis(g.axes[3]) * 0.035),
        );
      }
      let x =
          tx +
          (keys.has("KeyD") ? 1 : 0) -
          (keys.has("KeyA") ? 1 : 0) +
          axis(g?.axes[0]),
        z =
          tz +
          (keys.has("KeyW") ? 1 : 0) -
          (keys.has("KeyS") ? 1 : 0) -
          axis(g?.axes[1]);
      const n = Math.max(1, Math.hypot(x, z));
      const result = {
        yaw,
        pitch,
        x: x / n,
        z: z / n,
        jump: active && (jump || jumpPulse || !!g?.buttons[0]?.pressed),
        fire: active && (fire || !!g?.buttons[7]?.pressed),
        firePressed: active && firePulse,
      };
      jumpPulse = firePulse = false;
      return result;
    },
  };
}
