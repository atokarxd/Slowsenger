import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, map } from 'rxjs';

import { AdminDataService } from '../../../core/admin/admin-data.service';
import { SupabaseService } from '../../../core/supabase/supabase.service';
import { Taskbar } from './taskbar';
import { TaskbarIntro } from './taskbar-intro';

describe('Taskbar', () => {
  let fixture: ComponentFixture<Taskbar>;
  let admin: boolean;
  const user$ = new BehaviorSubject<unknown>(null);
  const adminButton = () => fixture.nativeElement.querySelector('.admin-window');

  beforeEach(async () => {
    admin = false;
    await TestBed.configureTestingModule({
      imports: [Taskbar],
      providers: [
        { provide: AdminDataService, useValue: { isAdmin$: user$.pipe(map(() => admin)) } },
        { provide: SupabaseService, useValue: { user$ } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Taskbar);
    await fixture.whenStable();
  });

  it('has the chat and the calendar for everyone', () => {
    expect(fixture.nativeElement.querySelector('.chat-window')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.calendar-window')).toBeTruthy();
    expect(adminButton()).toBeNull();
  });

  it('takes the pages’ keys: 1 the chats, 2 the calendar, 3 the administration', async () => {
    admin = true;
    user$.next({ id: 'admin' });
    await fixture.whenStable();
    const keys = [...fixture.nativeElement.querySelectorAll('.bubble > div')].map((d: Element) => d.getAttribute('aria-keyshortcuts'));
    expect(keys).toEqual(['1', '2', '3']);
    admin = false;
    user$.next(null);
    await fixture.whenStable();
  });

  it('has the administration only while an administrator is signed in', async () => {
    admin = true;
    user$.next({ id: 'admin' });
    await fixture.whenStable();
    expect(adminButton()?.getAttribute('aria-label')).toBe('Administration');

    admin = false;
    user$.next(null);
    await fixture.whenStable();
    expect(adminButton()).toBeNull();
  });

  describe('load intro', () => {
    const matchMedia = (reduce: boolean) =>
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduce && query.includes('reduce') }));
    afterEach(() => vi.unstubAllGlobals());

    it('plays once, again after signing out and in, and never with reduced motion', () => {
      matchMedia(false);
      const intro = TestBed.inject(TaskbarIntro);
      // The taskbar made in beforeEach already took the first one
      expect(intro.take()).toBe(false);
      user$.next(null);
      expect(intro.take()).toBe(true);
      expect(intro.take()).toBe(false);

      user$.next(null);
      matchMedia(true);
      expect(intro.take()).toBe(false);
    });

    it('is on for the first taskbar only, and off again once played', async () => {
      vi.useFakeTimers();
      matchMedia(false);
      user$.next(null);
      const first = TestBed.createComponent(Taskbar);
      const second = TestBed.createComponent(Taskbar);
      expect(first.componentInstance.intro()).toBe(true);
      expect(second.componentInstance.intro()).toBe(false);
      vi.advanceTimersByTime(1000);
      expect(first.componentInstance.intro()).toBe(false);
      vi.useRealTimers();
    });
  });
});
