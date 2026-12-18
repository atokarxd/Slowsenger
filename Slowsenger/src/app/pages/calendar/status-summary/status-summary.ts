import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Commitment, CommitmentStatus, effectiveStatus } from '../../../core/commitments/commitment';
import { PersonLegendEntry } from '../../../core/commitments/person-colors';
import { StatusDot } from '../status-dot/status-dot';

const STATS: Array<{ status: CommitmentStatus; label: string }> = [
  { status: 'accepted', label: 'Open' },
  { status: 'proposed', label: 'To confirm' },
  { status: 'overdue', label: 'Overdue' },
  { status: 'completed', label: 'Done' },
  { status: 'rejected', label: 'Rejected' },
  { status: 'withdrawn', label: 'Withdrawn' },
];

/**
 * How many commitments there are in each status, and under it whose colour the open ones are in:
 * the people they are with (personLegend). The open ones' dot is made of those colours.
 */
@Component({
  selector: 'app-status-summary',
  imports: [StatusDot],
  templateUrl: './status-summary.html',
  styleUrl: './status-summary.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatusSummary {
  readonly commitments = input.required<Commitment[]>();
  readonly people = input<PersonLegendEntry[]>([]);

  /** The open ones' dot: a slice for each person's colour, or the status colour if nobody is listed. */
  readonly openDot = computed(() => {
    const colors = this.people().map((person) => person.color);
    if (colors.length <= 1) return colors[0] ?? null;
    const slice = 100 / colors.length;
    return `conic-gradient(${colors.map((color, i) => `${color} ${i * slice}% ${(i + 1) * slice}%`).join(', ')})`;
  });

  readonly stats = computed(() => {
    const statuses = this.commitments().map((commitment) => effectiveStatus(commitment));
    return STATS.map(({ status, label }) => ({ status, label, count: statuses.filter((s) => s === status).length }));
  });
}
