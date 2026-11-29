export const STARTER = 'stitch';
export const WEAPONS = {
  stitch: { damage: 19, cooldown: 0.21, range: 58 },
  fan: { damage: 17, cooldown: 0.62, range: 22, spread: [
    [0, 0], [-0.038, 0.017], [0.038, 0.017], [0, -0.043],
    [-0.082, -0.035], [0.082, -0.035], [0, 0.079],
  ] },
  lance: { damage: 68, cooldown: 0.88, range: 84 },
  orb: { damage: 54, cooldown: 0.68, range: 68, speed: 27, splash: 2.35 },
};

export function direction(yaw, pitch) {
  const c = Math.cos(pitch);
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c };
}
