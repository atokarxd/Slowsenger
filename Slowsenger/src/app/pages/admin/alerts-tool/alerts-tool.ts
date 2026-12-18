import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { Observable } from 'rxjs';
import { AlertAction, AdminDataService } from '../../../core/admin/admin-data.service';
import { AlertDetails, AlertStatus, AlertSummary, BAN_DAYS } from '../../../core/admin/admin.types';
import { onPageReturn } from '../../../core/routing/page-cache';
import { ToastService } from '../../../core/toast/toast.service';
import { PixelReveal } from '../../../shared/pixel-reveal/pixel-reveal';
import { ReasonForm } from '../../../shared/reason-form/reason-form';
import { CATEGORY_NAMES, SEVERITY_NAMES, SIGNAL_NAMES, STATUS_NAMES, banUntil, momentName } from '../admin-words';
import { RollingValue } from '../rolling-value/rolling-value';

/** What a reason is being asked for: opening the details, or a step. */
export type Asking = 'details' | AlertAction | 'lift-ban';

/** The question above the reason, the button, and whether the step is against the person (red). */
export const ASKING: Record<Asking, { label: string; action: string; danger: boolean; placeholder: string }> = {
  details: {
    label: 'Why do you open the details?', action: 'Open details', danger: false,
    placeholder: 'For example: to check what the report says.',
  },
  dismiss: { label: 'Why do you dismiss it?', action: 'Dismiss', danger: false, placeholder: 'For example: a misunderstanding.' },
  warn: {
    label: 'What should the warning say? They will see it.', action: 'Send the warning', danger: false,
    placeholder: 'For example: please do not send links asking for card details.',
  },
  'sign-out-everywhere': {
    label: 'Why do you sign them out everywhere?', action: 'Sign out everywhere', danger: true,
    placeholder: 'For example: they wrote that their phone was stolen.',
  },
  ban: {
    label: 'Why do you ban them? They will see it.', action: 'Ban', danger: true,
    placeholder: 'For example: asked several people for card details.',
  },
  'lift-ban': { label: 'Why do you lift the ban?', action: 'Lift the ban', danger: false, placeholder: 'For example: the appeal was accepted.' },
};

/** The ban's lengths to choose from; null: for good. */
export const BAN_CHOICES: Array<{ days: number | null; name: string }> = [
  ...BAN_DAYS.map((days) => ({ days, name: days === 1 ? '1 day' : `${days} days` })),
  { days: null, name: 'For good' },
];

/**
 * The alerts (docs/ADMINISTRATION.md, sections 2–6). At first only what the AI says, neutrally: no names,
 * no quotes. Who it is about, the conversation and the reported messages open with a written reason, which
 * goes into the log; so does every step taken. The AI never acts: the administrator decides.
 */
@Component({
  selector: 'app-alerts-tool',
  imports: [ReasonForm, RollingValue, PixelReveal],
  templateUrl: './alerts-tool.html',
  styleUrl: './alerts-tool.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.is-revealing]': 'reveal()' },
})
export class AlertsTool {
  private readonly admin = inject(AdminDataService);
  private readonly toast = inject(ToastService);

  /** An alert changed (opened, closed): the "new" count beside Alerts may have changed. */
  readonly changed = output<void>();

  readonly alerts = signal<AlertSummary[] | null>(null);
  readonly failed = signal(false);
  readonly showClosed = signal(false);
  readonly selectedId = signal<string | null>(null);
  /** The selected alert's details, once opened with a reason. Never kept past another selection. */
  readonly details = signal<AlertDetails | null>(null);
  readonly asking = signal<Asking | null>(null);
  readonly busy = signal(false);
  /**
   * The first alerts pixel-reveal as they replace the big pixel; alerts that come later (another load,
   * the other list) rise in instead (alerts-tool.scss).
   */
  readonly reveal = signal(true);
  /** Narrow, back from an alert to the list: the list slides in once, then this is off again. */
  readonly cameBack = signal(false);
  /** How long a ban would be; the mildest first (section 6: a temporary ban comes first). */
  readonly banDays = signal<number | null>(BAN_DAYS[0]);

