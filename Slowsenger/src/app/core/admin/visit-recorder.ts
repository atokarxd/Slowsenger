import { inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { ToastService } from '../toast/toast.service';
import { AdminDataService } from './admin-data.service';

/** How long a warning from the administrators stays on the screen. */
const NOTICE_MS = 8000;

/** The page of a URL, as the statistics count it (docs/ADMINISTRATION.md, section 8). */
export function pageOf(url: string): string {
  const path = url.split(/[?#]/)[0];
  if (path.startsWith('/dashboard')) return 'chat';
  if (path.startsWith('/calendar')) return 'calendar';
  if (path.startsWith('/admin')) return 'admin';
  if (path.startsWith('/auth/login')) return 'login';
  if (path.startsWith('/auth/registration')) return 'registration';
  if (path === '/' || path === '') return 'welcome';
  return 'other';
}

/**
 * Counts every page opened, without the person, and the signed-in person as active today. A warning
 * from the administrators shows up on the first page after it was given (section 6).
 * Started once, with the app (app.config.ts).
 */
export function recordVisits(): void {
  const router = inject(Router);
  const admin = inject(AdminDataService);
  const toast = inject(ToastService);

  router.events
    .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
    .subscribe((event) => {
      admin.recordVisit(pageOf(event.urlAfterRedirects));
      admin.takeNotices().subscribe({
        next: (notices) => notices.forEach((notice) => toast.show(notice, 'info', NOTICE_MS)),
        error: () => undefined, // tried again on the next page
      });
    });
}
