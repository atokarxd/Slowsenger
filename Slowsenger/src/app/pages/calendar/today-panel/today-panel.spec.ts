import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';

import { CommitmentService } from '../../../core/commitments/commitment.service';
import { TodayPanel } from './today-panel';

describe('TodayPanel', () => {
  let component: TodayPanel;
  let fixture: ComponentFixture<TodayPanel>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TodayPanel],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(TodayPanel);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('is closed and out of the tab order by default', () => {
    expect(fixture.nativeElement.classList.contains('is-open')).toBe(false);
    expect(fixture.nativeElement.querySelector('.drawer').hasAttribute('inert')).toBe(true);
  });

  it('opens with the input and asks to close on Escape', async () => {
    const closed = vi.fn();
    component.closed.subscribe(closed);
    fixture.componentRef.setInput('open', true);
    await fixture.whenStable();

    expect(fixture.nativeElement.classList.contains('is-open')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closed).toHaveBeenCalled();
  });
});

describe('TodayPanel (loading)', () => {
  it('fills the list with one big pixel while loading, then shows the sections in its place', async () => {
    const loaded = new Subject<unknown[]>();
    TestBed.configureTestingModule({
      imports: [TodayPanel],
      providers: [
        provideRouter([]),
        { provide: CommitmentService, useValue: { commitments: signal([]), myId: () => 'me', load: () => loaded } },
      ],
    });
    const fixture = TestBed.createComponent(TodayPanel);
    fixture.componentRef.setInput('open', true);
    await fixture.whenStable();

    const body = fixture.nativeElement.querySelector('.drawer-body') as HTMLElement;
    expect([...body.children].map((child) => child.className)).toEqual(['skeleton-fill']);
    expect(body.querySelector('.skeleton-fill')?.getAttribute('aria-hidden')).toBe('true');
    // The header with its close button stays
    expect(fixture.nativeElement.querySelector('.close-btn')).not.toBeNull();

    loaded.next([]);
    await fixture.whenStable();
    expect(body.querySelector('.skeleton-fill')).toBeNull();
    expect(body.querySelector('app-commitment-section h3')?.textContent).toContain('Due today');
    expect(body.querySelector('.empty')?.textContent).toBe('Nothing is due today.');
  });
});
