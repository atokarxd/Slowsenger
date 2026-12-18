import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AdminDataService } from '../../../core/admin/admin-data.service';
import { SystemStatus } from '../../../core/admin/admin.types';
import { ToastService } from '../../../core/toast/toast.service';
import { PixelReveal } from '../../../shared/pixel-reveal/pixel-reveal';
import { dateName } from '../admin-words';
import { RollingValue } from '../rolling-value/rolling-value';

/** How many days before the AI key expires the page warns (docs/ADMINISTRATION.md, section 9). */
export const KEY_WARNING_DAYS = 7;

type KeyState = 'expired' | 'soon' | 'fine' | 'unknown';

const KEY_NAMES: Record<KeyState, string | null> = { expired: 'Expired', soon: 'Expires soon', fine: 'Valid', unknown: null };
const KEY_STEPS: Record<KeyState, number> = { expired: 0, unknown: 0, soon: 1, fine: 2 };

/**
 * The system's state (section 9): when the AI key expires, as the administrator entered it, with a
 * warning a week before; and how much data the service holds.
 */
@Component({
  selector: 'app-system-tool',
  imports: [RollingValue, PixelReveal],
  templateUrl: './system-tool.html',
  styleUrl: './system-tool.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SystemTool {
  private readonly admin = inject(AdminDataService);
  private readonly toast = inject(ToastService);

  readonly status = signal<SystemStatus | null>(null);
  readonly failed = signal(false);
  readonly saving = signal(false);
  /** The date in the field, not saved yet. */
  readonly draft = signal('');
  readonly warningDays = KEY_WARNING_DAYS;

  /** expired, soon (within the warning), fine, or unknown (no date entered). */
  readonly keyState = computed<KeyState>(() => {
    const days = this.status()?.aiKeyDaysLeft;
    if (days === null || days === undefined) return 'unknown';
    if (days < 0) return 'expired';
    return days <= KEY_WARNING_DAYS ? 'soon' : 'fine';
  });

  /** The state's name; none without a date. */
  readonly keyName = computed(() => KEY_NAMES[this.keyState()]);
  /** How good the state is, for the way its name rolls: up as it gets better. */
  readonly keyStep = computed(() => KEY_STEPS[this.keyState()]);

  readonly keyText = computed(() => {
    const status = this.status();
    if (!status?.aiKeyExpires || status.aiKeyDaysLeft === null) return 'No date entered.';
    const days = status.aiKeyDaysLeft;
    const date = dateName(status.aiKeyExpires);
    if (days < 0) return `Expired on ${date}. The AI features do not work until a new key is set.`;
    if (days === 0) return `Expires today, ${date}.`;
    return `Expires on ${date}: in ${days === 1 ? '1 day' : `${days} days`}.`;
  });

  readonly storage = computed(() => {
    const bytes = this.status()?.storageBytes ?? 0;
    return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  });

  constructor() {
    this.load();
  }

  private load(): void {
    this.admin.system().subscribe({
      next: (status) => {
        this.status.set(status);
        this.draft.set(status.aiKeyExpires ?? '');
      },
      error: () => this.failed.set(true),
    });
  }

  save(): void {
    const date = this.draft() || null;
    if (this.saving() || date === (this.status()?.aiKeyExpires ?? null)) return;
    this.saving.set(true);
    this.admin.setAiKeyExpiry(date).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.show('Saved.', 'success');
        this.load();
      },
      error: (error: Error) => {
        this.saving.set(false);
        this.toast.show(error.message || 'It could not be saved.', 'error');
      },
    });
  }
}
