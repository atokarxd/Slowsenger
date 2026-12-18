import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';

import { AdminDataService } from '../../core/admin/admin-data.service';
import { AlertSummary } from '../../core/admin/admin.types';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { Admin } from './admin';

const alert = (id: string, status: AlertSummary['status']): AlertSummary => ({
  id, status, category: 'spam', severity: 'low', summary: 'Sent the same text to many.', reports: 0, signals: ['same-message'],
  created_at: '2026-12-16T10:00:00Z', updated_at: '2026-12-16T10:00:00Z',
});

describe('Admin', () => {
  let fixture: ComponentFixture<Admin>;
  let alerts: AlertSummary[];
  const el = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement | null;
  const all = (selector: string) => [...fixture.nativeElement.querySelectorAll(selector)] as HTMLElement[];

  beforeEach(async () => {
    alerts = [alert('a1', 'new'), alert('a2', 'new'), alert('a3', 'opened')];
    const days = { today: 0, days: [] };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SupabaseService, useValue: { user$: new BehaviorSubject({ id: 'admin' }) } },
        {
          provide: AdminDataService,
          useValue: {
            isAdmin$: of(true),
            alerts: () => of(alerts),
            stats: () => of({
              activeUsers: days, pageViews: days, messages: days, commitments: days, pagesToday: [],
              aiConsent: { on: 0, users: 0 }, recognizer: { suggested: 0, accepted: 0, rejected: 0, waiting: 0 },
            }),
            log: () => of([]),
            system: () => of({ aiKeyExpires: null, aiKeyDaysLeft: null, users: 0, conversations: 0, messages: 0, storageBytes: 0, storedIn: 'browser' }),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(Admin);
    await fixture.whenStable();
  });

  it('lists the tools, the statistics first, with the taskbar', () => {
    expect(all('.tool-name').map((e) => e.textContent)).toEqual(['Statistics', 'Alerts', 'Log', 'System']);
    expect(el('.tool.is-current .tool-name')!.textContent).toBe('Statistics');
    expect(el('app-stats-tool')).toBeTruthy();
    expect(el('app-taskbar .admin-window')).toBeTruthy();
  });

  it('counts the alerts nobody has opened yet', () => {
    expect(el('.badge')!.textContent).toBe('2');
    expect(el('.badge')!.getAttribute('aria-label')).toBe('2 new');
  });

  it('opens the tool chosen on the right', async () => {
    for (const [name, selector] of [['Alerts', 'app-alerts-tool'], ['Log', 'app-log-tool'], ['System', 'app-system-tool']]) {
      all('.tool').find((b) => b.textContent!.includes(name))!.click();
      await fixture.whenStable();
      expect(el(selector)).toBeTruthy();
      expect(el('.tool[aria-current="page"] .tool-name')!.textContent).toBe(name);
      expect(el('.tool-main')!.getAttribute('aria-label')).toBe(name);
    }
  });

  it('counts again when an alert changes', async () => {
    alerts = [alert('a1', 'opened'), alert('a2', 'new')];
    fixture.componentInstance.countNewAlerts();
    await fixture.whenStable();
    expect(el('.badge')!.textContent).toBe('1');

    alerts = [];
    fixture.componentInstance.countNewAlerts();
    await fixture.whenStable();
    expect(el('.badge')).toBeNull();
  });

  describe('the load intro', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    const reducedMotion = (reduce: boolean) =>
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: (query: string) => ({
          matches: reduce && query.includes('reduce'), media: query,
          addEventListener: () => undefined, removeEventListener: () => undefined,
        }),
      });

    afterEach(() => {
      vi.useRealTimers();
      if (original) Object.defineProperty(window, 'matchMedia', original);
      else delete (window as { matchMedia?: unknown }).matchMedia;
    });

    it('plays once as it opens, then stops for good', () => {
      reducedMotion(false);
      vi.useFakeTimers();
      const opened = TestBed.createComponent(Admin);
      opened.detectChanges();
      const host = opened.nativeElement as HTMLElement;
      expect(host.classList).toContain('admin-intro');

      vi.advanceTimersByTime(1599);
      opened.detectChanges();
      expect(host.classList).toContain('admin-intro');
      vi.advanceTimersByTime(1);
      opened.detectChanges();
      expect(host.classList).not.toContain('admin-intro');
    });

    it('does not play with reduced motion', () => {
      reducedMotion(true);
      const opened = TestBed.createComponent(Admin);
      opened.detectChanges();
      expect((opened.nativeElement as HTMLElement).classList).not.toContain('admin-intro');
    });
  });
});
