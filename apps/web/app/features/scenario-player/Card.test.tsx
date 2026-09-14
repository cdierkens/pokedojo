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

  it('renders the placeholder when the set is absent from the catalog', () => {
    render(<Card cardId="zz99-001" />);
    expect(screen.getByText('?')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('pads single-digit set numbers for SV era cards', () => {
    render(<Card cardId="sv6-092" />);
    const img = screen.getByAltText('sv6-092');
    expect(img).toHaveAttribute('src', 'https://storage.googleapis.com/cdn.pokedojo.pro/sv06/092.jpg');
  });

  it('serves dotted special-set ids from the self-hosted CDN', () => {
    render(<Card cardId="sv04.5-091" />);
    const img = screen.getByAltText('sv04.5-091');
    expect(img).toHaveAttribute('src', 'https://storage.googleapis.com/cdn.pokedojo.pro/sv04.5/091.jpg');
  });

  it('applies size classes correctly', () => {
    const { container, rerender } = render(<Card cardId="test" faceDown size="sm" />);
    expect(container.firstChild).toHaveClass('w-12');

    rerender(<Card cardId="test" faceDown size="lg" />);
    expect(container.firstChild).toHaveClass('w-24');
  });
});
