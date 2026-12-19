import { describe, expect, it } from 'vitest';
import { FaceTracker, matchFace, nameFaces } from '../src/core/faces';
import { describePlace, explain, guessRoom, learn, recent, remember, unlearn, usualPlace, whereText } from '../src/core/memory';
import { answerLocally, type AskContext } from '../src/core/answer';
import { bandPower, Recorder, SimulatedEar } from '../src/core/signal';
import type { DetectedObject, Person, Sighting } from '../src/core/types';

const vec = (x: number) => [x, ...Array(127).fill(0)];
const person = (name: string, x: number, relation = ''): Person => ({ id: name, name, relation, note: '', descriptors: [vec(x)] });
const face = (x: number) => ({ box: { x: 0, y: 0, w: 0.3, h: 0.3 }, descriptor: vec(x) });
const anna = person('Anna', 0, 'Daughter');
const obj = (label: string, x: number, y: number, w: number, h: number): DetectedObject => ({ label, score: 0.9, box: { x, y, w, h } });
const now = new Date('2026-12-16T15:00:00').getTime();
const ctx = (p: Partial<AskContext> = {}): AskContext => ({
  now, people: [anna], present: [], sightings: [], events: [], places: [], facts: [], inView: [], unknownFace: false,
  settings: { wearer: 'Rose', caregiver: 'Sam', phone: '555-0100', cloud: false, speak: false, boxes: true }, ...p,
});
const saw = (item: string, place: string, minsAgo: number, room = ''): Sighting => ({ id: item, item, place, room, ts: now - minsAgo * 60_000, source: 'cloud' });

describe('faces', () => {
  it('matches close faces and rejects far ones', () => {
    expect(matchFace(vec(0.3), [anna])?.person.name).toBe('Anna');
    expect(matchFace(vec(0.5), [anna])).toBeNull();
  });
  it('gives a name to only the closest face', () => expect(nameFaces([face(0.4), face(0.2), face(0.9)], [anna]).map((f) => f.person?.name)).toEqual([undefined, 'Anna', undefined]));
  it('names no one when two people are equally likely', () => expect(matchFace(vec(0.2), [anna, person('Beth', 0.4)])).toBeNull());
  it('needs several frames, announces once, and notices leaving', () => {
    const t = new FaceTracker();
    expect(t.update([face(0)], [anna], 0).arrived).toEqual([]);
    t.update([face(0)], [anna], 500);
    expect(t.update([face(0)], [anna], 1000).announce).toEqual([anna]);
    expect(t.update([face(0)], [anna], 1500).announce).toEqual([]);
    let left: Person[] = [];
    for (let ms = 2000; ms <= 11_000; ms += 500) left = left.concat(t.update([], [anna], ms).left);
    expect(left).toEqual([anna]);
    let again = { arrived: 0, announce: 0 };
    for (let ms = 12_000; ms <= 14_000; ms += 500) { const u = t.update([face(0)], [anna], ms); again = { arrived: again.arrived + u.arrived.length, announce: again.announce + u.announce.length }; }
    expect(again).toEqual({ arrived: 1, announce: 0 });
  });
});

describe('memory', () => {
  const table = obj('dining table', 0, 0.5, 1, 0.5);
  it('describes places', () => {
    const phone = obj('cell phone', 0.4, 0.5, 0.1, 0.1), tv = obj('tv', 0.5, 0.2, 0.2, 0.2);
    expect(describePlace(phone, [phone, table])).toBe('on the table');
    expect(describePlace(phone, [phone, tv])).toBe('next to the TV');
    expect(describePlace(phone, [phone])).toBe('');
    expect(guessRoom([obj('refrigerator', 0, 0, 1, 1)])).toBe('kitchen');
  });
  it('refreshes an unmoved item, adds a row when it moves, keeps the better description', () => {
    const s = { item: 'Phone', room: 'kitchen', source: 'device' as const };
    let l = remember([], { ...s, place: 'on the table' }, 0);
    l = remember(l, { ...s, place: 'on the table' }, 100_000);
    expect(l).toHaveLength(1); expect(l[0].ts).toBe(100_000);
    l = remember(l, { ...s, place: '' }, 110_000);
    expect(l[0].place).toBe('on the table');
    l = remember(l, { ...s, place: 'on the couch' }, 120_000);
    expect(l.map((x) => x.place)).toEqual(['on the couch', 'on the table']);
  });
  it('does not repeat the room', () => expect(whereText({ place: 'on the kitchen counter', room: 'kitchen' })).toBe('on the kitchen counter'));
});

