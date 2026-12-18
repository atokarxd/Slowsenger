import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { AdminDataService } from '../../../core/admin/admin-data.service';
import { LogEntry } from '../../../core/admin/admin.types';
import { LogTool } from './log-tool';

const ENTRIES: LogEntry[] = [
  {
    id: 'l2', adminName: 'Admin', action: 'ban', targetName: 'Nyeremény Iroda', alertId: 'a1',
    reason: 'Asked several people for card details.', until: null, at: '2026-12-16T12:00:00Z',
  },
  {
    id: 'l1', adminName: 'Admin', action: 'open-details', targetName: 'Nyeremény Iroda', alertId: 'a1',
    reason: 'Checking what the report says.', until: undefined, at: '2026-12-16T11:00:00Z',
  },
];

describe('LogTool', () => {
  let fixture: ComponentFixture<LogTool>;
  const all = (selector: string) => [...fixture.nativeElement.querySelectorAll(selector)] as HTMLElement[];

  const create = async (entries: LogEntry[]) => {
    TestBed.configureTestingModule({ providers: [{ provide: AdminDataService, useValue: { log: () => of(entries) } }] });
    fixture = TestBed.createComponent(LogTool);
    await fixture.whenStable();
  };

  it('says who did what to whom, and why, newest first', async () => {
    await create(ENTRIES);
    const what = all('.what').map((e) => e.textContent!.replace(/\s+/g, ' ').trim());
    expect(what).toEqual(['Admin banned Nyeremény Iroda for good', 'Admin opened the details about Nyeremény Iroda']);
    expect(all('.why').map((e) => e.textContent)).toEqual([ENTRIES[0].reason, ENTRIES[1].reason]);
    expect(all('time')[0].getAttribute('datetime')).toBe(ENTRIES[0].at);
  });

  it('says when there is nothing yet', async () => {
    await create([]);
    expect(fixture.nativeElement.textContent).toContain('No steps yet.');
  });
});
