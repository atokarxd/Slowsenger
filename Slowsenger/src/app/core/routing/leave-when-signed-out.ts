import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { filter, map, pairwise } from 'rxjs';
import { SupabaseService } from '../supabase/supabase.service';

/** The pages only a signed-in user sees (app.routes.ts: authGuard). */
const SIGNED_IN_ONLY = /^\/(dashboard|calendar|admin)(?=$|[/?#])/;

/**
 * Takes a user whose session ends while one of their pages is open to the sign-in page: signed out on
 * another device or by an administrator ("Sign out everywhere", a ban: docs/ADMINISTRATION.md, section 6),
 * or the session ran out. Without this the page stayed, with nothing loading. A banned person is told
 * there why they cannot sign in again. Started once, with the app (app.config.ts).
 */
export function leaveWhenSignedOut(): void {
  const router = inject(Router);
  inject(SupabaseService)
    .user$.pipe(
      map((user) => !!user),
      pairwise(),
      filter(([was, is]) => was && !is),
    )
    .subscribe(() => {
      if (SIGNED_IN_ONLY.test(router.url)) router.navigate(['/auth/login']);
    });
}
