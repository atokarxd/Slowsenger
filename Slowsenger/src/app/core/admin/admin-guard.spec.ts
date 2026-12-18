import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { Observable, firstValueFrom, of } from 'rxjs';

import { AdminDataService } from './admin-data.service';
import { adminGuard } from './admin-guard';

describe('adminGuard', () => {
  let admin: boolean;
  const run = () => firstValueFrom(TestBed.runInInjectionContext(
    () => adminGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot) as Observable<boolean | UrlTree>));

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AdminDataService, useValue: { get isAdmin$() { return of(admin); } } }],
    });
  });

  it('lets administrators in', async () => {
    admin = true;
    expect(await run()).toBe(true);
  });

  it('sends anyone else to the chats', async () => {
    admin = false;
    const result = await run();
    expect(result).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/dashboard');
  });
});
