import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AdminDataService } from '../../../core/admin/admin-data.service';
import { Shortcut } from '../../../shared/shortcut/shortcut';
import { TaskbarIntro } from './taskbar-intro';

/** How long the load intro runs (taskbar.scss: the last icon is in place by then). */
const INTRO_MS = 1000;

@Component({
  selector: 'app-taskbar',
  imports: [Shortcut],
  templateUrl: './taskbar.html',
  styleUrl: './taskbar.scss',
  host: { '[class.is-intro]': 'intro()' },
})
export class Taskbar {
  /** The administration's button is there for administrators only (docs/ADMINISTRATION.md, section 1). */
  readonly isAdmin = toSignal(inject(AdminDataService).isAdmin$, { initialValue: false });

  /**
   * The icons rise in one after another, on the first page after loading or signing in (TaskbarIntro).
   * Off again afterwards, so a kept page coming back (page-cache.ts) does not play it again.
   */
  readonly intro = signal(inject(TaskbarIntro).take());

  constructor() {
    if (this.intro()) setTimeout(() => this.intro.set(false), INTRO_MS);
  }
}
