import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DailyCount } from '../../../core/admin/admin.types';
import { StatTile } from './stat-tile';

const week = (...counts: number[]): DailyCount => ({
  today: counts.at(-1)!,
  days: counts.map((count, i) => ({ day: `2026-12-${String(10 + i).padStart(2, '0')}`, count })),
});

describe('StatTile', () => {
  let fixture: ComponentFixture<StatTile>;
  let tile: StatTile;
  const el = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement | null;

  const show = async (counts: DailyCount) => {
    fixture.componentRef.setInput('counts', counts);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    fixture = TestBed.createComponent(StatTile);
    tile = fixture.componentInstance;
    fixture.componentRef.setInput('label', 'Messages sent');
    await show(week(2, 4, 0, 8, 6, 3, 5));
  });

  it("shows today's number and the change since yesterday", async () => {
    expect(el('.value')!.textContent!.trim()).toBe('5');
    expect(el('.change')!.textContent!.trim()).toBe('+2 on yesterday');

    await show(week(1, 1, 1, 1, 1, 9, 4));
    expect(el('.change')!.textContent!.trim()).toBe('−5 on yesterday');

    await show(week(1, 1, 1, 1, 1, 4, 4));
    expect(el('.change')!.textContent!.trim()).toBe('Same as yesterday');
  });

  it('rolls a number the way it moved, and not when it first shows', async () => {
    const value = () => el('.value')!.getAttribute('data-roll');
    const change = () => el('.change')!.getAttribute('data-roll');
    expect([value(), change()]).toEqual([null, null]);

    await show(week(2, 4, 0, 8, 6, 3, 9)); // 5 → 9: +2 → +6
    expect([value(), change()]).toEqual(['up', 'up']);
    expect(el('.value .roll-item:last-child')!.textContent).toBe('9');

    await show(week(2, 4, 0, 8, 6, 3, 1)); // 9 → 1: +6 → −2
    expect([value(), change()]).toEqual(['down', 'down']);

    await show(week(2, 4, 0, 8, 6, 0, 1)); // still 1, but yesterday fell: −2 → +1
    expect([value(), change()]).toEqual(['down', 'up']);
  });

  it('draws the days from the bottom up to the highest, today in the accent', () => {
    const points = tile.points();
    expect(points.map((p) => Math.round(p.x))).toEqual([0, 17, 33, 50, 67, 83, 100]);
    expect(points[3].y).toBe(0); // the highest day: at the top
    expect(points[2].y).toBe(100); // none: at the bottom
    expect(tile.line()).toMatch(/^M0\.00 75\.00 C.* 16\.67 50\.00 C/); // a curve through the days
    expect(el('.dot.is-today')!.style.left).toBe('100%');
  });

  it("draws the line in the tile's colour, with a glow under it down to the bottom", async () => {
    expect((fixture.nativeElement as HTMLElement).style.getPropertyValue('--series')).toBe('#2196f3');
    fixture.componentRef.setInput('color', '#e76624');
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).style.getPropertyValue('--series')).toBe('#e76624');

    expect(tile.area()).toBe(`${tile.line()} L100.00 100 L0.00 100 Z`);
    const glow = el('.glow path')!;
    expect(glow.getAttribute('d')).toBe(tile.area());
    expect(glow.getAttribute('fill')).toBe(`url(#${tile.glowId})`);
    expect(el(`.glow linearGradient#${tile.glowId}`)).toBeTruthy();
  });

  it('gives every tile its own glow, as SVG ids are shared by the page', () => {
    const other = TestBed.createComponent(StatTile).componentInstance;
    expect(other.glowId).not.toBe(tile.glowId);
  });

  it('does not divide by nothing on a quiet week', async () => {
    await show(week(0, 0, 0, 0, 0, 0, 0));
    expect(tile.points().every((p) => p.y === 100)).toBe(true);
  });

  it('tells the day pointed at, also from the keyboard', async () => {
    const plot = el('.plot')!;
    plot.dispatchEvent(new FocusEvent('focus'));
    await fixture.whenStable();
    expect(el('.tooltip')!.textContent).toContain('5');
    expect(el('.tooltip')!.textContent).toContain('Today');

    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await fixture.whenStable();
    expect(el('.tooltip strong')!.textContent).toBe('8');
    expect(el('.tooltip')!.textContent).toContain('Sun 13 Dec');

    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await fixture.whenStable();
    expect(tile.pointed()).toBe(0);

    plot.dispatchEvent(new FocusEvent('blur'));
    await fixture.whenStable();
    expect(el('.tooltip')).toBeNull();
  });

  it('finds the day nearest the pointer', () => {
    const plot = el('.plot')!;
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue({ left: 100, width: 120 } as DOMRect);
    plot.dispatchEvent(new PointerEvent('pointermove', { clientX: 100 + 120 * 0.52 }));
    expect(tile.pointed()).toBe(3);
    plot.dispatchEvent(new PointerEvent('pointermove', { clientX: 500 }));
    expect(tile.pointed()).toBe(6);
  });

  it('gives screen readers every day', () => {
    expect(el('.plot')!.getAttribute('aria-label')).toBe(
      'Messages sent, the last 7 days: Thu 10 Dec 2, Fri 11 Dec 4, Sat 12 Dec 0, Sun 13 Dec 8, Mon 14 Dec 6, Tue 15 Dec 3, today 5',
    );
  });
});
