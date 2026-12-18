import { ComponentFixture, TestBed } from '@angular/core/testing';

import { GlobalLoader, LOADER_LEAVE_FALLBACK_MS } from './global-loader';

describe('GlobalLoader', () => {
  let fixture: ComponentFixture<GlobalLoader>;
  let left: number;
  const overlay = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.loader-overlay')!;

  /** An animation ending on an element; Angular prefixes component keyframe names, so do the same. */
  function animationEnd(target: Element, name: string) {
    const event = new Event('animationend', { bubbles: true });
    Object.defineProperty(event, 'animationName', { value: `_ngcontent-ng-c1_${name}` });
    target.dispatchEvent(event);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    fixture = TestBed.createComponent(GlobalLoader);
    left = 0;
    fixture.componentInstance.left.subscribe(() => left++);
    fixture.detectChanges();
  });

  afterEach(() => vi.useRealTimers());

  async function startLeaving() {
    fixture.componentRef.setInput('leaving', true);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(50);
    fixture.detectChanges();
  }

  it('stays closed while the app is loading', async () => {
    await vi.advanceTimersByTimeAsync(LOADER_LEAVE_FALLBACK_MS * 2);
    fixture.detectChanges();

    expect(overlay().classList).not.toContain('is-leaving');
    expect(left).toBe(0);
  });

  it('opens from the logo once leaving, after the page beneath has painted', async () => {
    fixture.componentRef.setInput('leaving', true);
    fixture.detectChanges();
    expect(overlay().classList).not.toContain('is-leaving');

    await vi.advanceTimersByTimeAsync(50);
    fixture.detectChanges();
    expect(overlay().classList).toContain('is-leaving');
    expect(overlay().style.getPropertyValue('--logo-x')).toMatch(/px$/);
    expect(overlay().style.getPropertyValue('--logo-y')).toMatch(/px$/);
  });

  it('is done when its own opening ends, not when a dot or the words finish', async () => {
    await startLeaving();

    animationEnd(overlay().querySelector('.dot')!, 'dot-out');
    animationEnd(overlay().querySelector('.loader-wordmark')!, 'words-out');
    expect(left).toBe(0);

    animationEnd(overlay(), 'loader-open');
    expect(left).toBe(1);

    await vi.advanceTimersByTimeAsync(LOADER_LEAVE_FALLBACK_MS);
    expect(left).toBe(1);
  });

  it('is done when it fades (less motion)', async () => {
    await startLeaving();

    animationEnd(overlay(), 'loader-fade');
    expect(left).toBe(1);
  });

  it('goes anyway if the opening never reports its end', async () => {
    await startLeaving();

    await vi.advanceTimersByTimeAsync(LOADER_LEAVE_FALLBACK_MS - 100);
    expect(left).toBe(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(left).toBe(1);
  });
});
