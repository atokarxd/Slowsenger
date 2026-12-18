import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { DailyCount } from '../../../core/admin/admin.types';
import { dayName } from '../admin-words';
import { RollingValue } from '../rolling-value/rolling-value';
import { smoothPath } from './smooth-path';

/** The line's room in the sparkline's own units: wide and flat, stretched to the tile (see stat-tile.scss). */
const WIDTH = 100;
const HEIGHT = 100;
/** Each tile's glow needs its own gradient id: SVG ids are shared by the whole page. */
let nextGlow = 0;

/**
 * One count of the statistics (docs/ADMINISTRATION.md, section 8): today's number, the change since
 * yesterday, and the last 7 days as a sparkline in the tile's own colour, glowing downwards. Pointing at
 * the line (or moving along it with the arrow keys) tells the day and its number.
 * When a number changes later, it rolls like a counter (RollingValue), and the line glides to its new
 * shape. The first time, the line is drawn in from the left.
 */
@Component({
  selector: 'app-stat-tile',
  imports: [RollingValue],
  templateUrl: './stat-tile.html',
  styleUrl: './stat-tile.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.--series]': 'color()' },
})
export class StatTile {
  readonly label = input.required<string>();
  readonly counts = input.required<DailyCount>();
  /** The line's colour (STAT_COLORS); the labels and numbers stay in the text colours. */
  readonly color = input('#2196f3');

  readonly glowId = `stat-glow-${nextGlow++}`;

  /** The day pointed at, by its place in the 7 days; null: none. */
  readonly pointed = signal<number | null>(null);

  /** Today's count minus yesterday's; null without a yesterday. */
  readonly delta = computed(() => {
    const days = this.counts().days;
    return days.length < 2 ? null : days.at(-1)!.count - days.at(-2)!.count;
  });

  readonly change = computed(() => {
    const delta = this.delta();
    if (delta === null) return null;
    if (delta === 0) return 'Same as yesterday';
    return `${delta > 0 ? '+' : '−'}${Math.abs(delta).toLocaleString('en-GB')} on yesterday`;
  });


  /** Each day's place, in % of the plot: x from the left, y from the top (0 at the bottom). */
  readonly points = computed(() => {
    const days = this.counts().days;
    const top = Math.max(1, ...days.map((d) => d.count));
    const step = days.length > 1 ? WIDTH / (days.length - 1) : 0;
    return days.map((d, i) => ({ ...d, x: i * step, y: HEIGHT - (d.count / top) * HEIGHT }));
  });

  /** Smooth, without corners, and never past a day's value (smooth-path.ts). */
  readonly line = computed(() => smoothPath(this.points()));

  /** The line as a CSS path: set as a style too, so a new shape can glide into place (stat-tile.scss). */
  readonly lineStyle = computed(() => `path("${this.line()}")`);

  /** The line closed down to the bottom: the glow under it. */
  readonly area = computed(() => {
    const points = this.points();
    if (!points.length) return '';
    return `${this.line()} L${points.at(-1)!.x.toFixed(2)} ${HEIGHT} L${points[0].x.toFixed(2)} ${HEIGHT} Z`;
  });

  readonly areaStyle = computed(() => `path("${this.area()}")`);

  readonly today = computed(() => this.points().at(-1) ?? null);
  readonly point = computed(() => {
    const index = this.pointed();
    return index === null ? null : (this.points()[index] ?? null);
  });

  /** What the tooltip says about the day pointed at. */
  readonly pointedDay = computed(() => {
    const point = this.point();
    if (!point) return '';
    return this.pointed() === this.points().length - 1 ? 'Today' : dayName(point.day);
  });

  /** For screen readers, the whole line at once. */
  readonly description = computed(() =>
    `${this.label()}, the last 7 days: ` +
    this.points().map((p, i, all) => `${i === all.length - 1 ? 'today' : dayName(p.day)} ${p.count}`).join(', '),
  );

  /** The day nearest the pointer. */
  pointAt(event: PointerEvent): void {
    const plot = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const days = this.points().length;
    if (!plot.width || days < 1) return;
    const share = Math.min(1, Math.max(0, (event.clientX - plot.left) / plot.width));
    this.pointed.set(Math.round(share * (days - 1)));
  }

  /** The arrow keys walk the days; Home and End jump to the first and to today. */
  step(event: KeyboardEvent): void {
    const last = this.points().length - 1;
    const now = this.pointed() ?? last;
    const next =
      event.key === 'ArrowLeft' ? now - 1 :
      event.key === 'ArrowRight' ? now + 1 :
      event.key === 'Home' ? 0 :
      event.key === 'End' ? last : null;
    if (next === null) return;
    event.preventDefault();
    this.pointed.set(Math.min(last, Math.max(0, next)));
  }
}
