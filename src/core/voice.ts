/** Browser speech in and out. Both are optional: the typed box always works. */
interface Recognition { lang: string; interimResults: boolean; start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null }
const Ctor = typeof window === 'undefined' ? undefined
  : ((window as never as Record<string, new () => Recognition>).SpeechRecognition ?? (window as never as Record<string, new () => Recognition>).webkitSpeechRecognition);
export const canListen = !!Ctor;

export function speak(text: string) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US'; u.rate = 0.92;
  speechSynthesis.speak(u);
}
/** iPhones only allow speech after a tap has triggered it once. Call from a click. */
export function unlockSpeech() {
  if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); }
}
export const hush = () => { if ('speechSynthesis' in window) speechSynthesis.cancel(); };

export function listen(onText: (t: string) => void): { done: Promise<{ text: string; error?: string }>; stop(): void } {
  const r = new Ctor!();
  r.lang = 'en-US'; r.interimResults = true;
  let text = '', error: string | undefined;
  const done = new Promise<{ text: string; error?: string }>((resolve) => {
    r.onresult = (e) => { text = Array.from(e.results).map((x) => x[0].transcript).join(' ').trim(); onText(text); };
    r.onerror = (e) => { error = e.error; };
    r.onend = () => resolve({ text, error });
  });
  r.start();
  return { done, stop: () => r.stop() };
}
