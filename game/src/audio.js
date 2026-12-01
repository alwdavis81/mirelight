// Every sound in Mirelight is made here from oscillators and filtered noise, at the moment it is
// needed: no audio files, nothing loaded, nothing to fetch. The context starts on the first input,
// as browsers require, and a cue is a short gesture rather than a loop.

export function createAudio() {
  let context = null;
  let master = null;
  let muted = false;

  function ensure() {
    if (!context) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      context = new AudioCtor();
      master = context.createGain();
      master.gain.value = 0.4;
      master.connect(context.destination);
    }
    if (context.state === 'suspended') context.resume();
    return context;
  }

  function tone(frequency, duration, options = {}) {
    const audio = ensure();
    if (!audio || muted) return;
    const start = audio.currentTime + (options.delay ?? 0);
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = options.type ?? 'sine';
    osc.frequency.setValueAtTime(frequency, start);
    if (options.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.slide), start + duration);
    const volume = options.gain ?? 0.18;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  function noise(duration, options = {}) {
    const audio = ensure();
    if (!audio || muted) return;
    const start = audio.currentTime + (options.delay ?? 0);
    const frames = Math.max(1, Math.floor(audio.sampleRate * duration));
    const buffer = audio.createBuffer(1, frames, audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    const filter = audio.createBiquadFilter();
    filter.type = options.filter ?? 'lowpass';
    filter.frequency.setValueAtTime(options.frequency ?? 900, start);
    if (options.sweep) filter.frequency.exponentialRampToValueAtTime(Math.max(60, options.sweep), start + duration);
    const gain = audio.createGain();
    gain.gain.setValueAtTime(options.gain ?? 0.14, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(start);
    source.stop(start + duration + 0.02);
  }

  const cues = {
    gather() {
      tone(520, 0.1, { type: 'triangle', gain: 0.12 });
      tone(760, 0.14, { type: 'triangle', gain: 0.08, delay: 0.05 });
    },
    craft() {
      tone(392, 0.18, { type: 'triangle', gain: 0.14 });
      tone(523, 0.22, { type: 'triangle', gain: 0.12, delay: 0.09 });
      tone(659, 0.3, { type: 'sine', gain: 0.1, delay: 0.18 });
    },
    swing() {
      noise(0.14, { filter: 'highpass', frequency: 1200, gain: 0.08, sweep: 2600 });
    },
    hit() {
      noise(0.16, { filter: 'lowpass', frequency: 500, gain: 0.2 });
      tone(120, 0.18, { type: 'square', gain: 0.1, slide: 60 });
    },
    hurt() {
      tone(180, 0.2, { type: 'sawtooth', gain: 0.12, slide: 70 });
      noise(0.18, { filter: 'lowpass', frequency: 400, gain: 0.12 });
    },
    die() {
      tone(220, 1.4, { type: 'sine', gain: 0.16, slide: 40 });
      noise(1.2, { filter: 'lowpass', frequency: 300, gain: 0.1, sweep: 80 });
    },
    eat() {
      tone(300, 0.07, { type: 'triangle', gain: 0.1 });
      tone(240, 0.09, { type: 'triangle', gain: 0.08, delay: 0.08 });
    },
    stoke() {
      noise(0.5, { filter: 'bandpass', frequency: 300, gain: 0.14, sweep: 1400 });
      tone(90, 0.4, { type: 'sine', gain: 0.1 });
    },
    nightfall() {
      tone(70, 2.4, { type: 'sine', gain: 0.16 });
      tone(105, 2.0, { type: 'triangle', gain: 0.06, delay: 0.3 });
      noise(2.0, { filter: 'lowpass', frequency: 220, gain: 0.06 });
    },
    dawn() {
      tone(440, 0.5, { type: 'sine', gain: 0.1 });
      tone(554, 0.6, { type: 'sine', gain: 0.09, delay: 0.12 });
      tone(659, 0.9, { type: 'sine', gain: 0.08, delay: 0.24 });
    },
    win() {
      const notes = [392, 494, 587, 784];
      for (let i = 0; i < notes.length; i += 1) tone(notes[i], 1.1, { type: 'sine', gain: 0.12, delay: i * 0.14 });
      noise(1.6, { filter: 'bandpass', frequency: 1200, gain: 0.05, sweep: 300 });
    },
    release() {
      tone(330, 0.4, { type: 'sine', gain: 0.08, slide: 160 });
    },
    heron() {
      tone(96, 0.55, { type: 'sawtooth', gain: 0.09, slide: 62 });
      noise(0.4, { filter: 'bandpass', frequency: 340, gain: 0.07, sweep: 180 });
    },
  };

  return {
    resume() {
      ensure();
    },
    play(name) {
      const cue = cues[name];
      if (cue) cue();
    },
    setMuted(value) {
      muted = value;
    },
  };
}
