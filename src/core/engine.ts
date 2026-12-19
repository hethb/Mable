import { createStore, del, get, set } from 'idb-keyval';
import type { DetectedObject, Fact, LogEvent, Person, Place, Settings, Sighting } from './types';
import { uid } from './types';
import { distance, FaceTracker, type NamedFace } from './faces';
import { describePlace, friendly, guessRoom, isPortable, learn, NOTE_SCORE, recent, remember, unlearn, usualPlace, whereText, type Seen } from './memory';
import { answerLocally, describePerson, needsHelp, type Answer, type AskContext } from './answer';
import * as vision from './vision';
import * as voice from './voice';
import { Recorder } from './signal';

export interface State {
  phase: 'idle' | 'loading' | 'running'; message: string; error: string; source: 'camera' | 'video' | null;
  paused: boolean; aspect: number; faces: NamedFace[]; objects: DetectedObject[]; present: Person[]; unknownFace: boolean;
  listening: boolean; heard: string; thinking: boolean; answer: Answer | null;
  /** Short-term memory */ sightings: Sighting[]; events: LogEvent[];
  /** Long-term memory */ people: Person[]; places: Place[]; facts: Fact[];
  /** Claude's reading of the last frame sent, when AI is on. */ scene: { text: string; things: string[]; ts: number } | null;
  settings: Settings;
  cloudAvailable: boolean; cloudError: string; objectsReady: boolean;
}

const FACE_EVERY = 500;
const OBSERVE_EVERY = 12_000;
const ANSWER_FOR = 20_000;
const MOMENT_EVERY = 120_000;
/** Seeing pills in someone's hand doesn't mean a dose was taken, so it is never written down as if it was. */
const MEDICATION = /\b(pills?|medicines?|medications?|meds|tablets?|dose|capsules?|insulin)\b/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const db = createStore('mable', 'kv');

class Engine {
  state: State = {
    phase: 'idle', message: '', error: '', source: null, paused: false, aspect: 16 / 9, faces: [], objects: [], present: [], unknownFace: false,
    listening: false, heard: '', thinking: false, answer: null, people: [], sightings: [], events: [], places: [], facts: [], scene: null,
    settings: { wearer: '', caregiver: '', phone: '', cloud: false, speak: true, boxes: true }, cloudAvailable: false, cloudError: '', objectsReady: false,
  };
  readonly recorder = new Recorder();
  private subs = new Set<() => void>();
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private tracker = new FaceTracker();
  private run = 0;
  private strangerFrames = 0;
  private lastLabels = new Set<string>();
  private lastObserve = 0;
  private lastPrint: number[] | null = null;
  private listener: ReturnType<typeof voice.listen> | null = null;
  private answerTimer?: ReturnType<typeof setTimeout>;
  private askId = 0;

  subscribe = (f: () => void) => { this.subs.add(f); return () => void this.subs.delete(f); };
  snapshot = () => this.state;
  private patch(p: Partial<State>) { this.state = { ...this.state, ...p }; this.subs.forEach((f) => f()); }
  private save(...keys: ('people' | 'sightings' | 'events' | 'places' | 'facts' | 'settings')[]) {
    for (const k of keys) set(k, this.state[k], db).catch((e) => console.warn('Could not save', k, e));
  }

  async boot() {
    const [people = [], sightings = [], events = [], places, facts = [], settings] = await Promise.all([
      get<Person[]>('people', db), get<Sighting[]>('sightings', db), get<LogEvent[]>('events', db), get<Place[]>('places', db), get<Fact[]>('facts', db), get<Settings>('settings', db),
    ].map((p) => p.catch(() => undefined))) as [Person[]?, Sighting[]?, LogEvent[]?, Place[]?, Fact[]?, Settings?];
    this.patch({
      // Data saved before long-term memory existed is carried into it once, before the old rows fade.
      people: people.map((p) => ({ ...p, lastSeen: p.lastSeen ?? events.find((e) => e.personId === p.id)?.ts })),
      places: places ?? [...sightings].reverse().reduce(learn, [] as Place[]),
      sightings, events, facts, settings: { ...this.state.settings, ...settings },
    });
    if (!places) this.save('people', 'places');
    this.fade();
    const status = await fetch('/api/status').then((r) => r.json()).catch(() => null);
    this.patch({ cloudAvailable: status?.cloud === true });
  }

