import { DestroyRef, Directive, ElementRef, inject } from '@angular/core';

/**
 * Tells its element where the mouse is over it (--glow-x and --glow-y, in px from the top left of the
 * inside of its frame), so a light drawn in its stylesheet follows the mouse: the calendar's days and
 * months (cell-hover in _calendar-theme.scss). Mouse only. Listened to outside Angular's template
 * events, so a move does not run change detection.
 */
@Directive({ selector: '[appCursorGlow]' })
export class CursorGlow {
  constructor() {
    const element: HTMLElement = inject(ElementRef).nativeElement;

    const follow = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const box = element.getBoundingClientRect();
      element.style.setProperty('--glow-x', `${Math.round(event.clientX - box.left - element.clientLeft)}px`);
      element.style.setProperty('--glow-y', `${Math.round(event.clientY - box.top - element.clientTop)}px`);
    };

    element.addEventListener('pointerenter', follow);
    element.addEventListener('pointermove', follow);
    inject(DestroyRef).onDestroy(() => {
      element.removeEventListener('pointerenter', follow);
      element.removeEventListener('pointermove', follow);
    });
  }
}
