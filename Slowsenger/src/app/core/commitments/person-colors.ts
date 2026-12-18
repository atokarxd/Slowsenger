import { Commitment, effectiveStatus } from './commitment';

// Open commitments are shown in the colour of the person they are with (Anna blue, Péter green), the
// others in the colour of their status (_calendar-theme.scss). So none of these is a status colour:
// no red (overdue), amber (withdrawn), emerald (done), grey or the accent blue (open, without anyone).

/** Shared out among the people; once each is taken, they are given out again. */
export const PERSON_COLORS = ['#60a5fa', '#a3e635', '#c084fc', '#f472b6', '#22d3ee', '#818cf8'] as const;

/**
 * Who the signed-in user has the commitment with: its owner, or if it is theirs, whoever asked for it.
 * Theirs and taken on unasked: themselves. null if nobody owns it and nobody asked for it.
 */
export function counterpartOf(commitment: Commitment, myId: string | null): string | null {
  const owner = commitment.owner?.id ?? null;
  if (owner && owner !== myId) return owner;
  if (commitment.requestedBy && commitment.requestedBy !== myId) return commitment.requestedBy;
  return owner ?? commitment.requestedBy;
}

/** FNV-1a: the same id always lands on the same colour first. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
  return value >>> 0;
}

/**
 * A colour for each person, by id. Each gets the one their id points to, or if someone before them
 * (in id order) has it, the next free one: so a person keeps their colour from visit to visit, and
 * no two share one while there are colours left.
 */
export function personColors(personIds: Iterable<string>): Map<string, string> {
  const colors = new Map<string, string>();
  const taken = new Set<number>();
  for (const id of [...new Set(personIds)].sort()) {
    if (taken.size === PERSON_COLORS.length) taken.clear();
    let slot = hash(id) % PERSON_COLORS.length;
    while (taken.has(slot)) slot = (slot + 1) % PERSON_COLORS.length;
    taken.add(slot);
    colors.set(id, PERSON_COLORS[slot]);
  }
  return colors;
}

/** Open: accepted and not yet overdue. Only these are in the colour of a person. */
export function isOpen(commitment: Commitment, now: Date = new Date()): boolean {
  return effectiveStatus(commitment, now) === 'accepted';
}

/**
 * The colour of each open commitment, by its id: that of the person it is with. Everyone the
 * commitments are with gets a colour, not just those with open ones, so closing one does not
 * change the others' colours.
 */
export function eventColors(commitments: Commitment[], myId: string | null, now: Date = new Date()): Map<string, string> {
  const people = personColors(commitments.flatMap((commitment) => counterpartOf(commitment, myId) ?? []));
  const colors = new Map<string, string>();
  for (const commitment of commitments) {
    const person = counterpartOf(commitment, myId);
    if (person && isOpen(commitment, now)) colors.set(commitment.id, people.get(person)!);
  }
  return colors;
}

/** One person of the legend: their colour and how many open commitments the user has with them. */
export interface PersonLegendEntry {
  id: string;
  name: string;
  color: string;
  open: number;
}

/**
 * The people the user has open commitments with, for the legend: most open first, then by name.
 * nameOf gives the name to show ("You" for the user).
 */
export function personLegend(
  commitments: Commitment[],
  myId: string | null,
  nameOf: (id: string) => string,
  now: Date = new Date(),
): PersonLegendEntry[] {
  const people = personColors(commitments.flatMap((commitment) => counterpartOf(commitment, myId) ?? []));
  const open = new Map<string, number>();
  for (const commitment of commitments) {
    const person = counterpartOf(commitment, myId);
    if (person && isOpen(commitment, now)) open.set(person, (open.get(person) ?? 0) + 1);
  }
  return [...open]
    .map(([id, count]) => ({ id, name: nameOf(id), color: people.get(id)!, open: count }))
    .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
}
