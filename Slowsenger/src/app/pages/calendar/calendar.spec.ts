import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';

import { CommitmentService } from '../../core/commitments/commitment.service';
import { Calendar, LIST_RISEN_MS } from './calendar';

describe('Calendar (cards after loading)', () => {
  let loaded: Subject<unknown[]>;
  let now: number;

  beforeEach(() => {
    loaded = new Subject();
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    TestBed.configureTestingModule({
      imports: [Calendar],
      providers: [provideRouter([]), {
        provide: CommitmentService,
        useValue: { commitments: signal([]), myId: () => 'me', nameOf: (id: string) => id, load: () => loaded },
      }],
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('keeps them coarse until the load intro has brought the list into sight', () => {
    const calendar = TestBed.createComponent(Calendar).componentInstance;
    now += 300;
    loaded.next([]);
    expect(calendar.isLoading()).toBe(false);
    expect(calendar.revealDelay()).toBe(LIST_RISEN_MS - 300);
  });

  it('covers the whole day panel with one big pixel until they have loaded', async () => {
    const fixture = TestBed.createComponent(Calendar);
    await fixture.whenStable();
    const panel = fixture.nativeElement.querySelector('.day-panel') as HTMLElement;
    expect(panel.classList.contains('is-loading')).toBe(true);
    expect(panel.querySelectorAll('.skeleton-fill').length).toBe(1);
    expect(panel.querySelector('.skeleton-fill')?.getAttribute('aria-hidden')).toBe('true');
    // The day list stays under it (hidden), to tell which cards replace the placeholder
    expect(panel.querySelector('app-commitment-stack')).not.toBeNull();

    loaded.next([]);
    await fixture.whenStable();
    expect(panel.classList.contains('is-loading')).toBe(false);
    expect(panel.querySelector('.skeleton-fill')).toBeNull();
  });

  it('lets them sharpen at once when the list is already in sight, or without the intro', () => {
    const late = TestBed.createComponent(Calendar).componentInstance;
    now += LIST_RISEN_MS + 200;
    loaded.next([]);
    expect(late.revealDelay()).toBe(0);

    const noIntro = TestBed.createComponent(Calendar).componentInstance;
    noIntro.intro.set(false); // prefers-reduced-motion, or a month turned
    now += 100;
    loaded.next([]);
    expect(noIntro.revealDelay()).toBe(0);
  });
});

describe('Calendar', () => {
  let component: Calendar;
  let fixture: ComponentFixture<Calendar>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Calendar],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Calendar);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('moves between months and back to today', () => {
    const month = component.viewMonth();
    component.shiftMonth(1);
    expect(component.viewMonth()).toBe((month + 1) % 12);
    component.goToToday();
    expect(component.viewMonth()).toBe(month);
  });

  it('turns to the month of a day picked from the edge of the grid', () => {
    component.select(new Date(2026, 0, 31));
    expect(component.viewYear()).toBe(2026);
    expect(component.viewMonth()).toBe(0);
    expect(component.selected()).toEqual(new Date(2026, 0, 31));
  });

  it('pages a year, a month or a day at a time, by the level shown', () => {
    component.select(new Date(2026, 4, 31));
    component.page(1);
    expect([component.viewYear(), component.viewMonth()]).toEqual([2026, 5]);

    component.chooseLevel('year');
    component.page(1);
    expect([component.viewYear(), component.viewMonth()]).toEqual([2027, 5]);

    component.chooseLevel('day'); // the selected day is not in June 2027: its 1st is shown
    expect(component.selected()).toEqual(new Date(2027, 5, 1));
    component.page(-1);
    expect(component.selected()).toEqual(new Date(2027, 4, 31));
    expect([component.viewYear(), component.viewMonth()]).toEqual([2027, 4]);
  });

  it('zooms in towards the month or the day pointed at, and out level by level', async () => {
    component.chooseLevel('year');
    component.zoom({ direction: 'in', anchor: '2026-03' });
    expect(component.level()).toBe('month');
    expect([component.viewYear(), component.viewMonth()]).toEqual([2026, 2]);

    // A day shown from the month around it: that day opens, and zooming out shows its month
    component.zoom({ direction: 'in', anchor: '2026-04-02' });
    expect(component.level()).toBe('day');
    expect(component.selected()).toEqual(new Date(2026, 3, 2));
    component.zoom({ direction: 'in', anchor: null }); // nothing beyond the day
    expect(component.level()).toBe('day');

    component.zoom({ direction: 'out', anchor: '2026-01' });
    expect(component.level()).toBe('month');
    expect(component.viewMonth()).toBe(3);
    component.zoom({ direction: 'out', anchor: null });
    component.zoom({ direction: 'out', anchor: null });
    expect(component.level()).toBe('year');
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelectorAll('app-year-grid .mini-month').length).toBe(12);
  });

  it('opens a month pressed in the year, and a day double-clicked in the month', async () => {
    component.chooseLevel('year');
    component.openMonth(8);
    expect(component.level()).toBe('month');
    expect(component.viewMonth()).toBe(8);
    component.openDay(new Date(2026, 8, 12));
    expect(component.level()).toBe('day');
    expect(component.selected()).toEqual(new Date(2026, 8, 12));
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-day-timeline')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-month-grid')).toBeNull();
  });

  it('does not turn the page on a scroll in the day, whose hours it scrolls', () => {
    component['wideScreen'].set(true);
    expect(component.pagesOnWheel()).toBe(true);
    component.chooseLevel('day');
    expect(component.pagesOnWheel()).toBe(false);
  });
});
