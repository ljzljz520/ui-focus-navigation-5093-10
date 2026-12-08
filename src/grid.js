// Musical time. All show logic speaks in beats; audio is in samples.
// 1 beat = 60/bpm seconds. Beat 0 is the first downbeat of the intro.

export class Grid {
  constructor({ bpm = 100, beatsPerBar = 4, sampleRate = 16000 } = {}) {
    this.bpm = bpm;
    this.beatsPerBar = beatsPerBar;
    this.sampleRate = sampleRate;
    this.secPerBeat = 60 / bpm;
  }
  sec(beat) { return beat * this.secPerBeat; }
  beat(sec) { return sec / this.secPerBeat; }
  sample(beat) { return Math.round(this.sec(beat) * this.sampleRate); }
  secOfSample(n) { return n / this.sampleRate; }
  bar(beat) { return Math.floor(beat / this.beatsPerBar); }
  beatInBar(beat) { return beat - this.bar(beat) * this.beatsPerBar; }
}
