import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ReasonForm } from './reason-form';

@Component({
  imports: [ReasonForm],
  template: `<app-reason-form label="Why?" action="Report" [busy]="busy()" (submitted)="sent.push($event)"
    (cancelled)="cancels = cancels + 1" />`,
})
class Host {
  readonly busy = signal(false);
  sent: string[] = [];
  cancels = 0;
}

describe('ReasonForm', () => {
  let fixture: ComponentFixture<Host>;
  const el = (selector: string) => fixture.nativeElement.querySelector(selector);
  const type = async (text: string) => {
    const field = el('textarea') as HTMLTextAreaElement;
    field.value = text;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  it('needs at least 10 characters before it can be sent', async () => {
    expect(el('.go').disabled).toBe(true);
    expect(el('.counter').textContent).toContain('10 more characters');

    await type('   too short  ');
    expect(el('.go').disabled).toBe(true);
    expect(el('.counter').textContent).toContain('1 more character');
    expect(el('.counter').textContent).not.toContain('characters');

    await type('  Asked for my card details.  ');
    expect(el('.go').disabled).toBe(false);
    expect(el('.counter').textContent).toContain('26 / 300');
    el('form').dispatchEvent(new Event('submit'));
    expect(fixture.componentInstance.sent).toEqual(['Asked for my card details.']);
  });

  it('sends nothing while busy, and can be cancelled', async () => {
    await type('Asked for my card details.');
    fixture.componentInstance.busy.set(true);
    await fixture.whenStable();
    expect(el('.go').disabled).toBe(true);
    el('form').dispatchEvent(new Event('submit'));
    expect(fixture.componentInstance.sent).toEqual([]);

    fixture.componentInstance.busy.set(false);
    await fixture.whenStable();
    el('.cancel').click();
    expect(fixture.componentInstance.cancels).toBe(1);
  });
});
