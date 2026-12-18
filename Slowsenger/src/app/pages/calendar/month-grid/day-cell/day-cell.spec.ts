import { ComponentFixture, TestBed } from '@angular/core/testing';

import { makeCommitment } from '../../../../core/commitments/commitment.testing';
import { CalendarDay, DayCell } from './day-cell';

const date = new Date(2026, 10, 4);
const day = (count: number): CalendarDay => ({
  key: '2026-11-04',
  date,
  inMonth: true,
  isToday: false,
  commitments: Array.from({ length: count }, (_, i) => makeCommitment({ id: `c${i}`, title: `Task ${i}`, due: date.toISOString() })),
  wave: 0,
});

describe('DayCell', () => {
  let fixture: ComponentFixture<DayCell>;
  let element: HTMLElement;

  const render = async (calendarDay: CalendarDay) => {
    fixture.componentRef.setInput('day', calendarDay);
    await fixture.whenStable();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(DayCell);
    element = fixture.nativeElement;
  });

  it('shows the day number and nothing else on a free day', async () => {
    await render(day(0));
    expect(element.querySelector('.day-number')?.textContent).toBe('4');
    expect(element.querySelector('.chips')).toBeNull();
    expect(element.querySelector('.day')?.getAttribute('aria-label')).toBe('Wednesday 4 November');
  });

  it('shows three titles, then how many more there are', async () => {
    await render(day(5));
    expect(element.querySelectorAll('.chip').length).toBe(3);
    expect(element.querySelector('.more')?.textContent).toBe('+2 more');
    expect(element.querySelectorAll('app-status-dot').length).toBe(4);
    expect(element.querySelector('.day')?.getAttribute('aria-label')).toBe('Wednesday 4 November, 5 due');
  });

  it('reports its date when pressed', async () => {
    await render(day(0));
    const selected = vi.fn();
    fixture.componentInstance.daySelected.subscribe(selected);
    element.querySelector<HTMLButtonElement>('.day')?.click();
    expect(selected).toHaveBeenCalledWith(date);
  });

  it('tells what a zoom in over it opens, and opens on a double click', async () => {
    await render(day(0));
    const button = element.querySelector<HTMLButtonElement>('.day')!;
    expect(button.getAttribute('data-zoom-anchor')).toBe('2026-11-04');
    const opened = vi.fn();
    fixture.componentInstance.dayOpened.subscribe(opened);
    button.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(opened).toHaveBeenCalledWith(date);
  });

  it('shows an open one in the colour of the person it is with, the others in their status colour', async () => {
    const proposal = makeCommitment({ id: 'ask', title: 'Ask', due: date.toISOString(), status: 'proposed' });
    await render({ ...day(1), commitments: [...day(1).commitments, proposal] });
    fixture.componentRef.setInput('colors', new Map([['c0', '#f472b6']]));
    await fixture.whenStable();

    const [open, asked] = [...element.querySelectorAll<HTMLElement>('.chip')];
    expect(open.style.getPropertyValue('--person-color')).toBe('#f472b6');
    expect(asked.dataset['status']).toBe('proposed');
    expect(asked.style.getPropertyValue('--person-color')).toBe('');
    const [openDot, askedDot] = [...element.querySelectorAll<HTMLElement>('app-status-dot')];
    expect(openDot.style.getPropertyValue('--status-color')).toBe('#f472b6');
    expect(askedDot.style.getPropertyValue('--status-color')).toBe('');
  });
});
