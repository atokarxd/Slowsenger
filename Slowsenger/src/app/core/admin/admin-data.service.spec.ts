import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, firstValueFrom, toArray } from 'rxjs';

import { DEFAULT_AVATAR } from '../default-avatar';
import { SupabaseService } from '../supabase/supabase.service';
import { AdminDataService } from './admin-data.service';

// The administration's calls online: the database functions of supabase/migrations/20261218_administration.sql
// and the Edge Function moderate-alert (each tested on its own, in supabase/tests): names and parameters must
// match theirs.
describe('AdminDataService (online)', () => {
  const me = '11111111-1111-4111-8111-111111111111';
  const anna = '22222222-2222-4222-8222-222222222222';
  let rpc: ReturnType<typeof vi.fn>;
  let invoke: ReturnType<typeof vi.fn>;
  let session: { user: { id: string } } | null;
  let user$: BehaviorSubject<{ id: string } | null>;
  let answers: Record<string, unknown>;
  let admin: AdminDataService;

  const alert = (id: string, summary: string, needs_summary: boolean) => ({
    id, status: 'new', category: 'fraud', severity: 'high', summary, reports: 1, signals: [], created_at: 't', updated_at: 't', needs_summary,
  });

  beforeEach(() => {
    session = { user: { id: me } };
    user$ = new BehaviorSubject<{ id: string } | null>(null); // as SupabaseService starts, before the session is read
    answers = { i_am_admin: true };
    rpc = vi.fn(async (name: string) => {
      const answer = answers[name];
      return answer instanceof Error ? { data: null, error: { message: answer.message } } : { data: typeof answer === 'function' ? answer() : answer ?? null, error: null };
    });
    invoke = vi.fn(async () => ({ data: {}, error: null }));
    const client = { rpc, functions: { invoke } };
    TestBed.configureTestingModule({
      providers: [{ provide: SupabaseService, useValue: { client, user$, getSession: async () => ({ data: { session } }) } }],
    });
    admin = TestBed.inject(AdminDataService);
  });

  it('asks the server whether one is an administrator once the session is read, and again after signing out', async () => {
    const answersSeen: boolean[] = [];
    admin.isAdmin$.subscribe((value) => answersSeen.push(value));
    expect(await firstValueFrom(admin.isAdmin$)).toBe(true); // not turned away by the empty start
    expect(rpc).toHaveBeenCalledWith('i_am_admin', undefined);
    user$.next(null);
    await Promise.resolve();
    expect(answersSeen.at(-1)).toBe(false);
  });

  it('is no administrator signed out', async () => {
    session = null;
    expect(await firstValueFrom(admin.isAdmin$)).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('reports with the conversation\'s key, and has the AI sum the alert up', async () => {
    answers['report_person'] = 'a1';
    await firstValueFrom(admin.reportIn({ id: anna }, anna, 'Asked me for card details.'));
    expect(rpc).toHaveBeenCalledWith('report_person', {
      p_reported_user_id: anna, p_conversation: `dm:${[me, anna].sort().join(':')}`, p_reason: 'Asked me for card details.',
    });
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledWith('moderate-alert', { body: { alert: 'a1' } });
  });

  it('passes on what the server says went wrong', async () => {
    answers['report_person'] = new Error('You can only report someone in a conversation you are both in.');
    await expect(firstValueFrom(admin.report(anna, 'dm:x', 'Asked me for card details.'))).rejects.toThrow('both in');
    expect(invoke).not.toHaveBeenCalled();

    // Before the migration: no such function
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.report_person' } });
    await expect(firstValueFrom(admin.report(anna, 'dm:x', 'Asked me for card details.'))).rejects.toThrow('not set up on the server yet');
  });

  it('lists the alerts at once, and again when the AI has summed up those with news', async () => {
    let round = 0;
    answers['admin_alert_list'] = () => (round++ === 0
      ? [alert('a1', '', true), alert('a2', 'Old news.', false)]
      : [alert('a1', 'A report says the person tried to cheat.', false), alert('a2', 'Old news.', false)]);
    const lists = await firstValueFrom(admin.alerts().pipe(toArray()));
    expect(lists.length).toBe(2);
    expect(lists[0][0].summary).toBe('The summary is being written…');
    expect(lists[1][0].summary).toBe('A report says the person tried to cheat.');
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('moderate-alert', { body: { alert: 'a1' } });
    expect(lists[1][0]).not.toHaveProperty('needs_summary');
  });

  it('lists them once when nothing is waiting for the AI, or once more only even if the AI fails', async () => {
    answers['admin_alert_list'] = [alert('a2', 'Old news.', false)];
    expect((await firstValueFrom(admin.alerts().pipe(toArray()))).length).toBe(1);
    expect(invoke).not.toHaveBeenCalled();

    answers['admin_alert_list'] = [alert('a1', '', true)];
    invoke.mockResolvedValue({ data: null, error: { message: 'down' } });
    expect((await firstValueFrom(admin.alerts().pipe(toArray()))).length).toBe(2);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('opens, acts and lifts a ban with the reason; people without a picture get the default one', async () => {
    const details = {
      ...alert('a1', 'Sum.', false), ban: null, reasons: [],
      person: { id: anna, name: 'Anna', username: 'anna', avatarUrl: null },
      conversations: [{ key: 'dm:x', title: 'Anna and Me', people: [{ id: me, name: 'Me', username: 'me', avatarUrl: 'me.png' }], messages: [] }],
    };
    answers['admin_open_details'] = details;
    answers['admin_act'] = details;
    answers['admin_lift_ban'] = details;
    const opened = await firstValueFrom(admin.openDetails('a1', 'Checking the report.'));
    expect(rpc).toHaveBeenLastCalledWith('admin_open_details', { p_alert_id: 'a1', p_reason: 'Checking the report.' });
    expect(opened.person.avatarUrl).toBe(DEFAULT_AVATAR);
    expect(opened.conversations[0].people[0].avatarUrl).toBe('me.png');
    await firstValueFrom(admin.act('a1', 'ban', 'Scam, again and again.', 7));
    expect(rpc).toHaveBeenLastCalledWith('admin_act', { p_alert_id: 'a1', p_action: 'ban', p_reason: 'Scam, again and again.', p_ban_days: 7 });
    await firstValueFrom(admin.act('a1', 'warn', 'Please stop it.'));
    expect(rpc).toHaveBeenLastCalledWith('admin_act', { p_alert_id: 'a1', p_action: 'warn', p_reason: 'Please stop it.', p_ban_days: null });
    await firstValueFrom(admin.liftBan('a1', 'Appeal accepted.'));
    expect(rpc).toHaveBeenLastCalledWith('admin_lift_ban', { p_alert_id: 'a1', p_reason: 'Appeal accepted.' });
  });

  it('keeps a ban\'s end in the log for bans only', async () => {
    answers['admin_log_entries'] = [
      { id: '2', action: 'ban', until: null, adminName: 'A', targetName: 'B', alertId: 'a1', reason: 'r', at: 't' },
      { id: '1', action: 'warn', until: null, adminName: 'A', targetName: 'B', alertId: 'a1', reason: 'r', at: 't' },
    ];
    const log = await firstValueFrom(admin.log());
    expect(log[0].until).toBeNull(); // for good
    expect(log[1].until).toBeUndefined();
  });

  it('takes the warnings only signed in, and counts visits without waiting or failing', async () => {
    answers['take_my_notices'] = ['A warning from the administrators: Stop it.'];
    expect(await firstValueFrom(admin.takeNotices())).toEqual(['A warning from the administrators: Stop it.']);
    session = null;
    rpc.mockClear();
    expect(await firstValueFrom(admin.takeNotices())).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockRejectedValueOnce(new Error('offline'));
    expect(() => admin.recordVisit('chat')).not.toThrow();
    expect(rpc).toHaveBeenCalledWith('record_visit', { p_page: 'chat' });
  });

  it('tells that online the data is in the database', async () => {
    answers['admin_system'] = { aiKeyExpires: null, aiKeyDaysLeft: null, users: 5, conversations: 3, messages: 173, storageBytes: 21_000_000 };
    expect(await firstValueFrom(admin.system())).toEqual(expect.objectContaining({ users: 5, storedIn: 'database' }));
  });

  it('sets the AI key\'s expiry only to a date', async () => {
    await expect(firstValueFrom(admin.setAiKeyExpiry('soon'))).rejects.toThrow('Please give a date.');
    await firstValueFrom(admin.setAiKeyExpiry('2026-12-23'));
    expect(rpc).toHaveBeenLastCalledWith('admin_set_ai_key_expiry', { p_date: '2026-12-23' });
  });
});
