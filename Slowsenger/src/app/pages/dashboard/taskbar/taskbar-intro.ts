import { Injectable, inject } from '@angular/core';
import { filter } from 'rxjs';
import { SupabaseService } from '../../../core/supabase/supabase.service';

const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The taskbar's load intro plays once: on the first page after the app is loaded, or after signing in
 * again. Each page has its own taskbar (the pages are kept, core/routing/page-cache.ts), so the one on
 * the next page just shows.
 */
@Injectable({ providedIn: 'root' })
export class TaskbarIntro {
  private played = false;

  constructor() {
    // Signed out: the next sign-in brings the intro again
    inject(SupabaseService).user$.pipe(filter((user) => !user)).subscribe(() => (this.played = false));
  }

  /** Whether this taskbar plays it: true once, and never with reduced motion. */
  take(): boolean {
    if (this.played || prefersReducedMotion()) return false;
    this.played = true;
    return true;
  }
}
