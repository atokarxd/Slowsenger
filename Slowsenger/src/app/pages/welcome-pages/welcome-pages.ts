import { Component, DestroyRef, ElementRef, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

/** The corner clock's text: the visitor's own time, always 24-hour ("14:00"). */
export function clockText(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The poke cursor's fingertip inside its 32px image: this point sits on the mouse. */
export const POKE_TIP = { x: 30, y: 12 };

/** Where the drawn poke cursor is: hidden, popping in over a link, or shrinking away. */
export type PokeState = 'off' | 'on' | 'leaving';

/** One chat bubble falling through the sphere: the CSS custom properties its animations read. */
export interface FallingBubble {
  style: Record<string, string>;
}

/**
 * Where the bubbles fall, in px: across the page's width, and down a fall from above the screen to just
 * below the sphere's lower edge (bubbleFall in welcome-pages.scss), after which each starts again at the top.
 */
export interface BubbleField {
  width: number;
  fall: number;
}

/** How fast every bubble falls, in px a second. All at one speed, so none catches up with another. */
export const BUBBLE_SPEED = 20;

/** Where the fall starts above the screen and ends below the sphere's edge (bubbleFall in welcome-pages.scss). */
export const BUBBLE_FALL_ABOVE = 60;
export const BUBBLE_FALL_BELOW = 30;

/** The farthest bubble.svg's shape (its tail's tip) gets from its middle, however it turns: 0.56 of its size. */
const BUBBLE_REACH = 0.56;

/** The least room left between two bubbles, in px. */
const BUBBLE_GAP = 4;

/** About one bubble per 10 000 px² of the sphere's visible part (roughly the top 60% of the screen). */
export function bubbleCount(width: number, height: number): number {
  return Math.round(Math.min(100, Math.max(16, (width * height * 0.6) / 10_000)));
}

/**
 * Bubbles scattered at random, new on every visit, none ever touching another. They all fall at the same
 * speed, so how far apart two are up and down never changes; side to side each sways, turns and may be
 * mirrored, so two are only placed where they stay apart even swayed toward each other and turned their
 * widest way. One that finds no such place is left out. The negative delay starts each one somewhere
 * along its way, so none waits at the top.
 */
export function fallingBubbles(count: number, field: BubbleField, random: () => number = Math.random): FallingBubble[] {
  const between = (low: number, high: number) => low + random() * (high - low);
  const fall = field.fall / BUBBLE_SPEED; // s
  // The middles of those placed: x across the page, y along the fall (which wraps round), in px
  const placed: { x: number; y: number; reach: number; sway: number }[] = [];
  const bubbles: FallingBubble[] = [];

  const apart = (x: number, y: number, reach: number, sway: number) =>
    placed.every((other) => {
      const across = Math.max(0, Math.abs(x - other.x) - sway - other.sway);
      const down = Math.abs(y - other.y) % field.fall;
      const along = Math.min(down, field.fall - down); // the shorter way, over the wrap too
      return Math.hypot(across, along) >= reach + other.reach + BUBBLE_GAP;
    });

  for (let i = 0; i < count; i++) {
    const size = between(30, 44);
    const sway = between(6, 16);
    const reach = size * BUBBLE_REACH;
    for (let attempt = 0; attempt < 60; attempt++) {
      const left = between(-0.02, 1) * field.width;
      const top = random() * field.fall; // how far along its fall it starts
      const middle = { x: left + size / 2, y: top + size / 2, reach, sway };
      if (!apart(middle.x, middle.y, reach, sway)) continue;

      placed.push(middle);
      const spin = between(15, 60) * (random() < 0.5 ? -1 : 1);
      bubbles.push({
        style: {
          '--x': `${((left / field.width) * 100).toFixed(2)}%`,
          '--size': `${size.toFixed(1)}px`,
          '--fall': `${fall.toFixed(2)}s`,
          '--delay': `${(-(top / field.fall) * fall).toFixed(2)}s`,
          '--turn': `${between(-90, 90).toFixed(0)}deg`,
          '--spin': `${spin.toFixed(0)}deg`,
          '--sway': `${sway.toFixed(1)}px`,
          '--sway-time': `${between(5, 9).toFixed(1)}s`,
          '--flip': random() < 0.4 ? '-1' : '1',
        },
      });
      break;
    }
  }
  return bubbles;
}

@Component({
  selector: 'app-welcome-pages',
  imports: [RouterLink],
  templateUrl: './welcome-pages.html',
  styleUrl: './welcome-pages.scss',
})
export class WelcomePages {
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly cursor = viewChild<ElementRef<HTMLElement>>('pokeCursor');
  private readonly hand = viewChild<ElementRef<HTMLElement>>('pokeHand');

  protected readonly clock = signal('');

  private readonly page = viewChild.required<ElementRef<HTMLElement>>('page');
  private readonly sphere = viewChild.required<ElementRef<HTMLElement>>('sphere');

  /** Placed once the page is laid out: how far they fall depends on where the sphere's edge is. */
  protected readonly bubbles = signal<FallingBubble[]>([]);

  /**
   * A browser cannot animate its own cursor, only swap it. So with a mouse, the links hide it and an
   * image follows the mouse instead, which can pop in and poke. With touch, or when the visitor asked
   * for less motion, the links keep the plain (still) poke cursor from the stylesheet.
   */
  protected readonly drawsPokeCursor =
    typeof matchMedia === 'function' &&
    matchMedia('(hover: hover) and (pointer: fine)').matches &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches;

  protected readonly pokeState = signal<PokeState>('off');

  constructor() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const now = new Date();
      this.clock.set(clockText(now));
      // Wake up just after the next minute begins, so the clock never lags behind a real one
      const intoMinute = now.getSeconds() * 1000 + now.getMilliseconds();
      timer = setTimeout(tick, 60_000 - intoMinute + 50);
    };
    tick();
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));

    afterNextRender(() => this.bubbles.set(fallingBubbles(bubbleCount(innerWidth, innerHeight), this.bubbleField())));
  }

  /** The page's width, and the fall down to just below the sphere's edge. Not laid out (in tests): the window. */
  private bubbleField(): BubbleField {
    const page = this.page().nativeElement.getBoundingClientRect();
    const edge = this.sphere().nativeElement.getBoundingClientRect().bottom - page.top;
    return {
      width: page.width || innerWidth,
      fall: BUBBLE_FALL_ABOVE + (edge > 0 ? edge : innerHeight * 0.6) + BUBBLE_FALL_BELOW,
    };
  }

  protected pokeIn(event: PointerEvent): void {
    if (!this.follows(event)) return;
    this.pokeMove(event);
    this.pokeState.set('on');
  }

  protected pokeMove(event: PointerEvent): void {
    const cursor = this.cursor()?.nativeElement;
    if (!cursor || !this.follows(event)) return;
    const page = (cursor.offsetParent ?? this.host.nativeElement).getBoundingClientRect();
    const x = event.clientX - page.left - POKE_TIP.x;
    const y = event.clientY - page.top - POKE_TIP.y;
    cursor.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }

  protected pokeOut(event: PointerEvent): void {
    if (this.follows(event)) this.pokeState.set('leaving');
  }

  /** A press pokes once more; restarted on every press, even a quick second one. */
  protected pokeJab(event: PointerEvent): void {
    const hand = this.hand()?.nativeElement;
    if (!hand || !this.follows(event)) return;
    hand.classList.remove('is-poking');
    void hand.offsetWidth;
    hand.classList.add('is-poking');
  }

  private follows(event: PointerEvent): boolean {
    return this.drawsPokeCursor && event.pointerType === 'mouse';
  }
}
