import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { DATE_LOCALE } from '../../../core/commitments/commitment';
import { ZOOM_LEVELS, ZoomLevel } from '../calendar-zoom/calendar-zoom';
import { Shortcut } from '../../../shared/shortcut/shortcut';

const MONTH_FORMAT = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'long' });
const DAY_FORMAT = new Intl.DateTimeFormat(DATE_LOCALE, { day: 'numeric', month: 'long' });
const WEEKDAY_FORMAT = new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'long' });

const LEVEL_LABELS: Record<ZoomLevel, string> = { year: 'Year', month: 'Month', day: 'Day' };

const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** What the calendar shows, as a title, and a number that grows by one with each page forward. */
interface Title {
  level: ZoomLevel;
  index: number;
  main: string;
  sub: string | null;
}

/**
 * The year, month or day shown, the switch between the three, and the buttons that page through
 * them (a year, a month or a day at a time).
 */
@Component({
  selector: 'app-calendar-header',
  imports: [Shortcut],
  templateUrl: './calendar-header.html',
  styleUrl: './calendar-header.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CalendarHeader {
  readonly level = input.required<ZoomLevel>();
  readonly year = input.required<number>();
  readonly month = input.required<number>(); // 0-11
  /** The selected day: the one the day view shows. */
  readonly date = input.required<Date>();

  readonly previousClicked = output<void>();
  readonly todayClicked = output<void>();
  readonly nextClicked = output<void>();
  readonly levelChosen = output<ZoomLevel>();

  readonly levels = ZOOM_LEVELS.map((level) => ({ level, label: LEVEL_LABELS[level] }));

  readonly title = computed<Title>(() => {
    const level = this.level();
    if (level === 'year') return { level, index: this.year(), main: String(this.year()), sub: null };
    if (level === 'month') {
      const first = new Date(this.year(), this.month(), 1);
      return { level, index: this.year() * 12 + this.month(), main: MONTH_FORMAT.format(first), sub: String(this.year()) };
    }
    const date = this.date();
    return {
      level,
      index: Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000,
      main: DAY_FORMAT.format(date),
      sub: `${WEEKDAY_FORMAT.format(date)}, ${date.getFullYear()}`,
    };
  });

  /** A new value re-creates the title, so it slides in. */
  readonly titleKey = computed(() => `${this.title().level}:${this.title().index}`);

  /**
   * Which side the title comes from, the same way as the page below: -1 left, 1 right; 0 when it
   * does not slide (the first one, or a change of level: that one zooms).
   */
  readonly slide = linkedSignal<Title, number>({
    source: this.title,
    computation: (title, previous) =>
      previous && previous.source.level === title.level && !prefersReducedMotion()
        ? Math.sign(title.index - previous.source.index)
        : 0,
  });
}
