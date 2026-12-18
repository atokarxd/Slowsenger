import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import { SupabaseService } from '../supabase/supabase.service';
import { leaveWhenSignedOut } from './leave-when-signed-out';

describe('leaveWhenSignedOut', () => {
  let user$: BehaviorSubject<{ id: string } | null>;
  let router: { url: string; navigate: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    user$ = new BehaviorSubject<{ id: string } | null>(null);
    router = { url: '/dashboard', navigate: vi.fn() };
    TestBed.configureTestingModule({
      providers: [{ provide: SupabaseService, useValue: { user$ } }, { provide: Router, useValue: router }],
    });
    TestBed.runInInjectionContext(leaveWhenSignedOut);
  });

  it('takes someone whose session ended to the sign-in page', () => {
    user$.next({ id: 'u1' });
    user$.next({ id: 'u1' }); // the session read again, or its token renewed
    expect(router.navigate).not.toHaveBeenCalled();
    user$.next(null);
    expect(router.navigate).toHaveBeenCalledWith(['/auth/login']);
  });

  it('from any page only a signed-in user sees, and from no other', () => {
    for (const url of ['/calendar?day=2026-12-18', '/admin']) {
      router.url = url;
      router.navigate.mockClear();
      user$.next({ id: 'u1' });
      user$.next(null);
      expect(router.navigate).toHaveBeenCalledTimes(1);
    }
    for (const url of ['/', '/auth/login', '/auth/registration', '/dashboards']) {
      router.url = url;
      router.navigate.mockClear();
      user$.next({ id: 'u1' });
      user$.next(null);
      expect(router.navigate).not.toHaveBeenCalled();
    }
  });

  it('does nothing before anyone signed in', () => {
    user$.next(null);
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
