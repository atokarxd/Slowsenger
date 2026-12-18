import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { AdminDataService } from '../../../core/admin/admin-data.service';
import { AdminStats, DailyCount } from '../../../core/admin/admin.types';
import { REFRESH_MS, STAT_COLORS, StatsTool } from './stats-tool';

const week = (today: number): DailyCount => ({
  today,
  days: [10, 11, 12, 13, 14, 15, 16].map((date, i) => ({ day: `2026-12-${date}`, count: i === 6 ? today : i })),
});

const STATS: AdminStats = {
  activeUsers: week(2),
  pageViews: week(9),
  pagesToday: [{ page: 'chat', count: 6 }, { page: 'calendar', count: 3 }],
  messages: week(14),
  commitments: week(1),
  aiConsent: { on: 3, users: 8 },
  recognizer: { suggested: 5, accepted: 2, rejected: 1, waiting: 2 },
};

describe('StatsTool', () => {
  let fixture: ComponentFixture<StatsTool>;
  const all = (selector: string) => [...fixture.nativeElement.querySelectorAll(selector)] as HTMLElement[];
  const el = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;

  let stats: AdminStats;
  let calls: number;

  beforeEach(async () => {
    stats = STATS;
    calls = 0;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AdminDataService, useValue: { stats: () => (calls++, of(stats)) } },
      ],
    });
  });

  afterEach(() => vi.useRealTimers());

  describe('at first', () => {
    beforeEach(async () => {
      fixture = TestBed.createComponent(StatsTool);
      await fixture.whenStable();
    });

    it('shows the four counts of today', () => {
      expect(all('app-stat-tile .label').map((e) => e.textContent)).toEqual([
        'People active', 'Page visits', 'Messages sent', 'Commitments created',
      ]);
      expect(all('app-stat-tile .value').map((e) => e.textContent)).toEqual(['2', '9', '14', '1']);
    });

    it('gives each of them its own colour', () => {
      const colors = all('app-stat-tile').map((e) => e.style.getPropertyValue('--series'));
      expect(colors).toEqual([STAT_COLORS.activeUsers, STAT_COLORS.pageViews, STAT_COLORS.messages, STAT_COLORS.commitments]);
      expect(new Set(colors).size).toBe(4);
    });

    it("draws today's pages longest first, each with its number", () => {
      expect(all('.bar-name').map((e) => e.textContent)).toEqual(['Chats', 'Calendar']);
      expect(all('.bar-value').map((e) => e.textContent)).toEqual(['6', '3']);
      expect(all('.bar').map((e) => e.style.getPropertyValue('--share'))).toEqual(['1', '0.5']);
    });

    it('shows how many turned the AI suggestions on, and the recognizer', () => {
      expect(el('.figure').textContent).toContain('3 of 8 people');
      expect(el('.meter').getAttribute('aria-valuenow')).toBe('3');
      expect(el('.meter-fill').style.width).toBe('38%');
      expect(all('.figures dd').map((e) => e.textContent)).toEqual(['5', '2', '1', '2']);
    });

    it('gives every day as a table too, today first', async () => {
      el('.view-switch').click();
      await fixture.whenStable();
      expect(all('app-stat-tile')).toHaveLength(0);
      const rows = all('tbody tr').map((row) => [...row.children].map((cell) => cell.textContent));
      expect(rows[0]).toEqual(['Today', '2', '9', '14', '1']);
      expect(rows[6]).toEqual(['Thu 10 Dec', '0', '0', '0', '0']);
      expect(el('.view-switch').getAttribute('aria-pressed')).toBe('true');
    });

    it('pixel-reveals the first numbers only; switching, the view rises in instead', async () => {
      const host = fixture.nativeElement as HTMLElement;
      expect(host.classList).toContain('is-revealing');
      el('.view-switch').click();
      await fixture.whenStable();
      expect(host.classList).not.toContain('is-revealing');
      el('.view-switch').click();
      await fixture.whenStable();
      expect(all('app-stat-tile')).toHaveLength(4);
      expect(host.classList).not.toContain('is-revealing');
    });

  });

  describe('later', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    it('fetches the numbers again now and then, and a changed one rolls to its new value', () => {
      fixture = TestBed.createComponent(StatsTool);
      fixture.detectChanges();
      expect(calls).toBe(1);
      expect(all('app-stat-tile .value .roll-item').map((e) => e.textContent)).toEqual(['2', '9', '14', '1']);

      stats = { ...STATS, messages: week(15), pageViews: week(8) };
      vi.advanceTimersByTime(REFRESH_MS);
      fixture.detectChanges();
      expect(calls).toBe(2);
      const values = all('app-stat-tile .value');
      expect(values.map((e) => e.getAttribute('data-roll'))).toEqual([null, 'down', 'up', null]);
      expect(values[2].querySelector('.roll-item:last-child')!.textContent).toBe('15');
    });

    it('does not fetch while put away (the page kept for later)', () => {
      fixture = TestBed.createComponent(StatsTool);
      fixture.detectChanges();
      fixture.nativeElement.remove();
      vi.advanceTimersByTime(REFRESH_MS * 3);
      expect(calls).toBe(1);
    });
  });
});
