import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Event } from '@/generated/prisma';

vi.mock('@/lib/events', () => ({
  spotsLeft: () => null,
}));

vi.mock('next/link', () => {
  const Link = ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  );
  return { default: Link };
});

import { EventCard } from '@/components/EventCard';

function makeEvent(overrides: Partial<Event> = {}): Event {
  return {
    id: 'evt_1',
    title: 'Public Picnic',
    description: 'A public event.',
    date: new Date('2027-01-10T12:00:00Z'),
    timeZone: 'Europe/Berlin',
    location: 'Berlin',
    maxAttendees: 20,
    isPublic: true,
    category: 'COMMUNITY',
    createdAt: new Date('2026-12-01T12:00:00Z'),
    updatedAt: new Date('2026-12-01T12:00:00Z'),
    userId: 'org-1',
    organizerName: 'Organizer',
    inviteToken: null,
    embeddedAt: null,
    embeddingModel: null,
    embeddingDimensions: null,
    ...overrides,
  };
}

describe('EventCard public embedding state', () => {
  it('does not expose an embedding-pending marker on public cards', () => {
    const { container } = render(
      <ul>
        <EventCard event={makeEvent({ embeddedAt: null })} going={3} isMine={false} />
      </ul>,
    );

    expect(container.textContent).toContain('3 going');
    expect(container.textContent).toContain('cap 20');
    expect(container.textContent).not.toContain('embedding pending');
    expect(container.textContent).not.toMatch(/embedding/i);
  });

  it('keeps the card border neutral and tints the category badge instead', () => {
    const { container } = render(
      <ul>
        <EventCard
          event={makeEvent({ category: 'MUSIC' })}
          going={3}
          isMine={false}
        />
      </ul>,
    );

    const card = container.querySelector('li');
    expect(card).not.toHaveClass('border-l-4');
    expect(card?.className).not.toMatch(/border-l-/);

    const categoryLink = container.querySelector(
      'a[href="/events?category=MUSIC"]',
    );
    expect(categoryLink).toHaveClass(
      'border-emerald-200',
      'bg-emerald-50',
      'text-emerald-800',
    );
  });
});
