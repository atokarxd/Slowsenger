import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * A titled list of commitments ("Due this day", "No deadline", ...). The cards are projected. Put it
 * in once loaded, with PixelReveal on it, so it comes in pixelated in the loading placeholder's place
 * (see today-panel).
 */
@Component({
  selector: 'app-commitment-section',
  templateUrl: './commitment-section.html',
  styleUrl: './commitment-section.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommitmentSection {
  readonly heading = input.required<string>();
  readonly count = input(0);
  /** A line under the heading, e.g. why these are not on the calendar. */
  readonly note = input<string | null>(null);
  /** Shown when count is 0. */
  readonly emptyText = input<string | null>(null);
}
