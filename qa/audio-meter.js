class AudioMeter extends AudioWorkletProcessor {
  process([channels]) {
    if (channels.length) {
      let peak = 0;
      for (const channel of channels) {
        for (const value of channel) peak = Math.max(peak, Math.abs(value));
      }
      this.port.postMessage({ at: currentTime, peak });
    }
    return true;
  }
}

registerProcessor('audio-meter', AudioMeter);
