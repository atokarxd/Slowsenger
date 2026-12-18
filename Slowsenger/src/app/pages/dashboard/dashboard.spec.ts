import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Dashboard } from './dashboard';
import { Chat } from './chat/chat';
import { UserList } from './user-list/user-list';
import { By } from '@angular/platform-browser';

describe('Dashboard', () => {
  let component: Dashboard;
  let fixture: ComponentFixture<Dashboard>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Dashboard],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Dashboard);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  // On a phone: the chat goes out of sight, so the list must not keep marking what comes into it read
  it("closes the conversation in the list when the chat's back button is used", () => {
    const list = fixture.debugElement.query(By.directive(UserList)).componentInstance as UserList;
    const closeThread = vi.spyOn(list, 'closeThread');
    component.activeMobileView = 'chat';
    (fixture.debugElement.query(By.directive(Chat)).componentInstance as Chat).backClicked.emit();
    expect(closeThread).toHaveBeenCalled();
    expect(component.activeMobileView).toBe('list');
  });
});
