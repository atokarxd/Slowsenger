import { ComponentFixture, TestBed } from '@angular/core/testing';

import { makeCommitment } from '../../../core/commitments/commitment.testing';
import { PIXEL_REVEAL_STEPS, PIXEL_REVEAL_STEP_MS } from '../../../shared/pixel-reveal/pixel-reveal';
import { CommitmentStack, StackGroup } from './commitment-stack';

describe('CommitmentStack', () => {
  let fixture: ComponentFixture<CommitmentStack>;
  let element: HTMLElement;

  const render = async (groups: StackGroup[]) => {
    fixture.componentRef.setInput('groups', groups);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [CommitmentStack] }).compileComponents();
    fixture = TestBed.createComponent(CommitmentStack);
    element = fixture.nativeElement;
  });

  it('puts every heading and card side by side, each card marked with its group', async () => {
    await render([
      { heading: 'Due this day', commitments: [makeCommitment({ id: 'a' }), makeCommitment({ id: 'b' })] },
      { heading: 'No deadline', note: 'No date was agreed.', commitments: [makeCommitment({ id: 'c' })] },
    ]);

    // Each heading and card in a slot of its own, all side by side
    const slots = [...element.children].map((child) => child.firstElementChild?.className.split(' ')[0] ?? child.className);
    expect(slots).toEqual(['heading', 'item', 'item', 'heading', 'item', 'spacer']);

    const headings = element.querySelectorAll('.heading');
    expect(headings[0].querySelector('h3')?.textContent).toContain('Due this day');
    expect(headings[0].querySelector('.count')?.textContent).toBe('2');
    expect(headings[1].querySelector('.note')?.textContent).toBe('No date was agreed.');

    const cards = [...element.querySelectorAll<HTMLElement>('.card-item')];
    expect(cards.map((card) => card.dataset['group'])).toEqual(['0', '0', '1']);
    expect(cards.map((card) => card.classList.contains('first'))).toEqual([true, false, true]);
  });

  it('shows only the heading while loading (the calendar covers it) and the empty text when there is nothing', async () => {
    await render([{ heading: 'Due this day', commitments: [], loading: true, emptyText: 'Nothing is due.' }]);
    expect(element.querySelectorAll('.item').length).toBe(0);
    expect(element.querySelector('.count')).toBeNull();
    expect(element.querySelector('.empty')).toBeNull();

    await render([{ heading: 'Due this day', commitments: [], emptyText: 'Nothing is due.' }]);
    expect(element.querySelector('.empty')?.textContent).toBe('Nothing is due.');
    expect(element.querySelector('.empty')?.getAttribute('data-group')).toBe('0');
  });

  it('brings what replaces the placeholders in pixelated, and what comes later sharp', async () => {
    vi.useFakeTimers();
    try {
      const show = async (groups: StackGroup[]) => {
        fixture.componentRef.setInput('groups', groups);
        fixture.detectChanges();
        await vi.advanceTimersByTimeAsync(0);
      };
      const blocks = (selector: string) =>
        [...element.querySelectorAll<HTMLElement>(selector)].map((el) => el.dataset['pixelReveal'] ?? 'sharp');

      await show([{ heading: 'Due this day', commitments: [], loading: true, emptyText: 'Nothing is due.' }]);
      expect(blocks('.heading')).toEqual(['sharp']);

      await show([
        { heading: 'Due this day', commitments: [], emptyText: 'Nothing is due.' },
        { heading: 'No deadline', commitments: [makeCommitment({ id: 'a' })] },
      ]);
      // The heading that was there stays sharp; the empty text, the card and the new group come in coarse
      expect(blocks('.heading')).toEqual(['sharp', String(PIXEL_REVEAL_STEPS[0])]);
      expect(blocks('.empty')).toEqual([String(PIXEL_REVEAL_STEPS[0])]);
      expect(blocks('.card-item')).toEqual([String(PIXEL_REVEAL_STEPS[0])]);

      await vi.advanceTimersByTimeAsync(PIXEL_REVEAL_STEP_MS * (PIXEL_REVEAL_STEPS.length + 1));
      expect(blocks('.heading, .empty, .card-item')).toEqual(['sharp', 'sharp', 'sharp', 'sharp']);

      // Another day: its cards show up sharp straight away
      await show([
        { heading: 'Due this day', commitments: [makeCommitment({ id: 'b' })], emptyText: 'Nothing is due.' },
        { heading: 'No deadline', commitments: [makeCommitment({ id: 'a' })] },
      ]);
      expect(blocks('.card-item')).toEqual(['sharp', 'sharp']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds what replaces the placeholders coarse for the delay given', async () => {
    vi.useFakeTimers();
    try {
      fixture.componentRef.setInput('revealDelay', 300);
      fixture.componentRef.setInput('groups', [{ heading: 'Due this day', commitments: [], loading: true }]);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(0);
      fixture.componentRef.setInput('groups', [{ heading: 'Due this day', commitments: [makeCommitment({ id: 'a' })] }]);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(0);
      const card = element.querySelector<HTMLElement>('.card-item')!;

      await vi.advanceTimersByTimeAsync(300 + PIXEL_REVEAL_STEP_MS - 10);
      expect(card.dataset['pixelReveal']).toBe(String(PIXEL_REVEAL_STEPS[0]));
      await vi.advanceTimersByTimeAsync(20);
      expect(card.dataset['pixelReveal']).toBe(String(PIXEL_REVEAL_STEPS[1]));
    } finally {
      vi.useRealTimers();
    }
  });
});
