import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { CursorGlow } from './cursor-glow';

@Component({
  imports: [CursorGlow],
  template: '<button appCursorGlow>12</button>',
})
class Host {}

describe('CursorGlow', () => {
  let cell: HTMLElement;

  beforeEach(async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    cell = fixture.nativeElement.querySelector('button');
    // A cell at (100, 50) on the page, inside a 1px frame
    vi.spyOn(cell, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 120, 90));
    vi.spyOn(cell, 'clientLeft', 'get').mockReturnValue(1);
    vi.spyOn(cell, 'clientTop', 'get').mockReturnValue(1);
  });

  const pointer = (type: string, clientX: number, clientY: number, pointerType = 'mouse') => {
    const event = new MouseEvent(type, { clientX, clientY });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    cell.dispatchEvent(event);
  };
  const glow = () => [cell.style.getPropertyValue('--glow-x'), cell.style.getPropertyValue('--glow-y')];

  it('puts the light where the mouse comes in, and moves it with the mouse', () => {
    pointer('pointerenter', 101, 51);
    expect(glow()).toEqual(['0px', '0px']);

    pointer('pointermove', 161.4, 95.6);
    expect(glow()).toEqual(['60px', '45px']);
  });

  it('leaves it be for a finger or a pen', () => {
    pointer('pointermove', 161, 95, 'touch');
    pointer('pointermove', 161, 95, 'pen');
    expect(glow()).toEqual(['', '']);
  });
});
