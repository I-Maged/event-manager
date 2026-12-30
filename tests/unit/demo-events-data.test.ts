import { describe, expect, it } from 'vitest';
import {
  DEMO_ATTENDEES,
  DEMO_EVENTS,
  DEMO_ORGANIZER_NAME,
} from '../../scripts/demo-events.data';

describe('demo event seed data', () => {
  it('uses the public organizer name', () => {
    expect(DEMO_ORGANIZER_NAME).toBe('Kultur Collective Berlin');
  });

  it('has 12 events with unique titles', () => {
    expect(DEMO_EVENTS).toHaveLength(12);
    const titles = DEMO_EVENTS.map((event) => event.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('defines stable, unique synthetic attendees', () => {
    expect(DEMO_ATTENDEES.length).toBeGreaterThan(0);
    const ids = DEMO_ATTENDEES.map((attendee) => attendee.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const attendee of DEMO_ATTENDEES) {
      expect(attendee.id).toMatch(/^seed-demo-attendee-\d+$/);
      expect(attendee.name.trim().length).toBeGreaterThan(0);
    }
  });

  it('gives every event a valid, non-zero, varied going count', () => {
    const counts = DEMO_EVENTS.map((event) => event.goingCount);
    for (const event of DEMO_EVENTS) {
      expect(Number.isInteger(event.goingCount)).toBe(true);
      expect(event.goingCount).toBeGreaterThanOrEqual(1);
      expect(event.goingCount).toBeLessThanOrEqual(DEMO_ATTENDEES.length);
      if (event.maxAttendees != null) {
        expect(event.goingCount).toBeLessThanOrEqual(event.maxAttendees);
      }
    }
    expect(new Set(counts).size).toBeGreaterThan(1);
  });
});
