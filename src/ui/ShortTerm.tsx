import { useEffect, useState } from 'react';
import { engine } from '../core/engine';
import { ago, SHORT_TERM_DAYS, whereText } from '../core/memory';
import { useEngine } from './App';

const VERB = { arrived: 'Saw', left: 'No longer in view:', asked: 'Asked', help: 'Asked for help', moment: 'You' };

export function ShortTerm() {
  const { sightings, events } = useEngine();
  const [q, setQ] = useState('');
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 20_000); return () => clearInterval(t); }, []);
  const now = Date.now(), m = q.toLowerCase();
  const things = sightings.filter((s) => `${s.item} ${whereText(s)}`.includes(m)).slice(0, 60);
  const log = events.filter((e) => e.text.toLowerCase().includes(m)).slice(0, 60);
  return <>
    <p>The last {SHORT_TERM_DAYS} days. Older entries fade, but people and usual places stay in long-term memory.</p>
    <input id="search" type="search" placeholder="Search things and moments" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
    <h3>Where things were</h3>
    {things.length ? <ul className="list">{things.map((s) => (
      <li key={s.id}>
        {s.thumb && <img className="wide" src={s.thumb} alt="" />}
        <div><b>{s.item}</b><span>{whereText(s) || 'place unclear, see picture'}</span><span>{ago(s.ts, now)}</span></div>
        <button onClick={() => engine.removeSighting(s.id)} aria-label={`Forget ${s.item}`}>Forget</button>
      </li>))}</ul> : <p>Nothing noted yet. Phones, cups, bottles, books, remotes and bags show up here when they're seen.</p>}
    <h3>Moments</h3>
    {log.length ? <ul className="log">{log.map((e) => <li key={e.id}><span>{new Date(e.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span> {VERB[e.type]} {e.type === 'asked' || e.type === 'help' ? `“${e.text}”` : e.text}</li>)}</ul> : <p>Visits and questions will be listed here.</p>}
  </>;
}
