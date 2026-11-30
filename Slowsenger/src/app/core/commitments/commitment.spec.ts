import { Commitment, CommitmentStatus, compareByDeadline, concernsMe, dayKey, effectiveStatus, groupByDay, overallStatus, partsOf } from './commitment';
import { makeCommitment as commitment, makeUser } from './commitment.testing';

describe('commitment helpers', () => {
  const now = new Date(2026, 10, 4, 15, 0);

  it('shows an accepted commitment past its deadline as overdue', () => {
    expect(effectiveStatus(commitment({ due: new Date(2026, 10, 4, 14, 0).toISOString(), hasTime: true }), now)).toBe('overdue');
  });

  it('keeps an all-day commitment open until the end of its day', () => {
    expect(effectiveStatus(commitment({ due: new Date(2026, 10, 4).toISOString() }), now)).toBe('accepted');
  });

  it('never turns proposals, completed or rejected commitments overdue', () => {
    const past = new Date(2026, 10, 1).toISOString();
    expect(effectiveStatus(commitment({ due: past, status: 'proposed' }), now)).toBe('proposed');
    expect(effectiveStatus(commitment({ due: past, status: 'completed' }), now)).toBe('completed');
    expect(effectiveStatus(commitment({ due: past, status: 'rejected' }), now)).toBe('rejected');
  });

  it('does not make a commitment without a deadline overdue', () => {
    expect(effectiveStatus(commitment({ due: null }), now)).toBe('accepted');
  });

  it('sorts timed deadlines before the same day’s all-day ones, and undated last', () => {
    const allDay = commitment({ id: 'all-day', due: new Date(2026, 10, 4).toISOString() });
    const timed = commitment({ id: 'timed', due: new Date(2026, 10, 4, 18, 0).toISOString(), hasTime: true });
    const undated = commitment({ id: 'undated' });
    expect([undated, allDay, timed].sort(compareByDeadline).map((c) => c.id)).toEqual(['timed', 'all-day', 'undated']);
  });

  it('formats the local day as YYYY-MM-DD', () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });

  it('groups dated commitments by day in deadline order and leaves undated ones out', () => {
    const evening = commitment({ id: 'evening', due: new Date(2026, 10, 4, 18, 0).toISOString(), hasTime: true });
    const morning = commitment({ id: 'morning', due: new Date(2026, 10, 4, 9, 0).toISOString(), hasTime: true });
    const tomorrow = commitment({ id: 'tomorrow', due: new Date(2026, 10, 5).toISOString() });
    const byDay = groupByDay([evening, commitment({ id: 'undated' }), tomorrow, morning]);

    expect([...byDay.keys()]).toEqual(['2026-11-04', '2026-11-05']);
    expect(byDay.get('2026-11-04')?.map((c) => c.id)).toEqual(['morning', 'evening']);
  });

  describe('several owners in a group', () => {
    const anna = makeUser('anna', 'Anna');
    const bela = makeUser('bela', 'Béla');
    const part = (id: string, owner = bela, overrides: Partial<Commitment> = {}) =>
      commitment({ id, owner, groupId: 'g1', bundleId: 'b1', requestedBy: 'anna', createdBy: 'anna', ...overrides });

    it('is the business of its owner and whoever asked, not of the other members', () => {
      expect(concernsMe(part('p1'), 'bela')).toBe(true);
      expect(concernsMe(part('p1'), 'anna')).toBe(true);
      expect(concernsMe(part('p1'), 'cili')).toBe(false);
      expect(concernsMe(part('p1', bela, { requestedBy: null, createdBy: null }), 'anna')).toBe(false);
      // A direct conversation's commitments are always the reader's
      expect(concernsMe(commitment(), 'cili')).toBe(true);
    });

    it('finds the other parts, owners by name, and stands alone without a bundle', () => {
      const parts = [part('p2', bela), part('p1', anna), commitment({ id: 'other', bundleId: 'b2' })];
      expect(partsOf(parts[0], parts).map((c) => c.id)).toEqual(['p1', 'p2']);
      expect(partsOf(commitment({ id: 'solo' }), parts).map((c) => c.id)).toEqual(['solo']);
    });

    it('stands as a whole: open while anyone decides, done when all who took it on are', () => {
      const of = (...statuses: CommitmentStatus[]) => statuses.map((status, i) => part(`p${i}`, bela, { status }));
      expect(overallStatus(of('proposed', 'accepted'), now)).toBe('proposed');
      expect(overallStatus(of('accepted', 'completed'), now)).toBe('accepted');
      expect(overallStatus(of('completed', 'rejected'), now)).toBe('completed');
      expect(overallStatus(of('withdrawn', 'rejected'), now)).toBe('withdrawn');
      expect(overallStatus(of('rejected', 'rejected'), now)).toBe('rejected');
      const late = part('late', bela, { status: 'accepted', due: new Date(2026, 10, 3).toISOString() });
      expect(overallStatus([late, part('done', anna, { status: 'completed' })], now)).toBe('overdue');
    });
  });
});
