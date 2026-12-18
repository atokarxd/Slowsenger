import { DOCUMENT, DestroyRef, Directive, ElementRef, Injectable, inject, input } from '@angular/core';

/**
 * Keyboard shortcuts: one key presses a button, as a click would. Only a key on its own (no Ctrl, Cmd or
 * Alt, so the browser's and the system's own shortcuts stay theirs), and only while nothing is being typed:
 * in a field the keys are text. While a dialog or a popover is open, only its own buttons take keys.
 * Hovering the button tells the key in the browser's own tooltip, as "New message (N)".
 *
 * <button appShortcut="n" aria-label="New message">: the tooltip names the button by its title, then by
 * shortcutLabel, its aria-label or its text.
 */
@Directive({
  selector: '[appShortcut]',
  host: {
    '[attr.aria-keyshortcuts]': 'ariaKey()',
    '(pointerenter)': 'showKey()',
  },
})
export class Shortcut {
  /** The key, as KeyboardEvent.key gives it: a letter, a digit, '/', 'ArrowLeft'. Letters in either case. */
  readonly appShortcut = input.required<string>();
  /** What the tooltip calls the button, when it has no title or aria-label of its own (or its text is long). */
  readonly shortcutLabel = input<string>();

  readonly element: HTMLElement = inject(ElementRef<HTMLElement>).nativeElement;
  /** The tooltip the button had itself: the key is added to it. */
  private readonly ownTitle = this.element.getAttribute('title');

  constructor() {
    const shortcuts = inject(Shortcuts);
    shortcuts.add(this);
    inject(DestroyRef).onDestroy(() => shortcuts.remove(this));
  }

  protected ariaKey(): string {
    const key = this.appShortcut();
    return key.length === 1 ? key.toUpperCase() : key;
  }

  /** Before the browser shows the tooltip: the button's name, then the key. */
  protected showKey(): void {
    const name = this.ownTitle ?? this.shortcutLabel() ?? this.element.getAttribute('aria-label') ??
      this.element.textContent?.trim();
    const key = keyName(this.appShortcut());
    this.element.title = name ? `${name} (${key})` : key;
  }
}

/** The keys of every shortcut on the page, on one listener. */
@Injectable({ providedIn: 'root' })
export class Shortcuts {
  private readonly document = inject(DOCUMENT);
  private readonly shortcuts: Shortcut[] = [];

  add(shortcut: Shortcut): void {
    if (!this.shortcuts.length) this.document.addEventListener('keydown', this.onKeydown);
    this.shortcuts.push(shortcut);
  }

  remove(shortcut: Shortcut): void {
    const index = this.shortcuts.indexOf(shortcut);
    if (index >= 0) this.shortcuts.splice(index, 1);
    if (!this.shortcuts.length) this.document.removeEventListener('keydown', this.onKeydown);
  }

  private readonly onKeydown = (event: KeyboardEvent): void => {
    // Taken already (a field's, a calendar's own keys), held down, or with a modifier
    if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (isTyping(event.target)) return;
    const key = event.key.toLowerCase();
    const layer = openLayer(this.document);
    // The newest first: the page that has just come in, not one kept for later (core/routing/page-cache.ts)
    for (let i = this.shortcuts.length - 1; i >= 0; i--) {
      const { element } = this.shortcuts[i];
      if (this.shortcuts[i].appShortcut().toLowerCase() !== key) continue;
      if ((layer && !layer.contains(element)) || !canPress(element)) continue;
      event.preventDefault(); // a '/' that opens the search is not typed into it
      element.click();
      return;
    }
  };
}

const KEY_NAMES: Record<string, string> = {
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓',
  escape: 'Esc',
};

/** A key as the tooltip shows it. */
export function keyName(key: string): string {
  return KEY_NAMES[key.toLowerCase()] ?? key.toUpperCase();
}

/** In a field the keys are text. */
function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable ||
    target.matches('input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=reset], [type=range]), textarea, select'));
}

/** The open dialog or popover on top, if any: the page under it does not take keys. */
function openLayer(document: Document): Element | null {
  const layers = document.querySelectorAll('[aria-modal="true"], [popover]');
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    // A closed drawer or panel stays on the page, inert (today-panel, chat-summary)
    if (layer.hasAttribute('popover') ? isPopoverOpen(layer) : !layer.closest('[inert]') && isShown(layer)) return layer;
  }
  return null;
}

function isPopoverOpen(element: Element): boolean {
  try {
    return element.matches(':popover-open');
  } catch {
    return false; // a browser (or test DOM) without popovers
  }
}

/** On the page and not hidden (where the browser can tell). */
function isShown(element: Element): boolean {
  if (!element.isConnected) return false;
  if (typeof element.checkVisibility !== 'function') return true;
  return element.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true } as CheckVisibilityOptions);
}

/** A button the user could press now: shown, not disabled, not in an inert part. */
function canPress(element: HTMLElement): boolean {
  return !(element as HTMLButtonElement).disabled && !element.closest('[inert]') && isShown(element);
}
