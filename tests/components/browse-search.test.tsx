import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventListParams } from '@/lib/discovery';

const { mockPush, mockSearchEventsNL } = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockSearchEventsNL: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));
vi.mock('@/app/events/search-actions', () => ({
  searchEventsNL: mockSearchEventsNL,
}));

import { BrowseSearch } from '@/components/BrowseSearch';

const baseParams: EventListParams = {
  q: '',
  category: null,
  when: 'any',
  sort: 'date',
  organizer: null,
  page: 1,
};

function renderSearch(
  params: EventListParams = baseParams,
  aiMode = false,
) {
  return render(<BrowseSearch params={params} aiMode={aiMode} />);
}

beforeEach(() => {
  mockPush.mockReset();
  mockSearchEventsNL.mockReset();
});

describe('BrowseSearch', () => {
  it('renders one search input with a Keyword / AI mode group', () => {
    renderSearch();
    expect(screen.getAllByRole('searchbox')).toHaveLength(1);
    expect(screen.getByLabelText('Search events')).toHaveClass(
      'input-field',
    );
    expect(screen.getByRole('group', { name: 'Search mode' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keyword' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'AI' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('button', { name: 'Search' })).toHaveClass(
      'btn-primary',
    );
  });

  it('debounces keyword typing into the URL and preserves active filters', async () => {
    vi.useFakeTimers();
    try {
      renderSearch({ ...baseParams, category: 'MUSIC', when: 'week' });
      fireEvent.change(screen.getByLabelText('Search events'), {
        target: { value: 'jazz' },
      });
      expect(mockPush).not.toHaveBeenCalled();
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      expect(mockPush).toHaveBeenCalledWith(
        expect.stringContaining('q=jazz'),
      );
      expect(mockPush.mock.calls[0][0]).toContain('category=MUSIC');
      expect(mockPush.mock.calls[0][0]).toContain('when=week');
    } finally {
      vi.useRealTimers();
    }
  });

  it('submits keyword search immediately and cancels the pending debounce', async () => {
    vi.useFakeTimers();
    try {
      renderSearch();
      fireEvent.change(screen.getByLabelText('Search events'), {
        target: { value: 'jazz' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Search' }));
      expect(mockPush).toHaveBeenCalledTimes(1);
      expect(mockPush).toHaveBeenCalledWith('/events?q=jazz');
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      expect(mockPush).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('switching mode clears a pending keyword debounce without navigating', async () => {
    vi.useFakeTimers();
    try {
      renderSearch();
      fireEvent.change(screen.getByLabelText('Search events'), {
        target: { value: 'jazz' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'AI' }));
      expect(screen.getByRole('button', { name: 'AI' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(screen.getByRole('button', { name: 'AI search' })).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockSearchEventsNL).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('AI mode submits through searchEventsNL and preserves nlFallback routing', async () => {
    mockSearchEventsNL.mockResolvedValue({
      ok: true,
      interpreted: false,
      filters: {
        search: 'jazz',
        category: 'MUSIC',
        timeWindow: 'week',
        sort: 'newest',
        organizerName: 'Ada',
      },
    });
    renderSearch(baseParams, true);

    expect(screen.getByLabelText('Search events')).toHaveAttribute(
      'placeholder',
      "Describe what you're looking for…",
    );
    fireEvent.change(screen.getByLabelText('Search events'), {
      target: { value: 'jazz near me' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'AI search' }));
    });

    expect(mockSearchEventsNL).toHaveBeenCalledWith('jazz near me');
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(
        '/events?q=jazz&category=MUSIC&when=week&sort=newest&organizer=Ada&nl=1&nlFallback=1',
      ),
    );
  });

  it('shows the action error and does not navigate when AI search fails', async () => {
    mockSearchEventsNL.mockResolvedValue({
      ok: false,
      error: 'Rate limit reached.',
      filters: null,
    });
    renderSearch(baseParams, true);
    fireEvent.change(screen.getByLabelText('Search events'), {
      target: { value: 'jazz' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'AI search' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Rate limit reached.');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('syncs the input and mode from URL-provided params', () => {
    const { rerender } = renderSearch(baseParams, false);
    expect(screen.getByLabelText('Search events')).toHaveValue('');

    rerender(
      <BrowseSearch
        params={{ ...baseParams, q: 'museum' }}
        aiMode
      />,
    );
    expect(screen.getByLabelText('Search events')).toHaveValue('museum');
    expect(screen.getByRole('button', { name: 'AI' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    rerender(<BrowseSearch params={baseParams} aiMode={false} />);
    expect(screen.getByLabelText('Search events')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Keyword' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
