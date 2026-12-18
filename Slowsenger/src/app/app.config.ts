import { ApplicationConfig, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { RouteReuseStrategy, provideRouter } from '@angular/router';

import { routes } from './app.routes';
import { PageCache } from './core/routing/page-cache';
import { recordVisits } from './core/admin/visit-recorder';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    // The chat and the calendar stay alive while switching between them (see PageCache)
    { provide: RouteReuseStrategy, useClass: PageCache },
    // Page visits for the administrators' statistics, and their warnings (docs/ADMINISTRATION.md)
    provideAppInitializer(recordVisits),
  ]
};
