import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { AdminDataService } from '../../../core/admin/admin-data.service';
import { AlertDetails, AlertSummary } from '../../../core/admin/admin.types';
import { ToastService } from '../../../core/toast/toast.service';
import { AlertsTool } from './alerts-tool';

const SCAM: AlertSummary = {
  id: 'a1', status: 'new', category: 'fraud', severity: 'high',
  summary: '1 report says the person tried to get money or personal data by deceit.',
  reports: 1, signals: ['many-new-people', 'same-message'],
  created_at: '2026-12-16T10:00:00Z', updated_at: '2026-12-16T11:00:00Z',
};
const OLD: AlertSummary = {
  ...SCAM, id: 'a2', status: 'dismissed', category: 'spam', severity: 'low', summary: 'Sent the same text to many.',
  reports: 0, signals: ['same-message'],
};
const DETAILS: AlertDetails = {
  ...SCAM, status: 'opened',
  person: { id: 'u9', name: 'Nyeremény Iroda', username: 'nyeremeny', avatarUrl: 'a.png' },
  ban: null,
  conversations: [{
    key: 'dm:u1:u9', title: 'Eszter and Nyeremény Iroda', people: [],
    messages: [{ id: 'm1', senderName: 'Nyeremény Iroda', byPerson: true, text: 'You won! Send your card details.', at: SCAM.created_at }],
  }],
  reasons: [{ reporterName: 'Eszter', reason: 'Asked for my card details on a link.', at: SCAM.updated_at }],
};

