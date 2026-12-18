import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, Directive, ElementRef, PLATFORM_ID, afterNextRender, booleanAttribute, inject, input } from '@angular/core';

/** Block sizes (px), coarse to fine; each half the one before, so every block splits into four. */
const LEVELS = [128, 64, 32, 16, 8, 4, 2] as const;
/** Steps from one size to the next: the smaller blocks fade in over the bigger ones in this many. */
const FADE_STEPS = 3;
/** The panels' colour (v.$primary-color in _variables.scss): the content comes in out of it. */
const PRIMARY_RGB = [0x20, 0x20, 0x20].map((channel) => channel / 255);

interface RevealStep {
  /** Its name in the filter id and in data-pixel-reveal: the block size, then how far the next one is in. */
  id: string;
  coarse: number;
  /** The next, smaller block size; 0 when the next is sharp. */
  fine: number;
  /** How far the smaller blocks have faded in over the bigger ones (0–1). */
  mix: number;
  /** How much of the content's own colour shows: 0 is all panel colour, 1 its own. */
  colour: number;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

const STEPS: readonly RevealStep[] = LEVELS.flatMap((coarse, level) =>
  Array.from({ length: FADE_STEPS }, (_, k) => ({ coarse, fine: LEVELS[level + 1] ?? 0, k })),
).map(({ coarse, fine, k }, i, all) => ({
  id: k ? `${coarse}-${k}` : String(coarse),
  coarse,
  fine,
  mix: round(k / FADE_STEPS),
  // A little more with every step, so the colours come back as it sharpens; all of it once sharp
  colour: round((i + 1) / (all.length + 1)),
}));

/** The steps, coarse to sharp, by name (as in data-pixel-reveal); after the last one it is sharp. */
export const PIXEL_REVEAL_STEPS: readonly string[] = STEPS.map((step) => step.id);
/** How long each step stays on screen (ms). */
export const PIXEL_REVEAL_STEP_MS = 30;
/** The hidden <svg> that holds the shared filters, added to <body> once. */
export const PIXEL_REVEAL_FILTERS_ID = 'pixel-reveal-filters';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function pixelRevealFilterId(step: string): string {
  return `pixel-reveal-${step}`;
}

/**
 * Filter primitives that turn the content into blocks of one size, as `result`: blur (so a block
 * takes on roughly the average of its area), keep one pixel from the middle of every block, then grow
 * that pixel back into a block.
 */
function pixelate(size: number, result: string): string {
  const half = size / 2;
  // Enough blur that every block shows its area (without it thin text and 1px lines break into dots),
  // but not so much that small blocks look smeared instead of blocky. Capped: a wide blur is slow to
  // draw, and the big blocks are still mostly panel colour.
  const blur = Math.min(size / 4, 16);
  return (
    `<feGaussianBlur in="SourceGraphic" stdDeviation="${blur}" result="${result}-soft"/>` +
    `<feFlood x="${half}" y="${half}" width="1" height="1"/>` +
    `<feComposite width="${size}" height="${size}"/>` +
    `<feTile result="${result}-grid"/>` +
    `<feComposite in="${result}-soft" in2="${result}-grid" operator="in"/>` +
    `<feMorphology operator="dilate" radius="${half}" result="${result}"/>`
  );
}

/**
 * Filter for one step: the content in blocks, the next smaller blocks (or the sharp content) faded in
 * over them, then its colours pulled towards the panel colour by what is not back yet. Transparent parts
 * stay transparent. Works on any HTML element through `filter: url(#…)`, text and images alike.
 */
function filterMarkup({ id, coarse, fine, mix, colour }: RevealStep): string {
  const fadeIn = mix
    ? (fine ? pixelate(fine, 'fine') : '') +
      `<feComposite in="${fine ? 'fine' : 'SourceGraphic'}" in2="coarse" operator="arithmetic" k2="${mix}" k3="${round(1 - mix)}"/>`
    : '';
  const [r, g, b] = PRIMARY_RGB.map((channel) => round(channel * (1 - colour)));
  return (
    `<filter id="${pixelRevealFilterId(id)}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">` +
    pixelate(coarse, 'coarse') +
    fadeIn +
    `<feColorMatrix type="matrix" values="${colour} 0 0 0 ${r}  0 ${colour} 0 0 ${g}  0 0 ${colour} 0 ${b}  0 0 0 1 0"/>` +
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
  svg.innerHTML = `<defs>${STEPS.map(filterMarkup).join('')}</defs>`;
  doc.body.appendChild(svg);
}

/**
 * Content that has just loaded comes in like an image over a slow line: out of the loading placeholder's
 * one big pixel, first in big blocks, then every block splitting into four smaller ones that fade in
 * over it (128 px down to 2, then sharp), its colours coming out of the panel colour as it sharpens.
 * Put it on the element that replaces a loading skeleton: it runs once, when the element is created.
 * The text stays real text throughout, and with prefers-reduced-motion it shows up sharp straight away.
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

  /** The step at `index`, or sharp (no filter) past the last one. */
  private show(index: number): void {
    const step = PIXEL_REVEAL_STEPS[index];
    for (const el of this.targets) {
      if (step) {
        el.style.filter = `url(#${pixelRevealFilterId(step)})`;
        el.dataset['pixelReveal'] = step;
      } else {
        el.style.removeProperty('filter');
        delete el.dataset['pixelReveal'];
      }
    }
  }
}
