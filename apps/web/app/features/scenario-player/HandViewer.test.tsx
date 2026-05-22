import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { HandViewer } from './HandViewer.js';

describe('HandViewer', () => {
  const cards = ['sv08-001', 'sv08-005', 'sv08-007'];

  it('renders collapsed hand count', () => {
    render(<HandViewer cardIds={cards} onCardClick={() => {}} />);
    expect(screen.getByText('3 cards')).toBeInTheDocument();
  });

  it('expands to show cards when clicked', async () => {
    const user = userEvent.setup();
    render(<HandViewer cardIds={cards} onCardClick={() => {}} />);

    await user.click(screen.getByRole('button', { name: /3 cards/ }));
    expect(screen.getByAltText('sv08-001')).toBeInTheDocument();
    expect(screen.getByAltText('sv08-005')).toBeInTheDocument();
    expect(screen.getByAltText('sv08-007')).toBeInTheDocument();
  });

  it('calls onCardClick when a card is clicked', async () => {
    const handleClick = vi.fn();
    const user = userEvent.setup();
    render(<HandViewer cardIds={cards} onCardClick={handleClick} />);

    await user.click(screen.getByRole('button', { name: /3 cards/ }));
    await user.click(screen.getByAltText('sv08-001'));
    expect(handleClick).toHaveBeenCalledWith('sv08-001');
  });

  it('collapses when Escape is pressed', async () => {
    const user = userEvent.setup();
    render(<HandViewer cardIds={cards} onCardClick={() => {}} />);

    await user.click(screen.getByRole('button', { name: /3 cards/ }));
    expect(screen.getByAltText('sv08-001')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByAltText('sv08-001')).not.toBeInTheDocument();
    });
  });

  it('shows "No cards" when hand is empty', () => {
    render(<HandViewer cardIds={[]} onCardClick={() => {}} />);
    expect(screen.getByText('No cards')).toBeInTheDocument();
  });
});