  readonly categories = CATEGORY_NAMES;
  readonly severities = SEVERITY_NAMES;
  readonly statuses = STATUS_NAMES;
  readonly signalNames = SIGNAL_NAMES;
  readonly askingTexts = ASKING;
  readonly banChoices = BAN_CHOICES;
  readonly statusStep = STATUS_STEP;
  readonly moment = momentName;
  readonly until = banUntil;

  readonly openAlerts = computed(() => (this.alerts() ?? []).filter((a) => isOpen(a)));
  readonly closedAlerts = computed(() => (this.alerts() ?? []).filter((a) => !isOpen(a)));
  readonly shown = computed(() => (this.showClosed() ? this.closedAlerts() : this.openAlerts()));
  readonly selected = computed(() => this.alerts()?.find((a) => a.id === this.selectedId()) ?? null);

  constructor() {
    this.load();
    onPageReturn(() => this.load()); // back from another page: new reports or signals may have come
  }

  private load(): void {
    this.admin.alerts().subscribe({
      next: (alerts) => {
        if (this.alerts()) this.reveal.set(false);
        this.alerts.set(alerts);
      },
      error: () => this.failed.set(true),
    });
  }

  /** "1 report · 2 signals": where the alert comes from. */
  sources(alert: AlertSummary): string {
    const parts: string[] = [];
    if (alert.reports) parts.push(alert.reports === 1 ? '1 report' : `${alert.reports} reports`);
    if (alert.signals.length) parts.push(alert.signals.length === 1 ? '1 signal' : `${alert.signals.length} signals`);
    return parts.join(' · ');
  }

  isOpen(alert: AlertSummary): boolean {
    return isOpen(alert);
  }

  select(id: string | null): void {
    if (id === this.selectedId()) return;
    this.cameBack.set(id === null);
    this.selectedId.set(id);
    this.details.set(null);
    this.asking.set(null);
  }

  showList(closed: boolean): void {
    this.reveal.set(false);
    this.showClosed.set(closed);
    this.select(null);
  }

  /** The list's own slide is over (not one of its items'): it is not played again (PageCache). */
  listMoved(event: AnimationEvent): void {
    if (event.target === event.currentTarget) this.cameBack.set(false);
  }

  ask(asking: Asking | null): void {
    this.asking.set(asking);
    if (asking === 'ban') this.banDays.set(BAN_DAYS[0]);
  }

  /** The reason was given: the details open, or the step is taken. */
  submit(reason: string): void {
    const id = this.selectedId();
    const asking = this.asking();
    if (!id || !asking || this.busy()) return;

    const call: Observable<AlertDetails> =
      asking === 'details' ? this.admin.openDetails(id, reason) :
      asking === 'lift-ban' ? this.admin.liftBan(id, reason) :
      this.admin.act(id, asking, reason, asking === 'ban' ? this.banDays() : null);
    const banDays = this.banDays();

    this.busy.set(true);
    call.subscribe({
      next: (details) => {
        this.busy.set(false);
        this.asking.set(null);
        // Who it is about shows only once the details were opened (dismissing does not open them)
        if (asking === 'details' || this.details()) this.details.set(details);
        if (asking !== 'details') this.toast.show(done(asking, banDays), 'success');
        this.load();
        this.changed.emit();
      },
      error: (error: Error) => {
        this.busy.set(false);
        this.toast.show(error.message || 'It did not work. Please try again.', 'error');
      },
    });
  }
}

/** How far an alert has come, for the way its state rolls: on from new to opened, then closed. */
const STATUS_STEP: Record<AlertStatus, number> = { new: 0, opened: 1, dismissed: 2, actioned: 2 };

function isOpen(alert: AlertSummary): boolean {
  return alert.status === 'new' || alert.status === 'opened';
}

/** What the toast says once a step is done. */
export function done(step: Exclude<Asking, 'details'>, banDays: number | null): string {
  switch (step) {
    case 'dismiss': return 'The alert is dismissed.';
    case 'warn': return 'The warning is sent. They will see it on their next page.';
    case 'sign-out-everywhere': return 'They are signed out everywhere.';
    case 'ban': return banDays ? `They are banned for ${banDays === 1 ? '1 day' : `${banDays} days`}.` : 'They are banned for good.';
    case 'lift-ban': return 'The ban is lifted.';
  }
}