const DAY = 86_400_000;
const daysAgo = (item: string, place: string, d: number, room = ''): Sighting => saw(item, place, d * 1440, room);

describe('short-term to long-term', () => {
  it('fades short-term memory after three days', () => expect(recent([saw('phone', 'a', 5), daysAgo('cup', 'b', 2), daysAgo('book', 'c', 4)], now).map((s) => s.item)).toEqual(['phone', 'cup']));
  it('learns a usual place from separate days, not from one long look', () => {
    let p = learn([], daysAgo('keys', 'on the hook', 2, 'hall'));
    p = learn(p, { ...daysAgo('keys', 'on the hook', 2, 'hall'), ts: now - 2 * DAY + 120_000 });
    expect(usualPlace(p, 'keys')).toMatchObject({ habit: false, days: 1 });
    p = learn(p, daysAgo('keys', 'on the hook', 1, 'hall'));
    p = learn(p, saw('keys', 'on the couch', 5, 'living room'));
    expect(usualPlace(p, 'keys')).toMatchObject({ habit: true, days: 2, where: 'on the hook, in the hall' });
  });
  it('falls back to the room when the spot varies', () => {
    const p = [daysAgo('cup', 'by the sink', 2, 'kitchen'), daysAgo('cup', 'on the counter', 1, 'kitchen')].reduce(learn, []);
    expect(usualPlace(p, 'cup')).toMatchObject({ habit: true, where: 'in the kitchen' });
  });
  it('skips saving when nothing changed, and ignores unclear places', () => {
    const p = learn([], saw('cup', 'on the table', 1));
    expect(learn(p, { ...saw('cup', 'on the table', 1), ts: now - 59_000 })).toBe(p);
    expect(learn(p, saw('book', '', 1))).toBe(p);
  });
  it('takes back a mistaken sighting', () => {
    const p = [daysAgo('cup', 'on the bed', 1), saw('cup', 'on the bed', 1)].reduce(learn, []);
    expect(unlearn(p, saw('cup', 'on the bed', 1))[0].days).toHaveLength(1);
    expect(unlearn(learn([], saw('cup', 'on the bed', 1)), saw('cup', 'on the bed', 1))).toEqual([]);
  });
  it('explains what it does with each detection', () => {
    const table = obj('dining table', 0, 0.5, 1, 0.5), cup = obj('cup', 0.4, 0.5, 0.1, 0.1), all = [table, cup];
    expect(explain(cup, all)).toBe('Short-term memory: on the table');
    expect(explain({ ...cup, score: 0.4 }, all)).toContain('Not sure');
    expect(explain(table, all)).toContain('Helps');
    expect(explain(obj('dog', 0, 0, 1, 1), all)).toContain('not remembered');
  });
});

