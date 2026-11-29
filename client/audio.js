export function createAudio() {
  let ctx, master, muted = false;

  function voice(start, end, duration, type, volume, spatial, noise = false) {
    if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    const distance = spatial?.distance ?? 0;
    pan.pan.value = spatial?.pan ?? 0;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume / (1 + distance * 0.14), t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    gain.connect(pan).connect(master);
    let source;
    if (noise) {
      const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      source = ctx.createBufferSource();
      source.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(start, t);
      filter.frequency.exponentialRampToValueAtTime(end, t + duration);
      source.connect(filter).connect(gain);
    } else {
      source = ctx.createOscillator();
      source.type = type;
      source.frequency.setValueAtTime(start, t);
      source.frequency.exponentialRampToValueAtTime(end, t + duration);
      source.connect(gain);
    }
    source.start(t);
    source.stop(t + duration);
  }

  return {
    start() {
      if (!ctx) {
        ctx = new AudioContext();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : 0.55;
        master.connect(ctx.destination);
      }
      ctx.resume();
    },
    suspend() { if (ctx) ctx.suspend(); },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.55, ctx.currentTime, 0.015);
      return muted;
    },
    shot(weapon, spatial) {
      const spec = {
        orb: [230, 65, 0.24, "sine", 0.13, 650, 120],
        lance: [1450, 350, 0.12, "sawtooth", 0.065, 2600, 500],
        fan: [440, 100, 0.13, "triangle", 0.085, 1900, 350],
      }[weapon] ?? [620, 140, 0.1, "triangle", 0.08, 1600, 450];
      voice(...spec.slice(0, 5), spatial);
      voice(spec[5], spec[6], spec[2] * 0.7, "sine", 0.045, spatial, true);
    },
    hit(kill) {
      voice(kill ? 880 : 740, kill ? 1400 : 1050, kill ? 0.2 : 0.09, "sine", 0.09);
      if (kill) voice(440, 700, 0.23, "triangle", 0.045);
    },
    death() { voice(380, 65, 0.4, "triangle", 0.1); },
    respawn() { voice(260, 780, 0.22, "sine", 0.075); },
    pickup() { voice(650, 1200, 0.13, "sine", 0.075); },
  };
}
