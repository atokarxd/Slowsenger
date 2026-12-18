import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AdminDataService } from '../../../core/admin/admin-data.service';
import { LogEntry } from '../../../core/admin/admin.types';
import { PixelReveal } from '../../../shared/pixel-reveal/pixel-reveal';
import { ACTION_PHRASES, banUntil, momentName } from '../admin-words';

/**
 * The log (docs/ADMINISTRATION.md, section 7): every step of the administrators, newest first, with its
 * reason. It can only be added to; nothing here changes it.
 */
@Component({
  selector: 'app-log-tool',
  imports: [PixelReveal],
  templateUrl: './log-tool.html',
  styleUrl: './log-tool.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LogTool {
  readonly entries = signal<LogEntry[] | null>(null);
  readonly failed = signal(false);
  readonly phrases = ACTION_PHRASES;
  readonly moment = momentName;
  readonly until = banUntil;

  constructor() {
    inject(AdminDataService).log().subscribe({
      next: (entries) => this.entries.set(entries),
      error: () => this.failed.set(true),
    });
  }
}
