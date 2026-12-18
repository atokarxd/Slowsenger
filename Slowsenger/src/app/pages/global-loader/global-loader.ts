import { Component, ElementRef, effect, input, output, signal, viewChild } from '@angular/core';

/** The opening lasts about 1.2 s; if its end never arrives (no animations), the loader goes after this. */
export const LOADER_LEAVE_FALLBACK_MS = 1600;

/** Runs the callback once the page beneath has had a frame to paint (or at once where there are no frames). */
function afterPaint(callback: () => void): () => void {
  if (typeof requestAnimationFrame !== 'function') {
    const timer = setTimeout(callback);
    return () => clearTimeout(timer);
  }
  let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(callback)));
  return () => cancelAnimationFrame(frame);
}

@Component({
  selector: 'app-global-loader',
  imports: [],
  templateUrl: './global-loader.html',
  styleUrl: './global-loader.scss',
})
export class GlobalLoader {
  /** The app is ready and its first page sits beneath: open the loader onto it. */
  readonly leaving = input(false);
  /** The page is fully shown, the loader can be removed. */
  readonly left = output<void>();

  private readonly overlay = viewChild.required<ElementRef<HTMLElement>>('overlay');
  private readonly logo = viewChild.required<ElementRef<SVGSVGElement>>('logo');

  /**
   * The chat bubble of the logo becomes a window onto the page and grows until it covers the
   * screen, so the loader and the page are joined by the logo itself.
   */
  protected readonly opening = signal(false);
  private hasLeft = false;

  constructor() {
    effect(onCleanup => {
      if (!this.leaving()) return;
      const cancelStart = afterPaint(() => {
        // The window opens from wherever the logo is, whatever the screen size
        const box = this.logo().nativeElement.getBoundingClientRect();
        const style = this.overlay().nativeElement.style;
        style.setProperty('--logo-x', `${box.left + box.width / 2}px`);
        style.setProperty('--logo-y', `${box.top + box.height / 2}px`);
        this.opening.set(true);
      });
      const fallback = setTimeout(() => this.leave(), LOADER_LEAVE_FALLBACK_MS);
      onCleanup(() => {
        cancelStart();
        clearTimeout(fallback);
      });
    });
  }

  /** Only the overlay's own opening (or, with less motion, its fade) ends the loader, not a dot's. */
  protected onAnimationEnd(event: AnimationEvent): void {
    if (event.target === event.currentTarget && /loader-(open|fade)$/.test(event.animationName)) this.leave();
  }

  private leave(): void {
    if (this.hasLeft) return;
    this.hasLeft = true;
    this.left.emit();
  }
}
