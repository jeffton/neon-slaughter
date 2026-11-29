const TAU = Math.PI * 2;

function inkStamp(seed) {
  const canvas = document.createElement("canvas");
  canvas.width = 300;
  canvas.height = 180;
  const ctx = canvas.getContext("2d");
  let n = seed;
  const random = () =>
    (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;

  function drop(x, y, rx, ry, rotation, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.bezierCurveTo(rx, -ry, rx * 0.74, ry * 0.1, 0, ry);
    ctx.bezierCurveTo(-rx * 0.68, ry * 0.14, -rx, -ry * 0.83, 0, -ry);
    ctx.fill();
    ctx.restore();
  }

  function spray(color, reach, breadth) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(150 - breadth, 0);
    for (let i = -12; i <= 12; i++) {
      const x = i / 12;
      const depth = (1 - x * x) * reach * (0.48 + random() * 0.52);
      ctx.quadraticCurveTo(150 + x * breadth - 3, depth + 5, 150 + x * breadth, depth);
      ctx.lineTo(153 + x * breadth, depth * (0.35 + random() * 0.32));
    }
    ctx.lineTo(150 + breadth, 0);
    ctx.closePath();
    ctx.fill();
  }
  spray("#65091b", 69, 142);
  spray("#ae1027", 56, 135);
  spray("#d81b32", 39, 120);
  for (let i = 0; i < 45; i++) {
    const x = (random() - 0.5) * 250;
    const spread = Math.max(0.15, 1 - Math.abs(x) / 137);
    drop(
      150 + x,
      9 + random() * 12,
      6 + random() * 15,
      13 + random() * 53 * spread,
      -x / 220 + (random() - 0.5) * 0.5,
      i % 3 ? "#9c0a25" : "#5b071e",
    );
  }
  for (let i = 0; i < 47; i++) {
    const x = (random() - 0.5) * 267;
    const depth = (1 - Math.abs(x) / 175) * 123;
    const size = 1.3 + random() ** 2 * 5.8;
    drop(
      150 + x,
      18 + random() * depth,
      size,
      size * (1.1 + random() * 1.7),
      -x / 210,
      i % 5 ? "#bc1031" : "#ec2944",
    );
  }
  return canvas;
}

export function createWounds(hud) {
  const canvas = document.createElement("canvas");
  canvas.className = "damage-ink";
  canvas.setAttribute("aria-hidden", "true");
  hud.prepend(canvas);
  const ctx = canvas.getContext("2d");
  const stamps = [1, 19, 61].map(inkStamp);
  const marks = new Map();
  let dirty = false;

  function clear() {
    marks.clear();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    dirty = false;
  }

  function hit(bearing, weight, id, now, struckYaw) {
    const sector = Math.round((bearing / TAU) * 12 + 12) % 12;
    const old = marks.get(sector);
    marks.set(sector, {
      bearing,
      struckYaw,
      start: now,
      stamp: stamps[id % stamps.length],
      weight: Math.min(
        1,
        weight + (old && now - old.start < 0.15 ? old.weight * 0.45 : 0),
      ),
    });
  }

  function draw(yaw, now) {
    if (!marks.size && !dirty) return;
    const w = hud.clientWidth,
      h = hud.clientHeight;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.clearRect(0, 0, w, h);
    dirty = false;
    for (const [sector, m] of marks) {
      const age = now - m.start,
        duration = 0.8 + m.weight * 0.4;
      if (age >= duration) {
        marks.delete(sector);
        continue;
      }
      const angle = m.bearing + (m.struckYaw ?? yaw);
      const dx = Math.sin(angle),
        dy = -Math.cos(angle);
      const radius = Math.min(w / (2 * Math.abs(dx)), h / (2 * Math.abs(dy)));
      const scale = (Math.min(w, h) / 440) * (0.91 + 0.19 * m.weight);
      ctx.save();
      ctx.translate(w / 2 + radius * dx, h / 2 + radius * dy);
      const horizontalEdge = Math.abs(radius * dy) >= h / 2 - 0.01;
      const edgeAngle = horizontalEdge
        ? (dy < 0 ? 0 : Math.PI)
        : (dx > 0 ? Math.PI / 2 : -Math.PI / 2);
      ctx.rotate(edgeAngle);
      ctx.scale(scale, scale * (0.88 + Math.min(age * 5, 0.24)));
      ctx.globalAlpha = Math.min(1, (1 - age / duration) * 1.75);
      ctx.drawImage(m.stamp, -150, -9);
      ctx.restore();
      dirty = true;
    }
  }
  return { hit, draw, clear };
}
