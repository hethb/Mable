import type { Box, DetectedObject, Sighting } from './types';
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
