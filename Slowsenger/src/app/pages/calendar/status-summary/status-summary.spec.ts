import { TestBed } from '@angular/core/testing';

import { makeCommitment } from '../../../core/commitments/commitment.testing';
import { StatusSummary } from './status-summary';

describe('StatusSummary', () => {
  it('counts each status, an accepted one past its deadline as overdue', async () => {
    const fixture = TestBed.createComponent(StatusSummary);
    fixture.componentRef.setInput('commitments', [
      makeCommitment({ id: 'a' }),
      makeCommitment({ id: 'b', due: new Date(2020, 0, 1).toISOString() }),
      makeCommitment({ id: 'c', status: 'proposed' }),
    ]);
    await fixture.whenStable();

    const stats = [...fixture.nativeElement.querySelectorAll('.stat')].map((stat: Element) => stat.textContent?.replace(/\s+/g, ' ').trim());
    expect(stats).toEqual(['Open 1', 'To confirm 1', 'Overdue 1', 'Done 0', 'Rejected 0', 'Withdrawn 0']);
  });

  it('lists whose colour the open ones are in, and makes the open dot of those colours', async () => {
    const fixture = TestBed.createComponent(StatusSummary);
    fixture.componentRef.setInput('commitments', [makeCommitment({ id: 'a' }), makeCommitment({ id: 'b' })]);
    fixture.componentRef.setInput('people', [
      { id: 'anna', name: 'Anna', color: '#60a5fa', open: 1 },
      { id: 'peter', name: 'Péter', color: '#a3e635', open: 1 },
    ]);
    await fixture.whenStable();
    const element: HTMLElement = fixture.nativeElement;

    const people = [...element.querySelectorAll('.person')].map((person) => person.textContent?.replace(/\s+/g, ' ').trim());
    expect(people).toEqual(['Anna 1', 'Péter 1']);
    expect(element.querySelector<HTMLElement>('.person .swatch')?.style.backgroundColor).toBe('rgb(96, 165, 250)');
    const openDot = element.querySelector<HTMLElement>('.stat app-status-dot')!;
    expect(openDot.style.getPropertyValue('--status-color')).toBe('conic-gradient(#60a5fa 0% 50%, #a3e635 50% 100%)');
  });

  it('leaves out the people, and the open dot in its own colour, when nobody is listed', async () => {
    const fixture = TestBed.createComponent(StatusSummary);
    fixture.componentRef.setInput('commitments', []);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.people')).toBeNull();
    expect(fixture.nativeElement.querySelector('.stat app-status-dot').style.getPropertyValue('--status-color')).toBe('');
  });
});
