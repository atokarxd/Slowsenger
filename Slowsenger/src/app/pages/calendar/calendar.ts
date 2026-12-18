import { ApplicationRef, Component, DestroyRef, afterNextRender, computed, inject, signal } from '@angular/core';
import { concernsMe, dayKey, groupByDay } from '../../core/commitments/commitment';
import { CommitmentService } from '../../core/commitments/commitment.service';
import { eventColors, personLegend } from '../../core/commitments/person-colors';
import { onPageReturn } from '../../core/routing/page-cache';
import { ProgressiveBlur } from '../../shared/progressive-blur/progressive-blur';
import { TaskbarNav } from '../../shared/taskbar-nav/taskbar-nav';
import { Taskbar } from '../dashboard/taskbar/taskbar';
import { CalendarHeader } from './calendar-header/calendar-header';
import { CalendarZoom, ZOOM_LEVELS, ZoomLevel, ZoomStep } from './calendar-zoom/calendar-zoom';
import { CommitmentStack, StackGroup } from './commitment-stack/commitment-stack';
import { DayHeader } from './day-header/day-header';
import { DayTimeline } from './day-timeline/day-timeline';
import { MonthGrid } from './month-grid/month-grid';
import { StatusSummary } from './status-summary/status-summary';
import { YearGrid } from './year-grid/year-grid';

/** How long the load intro runs; everything in it, late-arriving titles included, ends before this. */
const INTRO_MS = 2600;
/**
 * When the load intro has brought the day list mostly into sight (calendar.scss: it rises in for 600ms
 * from 420ms). Cards that arrive before this stay coarse until then, or their pixel reveal would play
 * unseen.
 */
export const LIST_RISEN_MS = 700;

const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Where a plain scroll turns the page of the year or the month (calendar-zoom.ts): side by side
 * (_calendar-layout.scss) and tall enough that the page itself does not scroll (not $short-screen).
 */
const TURNS_PAGES_ON_WHEEL = '(min-width: 768px) and (min-aspect-ratio: 1/1) and (min-height: 540px)';

/** Which views turn into one another while zooming: see zoom-focus in _calendar-theme.scss. */
export type Morph = 'year-month' | 'month-day';

/**
 * The commitments on a calendar that zooms like a map: the year, a month or a day (its hours),
 * with the selected day's list next to it. Open commitments are in the colour of the person they
 * are with, the others in their status colour.
 */
@Component({
  selector: 'app-calendar',
  imports: [
    Taskbar, TaskbarNav, ProgressiveBlur, CalendarHeader, CalendarZoom, StatusSummary, YearGrid, MonthGrid, DayTimeline,
    DayHeader, CommitmentStack,
  ],
  templateUrl: './calendar.html',
  styleUrl: './calendar.scss',
  host: { '[class.calendar-intro]': 'intro()' },
})
export class Calendar {
  private readonly commitmentService = inject(CommitmentService);
  private readonly appRef = inject(ApplicationRef);

  private readonly today = new Date(new Date().setHours(0, 0, 0, 0));

  /** The load intro plays once, while this is on (see during-intro in _calendar-theme.scss). */
  readonly intro = signal(!prefersReducedMotion());

  readonly isLoading = signal(true);
  /** The signed-in user's own: of a group commitment, only the parts they do or asked for (concernsMe). */
  readonly commitments = computed(() =>
    this.commitmentService.commitments().filter((commitment) => concernsMe(commitment, this.commitmentService.myId())));
  private readonly openedAt = performance.now();
  /** How long the cards that replace the placeholders stay coarse before they sharpen (ms). */
  readonly revealDelay = signal(0);

  readonly viewYear = signal(this.today.getFullYear());
  readonly viewMonth = signal(this.today.getMonth()); // 0-11
  readonly selected = signal(this.today);

  /** How far the calendar is zoomed in: the year, the month (viewYear, viewMonth) or the selected day. */
  readonly level = signal<ZoomLevel>('month');
  /** While zooming: the two views that turn into one another (data-morph on the panel). */
  readonly morph = signal<Morph | null>(null);
  /** Counts the zooms, so the end of an earlier one does not clear the morph of the next. */
  private zooms = 0;
  /** Whether a plain scroll turns the page here (TURNS_PAGES_ON_WHEEL); never in the day, whose hours it scrolls. */
  private readonly wideScreen = signal(false);
  readonly pagesOnWheel = computed(() => this.wideScreen() && this.level() !== 'day');

  /** The open commitments' colours: of the person each is with. */
  readonly colors = computed(() => eventColors(this.commitments(), this.commitmentService.myId()));
  /** Whose colour is whose, for the legend. */
  readonly people = computed(() =>
    personLegend(this.commitments(), this.commitmentService.myId(), (id) => this.commitmentService.nameOf(id)));

  /** The selected day as a key: picking the day again is no change. */
  readonly selectedDay = computed(() => dayKey(this.selected()));
  readonly byDay = computed(() => groupByDay(this.commitments()));
  readonly selectedCommitments = computed(() => this.byDay().get(dayKey(this.selected())) ?? []);
  /** No deadline was agreed, so these cannot be placed on the calendar. */
  readonly undated = computed(() => this.commitments().filter((commitment) => !commitment.due));

