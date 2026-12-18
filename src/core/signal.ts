/**
 * Research lane for the "sensors by the ears" idea.
 * SimulatedEar is synthetic data. A real device plugs in by implementing SignalSource.
 */
export interface SignalSource {
  readonly name: string; readonly simulated: boolean; readonly rate: number;
  /** Samples in microvolts, one [left, right] pair per tick. */
  start(onSamples: (samples: [number, number][]) => void): void;
  stop(): void;
  mark?(): void;
}

export class SimulatedEar implements SignalSource {
  readonly name = 'Simulated ear EEG'; readonly simulated = true; readonly rate = 250;
  private timer?: ReturnType<typeof setInterval>;
  private n = 0; private slow = [0, 0]; private begun = 0; private evoked = -1;

  next(): [number, number] {
    const t = this.n++ / this.rate;
    const alpha = (8 + 5 * Math.sin(t / 7)) * Math.sin(2 * Math.PI * 10 * t);
    const beta = 2.5 * Math.sin(2 * Math.PI * 20 * t + Math.sin(t));
    let bump = 0;
    if (this.evoked >= 0) {
      const ms = ((this.n - this.evoked) / this.rate) * 1000;
      bump = 14 * Math.exp(-((ms - 350) ** 2) / 9000);
      if (ms > 1000) this.evoked = -1;
    }
    return [0, 1].map((ch) => {
      this.slow[ch] = 0.97 * this.slow[ch] + (Math.random() - 0.5) * 5;
      return (ch ? 0.85 : 1) * (alpha + beta) + this.slow[ch] + bump + (Math.random() - 0.5) * 4;
    }) as [number, number];
  }
  start(cb: (s: [number, number][]) => void) {
    this.begun = performance.now(); this.n = 0;
    this.timer = setInterval(() => {
      const due = Math.floor(((performance.now() - this.begun) / 1000) * this.rate) - this.n;
      if (due > 0) cb(Array.from({ length: due }, () => this.next()));
    }, 40);
  }
  stop() { clearInterval(this.timer); }
  mark() { this.evoked = this.n; }
}

export const BANDS = { delta: [1, 4], theta: [4, 8], alpha: [8, 13], beta: [13, 30] } as const;
export type Band = keyof typeof BANDS;

/** Share of 1 to 30 Hz power in each band, from one Hann-windowed spectrum. */
export function bandPower(x: number[], rate: number): Record<Band, number> {
  const n = x.length, mean = x.reduce((a, b) => a + b, 0) / n;
  const w = x.map((v, i) => (v - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))));
  const out = { delta: 0, theta: 0, alpha: 0, beta: 0 };
  for (let k = Math.ceil(n / rate); k <= (30 * n) / rate; k++) {
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) { const a = (2 * Math.PI * k * i) / n; re += w[i] * Math.cos(a); im -= w[i] * Math.sin(a); }
    const f = (k * rate) / n;
    for (const b in BANDS) if (f >= BANDS[b as Band][0] && f < BANDS[b as Band][1]) out[b as Band] += re * re + im * im;
  }
  const sum = out.delta + out.theta + out.alpha + out.beta || 1;
  for (const b in out) out[b as Band] /= sum;
  return out;
}

export class Recorder {
  samples: [number, number][] = [];
  markers: { at: number; text: string }[] = [];
  recording = false;
  private startedAt = 0;
  constructor(readonly source: SignalSource = new SimulatedEar()) {}
  private limit = 15 * 60 * 250;
  start() {
    this.samples = []; this.markers = []; this.recording = true; this.startedAt = Date.now();
    this.source.start((s) => { this.samples.push(...s); if (this.samples.length > this.limit) this.stop(); });
  }
  stop() { this.source.stop(); this.recording = false; }
  mark(text: string) {
    if (!this.recording) return;
    this.markers.push({ at: this.samples.length, text });
    this.source.mark?.();
  }
  csv() {
    const marks = new Map<number, string>();
    for (const m of this.markers) marks.set(m.at, [marks.get(m.at), m.text].filter(Boolean).join('; '));
    const rows = this.samples.map(([l, r], i) => `${(i / this.source.rate).toFixed(3)},${l.toFixed(2)},${r.toFixed(2)},"${(marks.get(i) ?? '').replace(/"/g, '""')}"`);
    return [`# source: ${this.source.name}${this.source.simulated ? ' (SYNTHETIC, not a recording of a person)' : ''}; started ${new Date(this.startedAt).toISOString()}; ${this.source.rate} Hz`, 'seconds,left_uV,right_uV,event', ...rows].join('\n');
  }
}
