const DEAD_ZONE = 0.14;

function axis(value) {
  return Math.abs(value) > DEAD_ZONE ? value : 0;
}

function aimAxes(x = 0, y = 0) {
  const magnitude = Math.hypot(x, y);
  if (magnitude <= DEAD_ZONE) return [0, 0];
  const gain = (Math.min(magnitude, 1) - DEAD_ZONE) / ((1 - DEAD_ZONE) * magnitude);
  return [x * gain, y * gain];
}

function readControls(pad) {
  return [
    axis(pad.axes[0]),
    axis(pad.axes[1]),
    ...aimAxes(pad.axes[2], pad.axes[3]),
    Number(!!pad.buttons[0]?.pressed),
    Number(!!pad.buttons[7]?.pressed),
    Number(!!pad.buttons[9]?.pressed),
  ];
}

function maskSign(values, i) {
  if (i === 2 || i === 3) return Number(Boolean(values[2] || values[3]));
  return Math.sign(values[i] ?? 0);
}

function hasNewInput(values, previous) {
  return values.some((value, i) => value && Math.sign(value) !== Math.sign(previous[i] ?? 0));
}

export function bindGamepad() {
  let selected, current, intent;
  let pads = new Map();
  const heldAfterDisconnect = new Map();
  const pendingActionMasks = new Map();
  let focused = true;
  let rearm = false;

  function suspend() {
    selected = intent = undefined;
    pads.clear();
    rearm = true;
  }

  addEventListener("blur", () => {
    focused = false;
    suspend();
  });
  addEventListener("focus", () => {
    focused = true;
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspend();
  });
  addEventListener("gamepaddisconnected", ({ gamepad }) => {
    const { index, id } = gamepad;
    if (current?.index === index && current.id === id) current = undefined;
    const previous = pads.get(index);
    const samePad = previous?.id === id;
    const values = samePad ? previous.values : readControls(gamepad);
    heldAfterDisconnect.set(index, { id, signs: values.map((_, i) => maskSign(values, i)) });
    if (!samePad) return;
    pads.delete(index);
    if (selected === index) selected = undefined;
  });
  addEventListener("gamepadconnected", ({ gamepad: { index } }) => {
    heldAfterDisconnect.delete(index);
  });

  return {
    suspend,
    clearActions() {
      for (const { controls } of pads.values()) controls[4] = controls[5] = 0;
      pendingActionMasks.clear();
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad?.connected) continue;
        pendingActionMasks.set(pad.index, {
          id: pad.id,
          mask: { 4: Number(!!pad.buttons[0]?.pressed), 5: Number(!!pad.buttons[7]?.pressed) },
        });
      }
    },
    poll() {
      if (!focused || document.hidden) {
        suspend();
        return false;
      }
      const next = new Map();
      let view;
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad?.connected) continue;
        const old = pads.get(pad.index);
        const previous = old?.id === pad.id ? old : undefined;
        const values = readControls(pad);
        const departed = heldAfterDisconnect.get(pad.index);
        const held = departed?.id === pad.id ? departed.signs : [];
        const actions = pendingActionMasks.get(pad.index);
        const actionMask = actions?.id === pad.id ? actions.mask : undefined;
        const signs = values.map((_, i) => maskSign(values, i));
        const masked = signs.map((sign, i) =>
          rearm || sign === previous?.masked[i] || sign === actionMask?.[i] ? sign : 0
        );
        const controls = values.map((value, i) => {
          if (signs[i] !== held[i]) held[i] = 0;
          return masked[i] || held[i] ? 0 : value;
        });
        if (!held.some(Boolean)) heldAfterDisconnect.delete(pad.index);
        const before = previous?.controls ?? [];
        const activityAxes = controls.map((value, i) =>
          value && (i === 2 || i === 3 ? axis(pad.axes[i]) : value)
        );
        const viewDown = !!pad.buttons[8]?.pressed;
        if (viewDown && !previous?.viewDown && !rearm) view = pad;
        next.set(pad.index, {
          id: pad.id,
          pad,
          viewDown,
          values,
          controls,
          masked,
          activityAxes,
          activity: hasNewInput(activityAxes, previous?.activityAxes ?? []),
          aimStarted: (controls[2] || controls[3]) && !(before[2] || before[3]),
          jumpPressed: !!controls[4] && !before[4],
          start: !!((controls[4] || controls[6]) && !(before[4] || before[6])),
        });
      }
      for (const index of heldAfterDisconnect.keys()) {
        if (!next.has(index)) heldAfterDisconnect.delete(index);
      }
      rearm = false;
      pendingActionMasks.clear();
      if (pads.get(selected)?.id !== next.get(selected)?.id) selected = undefined;
      pads = next;
      if (!pads.get(selected)?.activity) {
        const connected = [...pads];
        const contender = connected.find(([, pad]) => pad.activity);
        if (contender) selected = contender[0];
        else if (selected === undefined) selected = connected.find(([, pad]) => pad.aimStarted)?.[0];
      }
      const player = pads.get(selected);
      intent = player?.activity || player?.aimStarted ? player.pad : view;
      if (intent) current = intent;
      else if (current) {
        const slot = pads.get(current.index);
        current = slot?.id === current.id ? slot.pad : undefined;
      }
      return player?.start ?? false;
    },
    get player() {
      return pads.get(selected)?.pad;
    },
    get current() {
      return current;
    },
    get hasIntent() {
      return Boolean(intent);
    },
    get jumpPressed() {
      return pads.get(selected)?.jumpPressed ?? false;
    },
    get controls() {
      return pads.get(selected)?.controls ?? [];
    },
  };
}
