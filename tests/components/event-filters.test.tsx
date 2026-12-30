import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { EventFilters } from '@/components/EventFilters';
import { EVENT_CATEGORIES } from '@/lib/categories';
import type { EventCategory } from '@/generated/prisma';
import type { EventListParams } from '@/lib/discovery';

const { mockPush, mockRefresh } = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
  usePathname: () => '/events',
  useSearchParams: () => new URLSearchParams(),
}));

const baseParams: EventListParams = {
  q: '',
  category: null,
  when: 'any',
  sort: 'date',
  organizer: null,
  page: 1,
};

const categoryCounts = Object.fromEntries(
  EVENT_CATEGORIES.map((category) => [category.value, 0]),
) as Record<EventCategory, number>;

function renderFilters(params: EventListParams = baseParams) {
  return render(
    <EventFilters
      params={params}
      categoryCounts={categoryCounts}
      organizerName={null}
    />,
  );
}

beforeEach(() => {
  mockPush.mockClear();
});

describe('EventFilters', () => {
  it('navigates to the expected href when a category chip is clicked', () => {
    renderFilters();
    fireEvent.click(screen.getByRole('button', { name: /^Music\d*$/ }));
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('category=MUSIC'));
  });

  it('toggles an active category off when clicked again', () => {
    renderFilters({ ...baseParams, category: 'MUSIC' });
    fireEvent.click(screen.getByRole('button', { name: /^Music\d*$/ }));
    expect(mockPush).toHaveBeenCalledWith('/events');
  });

  it('navigates when the When select changes', () => {
    renderFilters();
    fireEvent.change(screen.getByLabelText('When'), {
      target: { value: 'week' },
    });
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('when=week'));
  });

  it('navigates when the Sort select changes', () => {
    renderFilters();
    fireEvent.change(screen.getByLabelText('Sort by'), {
      target: { value: 'newest' },
    });
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('sort=newest'));
  });

  it('renders no search input (the single search field lives above the filters)', () => {
    renderFilters();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Search events')).not.toBeInTheDocument();
  });

  it('uses the category hue on idle and active category chips', () => {
    renderFilters({ ...baseParams, category: 'MUSIC' });
    const musicBtn = screen.getByRole('button', { name: /^Music\d*$/ });
    expect(musicBtn).toHaveClass('bg-emerald-700', 'text-white');
    const foodBtn = screen.getByRole('button', { name: /^Food & Drink\d*$/ });
    expect(foodBtn).toHaveClass('bg-rose-50', 'text-rose-800');
  });

  it('renders active chips for category/when/sort/organizer without a query', () => {
    renderFilters({
      ...baseParams,
      category: 'MUSIC',
      when: 'week',
      sort: 'newest',
      organizer: 'ada',
    });
    const musicBtn = screen.getByRole('button', { name: /^Music\d*$/ });
    expect(musicBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Remove filter: Next 7 days/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Remove filter: Sort: Newest/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Remove filter: One organizer/ })).toBeInTheDocument();
  });

  it('hides the sort control and sort chip while a query is active', () => {
    renderFilters({
      ...baseParams,
      q: 'jazz',
      sort: 'newest',
    });
    expect(screen.queryByLabelText('Sort by')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Remove filter: Sort:/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Remove filter: “jazz”/ }),
    ).toBeInTheDocument();
  });

  it('navigates to the chip href when removing a chip', () => {
    renderFilters({ ...baseParams, q: 'jazz' });
    fireEvent.click(screen.getByRole('button', { name: /Remove filter:/ }));
    expect(mockPush).toHaveBeenCalledWith(expect.not.stringContaining('q='));
  });

  it('resets to the default URL on Clear all', () => {
    renderFilters({ ...baseParams, q: 'jazz' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(mockPush).toHaveBeenCalledWith('/events');
  });

  it('sets aria-pressed on the active category', () => {
    renderFilters({ ...baseParams, category: 'MUSIC' });
    expect(screen.getByRole('button', { name: /^Music\d*$/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
