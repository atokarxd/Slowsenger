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
      providers: [provideRouter([]), { provide: CommitmentService, useValue: { commitments: signal([]), load: () => loaded } }],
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
});
