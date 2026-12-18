import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CalendarZoom, ZoomStep } from './calendar-zoom';

@Component({
  imports: [CalendarZoom],
  template: `
    <section appCalendarZoom [pagesOnWheel]="pages()" (zoomed)="zooms.push($event)" (paged)="turns.push($event)">
      <button type="button" data-zoom-anchor="2026-03"><span class="inside">March</span></button>
      <span class="blank">nothing</span>
      <input />
    </section>
  `,
})
class Host {
  readonly pages = signal(true);
  readonly zooms: ZoomStep[] = [];
  readonly turns: number[] = [];
}

describe('CalendarZoom', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  let element: HTMLElement;

  /** Dispatches a wheel event on the element; returns whether it was kept from the browser. */
  const wheel = (target: Element, init: WheelEventInit) => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const key = (target: Element, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const pinch = (target: Element, type: string, scale: number) => {
    const event = Object.assign(new UIEvent(type, { bubbles: true, cancelable: true }), { scale });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    element = fixture.nativeElement;
    await fixture.whenStable();
    vi.useFakeTimers(); // after whenStable, which waits on timers
  });

  afterEach(() => vi.useRealTimers());

  it('zooms in towards what is under the pointer on a pinch out, and keeps the page from zooming', () => {
    expect(wheel(element.querySelector('.inside')!, { ctrlKey: true, deltaY: -30 })).toBe(true);
    expect(host.zooms).toEqual([{ direction: 'in', anchor: '2026-03' }]);
  });

  it('zooms out on a pinch in, towards nothing in particular away from the months', () => {
    wheel(element.querySelector('.blank')!, { ctrlKey: true, deltaY: 30 });
    expect(host.zooms).toEqual([{ direction: 'out', anchor: null }]);
  });

  it('steps once a pinch has gone far enough, and once only, until it pauses', () => {
    const target = element.querySelector('.blank')!;
    for (let i = 0; i < 3; i++) wheel(target, { ctrlKey: true, deltaY: -5 });
    expect(host.zooms).toEqual([]); // 15px: not yet

    for (let i = 0; i < 20; i++) {
      wheel(target, { ctrlKey: true, deltaY: -5 });
      vi.advanceTimersByTime(16);
    }
    expect(host.zooms.length).toBe(1);

    vi.advanceTimersByTime(200);
    wheel(target, { ctrlKey: true, deltaY: -30 });
    expect(host.zooms.length).toBe(2);
  });

  it('turns the page on a plain scroll, once per flick', () => {
    const target = element.querySelector('.blank')!;
    expect(wheel(target, { deltaY: 100 })).toBe(true);
    wheel(target, { deltaY: 100 });
    expect(host.turns).toEqual([1]);

    vi.advanceTimersByTime(200);
    wheel(target, { deltaY: -60 });
    expect(host.turns).toEqual([1, -1]);
  });

  it('leaves a plain scroll to the browser when it does not turn pages, or goes sideways', () => {
    const target = element.querySelector('.blank')!;
    expect(wheel(target, { deltaX: 80, deltaY: 10 })).toBe(false);

    host.pages.set(false);
    fixture.detectChanges();
    expect(wheel(target, { deltaY: 100 })).toBe(false);
    expect(host.turns).toEqual([]);
    // A pinch still zooms
    expect(wheel(target, { ctrlKey: true, deltaY: -30 })).toBe(true);
    expect(host.zooms.length).toBe(1);
  });

  it('zooms with Safari\'s pinch, once per pinch', () => {
    const target = element.querySelector('.inside')!;
    expect(pinch(target, 'gesturestart', 1)).toBe(true);
    expect(pinch(target, 'gesturechange', 1.1)).toBe(true);
    pinch(target, 'gesturechange', 1.4);
    pinch(target, 'gesturechange', 1.8);
    expect(host.zooms).toEqual([{ direction: 'in', anchor: '2026-03' }]);

    pinch(target, 'gesturestart', 1);
    pinch(target, 'gesturechange', 0.7);
    expect(host.zooms.at(-1)).toEqual({ direction: 'out', anchor: '2026-03' });
  });

  it('zooms with + and - from the focus, but not while typing or with Ctrl or Cmd', () => {
    const button = element.querySelector('button')!;
    expect(key(button, { key: '+' })).toBe(true);
    key(button, { key: '=' });
    key(button, { key: '-' });
    key(button, { key: '+', metaKey: true });
    key(button, { key: '-', ctrlKey: true });
    key(element.querySelector('input')!, { key: '-' });
    expect(host.zooms.map((step) => step.direction)).toEqual(['in', 'in', 'out']);
    expect(host.zooms[0].anchor).toBe('2026-03');
  });
});