describe('AlertsTool', () => {
  let fixture: ComponentFixture<AlertsTool>;
  let service: { alerts: ReturnType<typeof vi.fn>; openDetails: ReturnType<typeof vi.fn>; act: ReturnType<typeof vi.fn>; liftBan: ReturnType<typeof vi.fn> };
  let show: ReturnType<typeof vi.fn>;
  let changes: number;
  const el = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement | null;
  const all = (selector: string) => [...fixture.nativeElement.querySelectorAll(selector)] as HTMLElement[];
  const text = () => (fixture.nativeElement as HTMLElement).textContent!;
  const button = (label: string) => all('button').find((b) => b.textContent!.trim().startsWith(label))!;
  const settle = () => fixture.whenStable();
  const giveReason = async (reason: string) => {
    const field = el('app-reason-form textarea') as HTMLTextAreaElement;
    field.value = reason;
    field.dispatchEvent(new Event('input'));
    await settle();
    el('app-reason-form form')!.dispatchEvent(new Event('submit'));
    await settle();
  };

  beforeEach(async () => {
    service = {
      alerts: vi.fn(() => of([SCAM, OLD])),
      openDetails: vi.fn(() => of(DETAILS)),
      act: vi.fn(() => of({ ...DETAILS, status: 'actioned' })),
      liftBan: vi.fn(() => of(DETAILS)),
    };
    show = vi.fn();
    changes = 0;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AdminDataService, useValue: service },
        { provide: ToastService, useValue: { show } },
      ],
    });
    fixture = TestBed.createComponent(AlertsTool);
    fixture.componentInstance.changed.subscribe(() => changes++);
    await settle();
  });

  it('lists the open alerts, and the closed ones on a switch', async () => {
    expect(all('.item')).toHaveLength(1);
    expect(el('.item')!.textContent).toContain('High');
    expect(el('.item')!.textContent).toContain('Fraud');
    expect(el('.item')!.textContent).toContain('1 report · 2 signals · New');
    expect(el('.item')!.classList).toContain('is-new');

    button('Closed').click();
    await settle();
    expect(all('.item')).toHaveLength(1);
    expect(el('.item')!.textContent).toContain('Spam');
  });

  it('slides the light pill under the list chosen; the counts are there in both', async () => {
    expect(el('.filter')!.classList).not.toContain('is-closed');
    expect(all('.filter .count').map((c) => c.textContent!.trim())).toEqual(['1', '1']);
    button('Closed').click();
    await settle();
    expect(el('.filter')!.classList).toContain('is-closed');
    button('Open').click();
    await settle();
    expect(el('.filter')!.classList).not.toContain('is-closed');
  });

  it('pixel-reveals only the first alerts; later ones rise in', async () => {
    const host = fixture.nativeElement as HTMLElement;
    expect(host.classList).toContain('is-revealing');
    button('Closed').click();
    await settle();
    expect(host.classList).not.toContain('is-revealing');
  });

  it('slides the list back in once, coming back from an alert', async () => {
    const list = () => el('.list')!;
    el('.item')!.click();
    await settle();
    expect(list().classList).not.toContain('is-back');
    button('Alerts').click();
    await settle();
    expect(list().classList).toContain('is-back');

    // An item's own animation ending does not count; the list's does
    el('.items li')!.dispatchEvent(new Event('animationend', { bubbles: true }));
    await settle();
    expect(list().classList).toContain('is-back');
    list().dispatchEvent(new Event('animationend'));
    await settle();
    expect(list().classList).not.toContain('is-back');
  });

  it("rolls the alert's state on as it moves on", async () => {
    el('.item')!.click();
    await settle();
    expect(el('.status')!.textContent!.trim()).toBe('New');
    button('Open details').click();
    await settle();
    service.alerts.mockReturnValue(of([{ ...SCAM, status: 'opened' }, OLD]));
    await giveReason('Checking what the report says.');
    expect(el('.status')!.textContent!.trim()).toBe('Opened');
    expect(el('.status')!.getAttribute('data-roll')).toBe('up');
  });

  it('shows the summary first, nothing that tells who', async () => {
    el('.item')!.click();
    await settle();
    expect(el('.summary-text')!.textContent).toBe(SCAM.summary);
    expect(text()).toContain('Signal: Wrote first to many people within an hour');
    expect(text()).not.toContain('Nyeremény');
    expect(el('.person')).toBeNull();
  });

  it('opens the details only with a reason', async () => {
    el('.item')!.click();
    await settle();
    button('Open details').click();
    await settle();
    expect(el('app-reason-form .question')!.textContent).toContain('Why do you open the details?');

    await giveReason('Checking what the report says.');
    expect(service.openDetails).toHaveBeenCalledWith('a1', 'Checking what the report says.');
    expect(el('.person h3')!.textContent).toBe('Nyeremény Iroda');
    expect(el('.reasons')!.textContent).toContain('Asked for my card details on a link.');
    expect(el('.message.is-theirs')!.textContent).toContain('Send your card details.');
    expect(changes).toBe(1);
    expect(show).not.toHaveBeenCalled();
  });

  it('bans for the length chosen, saying why', async () => {
    el('.item')!.click();
    await settle();
    button('Open details').click();
    await settle();
    await giveReason('Checking what the report says.');

    button('Ban').click();
    await settle();
    expect(all('[role="radio"]').map((b) => b.textContent!.trim())).toEqual(['1 day', '7 days', '30 days', 'For good']);
    expect(el('[role="radio"][aria-checked="true"]')!.textContent!.trim()).toBe('1 day');
    button('30 days').click();
    await settle();
    await giveReason('Asked several people for card details.');

    expect(service.act).toHaveBeenCalledWith('a1', 'ban', 'Asked several people for card details.', 30);
    expect(show).toHaveBeenCalledWith('They are banned for 30 days.', 'success');
    expect(el('app-reason-form')).toBeNull();
  });

  it('dismisses from the summary without showing who it was about', async () => {
    el('.item')!.click();
    await settle();
    button('Dismiss').click();
    await settle();
    await giveReason('A misunderstanding between friends.');

    expect(service.act).toHaveBeenCalledWith('a1', 'dismiss', 'A misunderstanding between friends.', null);
    expect(el('.person')).toBeNull();
    expect(text()).not.toContain('Nyeremény');
  });

  it('says what went wrong and keeps the reason', async () => {
    service.openDetails.mockReturnValue(throwError(() => new Error('Only administrators can do this.')));
    el('.item')!.click();
    await settle();
    button('Open details').click();
    await settle();
    await giveReason('Checking what the report says.');

    expect(show).toHaveBeenCalledWith('Only administrators can do this.', 'error');
    expect((el('app-reason-form textarea') as HTMLTextAreaElement).value).toBe('Checking what the report says.');
  });
});
