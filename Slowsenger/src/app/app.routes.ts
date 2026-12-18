import { Routes } from '@angular/router';
import { authGuard } from './pages/auth/auth-guard';
import { KEEP_ALIVE } from './core/routing/page-cache';
import { adminGuard } from './core/admin/admin-guard';

export const routes: Routes = [
    {
        path: '',
        loadComponent: () => import('./pages/welcome-pages/welcome-pages').then(m => m.WelcomePages)
    },
    {
        path: 'auth/login',
        loadComponent: () => import('./pages/auth/login/login').then(m => m.Login)
    },
    {
        path: 'auth/registration',
        loadComponent: () => import('./pages/auth/regist/regist').then(m => m.Regist)
    },
    {
        path: 'dashboard',
        canActivate: [authGuard],
        data: { [KEEP_ALIVE]: true },
        loadComponent: () => import('./pages/dashboard/dashboard').then(m => m.Dashboard)
    },
    {
        path: 'calendar',
        canActivate: [authGuard],
        data: { [KEEP_ALIVE]: true },
        loadComponent: () => import('./pages/calendar/calendar').then(m => m.Calendar)
    },
    {
        // Administrators only (docs/ADMINISTRATION.md)
        path: 'admin',
        canActivate: [authGuard, adminGuard],
        data: { [KEEP_ALIVE]: true },
        loadComponent: () => import('./pages/admin/admin').then(m => m.Admin)
    },
    /*{
        path: 'loader',
        loadComponent: () => import('./pages/global-loader/global-loader').then(m => m.GlobalLoader)
    },*/
    {
        path: '**',
        loadComponent: () => import('./pages/not-found/not-found').then(m => m.NotFound)
    }
];
