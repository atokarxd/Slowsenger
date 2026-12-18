import { Component, OnInit, inject, signal } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, Router, RouterOutlet } from '@angular/router';
import { GlobalLoader } from './pages/global-loader/global-loader';
import { ToastComponent } from './core/toast/toast.component';
import { SupabaseService } from './core/supabase/supabase.service';

/**
 * loading: only the loader shows. opening: the first page is already beneath it and the loader opens
 * onto it. ready: the loader is gone.
 */
export type AppPhase = 'loading' | 'opening' | 'ready';

/** Never keep the loader up longer than this waiting for the first page. */
export const FIRST_PAGE_WAIT_MS = 3000;

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, GlobalLoader, ToastComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App implements OnInit {
  protected readonly phase = signal<AppPhase>('loading');
  private supabase = inject(SupabaseService);
  private router = inject(Router);

  async ngOnInit() {
    // DEBUG: 15 000 ms minimum – $scale: 3 a loader SCSS-ben. Visszaállítani: 0
    const MIN_LOADER_MS = 2000;
    const start = Date.now();
    try {
      await this.supabase.getSession();
    } catch (error) {
      console.error('Supabase session error:', error);
    } finally {
      const elapsed = Date.now() - start;
      if (elapsed < MIN_LOADER_MS) {
        await new Promise(r => setTimeout(r, MIN_LOADER_MS - elapsed));
      }
      await this.firstPage();
      this.phase.set('opening');
    }
  }

  /** The loader opens onto the first page, so that page has to be known (its code loaded) by then. */
  private firstPage(): Promise<void> {
    if (this.router.navigated) return Promise.resolve();
    return new Promise(resolve => {
      const timer = setTimeout(done, FIRST_PAGE_WAIT_MS);
      const events = this.router.events.subscribe(event => {
        if (event instanceof NavigationEnd || event instanceof NavigationCancel || event instanceof NavigationError) done();
      });
      function done() {
        clearTimeout(timer);
        events.unsubscribe();
        resolve();
      }
    });
  }
}
