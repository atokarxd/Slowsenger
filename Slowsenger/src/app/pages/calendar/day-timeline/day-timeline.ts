import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal, viewChild,
} from '@angular/core';
import { Commitment, CommitmentStatus, DATE_LOCALE, dayKey, effectiveStatus } from '../../../core/commitments/commitment';

const TIME_FORMAT = new Intl.DateTimeFormat(DATE_LOCALE, { hour: '2-digit', minute: '2-digit' });

/** How long (minutes) an event looks: a deadline has no length, but its title needs the room. */
export const EVENT_MINUTES = 45;
/** Where the hours open on a day without anything timed, if it is not today. */
const DEFAULT_FOCUS = 8 * 60;

export interface DayEvent {
  commitment: Commitment;
  status: CommitmentStatus;
  /** The person's colour for an open one (eventColors); null: its status colour. */
  color: string | null;
}

/** A timed event, placed: minutes from midnight, and its column among those it overlaps. */
export interface TimedEvent extends DayEvent {
  minutes: number;
  time: string;
  lane: number;
  lanes: number;
}

const minutesOf = (date: Date) => date.getHours() * 60 + date.getMinutes();

/**
 * Side by side where they would overlap: each takes the first free column of its group of
 * overlapping events, and all of the group share its number of columns.
 */
export function layOut(events: Array<Omit<TimedEvent, 'lane' | 'lanes'>>): TimedEvent[] {
  const placed: TimedEvent[] = [];
  let group: TimedEvent[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -1;
  const closeGroup = () => group.forEach((event) => (event.lanes = laneEnds.length));

  for (const event of [...events].sort((a, b) => a.minutes - b.minutes)) {
    if (event.minutes >= groupEnd) {
      closeGroup();
      group = [];
      laneEnds = [];
    }
    let lane = laneEnds.findIndex((end) => end <= event.minutes);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = event.minutes + EVENT_MINUTES;
    groupEnd = Math.max(groupEnd, event.minutes + EVENT_MINUTES);
    const timed = { ...event, lane, lanes: 1 };
    group.push(timed);
    placed.push(timed);
  }
  closeGroup();
  return placed;
}

/**
 * One day, zoomed in: its 24 hours, the commitments with a time at their hour, those due by the end
 * of the day above them, and on today a line at the time now. Opens at the part that matters.
 */
@Component({
  selector: 'app-day-timeline',
  templateUrl: './day-timeline.html',
  styleUrl: './day-timeline.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DayTimeline {
  readonly date = input.required<Date>();
  /** Due this day. */
  readonly commitments = input<Commitment[]>([]);
  /** The open commitments' colours, by id (eventColors). */
  readonly colors = input<ReadonlyMap<string, string>>(new Map());

  readonly hours = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);

  private readonly now = signal(new Date());
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  private readonly events = computed(() =>
    this.commitments().map((commitment): DayEvent => ({
      commitment,
      status: effectiveStatus(commitment, this.now()),
      color: this.colors().get(commitment.id) ?? null,
    })));

  /** Due by the end of the day, no time given. */
  readonly allDay = computed(() => this.events().filter((event) => !event.commitment.hasTime));

  readonly timed = computed(() =>
    layOut(this.events().filter((event) => event.commitment.hasTime && event.commitment.due).map((event) => {
      const due = new Date(event.commitment.due!);
      return { ...event, minutes: minutesOf(due), time: TIME_FORMAT.format(due) };
    })));

  /** Minutes from midnight now, on today; null on other days. */
  readonly nowMinutes = computed(() => (dayKey(this.date()) === dayKey(this.now()) ? minutesOf(this.now()) : null));

  constructor() {
    const timer = setInterval(() => this.now.set(new Date()), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    afterNextRender(() => this.scrollToFocus());
  }

  /** An hour before now on today, otherwise before the first timed event, or at 8:00 on an empty day. */
  private scrollToFocus(): void {
    const scroller = this.scroller()?.nativeElement;
    const hours = scroller?.querySelector<HTMLElement>('.hours');
    if (!scroller || !hours) return;
    const focus = this.nowMinutes() ?? this.timed()[0]?.minutes ?? DEFAULT_FOCUS;
    scroller.scrollTop = Math.max(0, (focus / 60 - 1) * (hours.offsetHeight / 24));
  }
}
