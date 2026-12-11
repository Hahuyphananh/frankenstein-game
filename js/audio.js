/**
 * Tiny synthesized UI sound layer built on the Web Audio API.
 * No audio files, no network requests — everything is generated on demand.
 */

const VOICES = {
  move: [{ f: 440, d: 0.07, type: 'square', gain: 0.05 }],
  confirm: [
    { f: 523.25, d: 0.1, type: 'triangle', gain: 0.09 },
    { f: 783.99, d: 0.18, type: 'triangle', gain: 0.08, at: 0.08 },
  ],
  back: [
    { f: 392, d: 0.1, type: 'triangle', gain: 0.07 },
    { f: 261.63, d: 0.16, type: 'triangle', gain: 0.07, at: 0.08 },
  ],
  toggle: [
    { f: 660, d: 0.08, type: 'triangle', gain: 0.07 },
    { f: 990, d: 0.12, type: 'triangle', gain: 0.06, at: 0.06 },
  ],
  open: [
    { f: 329.63, d: 0.14, type: 'triangle', gain: 0.07 },
    { f: 493.88, d: 0.2, type: 'triangle', gain: 0.06, at: 0.1 },
  ],
  close: [
    { f: 493.88, d: 0.1, type: 'triangle', gain: 0.06 },
    { f: 329.63, d: 0.16, type: 'triangle', gain: 0.06, at: 0.07 },
  ],
  alarm: [
    { f: 233.08, d: 0.12, type: 'square', gain: 0.05 },
    { f: 174.61, d: 0.16, type: 'square', gain: 0.05, at: 0.13 },
    { f: 233.08, d: 0.12, type: 'square', gain: 0.04, at: 0.3 },
  ],
  hit: [
    { f: 196, d: 0.12, type: 'square', gain: 0.07 },
    { f: 130.81, d: 0.2, type: 'sawtooth', gain: 0.06, at: 0.03 },
  ],
  shatter: [
    { f: 98, d: 0.16, type: 'sawtooth', gain: 0.06 },
    { f: 73.42, d: 0.22, type: 'square', gain: 0.05, at: 0.04 },
    { f: 51.91, d: 0.32, type: 'triangle', gain: 0.05, at: 0.12 },
  ],
  win: [
    { f: 392, d: 0.12, type: 'triangle', gain: 0.08 },
    { f: 523.25, d: 0.12, type: 'triangle', gain: 0.08, at: 0.12 },
    { f: 659.25, d: 0.14, type: 'triangle', gain: 0.08, at: 0.24 },
    { f: 783.99, d: 0.3, type: 'triangle', gain: 0.08, at: 0.36 },
  ],
  lose: [
    { f: 261.63, d: 0.18, type: 'sawtooth', gain: 0.06 },
    { f: 196, d: 0.22, type: 'triangle', gain: 0.07, at: 0.16 },
    { f: 130.81, d: 0.4, type: 'triangle', gain: 0.08, at: 0.34 },
  ],
  // Chapter II cues.
  pickup: [
    { f: 880, d: 0.09, type: 'triangle', gain: 0.07 },
    { f: 1318.51, d: 0.18, type: 'triangle', gain: 0.05, at: 0.07 },
  ],
  gate: [
    { f: 110, d: 0.32, type: 'sawtooth', gain: 0.05 },
    { f: 146.83, d: 0.34, type: 'triangle', gain: 0.05, at: 0.06 },
    { f: 329.63, d: 0.22, type: 'triangle', gain: 0.04, at: 0.24 },
  ],
  crypt: [
    { f: 174.61, d: 0.18, type: 'sine', gain: 0.06 },
    { f: 116.54, d: 0.28, type: 'triangle', gain: 0.05, at: 0.1 },
    { f: 349.23, d: 0.16, type: 'triangle', gain: 0.04, at: 0.22 },
  ],
  // A sentinel's brass whistle: higher and shorter than Victor's alarm.
  guardAlarm: [
    { f: 1318.51, d: 0.1, type: 'sine', gain: 0.06 },
    { f: 1760, d: 0.14, type: 'sine', gain: 0.05, at: 0.1 },
    { f: 1318.51, d: 0.16, type: 'sine', gain: 0.045, at: 0.26 },
  ],
  // Chapter III cues.
  switch: [
    { f: 392, d: 0.06, type: 'square', gain: 0.05 },
    { f: 523.25, d: 0.1, type: 'triangle', gain: 0.05, at: 0.05 },
  ],
  power: [
    { f: 82.41, d: 0.5, type: 'sawtooth', gain: 0.045 },
    { f: 61.74, d: 0.6, type: 'triangle', gain: 0.05, at: 0.1 },
    { f: 196, d: 0.3, type: 'triangle', gain: 0.03, at: 0.36 },
  ],
  // A low, wet roar for a failed experiment; the Abomination is lower still.
  experimentAlarm: [
    { f: 98, d: 0.26, type: 'sawtooth', gain: 0.06 },
    { f: 73.42, d: 0.34, type: 'sawtooth', gain: 0.05, at: 0.14 },
    { f: 146.83, d: 0.2, type: 'triangle', gain: 0.04, at: 0.3 },
  ],
  // Chapter IV: a gust that rises and falls away.
  storm: [
    { f: 65.41, d: 0.55, type: 'sawtooth', gain: 0.04 },
    { f: 98, d: 0.7, type: 'triangle', gain: 0.035, at: 0.1 },
    { f: 392, d: 0.5, type: 'sine', gain: 0.018, at: 0.2 },
  ],
};

