const TAP_SLOP = 8;

export function bindTouch(canvas, { aim, shoot, move, jump }) {
  const fingers = new Map();
  const stick = document.querySelector('#stick');
  const knob = stick.querySelector('i');
  const jumpButton = document.querySelector('#jump');
  let looking, walking, jumping;

  function track(e) {
    const finger = fingers.get(e.pointerId);
    if (!finger) return;
    const dx = e.clientX - finger.startX, dy = e.clientY - finger.startY;
    if (!finger.dragged && Math.hypot(dx, dy) > TAP_SLOP) {
      finger.dragged = true;
      if (looking === undefined) looking = e.pointerId;
    }
    if (looking === e.pointerId) {
      aim(e.clientX - finger.lastX, e.clientY - finger.lastY);
      finger.lastX = e.clientX;
      finger.lastY = e.clientY;
    }
  }

  function forget(id) {
    fingers.delete(id);
    if (looking === id) looking = undefined;
  }

  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, {
      startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY,
      dragged: false,
    });
  });
  canvas.addEventListener('pointermove', e => {
    if (!fingers.has(e.pointerId)) return;
    for (const sample of e.getCoalescedEvents?.() ?? []) track(sample);
    track(e);
  });
  canvas.addEventListener('pointerup', e => {
    const finger = fingers.get(e.pointerId);
    if (!finger) return;
    track(e);
    if (!finger.dragged) shoot();
    forget(e.pointerId);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, e => forget(e.pointerId));
  }

  function walk(e) {
    const r = stick.getBoundingClientRect();
    const dx = (e.clientX - r.left) / (r.width / 2) - 1;
    const dy = (e.clientY - r.top) / (r.height / 2) - 1;
    const n = Math.max(1, Math.hypot(dx, dy));
    move(dx / n, -dy / n);
    knob.style.transform = `translate(${dx / n * 40}px,${dy / n * 40}px)`;
  }
  function stopWalking() {
    walking = undefined;
    move(0, 0);
    knob.style.transform = '';
  }
  stick.addEventListener('pointerdown', e => {
    if (walking !== undefined) return;
    walking = { id: e.pointerId, touch: e.pointerType === 'touch' };
    stick.setPointerCapture(walking.id);
    walk(e);
  });
  stick.addEventListener('pointermove', e => {
    if (e.pointerId === walking?.id) walk(e);
  });
  jumpButton.addEventListener('pointerdown', e => {
    if (jumping !== undefined) return;
    jumping = e.pointerId;
    jumpButton.setPointerCapture(jumping);
    jump(true);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stick.addEventListener(type, e => {
      if (e.pointerId === walking?.id) stopWalking();
    });
    jumpButton.addEventListener(type, e => {
      if (e.pointerId !== jumping) return;
      jumping = undefined;
      jump(false, type !== 'pointerup');
    });
  }
  function clear(keepWalking) {
    fingers.clear();
    looking = jumping = undefined;
    if (!keepWalking || !walking?.touch || !stick.hasPointerCapture(walking.id)) stopWalking();
    jump(false);
  }
  return {
    clear,
    get held() {
      return fingers.size > 0 || walking !== undefined || jumping !== undefined;
    },
  };
}
