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
  let output, motor, previous;
  let until = 0, firing = false;

  function cancel() {
    if (motor) motor.reset?.().catch(report);
    else if (previous) navigator.vibrate(0);
    output = motor = previous = undefined;
  }

  function play(name, device) {
    if (!device || document.hidden || !document.hasFocus()) return;
    if (output && (output.index !== device.index || output.id !== device.id)) cancel();
    const cue = cues[name];
    const now = performance.now();
    if (previous && now < until && previous.duration >= cue.duration) return;
    if (device === navigator) {
      if (!navigator.vibrate?.(cue.duration)) return;
    } else {
      const actuator = device.vibrationActuator;
      if (!actuator?.playEffect) return;
      actuator.playEffect("dual-rumble", cue).catch(report);
      motor = actuator;
    }
    output = device;
    previous = cue;
    until = now + cue.duration;
  }

  return {
    play,
    cancel,
    disconnect(pad) {
      if (output?.index === pad.index && output.id === pad.id) cancel();
    },
    shot(weapon, device) {
      if (firing) return;
      firing = true;
      play(weapon, device);
    },
    release() {
      firing = false;
    },
    stop() {
      cancel();
      firing = false;
    },
  };
}
