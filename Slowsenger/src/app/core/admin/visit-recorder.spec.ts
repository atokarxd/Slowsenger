import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { ToastService } from '../toast/toast.service';
import { AdminDataService } from './admin-data.service';
import { pageOf, recordVisits } from './visit-recorder';

@Component({ template: '' })
class Page {}

describe('pageOf', () => {
  it('names the page of a URL, without its details', () => {
    expect(pageOf('/dashboard')).toBe('chat');
    expect(pageOf('/calendar?day=2026-12-16')).toBe('calendar');
    expect(pageOf('/admin')).toBe('admin');
    expect(pageOf('/auth/login')).toBe('login');
    expect(pageOf('/auth/registration')).toBe('registration');
    expect(pageOf('/')).toBe('welcome');
    expect(pageOf('/nowhere')).toBe('other');
  });
});

describe('recordVisits', () => {
  it('counts every page opened and shows the warnings not seen yet', async () => {
    const recordVisit = vi.fn();
    const notices = [['A warning from the administrators: please stop.'], []];
    const show = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'dashboard', component: Page }, { path: 'calendar', component: Page }]),
        { provide: AdminDataService, useValue: { recordVisit, takeNotices: () => of(notices.shift() ?? []) } },
        { provide: ToastService, useValue: { show } },
      ],
    });
    TestBed.runInInjectionContext(recordVisits);
    const router = TestBed.inject(Router);

    await router.navigateByUrl('/dashboard');
    await router.navigateByUrl('/calendar');

    expect(recordVisit.mock.calls.map(([page]) => page)).toEqual(['chat', 'calendar']);
    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith('A warning from the administrators: please stop.', 'info', 8000);
  });
});
