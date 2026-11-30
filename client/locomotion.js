const STANCE = 0.41;
const TAU = Math.PI * 2;
const approach = (from, to, dt, rate) => from + (to - from) * (1 - Math.exp(-rate * dt));
const saturate = x => Math.min(1, Math.max(0, x));

export function trackGait(state, pose, clock) {
  const previous = state.pose;
  const dt = clock - state.clock;
  state.pose = pose;
  state.clock = clock;
  const continuing = previous && previous.life === pose.life && dt > 0;
  const dx = continuing ? pose.x - previous.x : 0;
  const dz = continuing ? pose.z - previous.z : 0;
  state.vx = continuing ? approach(state.vx, dx / dt, dt, 19) : 0;
  state.vz = continuing ? approach(state.vz, dz / dt, dt, 19) : 0;
  const s = Math.sin(pose.yaw), c = Math.cos(pose.yaw);
  const speed = Math.hypot(state.vx, state.vz);
  state.across = (c * state.vx - s * state.vz) / Math.max(speed, 1);
  state.ahead = (-s * state.vx - c * state.vz) / Math.max(speed, 1);
  state.strength = saturate(speed / 7);
  state.reach = 0.40 * Math.sqrt(state.strength) * (1 - 0.32 * Math.abs(state.across));
  if (!pose.grounded || !continuing) state.flightVy = pose.vy;
  if (!continuing) {
    state.phase = state.impact = 0;
    state.air = pose.grounded ? 0 : 1;
    return 0;
  }
  if (pose.grounded && previous.grounded && state.reach > 0) {
    state.phase = (state.phase + Math.hypot(dx, dz) * STANCE / (2 * state.reach)) % 1;
  }
  state.air = approach(state.air, pose.grounded ? 0 : 1, dt, pose.grounded ? 29 : 24);
  state.impact = pose.grounded && !previous.grounded
    ? saturate(-previous.vy / 6.5)
    : approach(state.impact, 0, dt, 15);
  return dt;
}

export function gaitPose(state, out) {
  const { pose, vx, vz, phase, impact, across, ahead, strength, reach, air, flightVy } = state;
  const rising = saturate(flightVy / 7);
  const falling = saturate(-flightVy / 7);
  const tuck = 1 - 0.88 * falling - 0.58 * rising;
  const lateral = Math.abs(across) * strength;
  const sway = Math.sin(phase * TAU) * strength;
  out.speed = Math.hypot(vx, vz);
  out.air = air;
  out.chassisTilt = air * (falling * 0.20 - rising * 0.16);
  out.drop = (strength * (0.093 + 0.019 * Math.cos(phase * TAU * 2)) + lateral * 0.033) * (1 - air) + impact * 0.14;
  out.lean = (0.11 * Math.max(ahead, 0) + 0.045 * Math.min(ahead, 0)) * strength * (1 - air)
    + (0.13 + 0.12 * rising) * air + impact * 0.13;
  out.bank = -across * strength * 0.11;
  for (let i = 0; i < 2; ++i) {
    const side = i === 0 ? 1 : -1;
    const u = (phase + i * 0.5) % 1;
    const swing = saturate((u - STANCE) / (1 - STANCE));
    const easedSwing = swing * swing * (3 - 2 * swing);
    const stride = (u < STANCE ? 1 - 2 * u / STANCE : 2 * easedSwing - 1) * reach;
    const lift = Math.sin(Math.PI * swing) * (0.22 + 0.13 * strength) * strength;
    const lead = phase < 0.5 ? i === 0 : i === 1;
    const airX = side * (0.04 + tuck * 0.035) + across * 0.1;
    const airZ = (lead ? -0.4 : 0.31) * tuck - ahead * 0.1;
    const airToe = -0.18 + falling * 0.2;
    const leg = out.legs[i];
    leg.x = (across * stride + side * lateral * 0.17) * (1 - air) + airX * air + side * impact * 0.03;
    leg.z = (-ahead * stride + side * lateral * 0.11) * (1 - air) + airZ * air;
    leg.y = pose.grounded ? lift * (1 - air) : lift * (1 - air) + tuck * (lead ? 0.34 : 0.21) * air;
    leg.toe = Math.sin(TAU * swing) * 0.26 * strength * Math.abs(ahead) * (1 - air) + airToe * air;
  }
  out.twist = (out.legs[0].z - out.legs[1].z) * (0.25 - 0.11 * air) + sway * Math.abs(across) * 0.09;
}
