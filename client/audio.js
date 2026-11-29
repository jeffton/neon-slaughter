import { COMBAT_WINDOW } from "./combat-events.js";

const urls = import.meta.glob("./assets/audio/*.wav", {
  eager: true,
  import: "default",
  query: "?url",
});

const levels = {
  stitch: 0.54,
  fan: 0.71,
  lance: 0.62,
  orb: 0.70,
  hit: 0.24,
  kill: 0.46,
  injury: 0.47,
  death: 0.58,
  respawn: 0.40,
  pickup: 0.43,
  exchange: 0.24,
};

function reportError(error) {
  console.error("NEON SLAUGHTER audio", error);
}

export function createAudio() {
  const clips = new Map();
  const voices = new Set();
  let ctx, master, ambience, pendingShot;
  let wanted = false;
  let muted = false;

  const decoder = new OfflineAudioContext(1, 1, 32000);
  async function decode(cue) {
    const response = await fetch(urls[`./assets/audio/${cue}.wav`]);
    if (!response.ok) throw new Error(`${cue}: ${response.status}`);
    clips.set(cue, await decoder.decodeAudioData(await response.arrayBuffer()));
  }
  const ready = Promise.all(Object.keys(levels).filter((cue) => cue !== "exchange")
    .map((cue) => decode(cue).catch(reportError)));
  const bed = decode("exchange").catch(reportError);

  function play(cue, spatial, delay = 0, loop = false) {
    const buffer = clips.get(cue);
    if (!wanted || ctx?.state !== "running" || !buffer || (muted && !loop)) return;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    const distance = spatial?.distance ?? 0;
    source.buffer = buffer;
    source.loop = loop;
    const attenuation = spatial ? 0.82 / (1 + (distance / 11) ** 1.5) : 1;
    gain.gain.value = levels[cue] * attenuation;
    pan.pan.value = spatial?.pan ?? 0;
    source.connect(gain).connect(pan).connect(master);
    if (!loop) voices.add(source);
    source.onended = () => {
      voices.delete(source);
      source.disconnect();
      gain.disconnect();
      pan.disconnect();
    };
    source.start(ctx.currentTime + delay);
    return source;
  }

  function setSession(type) {
    if (navigator.audioSession && navigator.audioSession.type !== type)
      navigator.audioSession.type = type;
  }

  async function activate() {
    if (!wanted || muted || document.hidden) return;
    try {
      setSession("playback");
      if (!ctx) {
        ctx = new AudioContext({ latencyHint: "interactive" });
        master = ctx.createGain();
        master.gain.value = muted ? 0 : 0.58;
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -5;
        compressor.knee.value = 4;
        compressor.ratio.value = 12;
        compressor.attack.value = 0.001;
        compressor.release.value = 0.08;
        master.connect(compressor).connect(ctx.destination);
      }
      await ctx.resume();
      const shot = pendingShot;
      pendingShot = undefined;
      if (shot && performance.now() - shot.at < COMBAT_WINDOW * 1000)
        play(shot.weapon);
      await bed;
      if (!ambience && !muted && !document.hidden) ambience = play("exchange", undefined, 0, true);
    } catch (error) {
      reportError(error);
    }
  }

  function resetEffects() {
    pendingShot = undefined;
    for (const voice of voices) voice.stop();
    voices.clear();
  }

  function pause() {
    resetEffects();
    if (!ctx) return;
    ctx.suspend().catch(reportError);
    setSession("auto");
  }

  function recover(event) {
    if (event.isTrusted && ctx && ctx.state !== "running") activate();
  }
  document.addEventListener("pointerup", recover, true);
  document.addEventListener("keydown", recover, true);

  return {
    ready,
    start() {
      wanted = true;
      return activate();
    },
    suspend() {
      wanted = false;
      pause();
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.58, ctx.currentTime, 0.012);
      if (muted) pause();
      else activate();
      return muted;
    },
    clearPendingShot() { pendingShot = undefined; },
    resetEffects,
    shot(weapon, spatial) {
      if (!spatial && ctx && ctx.state !== "running" && wanted && !muted && !document.hidden && clips.has(weapon)) {
        pendingShot = { weapon, at: performance.now() };
      } else {
        if (!spatial) pendingShot = undefined;
        play(weapon, spatial);
      }
    },
    hit(kill) { play(kill ? "kill" : "hit"); },
    injury() { play("injury"); },
    death() { play("death"); },
    respawn() { play("respawn"); },
    pickup() { play("pickup"); },
  };
}
