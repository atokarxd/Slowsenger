import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { interval } from 'rxjs';
import { AdminDataService } from '../../../core/admin/admin-data.service';
import { AdminStats } from '../../../core/admin/admin.types';
import { onPageReturn } from '../../../core/routing/page-cache';
import { PixelReveal } from '../../../shared/pixel-reveal/pixel-reveal';
import { PAGE_NAMES, dayName } from '../admin-words';
import { RollingValue } from '../rolling-value/rolling-value';
import { StatTile } from '../stat-tile/stat-tile';

/**
 * Each tile's own colour, always the same tile in the same colour: the app's blue, then the reference
 * palette's orange, aqua and yellow (dark steps). Checked with the dataviz validator on the tile's surface:
 * colour-blind safe side by side, at least 3:1 against it.
 */
/** How often the statistics are fetched again while they are on the screen. */
export const REFRESH_MS = 30_000;

export const STAT_COLORS = {
  activeUsers: '#2196f3',
  pageViews: '#e76624',
  messages: '#00a888',
  commitments: '#d28e05',
} as const;

/**
 * The statistics (docs/ADMINISTRATION.md, section 8): counts only, none of them tells who. Four tiles with
 * the last 7 days; today's page visits by page; how many turned the AI suggestions on; the recognizer.
 * Every number can also be read as a table.
 */
@Component({
  selector: 'app-stats-tool',
  imports: [StatTile, RollingValue, PixelReveal],
  templateUrl: './stats-tool.html',
  styleUrl: './stats-tool.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.is-revealing]': 'reveal()' },
})
export class StatsTool {
  private readonly admin = inject(AdminDataService);

  readonly stats = signal<AdminStats | null>(null);
  readonly failed = signal(false);
  readonly asTable = signal(false);
  /**
   * The tiles pixel-reveal when they first replace the big pixel; once switched to the table and back,
   * they rise in instead (stats-tool.scss).
   */
  readonly reveal = signal(true);
  readonly colors = STAT_COLORS;

  /** The longest bar: the page visited most today. */
  readonly mostVisits = computed(() => Math.max(1, ...(this.stats()?.pagesToday.map((p) => p.count) ?? [])));
  readonly consentShare = computed(() => {
    const consent = this.stats()?.aiConsent;
    return consent?.users ? Math.round((consent.on / consent.users) * 100) : 0;
  });
  /** The 7 days of the four tiles, one row each, for the table. */
  readonly rows = computed(() => {
    const stats = this.stats();
    if (!stats) return [];
    return stats.activeUsers.days.map((d, i, all) => ({
      day: i === all.length - 1 ? 'Today' : dayName(d.day),
      active: d.count,
      visits: stats.pageViews.days[i]?.count ?? 0,
      messages: stats.messages.days[i]?.count ?? 0,
      commitments: stats.commitments.days[i]?.count ?? 0,
    })).reverse();
  });

  readonly pageName = (page: string) => PAGE_NAMES[page] ?? page;

  constructor() {
    this.load();
    // Fetched again when the administration comes back from another page (it is kept alive, see
    // PageCache), and now and then while on the screen: a number that changed rolls to its new value.
    // Not while the page is put away or the browser tab hidden: the roll would happen unseen.
    onPageReturn(() => this.load());
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    interval(REFRESH_MS)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (host.isConnected && document.visibilityState !== 'hidden') this.load();
      });
  }

  switchView(): void {
    this.reveal.set(false);
    this.asTable.update((on) => !on);
  }

  private load(): void {
    this.admin.stats().subscribe({
      next: (stats) => {
        this.stats.set(stats);
        this.failed.set(false);
      },
      // Once loaded, the last numbers stay on a failed refresh
      error: () => this.failed.set(true),
    });
  }
}
