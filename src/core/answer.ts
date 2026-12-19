import type { Fact, LogEvent, Person, Place, Settings, Sighting } from './types';
import { ago, dayOf, usualPlace, whereText } from './memory';

export interface AskContext {
  now: number; settings: Settings; people: Person[]; present: Person[];
  /** Short-term */ sightings: Sighting[]; events: LogEvent[];
  /** Long-term, along with people */ places: Place[]; facts: Fact[];
  inView: string[]; unknownFace: boolean;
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
export function findItem<T extends { item: string }>(question: string, sightings: T[]): T | undefined {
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
  const yesterday = / yesterday /.test(q);
  const day = new Date(c.now);
  if (yesterday) day.setDate(day.getDate() - 1);
  const onDay = c.events.filter((e) => dayOf(e.ts) === day.toDateString());
  const visitors = () => [...new Set(onDay.filter((e) => e.type === 'arrived').map((e) => e.text))];
  const fact = c.facts.find((f) => has(q, f.topic));

  if (needsHelp(question)) return { text: `You're not alone. Stay where you are. ${c.settings.phone ? `You can call ${carer} now.` : `Ask someone nearby to help, or call ${carer}.`}`, help: true };

  const named = c.people.find((p) => has(q, p.name) || (p.relation && has(q, p.relation)));
  const pointing = / (this|that|here|they|he|she|them) /.test(q);
  // A question about someone by name. Never used for "who is this?", which needs a face match.
  if (named && !pointing && / who (is|s) /.test(q)) return { text: `${named.name} is ${named.relation ? `your ${named.relation.toLowerCase()}` : 'someone you know'}.${named.note ? ` ${named.note}` : ''}` };
  if (/ who (is|s|are|am i) (.* )?(this|that|here|they|he|she|them|talking|looking) | who (is|s) (he|she) /.test(q)) {
    if (c.present.length) return { text: c.present.map(describePerson).join(' ') };
    return { text: c.unknownFace ? "I don't know this person yet. It's fine to ask their name." : "I don't see anyone I know right now." };
  }
  if (/ who (came|visited|was here|did i see|have i seen)| visitors? /.test(q)) {
    const names = visitors();
    if (yesterday) return { text: names.length ? `Yesterday you saw ${list(names)}.` : "I didn't see anyone I know yesterday." };
    return { text: names.length ? `Today you've seen ${list(names)}.` : "I haven't seen anyone I know today." };
  }
  if (/ what (happened|did i do|have i done|have i been doing) /.test(q) && / (today|yesterday|do|done|doing|happened) $/.test(q)) {
    const names = visitors();
    const did = onDay.filter((e) => e.type === 'moment').slice(0, 3).reverse()
      .map((e) => `Around ${new Date(e.ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} you ${e.text}.`);
    const parts = [...(names.length ? [`You saw ${list(names)}.`] : []), ...did];
    return parts.length ? { text: `${yesterday ? 'Yesterday' : 'Today'}: ${parts.join(' ')}` } : { text: `I don't have anything noted for ${yesterday ? 'yesterday' : 'today'}.`, miss: true };
  }
  if (/ what (day|date)| what s (the date|today)| what is (the date|today)/.test(q)) return { text: `It's ${d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}.` };
  if (/ what time| the time /.test(q)) return { text: `It's ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` };
  if (/ did i (take|have) .*(pill|pills|medicine|medication|meds|tablet|tablets)/.test(q)) return { text: `I can't tell whether you took it. Please check with ${carer} before taking any.` };

  if (/ where | find | seen | lost my | put my /.test(q)) {
    if (/ where am i /.test(q)) return c.sightings[0]?.room && c.now - c.sightings[0].ts < 120_000 ? { text: `You look to be in the ${c.sightings[0].room}.` } : null;
    const person = named;
    if (person) {
      if (c.present.includes(person)) return { text: `${person.name} is here with you.` };
      const last = person.lastSeen ?? c.events.find((e) => e.personId === person.id)?.ts;
      return { text: last ? `I last saw ${person.name} ${ago(last, c.now)}.` : `I haven't seen ${person.name} yet.`, miss: !last };
    }
    const s = findItem(question, c.sightings);
    if (s) {
      const where = whereText(s);
      const when = ago(s.ts, c.now);
      return { text: where ? `I saw your ${s.item} ${where}, ${when}.` : `I saw your ${s.item} ${when}, but couldn't tell where. Here's the picture.`, thumb: s.thumb };
    }
    // Nothing recent, so fall back to long-term memory.
    if (fact) return { text: fact.text };
    const known = findItem(question, c.places);
    const usual = known && usualPlace(c.places, known.item);
    if (usual) return { text: usual.habit
      ? `I haven't seen your ${usual.item} lately, but the usual place is ${usual.where}.`
      : `I last saw your ${usual.item} ${usual.where}, ${ago(usual.ts, c.now)}. It may have moved.` };
    return { text: `I haven't seen that yet. ${c.settings.caregiver ? `${carer} may know.` : 'Try looking around the room and I\'ll keep watch.'}`, miss: true };
  }
  if (/ what (am i looking at|do you see|can you see|is in front)/.test(q) && c.inView.length) return { text: `I can see ${list(c.inView.map((x) => `a ${x}`))}.` };
  return fact ? { text: fact.text } : null;
}