  /* Source ---------------------------------------------------------------- */

  async startCamera(video: HTMLVideoElement) {
    voice.unlockSpeech();
    if (!navigator.mediaDevices?.getUserMedia) return this.patch({ error: 'This browser only allows the camera over https. Open the https address, or use a video.' });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      this.halt();
      this.stream = stream;
      video.srcObject = stream;
      await this.begin(video, 'camera');
    } catch (e) {
      const name = (e as Error).name;
      this.patch({ phase: 'idle', error: name === 'NotAllowedError' ? 'Camera access was blocked. Allow it in your browser settings, or use a video.' : name === 'NotFoundError' ? 'No camera found. Try a video instead.' : `The camera couldn't start (${name}).` });
    }
  }
  async startVideo(video: HTMLVideoElement, file: File) {
    voice.unlockSpeech();
    this.halt();
    video.srcObject = null;
    video.src = URL.createObjectURL(file);
    video.loop = true;
    try { await this.begin(video, 'video'); }
    catch { this.halt(); this.patch({ error: "That video can't be played here. An MP4 (H.264) works in every browser." }); }
  }
  private async begin(video: HTMLVideoElement, source: 'camera' | 'video') {
    const run = ++this.run;
    this.video = video;
    this.patch({ phase: 'loading', error: '', message: 'Starting video', source });
    await video.play();
    this.patch({ aspect: video.videoWidth / video.videoHeight || 16 / 9 });
    try {
      const ready = await vision.loadModels((message) => this.patch({ message }));
      if (run !== this.run) return;
      this.patch({ phase: 'running', message: '', objectsReady: ready.objects });
    } catch (e) {
      console.error(e);
      if (run === this.run) { this.halt(); this.patch({ error: "The recognition models didn't load. Run npm install again, then reload." }); }
      return;
    }
    void this.loop(run);
  }
  halt() {
    this.run++;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) { this.video.pause(); if (this.video.src) URL.revokeObjectURL(this.video.src); this.video.removeAttribute('src'); this.video.srcObject = null; this.video.load(); }
    this.video = null;
    this.tracker.reset(); this.lastLabels.clear(); this.lastPrint = null; this.strangerFrames = 0;
    this.patch({ phase: 'idle', source: null, paused: false, faces: [], objects: [], present: [], unknownFace: false, scene: null, message: '', error: '' });
  }
  togglePause() {
    this.tracker.reset(); this.lastLabels.clear(); this.strangerFrames = 0;
    this.patch({ paused: !this.state.paused, faces: [], objects: [], present: [], unknownFace: false, scene: null });
  }

  /* Watching --------------------------------------------------------------- */

  private frame(maxSide: number) {
    const v = this.video;
    return v && v.readyState >= 2 && v.videoWidth ? vision.draw(v, v.videoWidth, v.videoHeight, maxSide) : null;
  }
  private async loop(run: number) {
    while (run === this.run) {
      const t0 = performance.now();
      if (!this.state.paused && !document.hidden) {
        try { await this.look(run); } catch (e) { console.error('Frame skipped', e); }
      }
      await sleep(Math.max(60, FACE_EVERY - (performance.now() - t0)));
    }
  }
  private async look(run: number) {
    const frame = this.frame(800);
    if (!frame) return;
    const aspect = frame.width / frame.height;
    const detected = await vision.detectFaces(frame);
    if (run !== this.run || this.state.paused) return;
    const now = Date.now();
    const up = this.tracker.update(detected, this.state.people, now);
    const moved = new Set([...up.arrived, ...up.left].map((p) => p.id));
    if (moved.size) {
      this.patch({ people: this.state.people.map((p) => (moved.has(p.id) ? { ...p, lastSeen: now } : p)) });
      this.save('people');
    }
    const { people } = this.state;
    for (const p of up.arrived) this.log('arrived', p.name, p.id, now);
    for (const p of up.left) this.log('left', p.name, p.id, now);
    const stranger = up.faces.some((f) => !f.person && f.box.h > 0.15);
    this.strangerFrames = stranger ? Math.min(6, this.strangerFrames + 1) : Math.max(0, this.strangerFrames - 1);

    const objects = vision.detectObjects(frame);
    this.patch({ aspect, faces: up.faces, objects, present: people.filter((p) => this.tracker.present.has(p.id)), unknownFace: this.strangerFrames >= 4 });
    this.noteObjects(objects, frame, now);
    if (up.announce.length && this.state.settings.speak && !this.state.listening && !this.state.thinking) voice.speak(up.announce.map(describePerson).join(' '));
    void this.observe(now);
  }
  private noteObjects(objects: DetectedObject[], frame: HTMLCanvasElement, now: number) {
    const portable = objects.filter((o) => isPortable(o.label) && o.score >= NOTE_SCORE);
    // Two looks in a row, so a single misread frame is never remembered.
    const steady = portable.filter((o) => this.lastLabels.has(o.label));
    this.lastLabels = new Set(portable.map((o) => o.label));
    if (!steady.length) return;
    const room = guessRoom(objects);
    this.note(steady.map((o) => ({ item: friendly(o.label), place: describePlace(o, objects), room, thumb: vision.thumb(frame, o.box), source: 'device' })), now);
  }
  /** Every sighting goes into short-term memory, and its place into long-term. */
  private note(seen: Seen[], now: number) {
    let { sightings, places } = this.state;
    for (const s of seen) {
      if (!s.item.trim()) continue;
      sightings = remember(sightings, s, now);
      places = learn(places, sightings[0]);
    }
    const learned = places !== this.state.places;
    this.patch({ sightings: recent(sightings, now), places });
    this.save('sightings');
    if (learned) this.save('places');
  }
  /** Lets go of short-term memories that are too old. What matters from them is already in long-term. */
  private fade(now = Date.now()) {
    const sightings = recent(this.state.sightings, now), events = recent(this.state.events, now);
    if (sightings.length === this.state.sightings.length && events.length === this.state.events.length) return;
    this.patch({ sightings, events });
    this.save('sightings', 'events');
  }
  private get cloud() { return this.state.cloudAvailable && this.state.settings.cloud; }
  private async observe(now: number) {
    if (!this.cloud || now - this.lastObserve < OBSERVE_EVERY) return;
    const frame = this.frame(1024);
    if (!frame) return;
    const print = vision.fingerprint(frame);
    if (!vision.changed(this.lastPrint, print)) return;
    this.lastObserve = now; this.lastPrint = print;
    const run = this.run;
    try {
      const last = this.state.events.find((e) => e.type === 'moment');
      const r: { room: string; items: { item: string; place: string }[]; scene: string; things: string[]; activity: string } = await this.post('/api/observe', {
        image: frame.toDataURL('image/jpeg', 0.8), previous: last && now - last.ts < 3_600_000 ? last.text : '',
      });
      if (run !== this.run || this.state.paused) return;
      const pic = vision.thumb(frame);
      this.note(r.items.slice(0, 12).map((i) => ({ ...i, room: r.room.toLowerCase(), thumb: pic, source: 'cloud' })), now);
      this.patch({ scene: { text: r.scene, things: r.things.slice(0, 40), ts: now }, cloudError: '' });
      const did = r.activity.trim().replace(/\.$/, '');
      if (did && did !== last?.text && !MEDICATION.test(did) && (!last || now - last.ts > MOMENT_EVERY)) this.log('moment', did, undefined, now);
    } catch { this.patch({ cloudError: "AI memory isn't responding. On-device recognition is still running." }); }
  }
  private async post(url: string, body: unknown) {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(25_000) });
    if (!r.ok) throw new Error(`${url} ${r.status}`);
    return r.json();
  }
  private log(type: LogEvent['type'], text: string, personId?: string, ts = Date.now()) {
    this.patch({ events: [{ id: uid(), ts, type, text, personId }, ...recent(this.state.events, ts)].slice(0, 500) });
    this.save('events');
    this.recorder.mark(`${type}: ${text}`);
  }

  /* Asking ----------------------------------------------------------------- */

  /** The tap on the glasses. */
  async tap() {
    if (this.state.listening) return this.listener?.stop();
    if (this.state.thinking) return;
    voice.hush();
    if (!voice.canListen) return this.show({ text: "This browser can't listen. Type your question below." }, false);
    this.patch({ listening: true, heard: '', answer: null });
    try {
      this.listener = voice.listen((heard) => this.patch({ heard }));
      const { text, error } = await this.listener.done;
      this.patch({ listening: false });
      if (text) return void this.ask(text);
      this.show({ text: error === 'not-allowed' || error === 'service-not-allowed' ? 'The microphone is blocked. Allow it in your browser settings, or type below.' : "I didn't catch that. Tap to try again." }, false);
    } catch { this.patch({ listening: false }); this.show({ text: "I couldn't start listening. Type your question below." }, false); }
  }
  async ask(question: string) {
    const q = question.trim();
    if (!q) return;
    const id = ++this.askId;
    this.fade();
    this.log(needsHelp(q) ? 'help' : 'asked', q);
    const s = this.state;
    const ctx: AskContext = {
      now: Date.now(), settings: s.settings, people: s.people, present: s.present, sightings: s.sightings, events: s.events, places: s.places, facts: s.facts,
      inView: [...new Set(s.objects.map((o) => friendly(o.label)).filter((l) => l !== 'person'))], unknownFace: s.unknownFace,
    };
    const local = answerLocally(q, ctx);
    // Anything on record is answered on the device: instant, and never a guess. AI gets the rest.
    if ((local && !local.miss) || !this.cloud) return this.show(local ?? { text: `I can't answer that one${s.settings.caregiver ? `. ${s.settings.caregiver} may be able to help.` : ' without AI answers turned on.'}` });

    this.patch({ thinking: true, answer: null, heard: q });
    try {
      const frame = s.paused ? null : this.frame(1024);
      const r: { answer: string; needsHelp: boolean } = await this.post('/api/ask', { question: q, image: frame?.toDataURL('image/jpeg', 0.8), context: this.brief(ctx) });
      if (id === this.askId) this.show({ text: r.answer, help: r.needsHelp, thumb: local?.thumb });
    } catch {
      if (id === this.askId) this.show(local ?? { text: "I can't reach my answers right now. Please try again in a moment." });
    }
  }
  private brief(c: AskContext) {
    const at = (ts: number) => `${Math.round((c.now - ts) / 60_000)} min ago`;
    return {
      now: new Date(c.now).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' }), wearer: c.settings.wearer, caregiver: c.settings.caregiver,
      present: c.present.map((p) => p.name), unknownPersonInView: c.unknownFace,
      shortTerm: {
        sightings: c.sightings.slice(0, 80).map((s) => ({ item: s.item, where: whereText(s), seen: at(s.ts) })),
        events: c.events.slice(0, 60).map((e) => ({ type: e.type, text: e.text, when: at(e.ts) })),
      },
      longTerm: {
        people: c.people.map(({ name, relation, note, lastSeen }) => ({ name, relation, note, lastSeen: lastSeen && at(lastSeen) })),
        usualPlaces: [...new Set(c.places.map((p) => p.item))].slice(0, 80).map((item) => usualPlace(c.places, item)!).map((u) => ({ item: u.item, where: u.where, daysSeenThere: u.days, lastSeen: at(u.ts) })),
        facts: c.facts.map(({ topic, text }) => ({ topic, text })),
      },
    };
  }
  private show(answer: Answer, say = true) {
    clearTimeout(this.answerTimer);
    this.patch({ thinking: false, heard: '', answer });
    if (say && this.state.settings.speak) voice.speak(answer.text);
    if (!answer.help) this.answerTimer = setTimeout(() => this.patch({ answer: null }), ANSWER_FOR);
  }
  dismiss() { voice.hush(); this.patch({ answer: null }); }

  /* People and data -------------------------------------------------------- */

  /** Collects a few angles of the largest face in view over about three seconds. */
  async captureFace(): Promise<{ descriptors: number[][]; thumb: string }> {
    const descriptors: number[][] = [];
    let pic = '';
    for (let i = 0; i < 10 && descriptors.length < 5; i++) {
      const frame = this.frame(1024);
      const f = frame && vision.biggest(await vision.detectFaces(frame));
      if (frame && f && (!descriptors.length || distance(descriptors[0], f.descriptor) < 0.45)) { descriptors.push(f.descriptor); pic ||= vision.thumb(frame, f.box, true); }
      await sleep(250);
    }
    if (descriptors.length < 2) throw new Error("I couldn't see a clear face. Move closer, with light on their face.");
    return { descriptors, thumb: pic };
  }
  async facesFromPhotos(files: File[]): Promise<{ descriptors: number[][]; thumb: string }> {
    await vision.loadModels(() => {});
    const descriptors: number[][] = [];
    let pic = '';
    for (const file of files.slice(0, 10)) {
      const bmp = await createImageBitmap(file).catch(() => null);
      if (!bmp) continue;
      const c = vision.draw(bmp, bmp.width, bmp.height, 1024);
      const found = await vision.detectFaces(c);
      // A group photo can't tell us which face is theirs.
      if (found.length !== 1) continue;
      descriptors.push(found[0].descriptor); pic ||= vision.thumb(c, found[0].box, true);
    }
    if (!descriptors.length) throw new Error('None of those photos show exactly one clear face. Try a photo of them alone.');
    return { descriptors, thumb: pic };
  }
  savePerson(p: Omit<Person, 'id'> & { id?: string }) {
    const known = this.state.people.find((x) => x.id === p.id);
    // They may have been seen again while the form was open.
    const person = { ...p, id: p.id ?? uid(), lastSeen: known?.lastSeen };
    this.patch({ people: known ? this.state.people.map((x) => (x.id === person.id ? person : x)) : [...this.state.people, person] });
    this.save('people');
  }
  removePerson(id: string) {
    this.patch({ people: this.state.people.filter((p) => p.id !== id), present: this.state.present.filter((p) => p.id !== id) });
    this.tracker.present.delete(id);
    this.save('people');
  }
  removeSighting(id: string) {
    const s = this.state.sightings.find((x) => x.id === id);
    if (!s) return;
    this.patch({ sightings: this.state.sightings.filter((x) => x !== s), places: unlearn(this.state.places, s) });
    this.save('sightings', 'places');
  }
  removeItem(item: string) { this.patch({ places: this.state.places.filter((p) => p.item !== item) }); this.save('places'); }
  addFact(topic: string, text: string) { this.patch({ facts: [...this.state.facts, { id: uid(), topic: topic.trim(), text: text.trim() }] }); this.save('facts'); }
  removeFact(id: string) { this.patch({ facts: this.state.facts.filter((f) => f.id !== id) }); this.save('facts'); }
  setSettings(s: Partial<Settings>) {
    this.patch({ settings: { ...this.state.settings, ...s } });
    if (s.speak === false) voice.hush();
    this.save('settings');
  }
  async eraseAll() {
    this.halt();
    await Promise.all(['people', 'sightings', 'events', 'places', 'facts'].map((k) => del(k, db)));
    this.patch({ people: [], sightings: [], events: [], places: [], facts: [], answer: null });
  }
}

export const engine = new Engine();
