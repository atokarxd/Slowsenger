import { ComponentFixture, TestBed } from '@angular/core/testing';

import { makeCommitment } from '../../../core/commitments/commitment.testing';
import { DayTimeline, EVENT_MINUTES, layOut } from './day-timeline';

describe('DayTimeline', () => {
  let fixture: ComponentFixture<DayTimeline>;
  let element: HTMLElement;

  const day = new Date(2030, 4, 14); // not today
  const at = (hours: number, minutes = 0) => new Date(2030, 4, 14, hours, minutes).toISOString();

  const render = async (date: Date, commitments = [] as ReturnType<typeof makeCommitment>[], colors = new Map<string, string>()) => {
    fixture.componentRef.setInput('date', date);
    fixture.componentRef.setInput('commitments', commitments);
    fixture.componentRef.setInput('colors', colors);
    await fixture.whenStable();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(DayTimeline);
    element = fixture.nativeElement;
  });

  it('shows the 24 hours, and says so when nothing is due', async () => {
    await render(day);
    const labels = [...element.querySelectorAll('.hour-label')].map((label) => label.textContent);
    expect(labels.length).toBe(24);
    expect([labels[0], labels[9], labels[23]]).toEqual(['00:00', '09:00', '23:00']);
    expect(element.querySelector('.none')?.textContent).toBe('Nothing is due on this day.');
  });

  it('puts a commitment with a time at its hour, and one by the end of the day above the hours', async () => {
    await render(day, [
      makeCommitment({ id: 'call', title: 'Call Anna', due: at(14, 30), hasTime: true }),
      makeCommitment({ id: 'send', title: 'Send the slides', due: at(0), hasTime: false }),
    ], new Map([['call', '#60a5fa']]));

    const timed = element.querySelector<HTMLElement>('.hours .event')!;
    expect(timed.querySelector('.event-title')?.textContent).toBe('Call Anna');
    expect(timed.querySelector('.event-time')?.textContent).toBe('14:30');
    expect(timed.style.getPropertyValue('--start')).toBe(String(14 * 60 + 30));
    expect(timed.style.getPropertyValue('--person-color')).toBe('#60a5fa');

    const allDay = element.querySelectorAll('.all-day .event');
    expect([...allDay].map((event) => event.textContent?.trim())).toEqual(['Send the slides']);
    expect(element.querySelector('.none')).toBeNull();
  });

  it('shows their status: a proposal in its own style, not in a person\'s colour', async () => {
    await render(day, [makeCommitment({ id: 'ask', due: at(9), hasTime: true, status: 'proposed' })]);
    const event = element.querySelector<HTMLElement>('.hours .event')!;
    expect(event.dataset['status']).toBe('proposed');
    expect(event.style.getPropertyValue('--person-color')).toBe('');
  });

  it('draws the line of now on today only', async () => {
    await render(day);
    expect(element.querySelector('.now-line')).toBeNull();

    const now = new Date();
    await render(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
    const line = element.querySelector<HTMLElement>('.now-line')!;
    expect(Number(line.style.getPropertyValue('--start'))).toBe(now.getHours() * 60 + now.getMinutes());
  });
});

describe('layOut', () => {
  const event = (id: string, minutes: number) => ({
    commitment: makeCommitment({ id }), status: 'accepted' as const, color: null, minutes, time: '',
  });

  it('puts events that would overlap side by side, and the others full width', () => {
    const placed = layOut([event('b', 600 + 20), event('a', 600), event('c', 600 + EVENT_MINUTES + 5), event('d', 900)]);
    const lanes = Object.fromEntries(placed.map((e) => [e.commitment.id, [e.lane, e.lanes]]));
    expect(lanes).toEqual({ a: [0, 2], b: [1, 2], c: [0, 2], d: [0, 1] });
  });
});
