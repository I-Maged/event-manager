import type { EventCategory } from '@/generated/prisma';

export type CategoryOption = {
  value: EventCategory;
  label: string;
};

/**
 * Canonical category list, in display order. Values mirror the Prisma
 * `EventCategory` enum (single source of truth for labels/ordering in the UI).
 * `import type` above keeps the generated Prisma runtime out of client bundles.
 */
export const EVENT_CATEGORIES: CategoryOption[] = [
  { value: 'MUSIC', label: 'Music' },
  { value: 'SPORTS', label: 'Sports & Fitness' },
  { value: 'TECH', label: 'Tech' },
  { value: 'ARTS', label: 'Arts & Culture' },
  { value: 'FOOD', label: 'Food & Drink' },
  { value: 'WELLNESS', label: 'Health & Wellness' },
  { value: 'COMMUNITY', label: 'Community' },
  { value: 'BUSINESS', label: 'Business & Networking' },
  { value: 'EDUCATION', label: 'Education' },
  { value: 'OTHER', label: 'Other' },
];

/** Fallback used when no category is supplied (matches the schema default). */
export const DEFAULT_CATEGORY: EventCategory = 'OTHER';

type CategoryTone = {
  /** Soft tint for badges and idle filter chips. */
  idle: string;
  /** Solid tone for an active filter chip (white text, >= 4.5:1). */
  active: string;
};

/**
 * Ten distinguishable category hues. Idle pairs use text-800 on bg-50; active
 * chips use white on bg-700. Every pair clears WCAG AA (4.5:1) at small text
 * sizes.
 */
const CATEGORY_TONES: Record<EventCategory, CategoryTone> = {
  MUSIC: {
    idle: 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-300',
    active: 'border-emerald-700 bg-emerald-700 text-white font-medium',
  },
  SPORTS: {
    idle: 'border-orange-200 bg-orange-50 text-orange-800 hover:border-orange-300',
    active: 'border-orange-700 bg-orange-700 text-white font-medium',
  },
  TECH: {
    idle: 'border-cyan-200 bg-cyan-50 text-cyan-800 hover:border-cyan-300',
    active: 'border-cyan-700 bg-cyan-700 text-white font-medium',
  },
  ARTS: {
    idle: 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-800 hover:border-fuchsia-300',
    active: 'border-fuchsia-700 bg-fuchsia-700 text-white font-medium',
  },
  FOOD: {
    idle: 'border-rose-200 bg-rose-50 text-rose-800 hover:border-rose-300',
    active: 'border-rose-700 bg-rose-700 text-white font-medium',
  },
  WELLNESS: {
    idle: 'border-blue-200 bg-blue-50 text-blue-800 hover:border-blue-300',
    active: 'border-blue-700 bg-blue-700 text-white font-medium',
  },
  COMMUNITY: {
    idle: 'border-amber-200 bg-amber-50 text-amber-800 hover:border-amber-300',
    active: 'border-amber-700 bg-amber-700 text-white font-medium',
  },
  BUSINESS: {
    idle: 'border-indigo-200 bg-indigo-50 text-indigo-800 hover:border-indigo-300',
    active: 'border-indigo-700 bg-indigo-700 text-white font-medium',
  },
  EDUCATION: {
    idle: 'border-teal-200 bg-teal-50 text-teal-800 hover:border-teal-300',
    active: 'border-teal-700 bg-teal-700 text-white font-medium',
  },
  OTHER: {
    idle: 'border-stone-200 bg-stone-50 text-stone-800 hover:border-stone-300',
    active: 'border-stone-700 bg-stone-700 text-white font-medium',
  },
};

/**
 * Tailwind classes for a category badge or filter chip. Pass `active` for a
 * selected filter chip to switch from the soft tint to the solid tone.
 */
export function categoryColorClass(
  value: EventCategory,
  active = false,
): string {
  const tone = CATEGORY_TONES[value] ?? CATEGORY_TONES.OTHER;
  return active ? tone.active : tone.idle;
}

const CATEGORY_VALUES = new Set<string>(
  EVENT_CATEGORIES.map((category) => category.value),
);

/** Narrow an arbitrary form value to a known `EventCategory`. */
export function isEventCategory(value: unknown): value is EventCategory {
  return typeof value === 'string' && CATEGORY_VALUES.has(value);
}

/** Human-readable label for a category value (falls back to "Other"). */
export function categoryLabel(value: EventCategory): string {
  return (
    EVENT_CATEGORIES.find((category) => category.value === value)?.label ??
    'Other'
  );
}
