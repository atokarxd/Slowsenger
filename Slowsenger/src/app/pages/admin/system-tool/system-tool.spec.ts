import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { AdminDataService } from '../../../core/admin/admin-data.service';
import { SystemStatus } from '../../../core/admin/admin.types';
import { ToastService } from '../../../core/toast/toast.service';
import { SystemTool } from './system-tool';

const STATUS: SystemStatus = {
  aiKeyExpires: '2026-12-23', aiKeyDaysLeft: 7, users: 10, conversations: 12, messages: 140, storageBytes: 3 * 1024 * 1024,
  storedIn: 'browser',
};

describe('SystemTool', () => {
  let fixture: ComponentFixture<SystemTool>;
  let status: SystemStatus;
  let setAiKeyExpiry: ReturnType<typeof vi.fn>;
  const el = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;

  beforeEach(async () => {
    status = STATUS;
    setAiKeyExpiry = vi.fn((date: string | null) => {
      status = { ...status, aiKeyExpires: date, aiKeyDaysLeft: date ? 40 : null };
      return of(undefined);
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminDataService, useValue: { system: () => of(status), setAiKeyExpiry } },
        { provide: ToastService, useValue: { show: vi.fn() } },
      ],
    });
    fixture = TestBed.createComponent(SystemTool);
    await fixture.whenStable();
  });

  it('warns a week before the AI key expires', () => {
    expect(el('.key').getAttribute('data-state')).toBe('soon');
    expect(el('.key').textContent).toContain('Expires soon');
    expect(el('.key').textContent).toContain('Expires on 23 December 2026: in 7 days.');
  });

  it('says when it has expired, or that no date was entered', () => {
    const tool = fixture.componentInstance;
    tool.status.set({ ...STATUS, aiKeyDaysLeft: -2 });
    expect(tool.keyState()).toBe('expired');
    expect(tool.keyText()).toContain('Expired on 23 December 2026');
    tool.status.set({ ...STATUS, aiKeyDaysLeft: 8 });
    expect(tool.keyState()).toBe('fine');
    tool.status.set({ ...STATUS, aiKeyExpires: null, aiKeyDaysLeft: null });
    expect(tool.keyState()).toBe('unknown');
    expect(tool.keyText()).toBe('No date entered.');
  });

  it('saves a new date', async () => {
    expect((el('.save') as HTMLButtonElement).disabled).toBe(true);
    const field = el('input[type="date"]') as HTMLInputElement;
    field.value = '2027-01-25';
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el('.save').click();
    await fixture.whenStable();
    expect(setAiKeyExpiry).toHaveBeenCalledWith('2027-01-25');
    expect(el('.key').getAttribute('data-state')).toBe('fine');
  });

  it("rolls the key's state up as it gets better, down as it gets worse", async () => {
    const tool = fixture.componentInstance;
    const state = () => el('.key-state app-rolling-value');
    tool.status.set({ ...STATUS, aiKeyDaysLeft: 30 });
    await fixture.whenStable();
    expect(state().textContent!.trim()).toBe('Valid');
    expect(state().getAttribute('data-roll')).toBe('up');
    tool.status.set({ ...STATUS, aiKeyDaysLeft: -1 });
    await fixture.whenStable();
    expect(state().textContent!.trim()).toBe('Expired');
    expect(state().getAttribute('data-roll')).toBe('down');
    tool.status.set({ ...STATUS, aiKeyExpires: null, aiKeyDaysLeft: null });
    await fixture.whenStable();
    expect(el('.key-state')).toBeNull();
  });

  it('shows how much data there is, and where it is kept', async () => {
    expect([...fixture.nativeElement.querySelectorAll('dd')].map((e: Element) => e.textContent)).toEqual(['10', '12', '140', '3.0 MB']);
    expect(fixture.nativeElement.querySelectorAll('dt')[3].textContent).toBe('Stored in this browser');
    fixture.componentInstance.status.set({ ...STATUS, storedIn: 'database' });
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelectorAll('dt')[3].textContent).toBe('In the database');
  });
});
