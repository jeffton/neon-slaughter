(() => {
  const context = AudioContext.prototype;
  const start = AudioBufferSourceNode.prototype.start;
  const makeCompressor = context.createDynamicsCompressor;
  const resume = context.resume;
  let ctx, hidden = document.hidden, gesture = false, gate = false, blocked = 0, wakeDelay = 0;
  const rendered = [];
  const voices = [];
  const events = [];
  const errors = [];
  const resumes = [];
  let meter;

  addEventListener('error', event => errors.push(event.message));
  addEventListener('unhandledrejection', event => errors.push(String(event.reason)));
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  for (const type of ['pointerup', 'keydown', 'click']) {
    addEventListener(type, event => {
      if (!event.isTrusted) return;
      events.push([type, event.pointerType ?? null]);
      gesture = true;
      setTimeout(() => { gesture = false; }, 0);
    }, true);
  }
  context.resume = async function () {
    if (!gate || gesture) {
      gate = false;
      const started = performance.now();
      const delay = wakeDelay;
      wakeDelay = 0;
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      await resume.call(this);
      resumes.push(Math.round(performance.now() - started));
      return;
    }
    ++blocked;
    return new Promise(() => {});
  };
  context.createDynamicsCompressor = function () {
    ctx = this;
    const compressor = makeCompressor.call(this);
    ctx.audioWorklet.addModule('/audio-meter.js').then(() => {
      meter = new AudioWorkletNode(ctx, 'audio-meter');
      meter.port.onmessage = event => rendered.push(event.data);
      const silent = ctx.createGain();
      silent.gain.value = 0;
      compressor.connect(meter).connect(silent).connect(ctx.destination);
    }).catch(error => errors.push(String(error)));
    return compressor;
  };
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.context === ctx) voices.push({ loop: this.loop, at: this.context.currentTime });
    return start.apply(this, args);
  };
  const center = selector => {
    const rect = document.querySelector(selector)?.getBoundingClientRect();
    return rect && [Math.floor(rect.x + rect.width / 2), Math.floor(rect.y + rect.height / 2)];
  };
  window.audioQA = {
    read: () => ({ state: ctx?.state, time: ctx?.currentTime, events, rendered, voices, blocked, errors, resumes,
      play: !document.querySelector('#start')?.disabled && document.querySelector('#start')?.textContent === 'PLAY',
      playButton: center('#start'), aim: [Math.floor(innerWidth * 0.65), Math.floor(innerHeight * 0.47)],
      health: document.querySelector('#health')?.textContent,
      playing: document.querySelector('#overlay')?.classList.contains('hidden'), hidden,
      audioSession: navigator.audioSession?.type,
      muted: document.querySelector('#mute')?.getAttribute('aria-pressed') }),
    async interrupt(delay = 0) {
      await ctx.suspend();
      gate = true;
      wakeDelay = delay;
      return null;
    },
    visibility(value) {
      hidden = value;
      document.dispatchEvent(new Event('visibilitychange'));
    },
  };
})();
