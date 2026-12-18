import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map, take } from 'rxjs';
import { AdminDataService } from './admin-data.service';

/**
 * The administration page is for administrators only; anyone else goes to the chats. Only the page is
 * hidden here: every admin call checks it again (AdminDataService), as online the server does.
 */
export const adminGuard: CanActivateFn = () => {
  const router = inject(Router);
  return inject(AdminDataService).isAdmin$.pipe(take(1), map((admin) => admin || router.createUrlTree(['/dashboard'])));
};
