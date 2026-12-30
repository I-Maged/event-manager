'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
} from 'react';
import { useRouter } from 'next/navigation';
import { searchEventsNL } from '@/app/events/search-actions';
import { eventListHref, type EventListParams } from '@/lib/discovery';

type SearchMode = 'keyword' | 'ai';

type Props = {
  params: EventListParams;
  aiMode: boolean;
};

const SEARCH_DEBOUNCE_MS = 300;

const MODE_BUTTON =
  'inline-flex min-h-[36px] items-center rounded px-3 text-sm transition-colors cursor-pointer';
const MODE_ACTIVE = 'bg-indigo-50 font-medium text-primary';
const MODE_IDLE = 'text-muted hover:text-foreground';

/**
 * Single browse search input. Keyword mode keeps the debounced URL-driven
 * listing; AI mode submits through the existing natural-language action and
 * preserves its `nl` / `nlFallback` result routing.
 */
export function BrowseSearch({ params, aiMode }: Props) {
  const router = useRouter();
  const [query, setQuery] = useState(params.q);
  const [syncedQuery, setSyncedQuery] = useState(params.q);
  const [mode, setMode] = useState<SearchMode>(aiMode ? 'ai' : 'keyword');
  const [syncedAiMode, setSyncedAiMode] = useState(aiMode);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const paramsRef = useRef(params);
  useEffect(() => {
    paramsRef.current = params;
  }, [params]);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearDebounce = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  // Cancel a pending debounced keyword navigation when the URL changes
  // elsewhere (filter click, chip removal, back/forward) or on unmount.
  useEffect(() => clearDebounce, [params.q, clearDebounce]);

  const navigate = useCallback(
    (href: string) => {
      startTransition(() => {
        router.push(href);
      });
    },
    [router, startTransition],
  );

  // Resync the input and mode when the URL changes elsewhere (filters, chips,
  // back/forward, or a submitted search).
  if (params.q !== syncedQuery) {
    setSyncedQuery(params.q);
    setQuery(params.q);
  }
  if (aiMode !== syncedAiMode) {
    setSyncedAiMode(aiMode);
    setMode(aiMode ? 'ai' : 'keyword');
  }

  function handleChange(value: string) {
    setQuery(value);
    if (mode !== 'keyword') return;
    clearDebounce();
    if (value === paramsRef.current.q) return;
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      navigate(eventListHref(paramsRef.current, { q: value }));
    }, SEARCH_DEBOUNCE_MS);
  }

  function switchMode(next: SearchMode) {
    clearDebounce();
    setMode(next);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setError(null);

    if (mode === 'keyword') {
      clearDebounce();
      navigate(eventListHref(paramsRef.current, { q: query }));
      return;
    }

    startTransition(async () => {
      const res = await searchEventsNL(query);
      if (!res.ok || !res.filters) {
        setError(res.error ?? 'Search failed. Try again.');
        return;
      }
      const f = res.filters;
      const next = new URLSearchParams();
      if (f.search) next.set('q', f.search);
      if (f.category) next.set('category', f.category);
      if (f.timeWindow) next.set('when', f.timeWindow);
      if (f.sort) next.set('sort', f.sort);
      if (f.organizerName) next.set('organizer', f.organizerName);
      next.set('nl', '1');
      // Display-only: a fallback parse still runs semantic search, but must
      // not be presented as an AI interpretation.
      if (!res.interpreted) next.set('nlFallback', '1');
      router.push(`/events?${next.toString()}`);
    });
  }

  const isAi = mode === 'ai';
  const submitLabel = pending
    ? isAi
      ? 'Searching…'
      : 'Search'
    : isAi
      ? 'AI search'
      : 'Search';

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex-1">
          <label htmlFor="browse-search" className="sr-only">
            Search events
          </label>
          <input
            id="browse-search"
            type="search"
            value={query}
            onChange={(e) => handleChange(e.target.value)}
            placeholder={
              isAi
                ? "Describe what you're looking for…"
                : 'Search events, places, organizers'
            }
            autoComplete="off"
            className="input-field"
          />
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Search mode"
            className="inline-flex shrink-0 rounded-md border border-border bg-surface p-0.5"
          >
            <button
              type="button"
              aria-pressed={!isAi}
              onClick={() => switchMode('keyword')}
              className={`${MODE_BUTTON} ${!isAi ? MODE_ACTIVE : MODE_IDLE}`}
            >
              Keyword
            </button>
            <button
              type="button"
              aria-pressed={isAi}
              onClick={() => switchMode('ai')}
              className={`${MODE_BUTTON} ${isAi ? MODE_ACTIVE : MODE_IDLE}`}
            >
              AI
            </button>
          </div>

          <button
            type="submit"
            className="btn-primary flex-1 text-sm sm:flex-none"
            disabled={pending || !query.trim()}
          >
            {submitLabel}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-500">
          {error}
        </p>
      )}
    </form>
  );
}
