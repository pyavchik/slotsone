import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BetPanel } from './BetPanel';
import { useGameStore } from './store';

vi.mock('./betPanel.css', () => ({}));

const onSpin = vi.fn();
const onStop = vi.fn();
const spinButton = () => screen.getByRole('button', { name: /spin reels|stop reels/i });
const setSpinning = (spinning: boolean) => act(() => useGameStore.setState({ spinning }));

beforeEach(() => {
  vi.clearAllMocks();
  useGameStore.setState({ ...useGameStore.getInitialState(), balance: 1000 });
  render(<BetPanel onSpin={onSpin} onStop={onStop} />);
});

describe('spin button', () => {
  it('spins, then stops', () => {
    fireEvent.pointerDown(spinButton());
    fireEvent.click(spinButton());
    expect(onSpin).toHaveBeenCalledTimes(1);

    setSpinning(true);
    fireEvent.pointerDown(spinButton());
    fireEvent.click(spinButton());
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onSpin).toHaveBeenCalledTimes(1);
  });

  it('never bets when a press on STOP is released after the reels land', () => {
    setSpinning(true);
    fireEvent.pointerDown(spinButton());
    setSpinning(false);
    fireEvent.blur(spinButton()); // browsers do this when the cooldown disables the button
    fireEvent.click(spinButton());
    expect(onSpin).not.toHaveBeenCalled();
  });

  it('never bets when Space is held on STOP until the reels land', () => {
    setSpinning(true);
    fireEvent.keyDown(spinButton(), { key: ' ', code: 'Space' });
    setSpinning(false);
    fireEvent.click(spinButton());
    expect(onSpin).not.toHaveBeenCalled();
  });

  it('ignores the key repeat of a held Enter', () => {
    expect(fireEvent.keyDown(spinButton(), { key: 'Enter', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(spinButton(), { key: 'Enter' })).toBe(true);
  });

  it('accepts a click without a press, as screen readers send', () => {
    fireEvent.click(spinButton());
    expect(onSpin).toHaveBeenCalledTimes(1);
  });
});
