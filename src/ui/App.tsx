import { useState, useSyncExternalStore } from 'react';
import { engine } from '../core/engine';
import { Glasses } from './Glasses';
import { People } from './People';
import { Memory } from './Memory';
import { Signal } from './Signal';
import { Setup } from './Setup';

export const useEngine = () => useSyncExternalStore(engine.subscribe, engine.snapshot);
const TABS = ['People', 'Memory', 'Signal', 'Setup'] as const;

export function App() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('People');
  return (
    <main>
      <Glasses />
      <section className="panel" aria-label="Caregiver">
        <nav>{TABS.map((t) => <button key={t} aria-pressed={t === tab} onClick={() => setTab(t)}>{t}</button>)}</nav>
        <div className="body">
          {tab === 'People' && <People />}
          {tab === 'Memory' && <Memory />}
          {tab === 'Signal' && <Signal />}
          {tab === 'Setup' && <Setup />}
        </div>
      </section>
    </main>
  );
}
