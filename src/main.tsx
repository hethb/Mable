import { createRoot } from 'react-dom/client';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import './ui/style.css';
import { App } from './ui/App';
import { engine } from './core/engine';

void engine.boot();
createRoot(document.getElementById('root')!).render(<App />);
