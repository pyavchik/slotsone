import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HUD } from './HUD';
import { useGameStore } from './store';

vi.mock('./hud.css', () => ({}));

afterEach(() => vi.restoreAllMocks());

it('never counts a win from below zero', () => {
  // The browser may stamp a frame slightly before the effect that requested it.
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame));
  useGameStore.setState({ ...useGameStore.getInitialState(), lastWinAmount: 0.2 });
  render(<HUD />);

  act(() => frames.splice(0).forEach((frame) => frame(975)));
  expect(screen.getByTestId('hud-win-badge')).toHaveTextContent('+0.00');

  act(() => frames.splice(0).forEach((frame) => frame(2000)));
  expect(screen.getByTestId('hud-win-badge')).toHaveTextContent('+0.20');
});
