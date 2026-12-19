import { ago, explain, friendly } from '../core/memory';
import { MATCH_DISTANCE } from '../core/faces';
import { useEngine } from './App';

/** For testers: everything in the current frame, how sure the model is, and what memory does with it. */
export function Seeing() {
  const { phase, paused, faces, objects, objectsReady, scene, cloudAvailable, settings, cloudError } = useEngine();
  if (phase !== 'running') return <p>Start the camera or a video. Everything Mable recognizes will be listed here, with how sure it is and what it remembers.</p>;
  if (paused) return <p>Paused. Nothing is being looked at or saved.</p>;
  const ai = cloudAvailable && settings.cloud;
  return <>
    <h3>Faces</h3>
    {faces.length ? <ul className="list">{faces.map((f, i) => (
      <li key={i}>
        <div><b>{f.person?.name ?? 'Unknown face'}</b><span>{f.person ? `Long-term memory: ${f.person.relation.toLowerCase() || 'saved person'}` : 'No clear match in long-term memory'}</span></div>
        {f.d !== undefined && <span className="score">{f.d.toFixed(2)}</span>}
      </li>))}</ul> : <p>No faces in view.</p>}
    {faces.some((f) => f.person) && <p className="small">Face scores are distances, so lower is a closer match. Above {MATCH_DISTANCE} no name is given.</p>}

    <h3>Objects</h3>
    {!objectsReady ? <p className="error">The object model isn't installed, so only faces are tracked. Run npm run models, then reload.</p>
      : objects.length ? <ul className="list">{[...objects].sort((a, b) => b.score - a.score).map((o, i) => (
        <li key={i}><div><b>{friendly(o.label)}</b><span>{explain(o, objects)}</span></div><span className="score">{Math.round(o.score * 100)}%</span></li>))}</ul>
      : <p>No objects recognized in view.</p>}

    <h3>Whole scene</h3>
    {cloudError && <p className="error" role="alert">{cloudError}</p>}
    {!ai ? <p>The on-device model knows 80 kinds of object. Turn on AI memory and answers in Setup to have Claude describe everything in view.</p>
      : scene ? <><p>{scene.text}</p><ul className="things">{scene.things.map((t, i) => <li key={i}>{t}</li>)}</ul><p className="small">From a frame sent {ago(scene.ts, Date.now())}. Updates when the view changes.</p></>
      : !cloudError && <p>Waiting for the first description.</p>}
  </>;
}
