import { ComponentFixture, TestBed } from '@angular/core/testing';

import { RollingValue } from './rolling-value';

describe('RollingValue', () => {
  let fixture: ComponentFixture<RollingValue>;
  const host = () => fixture.nativeElement as HTMLElement;
  const set = async (value: number, text: string | null = null) => {
    fixture.componentRef.setInput('value', value);
    fixture.componentRef.setInput('text', text);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    fixture = TestBed.createComponent(RollingValue);
    await set(1284);
  });

  it('shows the number, without rolling at first', () => {
    expect(host().textContent!.trim()).toBe('1,284');
    expect(host().getAttribute('data-roll')).toBeNull();
  });

  it('rolls up when it grew and down when it fell; staying keeps the last way', async () => {
    await set(1290);
    expect(host().getAttribute('data-roll')).toBe('up');
    expect(host().querySelector('.roll-item:last-child')!.textContent).toBe('1,290');
    await set(7);
    expect(host().getAttribute('data-roll')).toBe('down');
    await set(7, 'seven');
    expect(host().getAttribute('data-roll')).toBe('down');
    expect(host().querySelector('.roll-item:last-child')!.textContent).toBe('seven');
  });

  it('shows a text of its own, the value only telling the way', async () => {
    await set(1300, 'Actioned');
    expect(host().textContent!.trim()).toBe('Actioned');
    expect(host().getAttribute('data-roll')).toBe('up');
  });
});
