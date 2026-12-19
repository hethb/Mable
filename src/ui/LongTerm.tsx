import { useState } from 'react';
import { engine } from '../core/engine';
import { ago, usualPlace } from '../core/memory';
import { People } from './People';
import { useEngine } from './App';

export function LongTerm() {
  const { places, facts } = useEngine();
  const [topic, setTopic] = useState('');
  const [text, setText] = useState('');
  const usual = [...new Set(places.map((p) => p.item))].slice(0, 60).map((item) => usualPlace(places, item)!);
  return <>
    <p>Kept until you remove it.</p>
    <h3>People</h3>
    <People />
    <h3>Where things usually are</h3>
    {usual.length ? <ul className="list">{usual.map((u) => (
      <li key={u.item}>
        <div><b>{u.item}</b><span>{u.where}</span><span>{u.habit ? `Usual place, seen on ${u.days} days` : `Last known place, ${ago(u.ts, Date.now())}`}</span></div>
        <button onClick={() => engine.removeItem(u.item)} aria-label={`Forget where ${u.item} is kept`}>Forget</button>
      </li>))}</ul> : <p>Learned over time. A place seen on two different days becomes the usual one.</p>}
    <h3>Facts</h3>
    {facts.length > 0 && <ul className="list">{facts.map((f) => (
      <li key={f.id}><div><b>{f.topic}</b><span>{f.text}</span></div><button onClick={() => engine.removeFact(f.id)} aria-label={`Remove ${f.topic}`}>Remove</button></li>))}</ul>}
    <form onSubmit={(e) => { e.preventDefault(); engine.addFact(topic, text); setTopic(''); setText(''); }}>
      <label>When they ask about<input id="f-topic" placeholder="passport" value={topic} onChange={(e) => setTopic(e.target.value)} /></label>
      <label>Say<input id="f-text" placeholder="Your passport is in the desk drawer." value={text} onChange={(e) => setText(e.target.value)} /></label>
      <div className="row"><button className="primary" disabled={!/[a-z0-9]/i.test(topic) || !text.trim()}>Add fact</button></div>
    </form>
  </>;
}
