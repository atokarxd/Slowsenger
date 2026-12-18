import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';

/** Which way the value rolls to its new one: up when it grew, down when it fell; null at first. */
export type Roll = 'up' | 'down' | null;

/** The roll of a value that moved by `difference`; one that did not move keeps the last roll. */
function rollOf(difference: number, last: Roll): Roll {
  return difference > 0 ? 'up' : difference < 0 ? 'down' : last;
}

/**
 * A number (or what stands for one) that rolls like a counter when it changes: a bigger one comes up
 * from below and pushes the old one out at the top, a smaller one comes down from above. Nothing moves
 * when it first shows, nor with reduced motion. The text is the value's own, or `text` (then `value`
 * only says which way it moved).
 */
@Component({
  selector: 'app-rolling-value',
  template: `
    <!-- A new text replaces the old one (track), which leaves while the new one comes in -->
    @for (shown of [shown()]; track shown) {
      <span class="roll-item" animate.enter="is-entering" animate.leave="is-leaving">{{ shown }}</span>
    }
  `,
  styleUrl: './rolling-value.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-roll]': 'roll()' },
})
export class RollingValue {
  readonly value = input.required<number>();
  readonly text = input<string | null>(null);

  readonly shown = computed(() => this.text() ?? this.value().toLocaleString('en-GB'));

  readonly roll = linkedSignal<number, Roll>({
    source: this.value,
    computation: (value, before) => (before ? rollOf(value - before.source, before.value) : null),
  });
}
