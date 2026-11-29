export function createAudio() {
  let ctx;
  function tone(start, end, duration, type, volume) {
    if (!ctx) return;
    const t = ctx.currentTime,
      oscillator = ctx.createOscillator(),
      gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(start, t);
    oscillator.frequency.exponentialRampToValueAtTime(end, t + duration);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(t);
    oscillator.stop(t + duration);
  }
  return {
    start() {
      ctx ??= new AudioContext();
      ctx.resume();
    },
    shot(weapon) {
      tone(
        weapon === "orb" ? 180 : weapon === "lance" ? 760 : 420,
        65,
        0.16,
        weapon === "lance" ? "sawtooth" : "triangle",
        0.045,
      );
    },
    hit(kill) {
      tone(
        kill ? 980 : 740,
        kill ? 1550 : 1100,
        kill ? 0.22 : 0.12,
        "sine",
        0.045,
      );
    },
    death() {
      tone(380, 90, 0.5, "triangle", 0.05);
    },
  };
}
