import { makeCommitment, makeUser } from './commitment.testing';
import { PERSON_COLORS, counterpartOf, eventColors, personColors, personLegend } from './person-colors';

const ME = 'me';
const now = new Date(2026, 11, 16, 12);
const tomorrow = new Date(2026, 11, 17).toISOString();
const yesterday = new Date(2026, 11, 15).toISOString();

describe('counterpartOf', () => {
  it('is the owner, or for the user\'s own commitment whoever asked for it', () => {
    expect(counterpartOf(makeCommitment({ owner: makeUser('anna'), requestedBy: ME }), ME)).toBe('anna');
    expect(counterpartOf(makeCommitment({ owner: makeUser(ME), requestedBy: 'peter' }), ME)).toBe('peter');
  });

  it('is the user themselves for what they took on unasked, and nobody when nobody is named', () => {
    expect(counterpartOf(makeCommitment({ owner: makeUser(ME) }), ME)).toBe(ME);
    expect(counterpartOf(makeCommitment({ owner: null, requestedBy: ME }), ME)).toBe(ME);
    expect(counterpartOf(makeCommitment({ owner: null }), ME)).toBeNull();
  });
});

describe('personColors', () => {
  const people = ['anna', 'peter', 'lili', 'bence', 'eszter', ME];

  it('gives everyone a colour of their own while there are colours left', () => {
    const colors = personColors(people);
    expect(new Set(colors.values()).size).toBe(people.length);
    for (const color of colors.values()) expect(PERSON_COLORS).toContain(color);
  });

  it('gives a person the same colour whatever order the people come in', () => {
    expect(personColors([...people].reverse())).toEqual(personColors(people));
    expect(personColors(['anna', 'anna', 'peter']).size).toBe(2);
  });

  it('gives the colours out again once all are taken', () => {
    const many = Array.from({ length: PERSON_COLORS.length + 2 }, (_, i) => `person-${i}`);
    const colors = personColors(many);
    expect(colors.size).toBe(many.length);
    expect(new Set(colors.values()).size).toBe(PERSON_COLORS.length);
  });
});

describe('eventColors', () => {
  const withAnna = makeCommitment({ id: 'a', owner: makeUser(ME), requestedBy: 'anna', due: tomorrow });
  const fromPeter = makeCommitment({ id: 'p', owner: makeUser('peter'), requestedBy: ME, due: tomorrow });
  const alsoAnna = makeCommitment({ id: 'a2', owner: makeUser('anna'), due: tomorrow });

  it('colours the open ones by the person they are with', () => {
    const colors = eventColors([withAnna, fromPeter, alsoAnna], ME, now);
    expect(colors.get('a')).toBe(colors.get('a2'));
    expect(colors.get('a')).not.toBe(colors.get('p'));
  });

  it('leaves the others to their status colour', () => {
    const others = [
      makeCommitment({ id: 'late', owner: makeUser('anna'), due: yesterday }),
      makeCommitment({ id: 'ask', owner: makeUser('anna'), due: tomorrow, status: 'proposed' }),
      makeCommitment({ id: 'no', owner: makeUser('anna'), due: tomorrow, status: 'rejected' }),
      makeCommitment({ id: 'done', owner: makeUser('anna'), due: tomorrow, status: 'completed' }),
    ];
    expect([...eventColors(others, ME, now).keys()]).toEqual([]);
  });

  it('keeps the colours when a commitment is closed', () => {
    const before = eventColors([withAnna, fromPeter], ME, now);
    const after = eventColors([{ ...withAnna, status: 'completed' }, fromPeter], ME, now);
    expect(after.get('p')).toBe(before.get('p'));
  });
});

describe('personLegend', () => {
  it('lists the people with open commitments, most first, with their colours', () => {
    const commitments = [
      makeCommitment({ id: '1', owner: makeUser('peter'), due: tomorrow }),
      makeCommitment({ id: '2', owner: makeUser(ME), requestedBy: 'anna', due: tomorrow }),
      makeCommitment({ id: '3', owner: makeUser('anna'), due: tomorrow }),
      makeCommitment({ id: '4', owner: makeUser('lili'), due: tomorrow, status: 'proposed' }),
    ];
    const names: Record<string, string> = { anna: 'Anna', peter: 'Péter', lili: 'Lili' };
    const legend = personLegend(commitments, ME, (id) => names[id], now);
    expect(legend.map((person) => [person.name, person.open])).toEqual([['Anna', 2], ['Péter', 1]]);
    expect(legend[0].color).toBe(eventColors(commitments, ME, now).get('3'));
  });
});
