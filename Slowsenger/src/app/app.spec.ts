import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App, FIRST_PAGE_WAIT_MS } from './app';
import { SupabaseService } from './core/supabase/supabase.service';
import { LOADER_LEAVE_FALLBACK_MS } from './pages/global-loader/global-loader';

@Component({ template: '<p class="first-page">Welcome</p>' })
class FirstPage {}

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([{ path: '', component: FirstPage }]),
        { provide: SupabaseService, useValue: { getSession: () => Promise.resolve(null) } },
      ],
    }).compileComponents();
  });

  afterEach(() => vi.useRealTimers());

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should show the global loader on startup', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-global-loader')).toBeTruthy();
    expect(compiled.querySelector('router-outlet')).toBeNull();
  });

  it('puts the first page under the loader, lets the loader open onto it, then removes the loader', async () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(App);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await TestBed.inject(Router).navigateByUrl('/');

    await vi.advanceTimersByTimeAsync(2000);
    fixture.detectChanges();
    expect(el.querySelector('app-global-loader')).toBeTruthy();
    expect(el.querySelector('.first-page')).toBeTruthy();

    await vi.advanceTimersByTimeAsync(LOADER_LEAVE_FALLBACK_MS);
    fixture.detectChanges();
    expect(el.querySelector('app-global-loader')).toBeNull();
    expect(el.querySelector('.first-page')).toBeTruthy();
  });

  it('does not wait for ever for a first page that never arrives', async () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(App);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    await vi.advanceTimersByTimeAsync(2000);
    fixture.detectChanges();
    expect(el.querySelector('router-outlet')).toBeNull();

    await vi.advanceTimersByTimeAsync(FIRST_PAGE_WAIT_MS);
    fixture.detectChanges();
    expect(el.querySelector('router-outlet')).toBeTruthy();
  });
});
