import { DestroyRef, Directive, ElementRef, inject, input, output } from '@angular/core';

/** Year, month or day: how far the calendar is zoomed in. */
export type ZoomLevel = 'year' | 'month' | 'day';

export const ZOOM_LEVELS: readonly ZoomLevel[] = ['year', 'month', 'day'];

/**
 * One zoom step. anchor: what was under the pointer (or had the focus), from its data-zoom-anchor:
 * 'YYYY-MM' for a month of the year, 'YYYY-MM-DD' for a day of the month; null if nothing was.
 */
export interface ZoomStep {
  direction: 'in' | 'out';
  anchor: string | null;
}

/** How far (px of wheel) a pinch or a Ctrl + wheel has to go for one zoom step, and a scroll for one page. */
const ZOOM_DISTANCE = 24;
const PAGE_DISTANCE = 40;
/** A pause this long (ms) between wheel events ends the gesture; the next one may step again. */
const GESTURE_PAUSE = 180;
/** Safari's pinch: how far the fingers have to spread (or close) for one step. */
const PINCH_IN = 1.25;
const PINCH_OUT = 0.8;

/** Safari's own pinch event (not in the DOM types). */
interface GestureEvent extends UIEvent {
  scale: number;
}

/**
 * Zooming the calendar like a map, on a desktop: a pinch on the trackpad (or Ctrl + wheel) zooms in
 * or out one level, towards what is under the pointer; the + and - keys do the same from the focus.
 * A plain scroll turns the page (the year or the month) while pagesOnWheel is on; otherwise it
 * scrolls as usual (the hours of the day view, the page on a phone).
 *
 * One gesture, one step: the rest of a pinch or a flick (momentum included) is used up by it.
 * Chrome, Edge and Firefox report a trackpad pinch as a wheel event with ctrlKey; Safari as gesture
 * events. Either way it is kept from zooming the page while over the calendar.
 */
@Directive({ selector: '[appCalendarZoom]' })
export class CalendarZoom {
  readonly pagesOnWheel = input(false);
  readonly zoomed = output<ZoomStep>();
  /** 1: the next page (scrolled down), -1: the previous one. */
  readonly paged = output<1 | -1>();

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  /** The wheel gesture under way: what it does, how far it has gone, and whether it has stepped. */
  private gesture: { kind: 'zoom' | 'page'; distance: number; stepped: boolean } | null = null;
  private gestureTimer: ReturnType<typeof setTimeout> | undefined;
  /** Safari: whether the pinch under way has stepped. */
  private pinchStepped = false;

  constructor() {
    const listeners: Array<[string, (event: Event) => void]> = [
      ['wheel', (event) => this.onWheel(event as WheelEvent)],
      ['gesturestart', (event) => this.onGesture(event as GestureEvent, 'start')],
      ['gesturechange', (event) => this.onGesture(event as GestureEvent, 'change')],
      ['keydown', (event) => this.onKey(event as KeyboardEvent)],
    ];
    // Not passive: preventDefault keeps the browser from zooming or scrolling the page instead
    for (const [type, listener] of listeners) this.host.addEventListener(type, listener, { passive: false });
    inject(DestroyRef).onDestroy(() => {
      for (const [type, listener] of listeners) this.host.removeEventListener(type, listener);
      clearTimeout(this.gestureTimer);
    });
  }

  private onWheel(event: WheelEvent): void {
    const zoom = event.ctrlKey;
    if (!zoom && (!this.pagesOnWheel() || Math.abs(event.deltaX) > Math.abs(event.deltaY))) return;
    event.preventDefault();

    clearTimeout(this.gestureTimer);
    this.gestureTimer = setTimeout(() => (this.gesture = null), GESTURE_PAUSE);
    const kind = zoom ? 'zoom' : 'page';
    if (this.gesture?.kind !== kind) this.gesture = { kind, distance: 0, stepped: false };
    if (this.gesture.stepped) return;

    // In lines or pages on some mice (Firefox): counted as px
    this.gesture.distance += event.deltaY * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 800 : 1);
    const distance = this.gesture.distance;
    if (Math.abs(distance) < (zoom ? ZOOM_DISTANCE : PAGE_DISTANCE)) return;

    this.gesture.stepped = true;
    // Spreading the fingers, or the wheel away from you, zooms in, as it does the page
    if (zoom) this.zoomed.emit({ direction: distance < 0 ? 'in' : 'out', anchor: anchorOf(event.target) });
    else this.paged.emit(distance > 0 ? 1 : -1);
  }

  private onGesture(event: GestureEvent, phase: 'start' | 'change'): void {
    event.preventDefault();
    if (phase === 'start') {
      this.pinchStepped = false;
      return;
    }
    if (this.pinchStepped || (event.scale < PINCH_IN && event.scale > PINCH_OUT)) return;
    this.pinchStepped = true;
    this.zoomed.emit({ direction: event.scale >= PINCH_IN ? 'in' : 'out', anchor: anchorOf(event.target) });
  }

  /** + (or =, the same key unshifted) and -; not with Ctrl or Cmd, which zoom the page. */
  private onKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
    const direction = event.key === '+' || event.key === '=' ? 'in' : event.key === '-' ? 'out' : null;
    if (!direction) return;
    event.preventDefault();
    this.zoomed.emit({ direction, anchor: anchorOf(event.target) });
  }
}

function anchorOf(target: EventTarget | null): string | null {
  return target instanceof Element ? target.closest('[data-zoom-anchor]')?.getAttribute('data-zoom-anchor') ?? null : null;
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}
