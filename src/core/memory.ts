import type { Box, DetectedObject, Place, Sighting } from './types';
import { uid } from './types';

const PORTABLE = new Set(['cell phone', 'remote', 'book', 'cup', 'bottle', 'handbag', 'backpack', 'umbrella', 'scissors', 'laptop', 'wine glass', 'bowl', 'suitcase', 'toothbrush', 'hair drier']);
const SURFACES: Record<string, string> = { 'dining table': 'table', couch: 'couch', chair: 'chair', bed: 'bed', bench: 'bench' };
const LANDMARKS: Record<string, string> = { ...SURFACES, refrigerator: 'fridge', sink: 'sink', tv: 'TV', microwave: 'microwave', oven: 'oven', toilet: 'toilet', 'potted plant': 'plant', laptop: 'laptop' };
const ROOMS: [string, string[]][] = [
  ['bathroom', ['toilet', 'toothbrush', 'hair drier']],
  ['kitchen', ['refrigerator', 'oven', 'microwave', 'sink']],
  ['bedroom', ['bed']],
  ['living room', ['couch', 'tv']],
];
const MAX_SIGHTINGS = 400;
const SETTLE = 60_000;
const MAX_PLACES = 600;
const MAX_DAYS = 30;
/** Surer than this, twice in a row, and an object is remembered. */
export const NOTE_SCORE = 0.5;
export const SHORT_TERM_DAYS = 3;

export const isPortable = (label: string) => PORTABLE.has(label);
export const friendly = (label: string) => (label === 'cell phone' ? 'phone' : label);

export function guessRoom(objects: DetectedObject[]): string {
  const seen = new Set(objects.map((o) => o.label));
  return ROOMS.find(([, clues]) => clues.some((c) => seen.has(c)))?.[0] ?? '';
}

const centre = (b: Box) => [b.x + b.w / 2, b.y + b.h / 2];

/** "on the table", "next to the TV", or '' when nothing nearby helps. */
export function describePlace(obj: DetectedObject, all: DetectedObject[]): string {
  const bx = obj.box.x + obj.box.w / 2, by = obj.box.y + obj.box.h;
  const on = all.find((a) => a !== obj && SURFACES[a.label]
    && bx >= a.box.x && bx <= a.box.x + a.box.w && by >= a.box.y && by <= a.box.y + a.box.h);
  if (on) return `on the ${SURFACES[on.label]}`;
  const [cx, cy] = centre(obj.box);
  const near = all
    .filter((a) => a !== obj && a.label !== obj.label && LANDMARKS[a.label])
    .map((a) => ({ a, d: Math.hypot(centre(a.box)[0] - cx, centre(a.box)[1] - cy) }))
    .sort((p, q) => p.d - q.d)[0];
  return near && near.d < 0.35 ? `next to the ${LANDMARKS[near.a.label]}` : '';
}

export interface Seen { item: string; place: string; room: string; thumb?: string; source: 'device' | 'cloud' }

/** Newest first. An item that has not moved refreshes its row rather than adding another. */
export function remember(list: Sighting[], s: Seen, now: number): Sighting[] {
  const item = s.item.toLowerCase().trim();
  if (!item) return list;
  const i = list.findIndex((x) => x.item === item);
  const prev = list[i];
  if (prev) {
    const same = prev.place === s.place && prev.room === s.room;
    // A fresh, vaguer look must not overwrite a better description from a moment ago.
    const vaguer = now - prev.ts < SETTLE && (!s.place || (prev.source === 'cloud' && s.source === 'device'));
    if (same || vaguer) {
      const next = { ...prev, ts: now, thumb: s.thumb ?? prev.thumb };
      return [next, ...list.slice(0, i), ...list.slice(i + 1)];
    }
  }
  return [{ ...s, item, id: uid(), ts: now }, ...list].slice(0, MAX_SIGHTINGS);
}

export const whereText = (s: Pick<Sighting, 'place' | 'room'>) => {
  if (s.place && s.room && !s.place.includes(s.room)) return `${s.place}, in the ${s.room}`;
  return s.place || (s.room ? `in the ${s.room}` : '');
};

export function ago(ts: number, now: number): string {
  const m = Math.round((now - ts) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `about ${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

/** What memory does with a detection, for the tester. */
export function explain(o: DetectedObject, all: DetectedObject[]): string {
  if (isPortable(o.label)) {
    if (o.score < NOTE_SCORE) return 'Not sure enough to remember';
    const where = whereText({ place: describePlace(o, all), room: guessRoom(all) });
    return `Short-term memory${where ? `: ${where}` : ', place unclear'}`;
  }
  if (LANDMARKS[o.label] || ROOMS.some(([, clues]) => clues.includes(o.label))) return 'Helps tell where things are';
  return 'Seen, not remembered';
}

/* Short-term to long-term --------------------------------------------------- */

export const dayOf = (ts: number) => new Date(ts).toDateString();

/** Drops whatever short-term memory has outgrown. */
export const recent = <T extends { ts: number }>(list: T[], now: number) => list.filter((x) => now - x.ts < SHORT_TERM_DAYS * 86_400_000);

const samePlace = (p: Place, s: Sighting) => p.item === s.item && p.place === s.place && p.room === s.room;

/** Files a sighting under long-term places, newest first. Returns the same list when there is nothing new to save. */
export function learn(places: Place[], s: Sighting): Place[] {
  if (!s.place && !s.room) return places;
  const prev = places.find((p) => samePlace(p, s));
  const day = dayOf(s.ts);
  if (prev && prev.days.includes(day) && s.ts - prev.ts < SETTLE) return places;
  const next: Place = prev
    ? { ...prev, ts: Math.max(prev.ts, s.ts), days: prev.days.includes(day) ? prev.days : [...prev.days, day].slice(-MAX_DAYS) }
    : { id: uid(), item: s.item, place: s.place, room: s.room, days: [day], ts: s.ts };
  return [next, ...places.filter((p) => p !== prev)].sort((a, b) => b.ts - a.ts).slice(0, MAX_PLACES);
}

/** Takes back a mistaken sighting, so it can't live on as a long-term place. */
export const unlearn = (places: Place[], s: Sighting) => places
  .map((p) => (samePlace(p, s) ? { ...p, days: p.days.filter((d) => d !== dayOf(s.ts)) } : p))
  .filter((p) => p.days.length);

export interface Usual { item: string; where: string; days: number; ts: number; /** Seen there on two or more days. Otherwise it is just the last known place. */ habit: boolean }

/** Where an item usually is: the same spot on several days, else the same room, else wherever it was last. */
export function usualPlace(places: Place[], item: string): Usual | null {
  const mine = places.filter((p) => p.item === item).sort((a, b) => b.ts - a.ts);
  if (!mine.length) return null;
  const most = <T extends { days: number }>(xs: T[]) => [...xs].sort((a, b) => b.days - a.days)[0] as T | undefined;
  const spot = most(mine.map((p) => ({ item, where: whereText(p), days: p.days.length, ts: p.ts, habit: true })));
  if (spot && spot.days > 1) return spot;
  const room = most([...new Set(mine.map((p) => p.room).filter(Boolean))].map((r) => {
    const here = mine.filter((p) => p.room === r);
    return { item, where: `in the ${r}`, days: new Set(here.flatMap((p) => p.days)).size, ts: here[0].ts, habit: true };
  }));
  if (room && room.days > 1) return room;
  return { item, where: whereText(mine[0]), days: 1, ts: mine[0].ts, habit: false };
}
