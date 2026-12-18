import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, input, output, signal, viewChild } from '@angular/core';
import { REASON_MAX, REASON_MIN } from '../../core/admin/admin.types';

/**
 * A short written reason, and the button that does the step with it: a report, or an administrator's
 * step (docs/ADMINISTRATION.md, sections 3 and 6). The button waits for at least REASON_MIN characters.
 */
@Component({
  selector: 'app-reason-form',
  templateUrl: './reason-form.html',
  styleUrl: './reason-form.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReasonForm {
  private readonly field = viewChild.required<ElementRef<HTMLTextAreaElement>>('field');

  /** The question above the field, e.g. "Why do you report them?". */
  readonly label = input.required<string>();
  /** The button's text, e.g. "Report". */
  readonly action = input.required<string>();
  /** A step against a person (a ban, for example): the button is red. */
  readonly danger = input(false);
  /** The step is on its way: nothing can be pressed. */
  readonly busy = input(false);
  /** Whatever else the step needs is chosen (in a group, who is reported): until then it cannot be sent. */
  readonly allowed = input(true);
  readonly placeholder = input('');

  readonly submitted = output<string>();
  readonly cancelled = output<void>();

  readonly min = REASON_MIN;
  readonly max = REASON_MAX;
  readonly text = signal('');
  readonly length = computed(() => this.text().trim().length);
  readonly ready = computed(() => this.allowed() && this.length() >= REASON_MIN && this.length() <= REASON_MAX);
  /** What the counter says: how many more are needed, or how many are used. */
  readonly counter = computed(() => {
    const missing = REASON_MIN - this.length();
    if (missing <= 0) return `${this.length()} / ${REASON_MAX}`;
    return missing === 1 ? '1 more character' : `${missing} more characters`;
  });

  constructor() {
    afterNextRender(() => this.field().nativeElement.focus({ preventScroll: true }));
  }

  submit(): void {
    if (this.ready() && !this.busy()) this.submitted.emit(this.text().trim());
  }
}
