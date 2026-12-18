import { ComponentRef, DOCUMENT, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  ActivatedRouteSnapshot,
  DetachedRouteHandle,
  NavigationEnd,
  Route,
  RouteReuseStrategy,
  Router,
} from '@angular/router';
import { filter } from 'rxjs';

/** Route data flag: keep this page alive while another kept page is shown (see PageCache). */
export const KEEP_ALIVE = 'keepAlive';

/**
 * Calls `callback` each time the page comes back from the page cache (not when it first opens), e.g.
 * to load again quietly what may have changed meanwhile. Call it in the constructor of the page
 * component, or of a part of the page.
 */
export function onPageReturn(callback: () => void): void {
  const router = inject(Router);
  const page = inject(ActivatedRoute).routeConfig;
  const here = () => {
    let shown = router.routerState.snapshot.root;
    while (shown.firstChild) shown = shown.firstChild;
    return shown.routeConfig === page;
  };
  // A part of the page is usually made in the page's first render, after the navigation to it has
  // ended: then the page is already on the screen, and the next time it is left counts
  let state: 'new' | 'shown' | 'away' = here() ? 'shown' : 'new';
  router.events
    .pipe(
      filter((event) => event instanceof NavigationEnd),
      takeUntilDestroyed(),
    )
    .subscribe(() => {
      const isHere = here();
      if (isHere && state === 'away') callback();
      if (isHere) state = 'shown';
      else if (state === 'shown') state = 'away';
    });
}

const keptAlive = (route: ActivatedRouteSnapshot): Route | null =>
  route.routeConfig?.data?.[KEEP_ALIVE] ? route.routeConfig : null;

/** The router's handle holds the page's component (its DetachedRouteHandleInternal). */
const componentOf = (handle: DetachedRouteHandle): ComponentRef<unknown> | undefined =>
  (handle as { componentRef?: ComponentRef<unknown> }).componentRef;

/**
 * Keeps the chat (dashboard), the calendar and the administration alive while switching between them with the taskbar:
 * going back shows the page as it was left (the open chat, the selected day and month, where their
 * lists were scrolled to) at once, with no loading placeholders and no load intro. They stay
 * subscribed meanwhile, so new messages still come in. Going to any other page (signing out, ...)
 * drops them, so the next account starts clean.
 *
 * Angular calls store() for the page being left (already off the screen) before shouldAttach() and
 * retrieve() for the page being opened, and puts a retrieved page back on the screen right after.
 */
@Injectable()
export class PageCache implements RouteReuseStrategy {
  private readonly doc = inject(DOCUMENT);
  private readonly pages = new Map<Route, DetachedRouteHandle>();
  /**
   * Where each element was last scrolled to. A page taken off the screen loses its scrolling, and
   * by the time store() runs it is already off: so it is noted on every scroll.
   */
  private readonly scrolled = new WeakMap<Element, [top: number, left: number]>();

  constructor() {
    this.doc.addEventListener(
      'scroll',
      ({ target }) => {
        if (target instanceof Element) this.scrolled.set(target, [target.scrollTop, target.scrollLeft]);
      },
      { capture: true, passive: true },
    );
  }

  shouldDetach(route: ActivatedRouteSnapshot): boolean {
    return !!keptAlive(route);
  }

  store(route: ActivatedRouteSnapshot, handle: DetachedRouteHandle | null): void {
    const page = keptAlive(route);
    if (!page) return;
    if (handle) this.pages.set(page, handle);
    else this.pages.delete(page); // it is back on the screen
  }

  shouldAttach(route: ActivatedRouteSnapshot): boolean {
    const page = keptAlive(route);
    if (!page && route.routeConfig) this.clear(); // left the kept pages
    return !!page && this.pages.has(page);
  }

  retrieve(route: ActivatedRouteSnapshot): DetachedRouteHandle | null {
    const page = keptAlive(route);
    const handle = (page && this.pages.get(page)) ?? null;
    // Once it is back on the screen: right after this, before the browser draws it
    if (handle) queueMicrotask(() => this.restoreScroll(handle));
    return handle;
  }

  shouldReuseRoute(future: ActivatedRouteSnapshot, current: ActivatedRouteSnapshot): boolean {
    return future.routeConfig === current.routeConfig;
  }

  /** Scrolls the page back to where it was left (retrieve() is also called before it is shown: then nothing). */
  private restoreScroll(handle: DetachedRouteHandle): void {
    const host = componentOf(handle)?.location.nativeElement as HTMLElement | undefined;
    if (!host?.isConnected) return;
    for (const element of host.querySelectorAll('*')) {
      const at = this.scrolled.get(element);
      if (at) element.scrollTo({ top: at[0], left: at[1], behavior: 'instant' });
    }
  }

  /** Destroys the kept pages (their subscriptions end with them). */
  private clear(): void {
    for (const handle of this.pages.values()) componentOf(handle)?.destroy();
    this.pages.clear();
  }
}
