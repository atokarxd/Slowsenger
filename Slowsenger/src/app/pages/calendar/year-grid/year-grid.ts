import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { Commitment, CommitmentStatus, DATE_LOCALE, dayKey, effectiveStatus } from '../../../core/commitments/commitment';
import { CursorGlow } from '../../../shared/cursor-glow/cursor-glow';

const MONTH_FORMAT = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'long' });
const WEEKDAY_FORMAT = new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'narrow' });

/** Dots under a day: one per commitment due, at most this many. */
const MAX_DOTS = 3;

const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface MiniDay {
  /** null: a blank before the 1st or after the last day. */
  date: number | null;
  isToday: boolean;
  dots: Array<{ id: string; status: CommitmentStatus; color: string | null }>;
}

export interface MiniMonth {
  month: number; // 0-11
  /** 'YYYY-MM': what a zoom in over it opens (data-zoom-anchor). */
  key: string;
  name: string;
  /** How many commitments are due in it. */
  due: number;
  label: string;
  /** Six weeks, Monday first, blanks around the month. */
  days: MiniDay[];
}

/** The whole year: twelve small months, each day with a dot per commitment due, in its colour. */
@Component({
  selector: 'app-year-grid',
  imports: [CursorGlow],
  templateUrl: './year-grid.html',
  styleUrl: './year-grid.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class YearGrid {
  readonly year = input.required<number>();
  /** The month the calendar is on: marked, and the month view grows out of it when zooming in. */
  readonly month = input.required<number>(); // 0-11
  /** Commitments by dayKey, as groupByDay returns them. */
  readonly commitmentsByDay = input<ReadonlyMap<string, Commitment[]>>(new Map());
  /** The open commitments' colours, by id (eventColors). */
  readonly colors = input<ReadonlyMap<string, string>>(new Map());
  /** A month pressed, to zoom into. */
  readonly monthOpened = output<number>();

  private readonly todayKey = dayKey(new Date());

  // 1 January 2024 was a Monday.
  readonly weekdays = Array.from({ length: 7 }, (_, i) => WEEKDAY_FORMAT.format(new Date(2024, 0, 1 + i)));

  readonly months = computed(() => Array.from({ length: 12 }, (_, month) => this.monthOf(this.year(), month)));

  /** Which side the new year comes in from: -1 left (earlier), 1 right (later), 0 none. */
  readonly slide = linkedSignal<number, number>({
    source: this.year,
    computation: (year, previous) => (previous && !prefersReducedMotion() ? Math.sign(year - previous.source) : 0),
  });

  private monthOf(year: number, month: number): MiniMonth {
    const leading = (new Date(year, month, 1).getDay() + 6) % 7;
    const length = new Date(year, month + 1, 0).getDate();
    let due = 0;
    const days = Array.from({ length: 42 }, (_, i): MiniDay => {
      const date = i - leading + 1;
      if (date < 1 || date > length) return { date: null, isToday: false, dots: [] };
      const key = dayKey(new Date(year, month, date));
      const commitments = this.commitmentsByDay().get(key) ?? [];
      due += commitments.length;
      return {
        date,
        isToday: key === this.todayKey,
        dots: commitments.slice(0, MAX_DOTS).map((commitment) => ({
          id: commitment.id,
          status: effectiveStatus(commitment),
          color: this.colors().get(commitment.id) ?? null,
        })),
      };
    });
    const name = MONTH_FORMAT.format(new Date(year, month, 1));
    return {
      month,
      key: `${year}-${String(month + 1).padStart(2, '0')}`,
      name,
      due,
      label: due ? `${name} ${year}, ${due} due` : `${name} ${year}`,
      days,
    };
  }
}
