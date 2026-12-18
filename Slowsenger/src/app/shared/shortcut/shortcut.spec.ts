import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Shortcut, keyName } from './shortcut';

@Component({
  imports: [Shortcut],
  template: `
    <button class="new" aria-label="New message" appShortcut="n" (click)="pressed.push('new')"></button>
    <button class="next" aria-label="Next month" appShortcut="ArrowRight" (click)="pressed.push('next')"></button>
    <button class="titled" title="Summarise the unread messages" aria-label="Summarise 3" appShortcut="u"
      (click)="pressed.push('summary')"></button>
    <button class="off" appShortcut="d" disabled (click)="pressed.push('disabled')">Day</button>
    <div class="tab" appShortcut="1" shortcutLabel="Chats" (click)="pressed.push('chats')"></div>
    <input class="field">
    @if (dialog()) {
      <div class="dialog" role="dialog" aria-modal="true">
        <button class="inside" appShortcut="y" (click)="pressed.push('inside')">Yes</button>
      </div>
    }
    <button class="outside" appShortcut="y" (click)="pressed.push('outside')">Year</button>
  `,
})
class Host {
  pressed: string[] = [];
  readonly dialog = signal(false);
}

describe('Shortcut', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  const el = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;
  const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('presses its button with its key, in either case, and keeps the key from doing anything else', () => {
    const event = press('n');
    press('N', { shiftKey: true });
    press('ArrowRight');
    press('1');
    expect(host.pressed).toEqual(['new', 'new', 'next', 'chats']);
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves the keys alone while typing, with Ctrl, Cmd or Alt, held down, or taken already', () => {
    press('n', {}, el('.field'));
    press('n', { ctrlKey: true });
    press('n', { metaKey: true });
    press('n', { altKey: true });
    press('n', { repeat: true });
    const taken = new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true });
    taken.preventDefault();
    document.body.dispatchEvent(taken);
    expect(host.pressed).toEqual([]);
  });

  it('does not press a disabled button', () => {
    press('d');
    expect(host.pressed).toEqual([]);
  });

  it('takes only the keys of an open dialog while it is there', async () => {
    host.dialog.set(true);
    await fixture.whenStable();
    press('y');
    press('n');
    expect(host.pressed).toEqual(['inside']);

    host.dialog.set(false);
    await fixture.whenStable();
    press('y');
    expect(host.pressed).toEqual(['inside', 'outside']);
  });

  it('tells its key in the tooltip, after the button’s own name', () => {
    for (const selector of ['.new', '.next', '.titled', '.off', '.tab']) {
      el(selector).dispatchEvent(new Event('pointerenter'));
    }
    expect(el('.new').title).toBe('New message (N)');
    expect(el('.next').title).toBe('Next month (→)');
    expect(el('.titled').title).toBe('Summarise the unread messages (U)');
    expect(el('.off').title).toBe('Day (D)');
    expect(el('.tab').title).toBe('Chats (1)');
    expect(el('.new').getAttribute('aria-keyshortcuts')).toBe('N');
    expect(el('.next').getAttribute('aria-keyshortcuts')).toBe('ArrowRight');
  });

  it('lets the key go when its button is gone', () => {
    fixture.destroy();
    press('n');
    expect(host.pressed).toEqual([]);
  });

  it('names keys as they read on the keyboard', () => {
    expect(keyName('ArrowLeft')).toBe('←');
    expect(keyName('/')).toBe('/');
    expect(keyName('s')).toBe('S');
  });
});
