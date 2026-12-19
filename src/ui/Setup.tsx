import { useState } from 'react';
import { engine } from '../core/engine';
import { useEngine } from './App';

export function Setup() {
  const { settings: v, cloudAvailable, cloudError, objectsReady, phase } = useEngine();
  const [sure, setSure] = useState(false);
  const check = (k: 'cloud' | 'speak' | 'boxes', title: string, help: string, disabled = false) => (
    <label className="check"><input id={`s-${k}`} type="checkbox" checked={v[k] && !disabled} disabled={disabled} onChange={(e) => engine.setSettings({ [k]: e.target.checked })} /><span><b>{title}</b>{help}</span></label>
  );
  return <form onSubmit={(e) => e.preventDefault()}>
    <label>Wearer's name<input id="s-wearer" value={v.wearer} onChange={(e) => engine.setSettings({ wearer: e.target.value })} /></label>
    <label>Caregiver's name<input id="s-carer" value={v.caregiver} onChange={(e) => engine.setSettings({ caregiver: e.target.value })} /></label>
    <label>Caregiver's phone<input id="s-phone" type="tel" value={v.phone} onChange={(e) => engine.setSettings({ phone: e.target.value })} /></label>
    {check('cloud', 'AI memory and answers', cloudAvailable ? 'Sends a still frame to Claude when the scene changes and when you ask. Open questions also send saved memories, including names and facts. Describes the whole scene, and finds keys, glasses and wallets, which on-device detection can\'t.' : 'Add ANTHROPIC_API_KEY to .env.local and restart to turn this on.', !cloudAvailable)}
    {check('speak', 'Speak out loud', 'Says who has arrived and reads answers.')}
    {check('boxes', 'Show what it detects', 'Outlines and confidence for testing. The wearer would not see these.')}
    {cloudError && <p className="error" role="alert">{cloudError}</p>}
    {phase === 'running' && !objectsReady && <p className="error">Object detection didn't load, so only faces are tracked. Run npm run models, then reload.</p>}
    <p className="small">Both memories are stored in this browser only. Video is never saved.</p>
    <div className="row">{sure ? <><button className="danger" onClick={() => { void engine.eraseAll(); setSure(false); }}>Erase both memories</button><button onClick={() => setSure(false)}>Keep</button></> : <button onClick={() => setSure(true)}>Erase all data</button>}</div>
  </form>;
}
