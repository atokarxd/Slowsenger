import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { BUBBLE_FALL_ABOVE, BUBBLE_SPEED, WelcomePages, bubbleCount, clockText, fallingBubbles } from './welcome-pages';

/** A repeatable stand-in for Math.random (mulberry32). */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('WelcomePages', () => {
  let fixture: ComponentFixture<WelcomePages>;
  const el = () => fixture.nativeElement as HTMLElement;
  const clock = () => el().querySelector('.clock')?.textContent?.trim();

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [WelcomePages],
      providers: [provideRouter([])],
    });
  });

  afterEach(() => vi.useRealTimers());

  async function render() {
    fixture = TestBed.createComponent(WelcomePages);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it('leads to sign-in with "Poke me" and to sign-up with "Click me"', async () => {
    await render();

    const links = [...el().querySelectorAll<HTMLAnchorElement>('a.entry-link')];
    expect(links.map(a => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([
      ['Poke me', '/auth/login'],
      ['Click me', '/auth/registration'],
    ]);
  });

  it('gives screen readers the slogan as one sentence, not word by word', async () => {
    await render();

    const heading = el().querySelector('h1')!;
    expect(heading.querySelector('.sr-only')?.textContent).toBe("Because your conversation isn't Mark's business either!");
    expect(heading.querySelector('.slogan-lines')?.getAttribute('aria-hidden')).toBe('true');
    expect([...heading.querySelectorAll('.word')].map(w => w.textContent).join(' '))
      .toBe("Because your conversation isn't Mark's business either!");
    expect(heading.querySelector('.is-marked')?.textContent).toBe('your');
  });

  it('describes the app preview', async () => {
    await render();

    const img = el().querySelector<HTMLImageElement>('.preview img')!;
    expect(img.getAttribute('src')).toBe('assets/welcome/app-preview.png');
    expect(img.alt).not.toBe('');
  });

  it('writes the clock in 24-hour time with two digits', () => {
    expect(clockText(new Date(2026, 11, 9, 14, 0))).toBe('14:00');
    expect(clockText(new Date(2026, 11, 9, 7, 5))).toBe('07:05');
    expect(clockText(new Date(2026, 11, 9, 0, 0))).toBe('00:00');
    expect(clockText(new Date(2026, 11, 9, 23, 59))).toBe('23:59');
  });

  it("shows the visitor's time and moves on when the minute turns", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 9, 13, 59, 40));
    fixture = TestBed.createComponent(WelcomePages);
    fixture.detectChanges();
    expect(clock()).toBe('13:59');

    await vi.advanceTimersByTimeAsync(19_000);
    fixture.detectChanges();
    expect(clock()).toBe('13:59');

    await vi.advanceTimersByTimeAsync(1_100);
    fixture.detectChanges();
    expect(clock()).toBe('14:00');

    await vi.advanceTimersByTimeAsync(60_000);
    fixture.detectChanges();
    expect(clock()).toBe('14:01');
  });

  describe('falling bubbles', () => {
    const num = (value: string) => parseFloat(value);

    it('fits their number to the screen, within 16 and 100', () => {
      expect(bubbleCount(1440, 896)).toBe(77);
      expect(bubbleCount(390, 844)).toBe(20);
      expect(bubbleCount(200, 300)).toBe(16);
      expect(bubbleCount(3840, 2160)).toBe(100);
    });

    const field = { width: 1440, fall: 650 };

    it('scatters them at random: across the width, turning both ways, some mirrored', () => {
      const bubbles = fallingBubbles(77, field, seeded(1)).map(b => b.style);
      const xs = bubbles.map(b => num(b['--x']));
      expect(bubbles.length).toBe(77);
      expect(Math.min(...xs)).toBeLessThan(10);
      expect(Math.max(...xs)).toBeGreaterThan(90);
      expect(new Set(xs).size).toBe(77);
      expect(bubbles.some(b => num(b['--spin']) < 0) && bubbles.some(b => num(b['--spin']) > 0)).toBe(true);
      expect(new Set(bubbles.map(b => b['--flip']))).toEqual(new Set(['1', '-1']));
      expect(fallingBubbles(5, field, seeded(2))).not.toEqual(fallingBubbles(5, field, seeded(3)));
    });

    it('lets them all fall slowly at one speed, each already on its way', () => {
      const bubbles = fallingBubbles(77, field, seeded(4)).map(b => b.style);
      const fall = field.fall / BUBBLE_SPEED;
      for (const b of bubbles) {
        expect(num(b['--fall'])).toBeCloseTo(fall, 2);
        expect(num(b['--delay'])).toBeLessThanOrEqual(0);
        expect(-num(b['--delay'])).toBeLessThanOrEqual(fall);
      }
    });

    // Where each one's middle is on the page at a moment, swayed `swayed` (-1 to 1) of its way, in px
    const middleAt = (b: Record<string, string>, width: number, fallPx: number, seconds: number, swayed: number) => {
      const size = num(b['--size']);
      const along = ((seconds - num(b['--delay'])) / num(b['--fall'])) % 1;
      return {
        x: (num(b['--x']) / 100) * width + size / 2 + swayed * num(b['--sway']),
        y: -BUBBLE_FALL_ABOVE + along * fallPx + size / 2,
        reach: size * 0.56,
      };
    };

    it('never lets two touch, however they sway and turn, all the way down and round again', () => {
      let closest = Infinity; // the least room between two, in px
      for (const [seed, width, fallPx, count] of [[5, 1440, 650, 77], [6, 390, 520, 20], [7, 800, 500, 100]]) {
        const bubbles = fallingBubbles(count, { width, fall: fallPx }, seeded(seed)).map(b => b.style);
        for (let seconds = 0; seconds < num(bubbles[0]['--fall']); seconds += 0.5) {
          for (const swayA of [-1, 1]) {
            for (const swayB of [-1, 1]) {
              for (const [i, a] of bubbles.entries()) {
                for (const b of bubbles.slice(i + 1)) {
                  const one = middleAt(a, width, fallPx, seconds, swayA);
                  const other = middleAt(b, width, fallPx, seconds, swayB);
                  // Two at the two ends of the fall are far apart: one has just started again at the top
                  if (Math.abs(one.y - other.y) > fallPx / 2) continue;
                  closest = Math.min(closest, Math.hypot(one.x - other.x, one.y - other.y) - one.reach - other.reach);
                }
              }
            }
          }
        }
      }
      expect(closest).toBeGreaterThanOrEqual(0);
    });

    it('leaves out the ones there is no room for', () => {
      const bubbles = fallingBubbles(100, { width: 200, fall: 300 }, seeded(8));
      expect(bubbles.length).toBeGreaterThan(3);
      expect(bubbles.length).toBeLessThan(100);
    });

    it('draws one bubble per entry, hidden from screen readers', async () => {
      await render();

      const layer = el().querySelector('.bubbles')!;
      expect(layer.getAttribute('aria-hidden')).toBe('true');
      const shown = layer.querySelectorAll<HTMLElement>('.bubble');
      expect(shown.length).toBeGreaterThan(bubbleCount(innerWidth, innerHeight) * 0.8);
      expect(shown.length).toBeLessThanOrEqual(bubbleCount(innerWidth, innerHeight));
      expect(shown[0].style.getPropertyValue('--fall')).toMatch(/^\d+(\.\d+)?s$/);
    });
  });

  describe('poke cursor', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'matchMedia');

    function setDevice({ mouse = true, lessMotion = false } = {}) {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: (query: string) => ({ matches: query.includes('reduce') ? lessMotion : mouse, media: query }),
      });
    }

    afterEach(() => {
      if (original) Object.defineProperty(window, 'matchMedia', original);
      else delete (window as { matchMedia?: unknown }).matchMedia;
    });

    const link = () => el().querySelector<HTMLAnchorElement>('a.entry-link')!;
    const pop = () => el().querySelector('.poke-pop');
    async function pointer(type: string, pointerType = 'mouse', clientX = 200, clientY = 90) {
      link().dispatchEvent(new PointerEvent(type, { pointerType, clientX, clientY }));
      fixture.detectChanges();
      await fixture.whenStable();
    }

    it('pops in over a link with its fingertip on the mouse, and shrinks away when the mouse leaves', async () => {
      setDevice();
      await render();
      expect(el().querySelector('.welcome')!.classList).toContain('draws-poke-cursor');
      expect(pop()!.className).not.toMatch(/is-on|is-leaving/);

      await pointer('pointerenter');
      expect(pop()!.classList).toContain('is-on');
      expect(el().querySelector<HTMLElement>('.poke-cursor')!.style.transform).toMatch(/^translate3d\(170px, 78px, 0(px)?\)$/);

      await pointer('pointermove', 'mouse', 260, 100);
      expect(el().querySelector<HTMLElement>('.poke-cursor')!.style.transform).toMatch(/^translate3d\(230px, 88px, 0(px)?\)$/);

      await pointer('pointerleave');
      expect(pop()!.classList).toContain('is-leaving');
      expect(pop()!.classList).not.toContain('is-on');
    });

    it('pokes on every press', async () => {
      setDevice();
      await render();
      await pointer('pointerenter');

      await pointer('pointerdown');
      expect(el().querySelector('.poke-hand')!.classList).toContain('is-poking');
    });

    it('is not drawn for visitors who asked for less motion: the still cursor stays', async () => {
      setDevice({ lessMotion: true });
      await render();

      expect(el().querySelector('.welcome')!.classList).not.toContain('draws-poke-cursor');
      expect(el().querySelector('.poke-cursor')).toBeNull();
    });

    it('ignores touch, which has no cursor to replace', async () => {
      setDevice();
      await render();

      await pointer('pointerenter', 'touch');
      expect(pop()!.className).not.toMatch(/is-on|is-leaving/);
      await pointer('pointerdown', 'touch');
      expect(el().querySelector('.poke-hand')!.classList).not.toContain('is-poking');
    });
  });

  it('stops the clock when the page goes away', async () => {
    vi.useFakeTimers();
    fixture = TestBed.createComponent(WelcomePages);
    fixture.detectChanges();
    expect(vi.getTimerCount()).toBe(1);

    fixture.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });
});
