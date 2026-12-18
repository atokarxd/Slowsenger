import { ComponentFixture, TestBed } from '@angular/core/testing';

import { groupByDay } from '../../../core/commitments/commitment';
import { makeCommitment } from '../../../core/commitments/commitment.testing';
import { YearGrid } from './year-grid';

describe('YearGrid', () => {
  let fixture: ComponentFixture<YearGrid>;
  let element: HTMLElement;

  const minis = () => [...element.querySelectorAll<HTMLButtonElement>('.mini-month')];
  /** The days shown in a month, blanks left out. */
  const daysOf = (mini: Element) => [...mini.querySelectorAll('.mini-day')].filter((day) => day.querySelector('.mini-number'));

  beforeEach(async () => {
    fixture = TestBed.createComponent(YearGrid);
    fixture.componentRef.setInput('year', 2027);
    fixture.componentRef.setInput('month', 2);
    element = fixture.nativeElement;
    await fixture.whenStable();
  });

  it('shows the twelve months, each with its own days after blanks up to the Monday', () => {
    expect(minis().map((mini) => mini.querySelector('.mini-name')?.textContent)).toEqual([
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ]);
    const february = minis()[1];
    expect(daysOf(february).length).toBe(28);
    // 1 February 2027 is a Monday: no blank before it. 1 March is a Monday too, 1 April a Thursday.
    expect(february.querySelector('.mini-day .mini-number')?.textContent).toBe('1');
    expect(minis()[3].querySelectorAll('.mini-day')[3].querySelector('.mini-number')?.textContent).toBe('1');
  });

  it('marks the month the calendar is on, and tells what a zoom in over a month opens', () => {
    expect(minis().map((mini) => mini.classList.contains('is-current'))).toEqual(Array.from({ length: 12 }, (_, i) => i === 2));
    expect(minis()[2].getAttribute('data-zoom-anchor')).toBe('2027-03');
    expect(minis()[11].getAttribute('data-zoom-anchor')).toBe('2027-12');
  });

  it('puts a dot under the day for each commitment due, in its colour, and counts them', async () => {
    const due = new Date(2027, 2, 9, 10).toISOString();
    const commitments = [
      makeCommitment({ id: 'open', due }),
      makeCommitment({ id: 'ask', due, status: 'proposed' }),
    ];
    fixture.componentRef.setInput('commitmentsByDay', groupByDay(commitments));
    fixture.componentRef.setInput('colors', new Map([['open', '#60a5fa']]));
    await fixture.whenStable();

    const march = minis()[2];
    const ninth = daysOf(march)[8];
    const dots = [...ninth.querySelectorAll<HTMLElement>('.mini-dot')];
    expect(dots.map((dot) => dot.dataset['status'])).toEqual(['accepted', 'proposed']);
    expect(dots[0].style.getPropertyValue('--person-color')).toBe('#60a5fa');
    expect(dots[1].style.getPropertyValue('--person-color')).toBe('');
    expect(march.querySelector('.mini-count')?.textContent).toBe('2');
    expect(march.getAttribute('aria-label')).toBe('March 2027, 2 due');
    expect(minis()[3].querySelector('.mini-count')).toBeNull();
  });

  it('reports the month pressed', () => {
    const opened = vi.fn();
    fixture.componentInstance.monthOpened.subscribe(opened);
    minis()[7].click();
    expect(opened).toHaveBeenCalledWith(7);
  });

  it('slides the new year in from the side it is on', async () => {
    expect(element.querySelector('.year-page')?.hasAttribute('data-slide')).toBe(false);
    fixture.componentRef.setInput('year', 2028);
    await fixture.whenStable();
    expect(element.querySelector('.year-page')?.getAttribute('data-slide')).toBe('1');
    fixture.componentRef.setInput('year', 2026);
    await fixture.whenStable();
    expect(element.querySelector('.year-page')?.getAttribute('data-slide')).toBe('-1');
  });
});
