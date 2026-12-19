import { useState } from 'react';
import { engine } from '../core/engine';
import { ago } from '../core/memory';
import type { Person } from '../core/types';
import { useEngine } from './App';

type Draft = Omit<Person, 'id'> & { id?: string };
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

export function People() {
  const { people, phase, present } = useEngine();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const scan = async (label: string, get: () => Promise<{ descriptors: number[][]; thumb: string }>) => {
    setBusy(label); setError('');
    try {
      const r = await get();
      setDraft((d) => (d ? { ...d, descriptors: [...d.descriptors, ...r.descriptors].slice(-20), thumb: d.thumb ?? r.thumb } : { name: '', relation: '', note: '', ...r }));
    } catch (e) { setError(message(e)); }
    setBusy('');
  };
  const sources = <div className="row">
    <button className="primary" disabled={phase !== 'running' || !!busy} onClick={() => scan('Hold steady, looking at their face…', () => engine.captureFace())}>{draft ? 'Add another look' : 'Add person in view'}</button>
    <label className={`button ${busy ? 'disabled' : ''}`}>{draft ? 'Add photos' : 'Add from photos'}
      <input id="photos" type="file" accept="image/*" multiple disabled={!!busy} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void scan('Reading photos…', () => engine.facesFromPhotos(f)); }} />
    </label>
  </div>;
  const status = <>{busy && <p role="status">{busy}</p>}{error && <p className="error" role="alert">{error}</p>}</>;

  if (draft) return (
    <form onSubmit={(e) => { e.preventDefault(); engine.savePerson({ ...draft, name: draft.name.trim(), relation: draft.relation.trim(), note: draft.note.trim() }); setDraft(null); }}>
      <div className="who-head">{draft.thumb && <img src={draft.thumb} alt="" />}<p>{draft.descriptors.length} look{draft.descriptors.length === 1 ? '' : 's'} saved. More angles make recognition steadier.</p></div>
      <label>Name<input id="p-name" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      <label>Relationship<input id="p-rel" placeholder="Daughter, neighbor, nurse" value={draft.relation} onChange={(e) => setDraft({ ...draft, relation: e.target.value })} /></label>
      <label>Something helpful to say<input id="p-note" placeholder="She visits on Sundays" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} /></label>
      {sources}{status}
      <p className="small">Only save people who have agreed to be recognized.</p>
      <div className="row"><button className="primary" disabled={!!busy || !draft.name.trim()}>Save</button><button type="button" onClick={() => setDraft(null)}>Cancel</button></div>
    </form>
  );
  return <>
    {people.length ? <ul className="list">{people.map((p) => (
      <li key={p.id}>
        {p.thumb && <img src={p.thumb} alt="" />}
        <div><b>{p.name}</b><span>{[p.relation, present.includes(p) ? 'here now' : p.lastSeen && `seen ${ago(p.lastSeen, Date.now())}`].filter(Boolean).join(', ')}</span></div>
        <button onClick={() => setDraft(p)}>Edit</button>
        <button onClick={() => engine.removePerson(p.id)} aria-label={`Remove ${p.name}`}>Remove</button>
      </li>))}</ul>
      : <p>No one saved yet. Start the camera or a video, then add whoever is in view. You can also use photos of one person at a time.</p>}
    {sources}{status}
  </>;
}
