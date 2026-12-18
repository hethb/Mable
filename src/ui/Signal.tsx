import { useEffect, useRef, useState } from 'react';
import { engine } from '../core/engine';
import { BANDS, bandPower, type Band } from '../core/signal';

const WINDOW_S = 6;

export function Signal() {
  const rec = engine.recorder;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(rec.recording);
  const [bands, setBands] = useState<Record<Band, number> | null>(null);

  useEffect(() => {
    let raf = 0, last = 0;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      const c = canvas.current!, g = c.getContext('2d')!, k = devicePixelRatio;
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== w * k || c.height !== h * k) { c.width = w * k; c.height = h * k; }
      g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
      const n = WINDOW_S * rec.source.rate, from = Math.max(0, rec.samples.length - n);
      const css = getComputedStyle(c);
      g.font = '13px "Atkinson Hyperlegible", sans-serif';
      for (const m of rec.markers) if (m.at >= from) {
        const x = ((m.at - from) / n) * w;
        g.strokeStyle = g.fillStyle = css.getPropertyValue('--rose'); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.fillText(m.text.slice(0, 28), x + 4, 14);
      }
      g.strokeStyle = css.color; g.lineWidth = 1.2;
      for (const ch of [0, 1]) {
        g.beginPath();
        for (let i = from; i < rec.samples.length; i++) { const x = ((i - from) / n) * w, y = h * (0.32 + 0.42 * ch) - rec.samples[i][ch] * (h / 170); if (i === from) g.moveTo(x, y); else g.lineTo(x, y); }
        g.stroke();
      }
      if (t - last > 500) {
        last = t; setOn(rec.recording);
        const x = rec.samples.slice(-512).map(([l, r]) => (l + r) / 2);
        if (x.length === 512) setBands(bandPower(x, rec.source.rate));
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [rec]);

  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rec.csv()], { type: 'text/csv' }));
    a.download = 'simulated-ear-eeg.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return <>
    <p><b>Simulated data.</b> No sensor is connected. This lane shows how ear signals would line up with what the glasses see.</p>
    <canvas ref={canvas} className="wave" role="img" aria-label="Left and right ear signal, last six seconds" />
    <div className="row">
      <button className="primary" onClick={() => { if (rec.recording) rec.stop(); else rec.start(); setOn(rec.recording); }}>{on ? 'Stop recording' : 'Record'}</button>
      <button disabled={on || !rec.samples.length} onClick={download}>Export CSV</button>
    </div>
    <dl className="bands">{(Object.keys(BANDS) as Band[]).map((b) => <div key={b}>
      <dt>{b} <span>{BANDS[b].join(' to ')} Hz</span></dt>
      <dd><i style={{ width: `${(bands?.[b] ?? 0) * 100}%` }} /><span>{bands ? `${Math.round(bands[b] * 100)}%` : '–'}</span></dd>
    </div>)}</dl>
    <p className="small">Each time someone is recognized or a question is asked, a marker is added to the signal and the CSV.</p>
  </>;
}
