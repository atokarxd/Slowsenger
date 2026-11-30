import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import {
  PIXEL_REVEAL_FILTERS_ID,
  PIXEL_REVEAL_STEPS,
  PIXEL_REVEAL_STEP_MS,
  PixelReveal,
  pixelRevealFilterId,
} from './pixel-reveal';

@Component({
  imports: [PixelReveal],
  template: `
    @if (shown()) {
      <p appPixelReveal [pixelRevealDelay]="delay">Hello</p>
      <p appPixelReveal>Again</p>
    }
  `,
})
class Host {
  shown = signal(true);
  delay = 0;
}

@Component({
  imports: [PixelReveal],
  template: `
    <section appPixelReveal pixelRevealTargets=".item">
      @for (item of items(); track item) {
        <p class="item">{{ item }}</p>
      }
    </section>
  `,
})
class TargetsHost {
  items = signal(['a', 'b']);
}

@Component({
  imports: [PixelReveal],
  template: `<p [appPixelReveal]="reveal()">Hello</p>`,
})
class SwitchHost {
  reveal = signal(false);
}

function setReducedMotion(reduce: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: reduce && query.includes('reduce'), media: query }),
  });
}

describe('PixelReveal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setReducedMotion(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    document.getElementById(PIXEL_REVEAL_FILTERS_ID)?.remove();
  });

  async function render(delay = 0) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.delay = delay;
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    return { fixture, el: fixture.nativeElement.querySelector('p') as HTMLElement };
  }

  it('adds the filters to the page once, however many elements use them', async () => {
    await render();

    const holders = document.querySelectorAll(`#${PIXEL_REVEAL_FILTERS_ID}`);
    expect(holders.length).toBe(1);
    for (const size of PIXEL_REVEAL_STEPS) {
      expect(holders[0].querySelector(`#${pixelRevealFilterId(size)}`)).not.toBeNull();
    }
  });

  it('starts at the coarsest block size and steps down to sharp', async () => {
    const { el } = await render();
    expect(el.style.filter).toContain(pixelRevealFilterId(16));

    const seen: string[] = [];
    for (let i = 0; i < PIXEL_REVEAL_STEPS.length; i++) {
      await vi.advanceTimersByTimeAsync(PIXEL_REVEAL_STEP_MS);
      seen.push(el.dataset['pixelReveal'] ?? 'sharp');
    }

    expect(seen).toEqual([...PIXEL_REVEAL_STEPS.slice(1).map(String), 'sharp']);
    expect(el.style.filter).toBe('');
  });

  it('holds the coarsest step for the extra delay', async () => {
    const { el } = await render(200);

    await vi.advanceTimersByTimeAsync(PIXEL_REVEAL_STEP_MS + 150);
    expect(el.dataset['pixelReveal']).toBe(String(PIXEL_REVEAL_STEPS[0]));

    await vi.advanceTimersByTimeAsync(60);
    expect(el.dataset['pixelReveal']).toBe(String(PIXEL_REVEAL_STEPS[1]));
  });

  it('shows the content sharp straight away with prefers-reduced-motion', async () => {
    setReducedMotion(true);
    const { el } = await render();

    expect(el.style.filter).toBe('');
    expect(document.getElementById(PIXEL_REVEAL_FILTERS_ID)).toBeNull();
  });

  it('shows the content sharp when switched off, and switching it on later does nothing', async () => {
    const fixture = TestBed.createComponent(SwitchHost);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    const el: HTMLElement = fixture.nativeElement.querySelector('p');
    expect(el.style.filter).toBe('');

    fixture.componentInstance.reveal.set(true);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(PIXEL_REVEAL_STEP_MS);
    expect(el.style.filter).toBe('');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('with targets, pixelates only the items there on the first render', async () => {
    const fixture = TestBed.createComponent(TargetsHost);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    const section: HTMLElement = fixture.nativeElement.querySelector('section');
    const items = () => [...section.querySelectorAll<HTMLElement>('.item')];

    expect(section.style.filter).toBe('');
    expect(items().map((el) => el.dataset['pixelReveal'])).toEqual(['16', '16']);

    fixture.componentInstance.items.set(['a', 'b', 'c']);
    fixture.detectChanges();
    expect(items()[2].style.filter).toBe('');

    await vi.advanceTimersByTimeAsync(PIXEL_REVEAL_STEP_MS * (PIXEL_REVEAL_STEPS.length + 1));
    expect(items().every((el) => el.style.filter === '')).toBe(true);
  });

  it('stops stepping when the element goes away mid-reveal', async () => {
    const { fixture } = await render();
    fixture.componentInstance.shown.set(false);
    fixture.detectChanges();

    expect(vi.getTimerCount()).toBe(0);
  });
});
