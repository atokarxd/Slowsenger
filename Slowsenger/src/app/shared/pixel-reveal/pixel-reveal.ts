import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, Directive, ElementRef, PLATFORM_ID, afterNextRender, booleanAttribute, inject, input } from '@angular/core';

/**
 * Block sizes (px) the content steps through, coarse to sharp; after the last one it is sharp. Small
 * steps (never halving at once at the coarse end) so it sharpens smoothly rather than in jumps.
 */
export const PIXEL_REVEAL_STEPS = [16, 12, 8, 6, 4, 2] as const;
/** How long each block size stays on screen (ms). */
export const PIXEL_REVEAL_STEP_MS = 70;
/** The hidden <svg> that holds the shared filters, added to <body> once. */
export const PIXEL_REVEAL_FILTERS_ID = 'pixel-reveal-filters';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function pixelRevealFilterId(size: number): string {
  return `pixel-reveal-${size}`;
}

/**
 * Mosaic filter for one block size: blur (so a block takes on roughly the average of its area), keep
 * one pixel from the middle of every block, then grow that pixel back into a block. Works on any HTML
 * element through `filter: url(#…)`, text and images alike.
 */
function filterMarkup(size: number): string {
  const half = size / 2;
  // Enough blur that every block shows its area (without it thin text and 1px lines break into dots),
  // but not so much that small blocks look smeared instead of blocky
  const blur = size / 4;
  return (
    `<filter id="${pixelRevealFilterId(size)}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">` +
    `<feGaussianBlur stdDeviation="${blur}" result="soft"/>` +
    `<feFlood x="${half}" y="${half}" width="1" height="1"/>` +
    `<feComposite width="${size}" height="${size}"/>` +
    `<feTile result="grid"/>` +
    `<feComposite in="soft" in2="grid" operator="in"/>` +
    `<feMorphology operator="dilate" radius="${half}"/>` +
    `</filter>`
  );
}

function ensureFilters(doc: Document): void {
  if (doc.getElementById(PIXEL_REVEAL_FILTERS_ID)) return;
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.id = PIXEL_REVEAL_FILTERS_ID;
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden');
  svg.innerHTML = `<defs>${PIXEL_REVEAL_STEPS.map(filterMarkup).join('')}</defs>`;
  doc.body.appendChild(svg);
}

/**
 * Content that has just loaded comes in pixelated and sharpens in a few steps (16 → 8 → 4 → 2 px →
 * sharp), like an image coming in over a slow line. Put it on the element that replaces a loading
 * skeleton: it runs once, when the element is created. The text stays real text throughout, and
 * with prefers-reduced-motion it shows up sharp straight away.
 *
 * The filter costs in proportion to the area it covers when the browser draws it on the CPU (Safari,
 * or Chrome without a GPU): over a whole chat it can hold up a frame for 200ms. For a large area that
 * is mostly empty, give `pixelRevealTargets` so only the items in it get the filter.
 */
@Directive({ selector: '[appPixelReveal]' })
export class PixelReveal {
  /**
   * `[appPixelReveal]="false"`: the element shows up sharp. For an element that only sometimes
   * replaces a skeleton, e.g. a card on the first load but not one shown later. Read when the element
   * is created; changing it afterwards does nothing.
   */
  readonly appPixelReveal = input(true, { transform: booleanAttribute });
  /** Waits this long (ms) on the coarsest step before sharpening, to stagger several areas. */
  readonly pixelRevealDelay = input(0);
  /**
   * CSS selector of the descendants to pixelate instead of the element itself. Only the ones there
   * on the first render are revealed: anything added later shows up sharp.
   */
  readonly pixelRevealTargets = input<string | null>(null);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly doc = inject(DOCUMENT);
  private targets: HTMLElement[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    const view = this.doc.defaultView;
    if (!isPlatformBrowser(inject(PLATFORM_ID)) || !view) return;
    if (view.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    // Runs once the content is in the DOM but before the browser paints it, so it never flashes sharp
    afterNextRender({
      write: () => {
        if (!this.appPixelReveal()) return;
        const selector = this.pixelRevealTargets();
        this.targets = selector ? [...this.host.querySelectorAll<HTMLElement>(selector)] : [this.host];
        if (this.targets.length === 0) return;
        ensureFilters(this.doc);
        this.show(0);
        this.timer = setTimeout(() => this.step(1), this.pixelRevealDelay() + PIXEL_REVEAL_STEP_MS);
      },
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  private step(index: number): void {
    this.show(index);
    if (index < PIXEL_REVEAL_STEPS.length) {
      this.timer = setTimeout(() => this.step(index + 1), PIXEL_REVEAL_STEP_MS);
    }
  }

  /** Block size at `index`, or sharp (no filter) past the last one. */
  private show(index: number): void {
    const size = PIXEL_REVEAL_STEPS[index];
    for (const el of this.targets) {
      if (size) {
        el.style.filter = `url(#${pixelRevealFilterId(size)})`;
        el.dataset['pixelReveal'] = String(size);
      } else {
        el.style.removeProperty('filter');
        delete el.dataset['pixelReveal'];
      }
    }
  }
}