/** Quiet looping bed under a chapter: synthesised, no files, no network. */
const AMBIENCE = {
  cemetery: [
    { f: 55, type: 'sine', level: 0.1 },
    { f: 82.41, type: 'triangle', level: 0.045 },
    { f: 110, type: 'sine', level: 0.03 },
  ],
  // Industrial hum: mains rumble plus a thin generator whine.
  laboratory: [
    { f: 50, type: 'sine', level: 0.09 },
    { f: 100, type: 'triangle', level: 0.03 },
    { f: 150.5, type: 'sine', level: 0.018 },
  ],
  // Wind over ice: a very low bed with a thin, detuned whistle.
  arctic: [
    { f: 41.2, type: 'sine', level: 0.09 },
    { f: 61.74, type: 'triangle', level: 0.035 },
    { f: 329.63, type: 'sine', level: 0.009 },
  ],
};

export class AudioBus {
  constructor({ enabled = true } = {}) {
    this.enabled = Boolean(enabled);
    this.context = null;
    this.master = null;
    this.supported =
      typeof window !== 'undefined' &&
      Boolean(window.AudioContext || window.webkitAudioContext);
    this.ambience = null;
    this.ambienceKind = null;
  }

  /** Must be called from a user gesture before the first sound plays. */
  unlock() {
    if (!this.supported) return null;

    if (!this.context) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      this.context = new AudioContextClass();
      this.master = this.context.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.context.destination);
    }

    if (this.context.state === 'suspended') {
      this.context.resume().catch(() => {});
    }

    return this.context;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) this.stopAmbience();
  }

  /**
   * A very quiet drone for the cemetery. It reuses the same master gain, so
   * the sound toggle mutes it with everything else, and it fades rather than
   * cutting so a stage change never clicks.
   */
  setAmbience(kind = null) {
    const wanted = AMBIENCE[kind] ? kind : null;
    if (wanted === this.ambienceKind) return;
    this.ambienceKind = wanted;
    this.stopAmbience();

    if (!wanted || !this.enabled) return;
    const context = this.unlock();
    if (!context) return;

    const gain = context.createGain();
    gain.gain.value = 0.0001;
    gain.connect(this.master);

    const oscillators = AMBIENCE[wanted].map(({ f, type, level }) => {
      const oscillator = context.createOscillator();
      const voice = context.createGain();
      oscillator.type = type;
      oscillator.frequency.value = f;
      voice.gain.value = level;
      oscillator.connect(voice);
      voice.connect(gain);
      oscillator.start();
      return oscillator;
    });

    gain.gain.setTargetAtTime(0.05, context.currentTime, 1.5);
    this.ambience = { gain, oscillators, context };
  }

  stopAmbience() {
    const ambience = this.ambience;
    this.ambience = null;
    if (!ambience) return;

    const { gain, oscillators, context } = ambience;
    const now = context.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0.0001, now, 0.35);
    window.setTimeout(() => {
      oscillators.forEach((oscillator) => {
        try {
          oscillator.stop();
        } catch {
          // Already stopped: nothing to do.
        }
      });
      gain.disconnect();
    }, 1800);
  }

  play(name) {
    if (!this.enabled) return;

    const context = this.unlock();
    if (!context) return;

    const notes = VOICES[name];
    if (!notes) return;

    const startAt = context.currentTime;
    for (const note of notes) {
      const begin = startAt + (note.at ?? 0);
      const end = begin + note.d;
      const oscillator = context.createOscillator();
      const gain = context.createGain();

      oscillator.type = note.type ?? 'triangle';
      oscillator.frequency.setValueAtTime(note.f, begin);

      gain.gain.setValueAtTime(0.0001, begin);
      gain.gain.exponentialRampToValueAtTime(note.gain ?? 0.2, begin + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      oscillator.connect(gain);
      gain.connect(this.master);
      oscillator.start(begin);
      oscillator.stop(end + 0.05);
    }
  }

  destroy() {
    this.stopAmbience();
    this.context?.close().catch(() => {});
    this.context = null;
    this.master = null;
  }
}
