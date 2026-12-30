import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/app/events/search-actions', () => ({
  searchEventsNL: vi.fn(),
}));

import { NaturalLanguageSearch } from '@/components/NaturalLanguageSearch';

describe('NaturalLanguageSearch', () => {
  it('uses the shared input-field styling', () => {
    render(<NaturalLanguageSearch />);

    const input = screen.getByLabelText('Natural language search');
    expect(input).toHaveClass('input-field', 'flex-1');
    expect(input).not.toHaveClass('input');
  });
});
