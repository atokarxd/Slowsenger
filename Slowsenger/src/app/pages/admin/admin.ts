import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { AdminDataService } from '../../core/admin/admin-data.service';
import { onPageReturn } from '../../core/routing/page-cache';
import { ProgressiveBlur } from '../../shared/progressive-blur/progressive-blur';
import { Shortcut } from '../../shared/shortcut/shortcut';
import { TaskbarNav } from '../../shared/taskbar-nav/taskbar-nav';
import { Taskbar } from '../dashboard/taskbar/taskbar';
import { AlertsTool } from './alerts-tool/alerts-tool';
import { LogTool } from './log-tool/log-tool';
import { RollingValue } from './rolling-value/rolling-value';
import { StatsTool } from './stats-tool/stats-tool';
import { SystemTool } from './system-tool/system-tool';

/** How long the load intro runs (admin.scss: the last part ends by then). */
const INTRO_MS = 1600;

const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export type AdminToolId = 'stats' | 'alerts' | 'log' | 'system';

/** key: its keyboard shortcut (shared/shortcut); sYstem, as S is Statistics. */
export const ADMIN_TOOLS: ReadonlyArray<{ id: AdminToolId; name: string; note: string; key: string }> = [
  { id: 'stats', name: 'Statistics', note: 'Counts only, nobody named', key: 's' },
  { id: 'alerts', name: 'Alerts', note: 'Reports and warning signs', key: 'a' },
  { id: 'log', name: 'Log', note: 'Every step, with its reason', key: 'l' },
  { id: 'system', name: 'System', note: 'The AI key and the data', key: 'y' },
];

/**
 * The administration (docs/ADMINISTRATION.md), for administrators only (adminGuard): the tools on the
 * left, where the chat list is on the dashboard, with the taskbar; the chosen tool on the right. Kept
 * alive like the chat and the calendar while switching with the taskbar (PageCache).
 *
 * It comes in as the calendar does: the right side rises out of a blur, the tools on the left one after
 * the other. Once only, so not again when coming back to the kept page, and not with reduced motion.
 */
@Component({
  selector: 'app-admin',
  imports: [Taskbar, TaskbarNav, ProgressiveBlur, RollingValue, StatsTool, AlertsTool, LogTool, SystemTool, Shortcut],
  templateUrl: './admin.html',
  styleUrl: './admin.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.admin-intro]': 'intro()' },
})
export class Admin {
  private readonly admin = inject(AdminDataService);

  readonly tools = ADMIN_TOOLS;
  readonly tool = signal<AdminToolId>('stats');
  readonly current = computed(() => ADMIN_TOOLS.find((t) => t.id === this.tool())!);
  /** Alerts nobody has opened yet: the number beside Alerts. */
  readonly newAlerts = signal(0);
  /** The load intro plays while this is on (admin.scss). */
  readonly intro = signal(!prefersReducedMotion());

  constructor() {
    this.countNewAlerts();
    onPageReturn(() => this.countNewAlerts()); // kept alive (PageCache): counted again on the way back

    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const timer = setTimeout(() => this.intro.set(false), INTRO_MS);
      destroyRef.onDestroy(() => clearTimeout(timer));
    });
  }

  countNewAlerts(): void {
    this.admin.alerts().subscribe({
      next: (alerts) => this.newAlerts.set(alerts.filter((alert) => alert.status === 'new').length),
      error: () => this.newAlerts.set(0),
    });
  }
}