  /**
   * The day panel's list: what is due on the selected day, then what has no deadline. While loading,
   * only placeholders, even if commitments are already known (from the dashboard): the cards then
   * come in pixelated in their place (see arriving in commitment-stack.ts).
   */
  readonly dayGroups = computed<StackGroup[]>(() => {
    if (this.isLoading()) return [{ heading: 'Due this day', commitments: [], loading: true }];
    const groups: StackGroup[] = [
      { heading: 'Due this day', commitments: this.selectedCommitments(), emptyText: 'Nothing is due on this day.' },
    ];
    if (this.undated().length) {
      groups.push({ heading: 'No deadline', commitments: this.undated(), note: 'No date was agreed for these, so they are not on the calendar.' });
    }
    return groups;
  });

  constructor() {
    this.commitmentService.load().subscribe({
      next: () => {
        if (this.intro()) this.revealDelay.set(Math.max(0, Math.round(this.openedAt + LIST_RISEN_MS - performance.now())));
        this.isLoading.set(false);
      },
      error: () => this.isLoading.set(false),
    });

    // Back from the chat (the page is kept, see PageCache): commitments may have changed meanwhile,
    // e.g. the other person accepted one. Loaded again in the background, without the placeholders.
    onPageReturn(() => this.commitmentService.load().subscribe({ error: () => undefined }));

    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const timer = setTimeout(() => this.intro.set(false), INTRO_MS);
      destroyRef.onDestroy(() => clearTimeout(timer));
    });

    if (typeof matchMedia === 'function') {
      const query = matchMedia(TURNS_PAGES_ON_WHEEL);
      const update = () => this.wideScreen.set(query.matches);
      update();
      query.addEventListener('change', update);
      destroyRef.onDestroy(() => query.removeEventListener('change', update));
    }
  }

  /** Also turns to that month, for the days shown from the months around it. */
  select(date: Date): void {
    this.selected.set(date);
    this.showMonth(date);
  }

  shiftMonth(delta: number): void {
    this.showMonth(new Date(this.viewYear(), this.viewMonth() + delta, 1));
  }

  /** The next (1) or previous (-1) page of the level shown: a year, a month or a day. */
  page(delta: 1 | -1): void {
    const level = this.level();
    if (level === 'year') this.showMonth(new Date(this.viewYear() + delta, this.viewMonth(), 1));
    else if (level === 'month') this.shiftMonth(delta);
    else {
      const day = this.selected();
      this.select(new Date(day.getFullYear(), day.getMonth(), day.getDate() + delta));
    }
  }

  goToToday(): void {
    this.select(this.today);
  }

  /**
   * One level in or out, towards what was under the pointer: zooming into the year, its month
   * there opens; into the month, its day there.
   */
  zoom(step: ZoomStep): void {
    const level = ZOOM_LEVELS[ZOOM_LEVELS.indexOf(this.level()) + (step.direction === 'in' ? 1 : -1)];
    if (!level) return;
    const [year, month, day] = step.direction === 'in' && step.anchor ? step.anchor.split('-').map(Number) : [];
    if (day) this.selected.set(new Date(year, month - 1, day));
    else if (month) this.showMonth(new Date(year, month - 1, 1));
    else if (level === 'day') this.selectInView();
    this.setLevel(level);
  }

  /** From the year: the month pressed. */
  openMonth(month: number): void {
    this.showMonth(new Date(this.viewYear(), month, 1));
    this.setLevel('month');
  }

  /** From the month: the day double-clicked. */
  openDay(date: Date): void {
    this.selected.set(date);
    this.setLevel('day');
  }

  /** Chosen with the switch in the header. */
  chooseLevel(level: ZoomLevel): void {
    if (level === 'day') this.selectInView();
    this.setLevel(level);
  }

  /**
   * Shows another level. Where the browser can (a view transition), the view zooms: the month
   * grows out of its place in the year and the day out of its cell, or shrink back into them.
   */
  private setLevel(level: ZoomLevel): void {
    const from = this.level();
    if (level === from) return;
    const change = () => {
      this.level.set(level);
      if (level === 'day') this.showMonth(this.selected()); // zooming out, its month is shown
    };

    if (!('startViewTransition' in document) || prefersReducedMotion()) {
      change();
      return;
    }
    const zoom = ++this.zooms;
    this.intro.set(false);
    this.morph.set(from !== 'year' && level !== 'year' ? 'month-day' : from !== 'day' && level !== 'day' ? 'year-month' : null);
    this.appRef.tick(); // names the parts that morph (zoom-focus) before the browser takes the old view
    const transition = document.startViewTransition(() => {
      change();
      this.appRef.tick();
    });
    const done = () => {
      if (zoom === this.zooms) this.morph.set(null);
    };
    transition.finished.then(done, done);
  }

  /**
   * The day view shows the selected day. Zooming into the month without pointing at a day, that is
   * the selected day if it is in the month on show, else today if that is, else the 1st.
   */
  private selectInView(): void {
    const inView = (date: Date) => date.getFullYear() === this.viewYear() && date.getMonth() === this.viewMonth();
    if (inView(this.selected())) return;
    this.selected.set(inView(this.today) ? this.today : new Date(this.viewYear(), this.viewMonth(), 1));
  }

  private showMonth(date: Date): void {
    // Turning the page ends the load intro, so the new days only slide and don't ripple too
    if (date.getFullYear() !== this.viewYear() || date.getMonth() !== this.viewMonth()) this.intro.set(false);
    this.viewYear.set(date.getFullYear());
    this.viewMonth.set(date.getMonth());
  }
}
