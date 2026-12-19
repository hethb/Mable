import { useState, useSyncExternalStore } from 'react';
import { engine } from '../core/engine';
import { Glasses } from './Glasses';
import { Seeing } from './Seeing';
import { ShortTerm } from './ShortTerm';
import { LongTerm } from './LongTerm';
import { Signal } from './Signal';
import { Setup } from './Setup';

export const useEngine = () => useSyncExternalStore(engine.subscribe, engine.snapshot);
const TABS = ['Seeing', 'Short-term', 'Long-term', 'Signal', 'Setup'] as const;

export function App() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Seeing');
  return (
    <main>
      <Glasses />
      <section className="panel" aria-label="Caregiver">
        <nav>{TABS.map((t) => <button key={t} aria-pressed={t === tab} onClick={() => setTab(t)}>{t}</button>)}</nav>
        <div className="body">
          {tab === 'Seeing' && <Seeing />}
          {tab === 'Short-term' && <ShortTerm />}
          {tab === 'Long-term' && <LongTerm />}
          {tab === 'Signal' && <Signal />}
          {tab === 'Setup' && <Setup />}
        </div>
      </section>
    </main>
  );
}
