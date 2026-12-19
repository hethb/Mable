import { useRef, useState } from 'react';
import { engine } from '../core/engine';
import { friendly, isPortable } from '../core/memory';
import type { Box } from '../core/types';
import { useEngine } from './App';

const place = (b: Box) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });

/** What the wearer sees. Tapping the view stands in for tapping the glasses. */
export function Glasses() {
  const s = useEngine();
  const video = useRef<HTMLVideoElement>(null);
  const [text, setText] = useState('');
  const on = s.phase === 'running';

  return (
    <section className="glasses" aria-label="Glasses view">
      <div className="stage">
        <div className="lens" style={{ aspectRatio: s.aspect, ['--ar' as string]: s.aspect }} hidden={s.phase === 'idle'}>
          <video ref={video} playsInline muted />
          {on && s.settings.boxes && <div className="boxes" aria-hidden>
            {s.objects.map((o, i) => <i key={i} className={isPortable(o.label) ? '' : 'dim'} style={place(o.box)}><b>{friendly(o.label)} {Math.round(o.score * 100)}%</b></i>)}
            {s.faces.map((f, i) => <i key={`f${i}`} className={f.person ? 'known' : 'face'} style={place(f.box)}><b>{f.person?.name ?? 'Not saved'}</b></i>)}
          </div>}
          {on && <button className="tap" onClick={() => engine.tap()} aria-label={s.listening ? 'Stop listening' : 'Tap the glasses to ask a question'} />}
        </div>

        {s.phase === 'idle' && <div className="start">
          <h1>Mable</h1>
          <p>Point it at a room or play a video. It names people you've saved and remembers where things were left.</p>
          {s.error && <p className="error" role="alert">{s.error}</p>}
          <button className="primary" onClick={() => engine.startCamera(video.current!)}>Use camera</button>
          <label className="button">Choose a video
            <input id="video-file" type="file" accept="video/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void engine.startVideo(video.current!, f); e.target.value = ''; }} />
          </label>
        </div>}
        {s.phase === 'loading' && <div className="note" role="status">{s.message}…</div>}

        {on && <>
          <div className="top">
            <span className={s.paused ? 'off' : ''}>{s.paused ? 'Paused, nothing is saved' : 'Remembering'}</span>
            <button onClick={() => engine.togglePause()}>{s.paused ? 'Resume' : 'Pause'}</button>
            <button onClick={() => engine.halt()}>Stop</button>
          </div>
          <Card />
        </>}
      </div>

      {on && <form className="ask" onSubmit={(e) => { e.preventDefault(); void engine.ask(text); setText(''); }}>
        <input id="question" value={text} onChange={(e) => setText(e.target.value)} placeholder="Or type: where is my phone?" aria-label="Type a question" autoComplete="off" />
        <button className="primary" disabled={!text.trim() || s.thinking}>Ask</button>
      </form>}
    </section>
  );
}

function Card() {
  const s = useEngine();
  if (s.listening) return <div className="card" aria-live="polite"><h2>{s.heard || 'Listening…'}</h2></div>;
  if (s.thinking) return <div className="card" aria-live="polite"><p>{s.heard}</p><h2>One moment…</h2></div>;
  if (s.answer) return (
    <div className={`card ${s.answer.help ? 'help' : ''}`} role="status">
      {s.answer.thumb && <img src={s.answer.thumb} alt="Where it was last seen" />}
      <h2 className="answer">{s.answer.text}</h2>
      <div className="row">
        {s.answer.help && s.settings.phone && <a className="button call" href={`tel:${s.settings.phone.replace(/[^+\d]/g, '')}`}>Call {s.settings.caregiver || s.settings.phone}</a>}
        <button onClick={() => engine.dismiss()}>OK</button>
      </div>
    </div>
  );
  if (s.present.length) return (
    <div className="card who" role="status">
      {s.present.slice(0, 3).map((p) => <div key={p.id}>
        {p.thumb && <img src={p.thumb} alt="" />}
        <div><h2>{p.name}</h2><p>{[p.relation && `Your ${p.relation.toLowerCase()}`, p.note].filter(Boolean).join('. ')}</p></div>
      </div>)}
    </div>
  );
  return <div className="hint">{s.unknownFace ? "Someone I don't know yet" : 'Tap anywhere to ask'}</div>;
}
