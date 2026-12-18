import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ZoomLevel } from '../calendar-zoom/calendar-zoom';
import { CalendarHeader } from './calendar-header';

describe('CalendarHeader', () => {
  let fixture: ComponentFixture<CalendarHeader>;
  let element: HTMLElement;

  const show = async (level: ZoomLevel, date = new Date(2026, 10, 4)) => {
    fixture.componentRef.setInput('level', level);
    fixture.componentRef.setInput('year', date.getFullYear());
    fixture.componentRef.setInput('month', date.getMonth());
    fixture.componentRef.setInput('date', date);
    await fixture.whenStable();
  };
  const title = () => [element.querySelector('h1')?.textContent, element.querySelector('.sub')?.textContent ?? null];
  const slide = () => element.querySelector('.title-text')?.getAttribute('data-slide') ?? null;

  beforeEach(async () => {
    fixture = TestBed.createComponent(CalendarHeader);
    element = fixture.nativeElement;
    await show('month');
  });

  it('shows the month and its year, the year alone, or the day with its weekday', async () => {
    expect(title()).toEqual(['November', '2026']);
    await show('year');
    expect(title()).toEqual(['2026', null]);
    await show('day');
    expect(title()).toEqual(['4 November', 'Wednesday, 2026']);
  });

  it('marks the level shown and reports the one chosen', () => {
    const levels = [...element.querySelectorAll<HTMLButtonElement>('.level')];
    expect(levels.map((button) => [button.textContent?.trim(), button.getAttribute('aria-pressed')])).toEqual([
      ['Year', 'false'], ['Month', 'true'], ['Day', 'false'],
    ]);
    const chosen = vi.fn();
    fixture.componentInstance.levelChosen.subscribe(chosen);
    levels[0].click();
    expect(chosen).toHaveBeenCalledWith('year');
  });

  it('names the paging buttons after the level, and reports which was pressed', async () => {
    await show('day');
    const buttons = [...element.querySelectorAll<HTMLButtonElement>('.nav-btn')];
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(['Previous day', null, 'Next day']);

    const component = fixture.componentInstance;
    const pressed: string[] = [];
    component.previousClicked.subscribe(() => pressed.push('previous'));
    component.todayClicked.subscribe(() => pressed.push('today'));
    component.nextClicked.subscribe(() => pressed.push('next'));
    buttons.forEach((button) => button.click());
    expect(pressed).toEqual(['previous', 'today', 'next']);
  });

  it('slides the title in from the side the new page comes from, but not when zooming', async () => {
    expect(slide()).toBeNull(); // first render
    await show('month', new Date(2026, 9, 1));
    expect(slide()).toBe('-1');
    expect(title()[0]).toBe('October');
    await show('month', new Date(2027, 0, 1));
    expect(slide()).toBe('1');

    await show('year', new Date(2027, 0, 1));
    expect(slide()).toBeNull();
    await show('year', new Date(2026, 0, 1));
    expect(slide()).toBe('-1');
  });
});
