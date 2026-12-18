import { Component, DestroyRef, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouteReuseStrategy, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { KEEP_ALIVE, PageCache, onPageReturn } from './page-cache';

let created = 0;
let destroyed = 0;
let returns = 0;

@Component({
  template: `<div class="list" style="height: 50px; overflow-y: auto"><p style="height: 500px">{{ note() }}</p></div>`,
})
class Chat {
  note = signal('new');
  constructor() {
    created++;
    inject(DestroyRef).onDestroy(() => destroyed++);
    onPageReturn(() => returns++);
  }
}

let partReturns = 0;

/** A part of a page: made once the page is already on the screen. */
@Component({ selector: 'app-part', template: '' })
class Part {
  constructor() {
    onPageReturn(() => partReturns++);
  }
}

@Component({ imports: [Part], template: 'calendar @if (withPart()) { <app-part /> }' })
class Calendar {
  readonly withPart = signal(false);
}

@Component({ template: 'login' })
class Login {}

describe('PageCache', () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    created = 0;
    destroyed = 0;
    returns = 0;
    partReturns = 0;
    // jsdom has no element.scrollTo
    Element.prototype.scrollTo ??= function (this: Element, options?: ScrollToOptions | number) {
      if (typeof options === 'object') this.scrollTop = options.top ?? this.scrollTop;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'dashboard', component: Chat, data: { [KEEP_ALIVE]: true } },
          { path: 'calendar', component: Calendar, data: { [KEEP_ALIVE]: true } },
          { path: 'auth/login', component: Login },
        ]),
        { provide: RouteReuseStrategy, useClass: PageCache },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  it('shows a kept page again as it was left, without making it anew', async () => {
    const chat = await harness.navigateByUrl('/dashboard', Chat);
    chat.note.set('typed');
    await harness.navigateByUrl('/calendar', Calendar);
    expect(harness.routeNativeElement?.textContent).toContain('calendar');

    expect(await harness.navigateByUrl('/dashboard', Chat)).toBe(chat);
    expect(harness.routeNativeElement?.textContent).toContain('typed');
    expect([created, destroyed]).toEqual([1, 0]);
  });

  it('drops the kept pages when another page opens, e.g. after signing out', async () => {
    const chat = await harness.navigateByUrl('/dashboard', Chat);
    await harness.navigateByUrl('/calendar', Calendar);
    await harness.navigateByUrl('/auth/login', Login);
    expect(destroyed).toBe(1); // the chat, kept until now

    expect(await harness.navigateByUrl('/dashboard', Chat)).not.toBe(chat);
    expect(created).toBe(2);
  });

  it('scrolls the page back to where it was left', async () => {
    await harness.navigateByUrl('/dashboard', Chat);
    const list = harness.routeNativeElement!.querySelector<HTMLElement>('.list')!;
    list.scrollTop = 120;
    list.dispatchEvent(new Event('scroll'));
    await harness.navigateByUrl('/calendar', Calendar);
    list.scrollTop = 0; // as a browser does to an element taken off the page

    await harness.navigateByUrl('/dashboard', Chat);
    await Promise.resolve();
    expect(list.isConnected).toBe(true);
    expect(list.scrollTop).toBe(120);
  });

  it('tells a part of a kept page too, made once the page was already shown', async () => {
    const calendar = await harness.navigateByUrl('/calendar', Calendar);
    calendar.withPart.set(true); // as a page's parts usually are: in its first render, after the navigation
    await harness.fixture.whenStable();
    expect(partReturns).toBe(0);
    await harness.navigateByUrl('/dashboard', Chat);
    await harness.navigateByUrl('/calendar', Calendar);
    expect(partReturns).toBe(1);
  });

  it('tells a kept page each time it comes back, not when it first opens', async () => {
    await harness.navigateByUrl('/dashboard', Chat);
    expect(returns).toBe(0);
    await harness.navigateByUrl('/calendar', Calendar);
    await harness.navigateByUrl('/dashboard', Chat);
    expect(returns).toBe(1);
    await harness.navigateByUrl('/dashboard', Chat); // already there
    await harness.navigateByUrl('/calendar', Calendar);
    await harness.navigateByUrl('/dashboard', Chat);
    expect(returns).toBe(2);

    await harness.navigateByUrl('/auth/login', Login);
    await harness.navigateByUrl('/dashboard', Chat); // a new one, opened for the first time
    expect(returns).toBe(2);
  });
});
