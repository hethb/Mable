import type { LogEvent, Person, Settings, Sighting } from './types';
import { ago, whereText } from './memory';

export interface AskContext {
  now: number; settings: Settings; people: Person[]; present: Person[];
  sightings: Sighting[]; events: LogEvent[]; inView: string[]; unknownFace: boolean;
}
export interface Answer { text: string; help?: boolean; thumb?: string; /** Nothing on record, so AI may try. */ miss?: boolean }

const ALIASES: Record<string, string[]> = {
  phone: ['cell phone', 'cellphone', 'mobile', 'iphone'], cup: ['mug', 'coffee', 'tea'], handbag: ['purse', 'bag'],
  backpack: ['bag', 'rucksack'], remote: ['clicker', 'remote control', 'tv remote'], bottle: ['water'],
  glasses: ['spectacles', 'reading glasses', 'eyeglasses'], wallet: ['billfold'], medication: ['pills', 'medicine', 'tablets', 'meds', 'pill bottle'],
  keys: ['key'],
};
const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
const has = (q: string, term: string) => q.includes(words(term));

const HELP = /\b(help me|i need help|i('| a)?m lost|i('| ha)?ve fallen|i fell|i('| a)?m hurt|chest pain|can'?t breathe|emergency|i('| a)?m scared)\b/i;
export const needsHelp = (q: string) => HELP.test(q.replace(/’/g, "'"));

/** Every saved item the question could mean, newest first. */
export function findItem(question: string, sightings: Sighting[]): Sighting | undefined {
  const q = words(question);
  return sightings.find((s) => has(q, s.item) || has(q, `${s.item}s`))
    ?? sightings.find((s) => Object.entries(ALIASES).some(([name, alt]) =>
      [name, ...alt].some((a) => has(q, a)) && [name, ...alt].some((a) => words(s.item) === words(a) || words(s.item).endsWith(words(a)))));
}

export const describePerson = (p: Person) => `This looks like ${p.name}${p.relation ? `, your ${p.relation.toLowerCase()}` : ''}.${p.note ? ` ${p.note}` : ''}`;

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Answers the everyday questions with no network. Returns null when it has no rule for the question. */
export function answerLocally(question: string, c: AskContext): Answer | null {
  const q = words(question);
  const carer = c.settings.caregiver || 'someone you trust';
  const d = new Date(c.now);

  if (needsHelp(question)) return { text: `You're not alone. Stay where you are. ${c.settings.phone ? `You can call ${carer} now.` : `Ask someone nearby to help, or call ${carer}.`}`, help: true };

  if (/ who (is|s|are|am i) .*(this|that|here|they|he|she|them|talking|looking)| who (is|s) (he|she) /.test(q)) {
    if (c.present.length) return { text: c.present.map(describePerson).join(' ') };
    return { text: c.unknownFace ? "I don't know this person yet. It's fine to ask their name." : "I don't see anyone I know right now." };
  }
  if (/ who (came|visited|was here|did i see|have i seen)| visitors? /.test(q)) {
    const names = [...new Set(c.events.filter((e) => e.type === 'arrived' && new Date(e.ts).toDateString() === d.toDateString()).map((e) => e.text))];
    return { text: names.length ? `Today you've seen ${list(names)}.` : "I haven't seen anyone I know today." };
  }
  if (/ what (day|date)| what s (the date|today)| what is (the date|today)/.test(q)) return { text: `It's ${d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}.` };
  if (/ what time| the time /.test(q)) return { text: `It's ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` };
  if (/ did i (take|have) .*(pill|pills|medicine|medication|meds|tablet|tablets)/.test(q)) return { text: `I can't tell whether you took it. Please check with ${carer} before taking any.` };

  if (/ where | find | seen | lost my | put my /.test(q)) {
    if (/ where am i /.test(q)) return c.sightings[0]?.room && c.now - c.sightings[0].ts < 120_000 ? { text: `You look to be in the ${c.sightings[0].room}.` } : null;
    const person = c.people.find((p) => has(q, p.name) || (p.relation && has(q, p.relation)));
    if (person) {
      if (c.present.includes(person)) return { text: `${person.name} is here with you.` };
      const last = c.events.find((e) => e.personId === person.id);
      return { text: last ? `I last saw ${person.name} ${ago(last.ts, c.now)}.` : `I haven't seen ${person.name} yet.`, miss: !last };
    }
    const s = findItem(question, c.sightings);
    if (s) {
      const where = whereText(s);
      const when = ago(s.ts, c.now);
      return { text: where ? `I saw your ${s.item} ${where}, ${when}.` : `I saw your ${s.item} ${when}, but couldn't tell where. Here's the picture.`, thumb: s.thumb };
    }
    return { text: `I haven't seen that yet. ${c.settings.caregiver ? `${carer} may know.` : 'Try looking around the room and I\'ll keep watch.'}`, miss: true };
  }
  if (/ what (am i looking at|do you see|can you see|is in front)/.test(q) && c.inView.length) return { text: `I can see ${list(c.inView.map((x) => `a ${x}`))}.` };
  return null;
}
