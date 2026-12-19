import type { DetectedFace, Person } from './types';

/** Stricter than the library's usual 0.6: naming the wrong person is worse than naming no one.
 *  In testing a stranger scored 0.50 and the right person 0.27. */
export const MATCH_DISTANCE = 0.45;
/** The best match must beat the runner-up by this much, so lookalikes (siblings) stay unnamed. */
export const MATCH_MARGIN = 0.05;
const WINDOW = 5;
const NEEDED = 3;
const GONE_AFTER = 8_000;
const REANNOUNCE_AFTER = 120_000;

export const distance = (a: number[], b: number[]) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
};

export function matchFace(descriptor: number[], people: Person[]): { person: Person; d: number } | null {
  const ranked = people
    .filter((p) => p.descriptors.length)
    .map((p) => ({ p, d: Math.min(...p.descriptors.map((x) => distance(x, descriptor))) }))
    .sort((a, b) => a.d - b.d);
  const [best, second] = ranked;
  if (!best || best.d > MATCH_DISTANCE) return null;
  if (second && second.d - best.d < MATCH_MARGIN) return null;
  return { person: best.p, d: best.d };
}

export interface NamedFace extends DetectedFace { person: Person | null; /** Distance to the match; lower is closer. */ d?: number }
/** Names each face. A person can only be one face per frame, so the closest one wins. */
export function nameFaces(detected: DetectedFace[], people: Person[]): NamedFace[] {
  const matches = detected.map((f) => matchFace(f.descriptor, people));
  return detected.map((f, i) => {
    const m = matches[i];
    const beaten = m && matches.some((o, j) => j !== i && o?.person.id === m.person.id && (o.d < m.d || (o.d === m.d && j < i)));
    return { ...f, ...(m && !beaten ? { person: m.person, d: m.d } : { person: null }) };
  });
}
export interface TrackUpdate { faces: NamedFace[]; arrived: Person[]; announce: Person[]; left: Person[] }

/** Turns noisy per-frame matches into "Anna arrived" / "Anna left". */
export class FaceTracker {
  private frames: Set<string>[] = [];
  private lastSeen = new Map<string, number>();
  readonly present = new Set<string>();

  update(detected: DetectedFace[], people: Person[], now: number): TrackUpdate {
    const faces = nameFaces(detected, people);
    this.frames.push(new Set(faces.flatMap((f) => (f.person ? [f.person.id] : []))));
    if (this.frames.length > WINDOW) this.frames.shift();

    const arrived: Person[] = [], announce: Person[] = [], left: Person[] = [];
    for (const p of people) {
      const votes = this.frames.filter((s) => s.has(p.id)).length;
      const inFrame = this.frames[this.frames.length - 1].has(p.id);
      const last = this.lastSeen.get(p.id);
      if (!this.present.has(p.id) && votes >= NEEDED) {
        this.present.add(p.id);
        arrived.push(p);
        if (last === undefined || now - last > REANNOUNCE_AFTER) announce.push(p);
        this.lastSeen.set(p.id, now);
      } else if (this.present.has(p.id)) {
        if (inFrame) this.lastSeen.set(p.id, now);
        else if (now - last! > GONE_AFTER) { this.present.delete(p.id); left.push(p); }
      }
    }
    return { faces, arrived, announce, left };
  }

  reset() { this.frames = []; this.lastSeen.clear(); this.present.clear(); }
}