describe('answers', () => {
  const ask = (q: string, p?: Partial<AskContext>) => answerLocally(q, ctx(p))?.text;
  it('finds things, through other names too', () => {
    const sightings = [saw('phone', 'on the table', 5, 'kitchen'), saw('reading glasses', 'on the shelf', 20), saw('wine glass', 'on the bar', 1)];
    expect(ask('Where is my phone?', { sightings })).toBe('I saw your phone on the table, in the kitchen, 5 minutes ago.');
    expect(ask("where's my cell phone", { sightings })).toContain('on the table');
    expect(ask('where did I put my glasses', { sightings })).toContain('on the shelf');
    expect(ask('where are my keys', { sightings })).toContain("haven't seen");
  });
  it('only names people who are really in view', () => {
    expect(ask('who is this?')).toContain("don't see anyone");
    expect(ask('Who is this?', { unknownFace: true })).toContain("don't know this person");
    expect(ask("Who's this?", { present: [anna] })).toBe('This looks like Anna, your daughter.');
  });
  it('handles dates, visits and where someone is', () => {
    expect(ask('what day is it')).toBe("It's Wednesday, December 16.");
    const events = [{ id: '1', ts: now - 3_600_000, type: 'arrived' as const, text: 'Anna', personId: 'Anna' }];
    expect(ask('who visited today', { events })).toBe("Today you've seen Anna.");
    expect(ask('where is my daughter', { events })).toContain('about 1 hour ago');
  });
  it('prefers recent sightings, then facts, then usual places', () => {
    const places = [daysAgo('keys', 'on the hook', 9), daysAgo('keys', 'on the hook', 8), daysAgo('wallet', 'on the desk', 6)].reduce(learn, []);
    const facts = [{ id: 'f', topic: 'passport', text: 'Your passport is in the desk drawer.' }];
    expect(ask('where are my keys', { places, sightings: [saw('keys', 'on the couch', 5)] })).toContain('on the couch');
    expect(ask('where are my keys', { places })).toBe("I haven't seen your keys lately, but the usual place is on the hook.");
    expect(ask('where is my wallet', { places })).toBe('I last saw your wallet on the desk, 6 days ago. It may have moved.');
    expect(ask('where is my passport', { facts })).toBe('Your passport is in the desk drawer.');
    expect(ask('tell me about my passport', { facts })).toBe('Your passport is in the desk drawer.');
  });
  it('knows people by name, but never names the person in view from a question', () => {
    expect(ask('who is Anna?')).toBe('Anna is your daughter.');
    expect(ask('who is this, is she my daughter?', { unknownFace: true })).toContain("don't know this person");
    expect(ask('who is the president')).toBeUndefined();
    expect(ask('where is Anna', { people: [{ ...anna, lastSeen: now - 10 * DAY }] })).toContain('10 days ago');
  });
  it('recaps today and yesterday separately', () => {
    const events = [
      { id: '1', ts: now - 3_600_000, type: 'moment' as const, text: 'made tea' },
      { id: '2', ts: now - DAY, type: 'arrived' as const, text: 'Anna', personId: 'Anna' },
    ];
    expect(ask('what did I do today?', { events })).toBe('Today: Around 2:00 PM you made tea.');
    expect(ask('what happened yesterday', { events })).toBe('Yesterday: You saw Anna.');
    expect(ask('who visited yesterday', { events })).toBe('Yesterday you saw Anna.');
    expect(ask('who visited today', { events })).toContain("haven't seen anyone");
  });
  it('never says a dose was taken', () => expect(ask('did I take my pills?', { sightings: [saw('pills', 'on the sink', 2)] })).toContain('check with Sam'));
  it('puts help first', () => { for (const q of ["I'm lost", 'I’ve fallen', 'help me']) expect(answerLocally(q, ctx())?.help).toBe(true); expect(answerLocally('I lost my phone', ctx())?.help).toBeUndefined(); });
  it('admits when it has no rule', () => expect(answerLocally('why is the sky blue', ctx())).toBeNull());
});

describe('signal', () => {
  it('finds a 10 Hz wave in the alpha band', () => expect(bandPower(Array.from({ length: 512 }, (_, i) => Math.sin((2 * Math.PI * 10 * i) / 250)), 250).alpha).toBeGreaterThan(0.95));
  it('labels exports as synthetic and keeps markers on their sample', () => {
    const r = new Recorder(); const ear = new SimulatedEar();
    r.samples = Array.from({ length: 4 }, () => ear.next()); r.markers = [{ at: 2, text: 'arrived: Anna' }];
    const rows = r.csv().split('\n');
    expect(rows[0]).toContain('SYNTHETIC'); expect(rows[4]).toContain('"arrived: Anna"');
  });
});
