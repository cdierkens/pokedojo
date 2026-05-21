import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Card } from './Card.js';

describe('Card', () => {
  it('renders face-down card with brand styling', () => {
    render(<Card cardId="test-card" faceDown />);
    const card = screen.getByText('POKEMON');
    expect(card).toBeInTheDocument();
  });

  it('renders card image when not face-down', () => {
    render(<Card cardId="swsh12-123" />);
    const img = screen.getByAltText('swsh12-123');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', 'https://assets.tcgdex.net/en/swsh/swsh12/123/high.webp');
  });

  it('applies size classes correctly', () => {
    const { container, rerender } = render(<Card cardId="test" faceDown size="sm" />);
    expect(container.firstChild).toHaveClass('w-12');

    rerender(<Card cardId="test" faceDown size="lg" />);
    expect(container.firstChild).toHaveClass('w-24');
  });
});
