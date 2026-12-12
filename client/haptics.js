const cues = {
  stitch: { duration: 22, strongMagnitude: 0.06, weakMagnitude: 0.28 },
  fan: { duration: 50, strongMagnitude: 0.42, weakMagnitude: 0.24 },
  lance: { duration: 38, strongMagnitude: 0.22, weakMagnitude: 0.52 },
  orb: { duration: 62, strongMagnitude: 0.46, weakMagnitude: 0.14 },
  frag: { duration: 72, strongMagnitude: 0.32, weakMagnitude: 0.72 },
  injury: { duration: 90, strongMagnitude: 0.72, weakMagnitude: 0.24 },
};

function report(error) {
  if (error.name !== "NotSupportedError") console.warn("Controller vibration failed", error);
}

export function createHaptics() {
  let mode, pad, motor, previous;
  let until = 0, firing = false;

  function cancel() {
    if (motor) motor.reset?.().catch(report);
    else if (previous) navigator.vibrate(0);
    motor = previous = undefined;
  }

  function play(name) {
    if ((!pad && mode !== "touch") || document.hidden || !document.hasFocus()) return;
    const cue = cues[name];
    const now = performance.now();
    if (previous && now < until && previous.duration >= cue.duration) return;
    if (mode === "touch") {
      if (!navigator.vibrate?.(cue.duration)) return;
    } else {
      const actuator = pad.vibrationActuator;
      if (!actuator?.playEffect) return;
      actuator.playEffect("dual-rumble", cue).catch(report);
      motor = actuator;
    }
    previous = cue;
    until = now + cue.duration;
  }

  return {
    select(next, controller) {
      if (mode !== next || pad?.index !== controller?.index || pad?.id !== controller?.id) cancel();
      mode = next;
      pad = controller;
    },
    shot(weapon) {
      if (firing) return;
      firing = true;
      play(weapon);
    },
    release() {
      firing = false;
    },
    frag() { play("frag"); },
    injury() { play("injury"); },
    stop() {
      cancel();
      firing = false;
    },
  };
}
