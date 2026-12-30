import type { EventCategory } from '../src/generated/prisma'

/**
 * Fixed demo content. Identity is the title plus the seed organizer id; dates
 * are rolling offsets from the run time so events never silently age out of
 * the future-only browse listing.
 */
export const DEMO_ORGANIZER_ID = 'seed-demo-organizer'
export const DEMO_ORGANIZER_NAME = 'Kultur Collective Berlin'

/** Synthetic attendee identities reserved for seeded demo RSVPs. */
export type DemoAttendee = {
  id: string
  name: string
}

export const DEMO_ATTENDEES: DemoAttendee[] = [
  { id: 'seed-demo-attendee-1', name: 'Mara Lindner' },
  { id: 'seed-demo-attendee-2', name: 'Jonas Weber' },
  { id: 'seed-demo-attendee-3', name: 'Aylin Demir' },
  { id: 'seed-demo-attendee-4', name: 'Felix Braun' },
  { id: 'seed-demo-attendee-5', name: 'Sofia Rossi' },
  { id: 'seed-demo-attendee-6', name: 'Noah Fischer' },
  { id: 'seed-demo-attendee-7', name: 'Leila Haddad' },
  { id: 'seed-demo-attendee-8', name: 'Tobias Krüger' },
]

export type DemoEventSeed = {
  title: string
  description: string
  category: EventCategory
  location: string
  maxAttendees: number | null
  /** Number of synthetic attendees marked GOING (1..DEMO_ATTENDEES.length). */
  goingCount: number
  /** Calendar days from the current day in APP_TIME_ZONE. */
  dayOffset: number
  hour: number
  minute: number
}

export const DEMO_EVENTS: DemoEventSeed[] = [
  {
    title: 'Kreuzberg Acoustic Sessions: Winter Edition',
    description:
      'An intimate evening of unplugged sets from three Berlin-based singer-songwriters, followed by an open jam. Doors open at 19:00, music starts at 19:30. Drinks are available at the bar and all proceeds support the venue’s youth music programme.',
    category: 'MUSIC',
    location: 'Kulturhaus K9, Kinzigstraße 9, 10247 Berlin',
    maxAttendees: 120,
    goingCount: 7,
    dayOffset: 5,
    hour: 19,
    minute: 30,
  },
  {
    title: 'Berlin AI Builders Meetup: Retrieval in Production',
    description:
      'Two short talks and a live Q&A on running semantic search and retrieval in production: embedding model migrations, evaluation without a labelled dataset, and keeping costs predictable. Doors open at 17:30 for pizza and networking; talks begin at 18:00.',
    category: 'TECH',
    location: 'Factory Berlin Görlitzer Park, Lohmühlenstraße 65, 12435 Berlin',
    maxAttendees: 90,
    goingCount: 4,
    dayOffset: 9,
    hour: 18,
    minute: 0,
  },
  {
    title: 'Neukölln Winter Supper Club',
    description:
      'A three-course seasonal menu cooked and served at a long communal table, with dishes inspired by the market stalls next door. Vegetarian and vegan options are available; tell the host when you book. Please arrive by 18:45 for a welcome drink.',
    category: 'FOOD',
    location: 'Markthalle Neun, Eisenbahnstraße 42/43, 10997 Berlin',
    maxAttendees: 40,
    goingCount: 6,
    dayOffset: 13,
    hour: 19,
    minute: 0,
  },
  {
    title: 'Museum Night: Contemporary Printmaking Tour',
    description:
      'A guided after-hours walk through the current printmaking exhibition with the curator and two participating artists. The tour covers etching, screen printing and risograph work, and ends in the open studio where visitors can try a small print of their own.',
    category: 'ARTS',
    location: 'Kunstquartier Bethanien, Mariannenplatz 2, 10997 Berlin',
    maxAttendees: 25,
    goingCount: 2,
    dayOffset: 17,
    hour: 18,
    minute: 30,
  },
  {
    title: 'Sunday Morning Yoga in Volkspark Friedrichshain',
    description:
      'A gentle 60-minute vinyasa flow suitable for all levels, taught on the lawn near the fountain. Bring a mat, water and a warm layer. The session is cancelled in heavy rain and participants are notified by email the evening before.',
    category: 'WELLNESS',
    location: 'Volkspark Friedrichshain, Am Friedrichshain, 10407 Berlin',
    maxAttendees: 30,
    goingCount: 5,
    dayOffset: 21,
    hour: 10,
    minute: 0,
  },
  {
    title: 'Pankow Neighborhood Repair Café',
    description:
      'Bring a broken lamp, toaster, bicycle or piece of clothing and fix it with volunteer repairers and the tools on hand. No experience needed — you will do the work yourself with guidance. Free entry; spare parts are sold at cost.',
    category: 'COMMUNITY',
    location: 'Stadtteilbibliothek Pankow, Breite Straße 41, 13187 Berlin',
    maxAttendees: 60,
    goingCount: 3,
    dayOffset: 26,
    hour: 14,
    minute: 0,
  },
  {
    title: "Founders' Coffee: Bootstrapping to Profitability",
    description:
      'An informal breakfast session for early-stage founders. A panel of three owners who grew without outside funding share pricing decisions, hiring mistakes and the numbers they wish they had tracked earlier. Includes a short structured introductions round.',
    category: 'BUSINESS',
    location: 'Impact Hub Berlin, Rollbergstraße 28A, 12053 Berlin',
    maxAttendees: 45,
    goingCount: 2,
    dayOffset: 32,
    hour: 8,
    minute: 30,
  },
  {
    title: 'Hands-On Intro to SQL for Event Organisers',
    description:
      'A practical beginner workshop on reading and querying event data: SELECT, filtering, grouping and joining attendee and RSVP tables. Laptops are provided, or bring your own. No prior SQL knowledge is expected; basic spreadsheet skills help.',
    category: 'EDUCATION',
    location:
      'Technische Universität Berlin, Campus Charlottenburg, Straße des 17. Juni 135, 10623 Berlin',
    maxAttendees: 35,
    goingCount: 8,
    dayOffset: 39,
    hour: 17,
    minute: 30,
  },
  {
    title: 'Spree Riverside 5K Training Run',
    description:
      'A relaxed, no-drop 5K along the Spree led by two local run leaders, with a shorter walking pace group alongside. Meet at the park entrance at 08:45 for a warm-up. All paces welcome; faster runners loop back at the halfway point.',
    category: 'SPORTS',
    location: 'Treptower Park, S-Bhf Treptower Park, 12435 Berlin',
    maxAttendees: 50,
    goingCount: 4,
    dayOffset: 47,
    hour: 9,
    minute: 0,
  },
  {
    title: 'Board Game Night: Strategy & Snacks',
    description:
      'An open table for medium-weight strategy games, with hosts on hand to teach the rules so you can join a table solo. A library of around forty games is available, from quick card games to three-hour epics. Snacks and soft drinks are included.',
    category: 'OTHER',
    location: 'Brettspielcafé Würfel & Zucker, Görlitzer Straße 49, 10997 Berlin',
    maxAttendees: 36,
    goingCount: 6,
    dayOffset: 55,
    hour: 18,
    minute: 30,
  },
  {
    title: 'Charlottenburg Chamber Quartet: Schubert & Brahms',
    description:
      'The Charlottenburg Chamber Quartet performs Schubert’s String Quartet No. 13 “Rosamunde” and Brahms’s String Quartet No. 1 in a one-hour evening concert. Doors open 30 minutes before the performance; latecomers are seated between movements.',
    category: 'MUSIC',
    location:
      'Kaiser-Wilhelm-Gedächtniskirche, Breitscheidplatz, 10789 Berlin',
    maxAttendees: 200,
    goingCount: 5,
    dayOffset: 68,
    hour: 19,
    minute: 30,
  },
  {
    title: 'Vietnamese Street Food Workshop',
    description:
      'A hands-on cooking class covering fresh summer rolls, a lemongrass marinade and a quick pickled carrot and daikon salad. All ingredients and equipment are supplied, and the group sits down to eat what it has cooked at the end. Suitable for beginners.',
    category: 'FOOD',
    location: 'Kochwerkstatt Kreuzberg, Oranienstraße 184, 10999 Berlin',
    maxAttendees: 24,
    goingCount: 3,
    dayOffset: 82,
    hour: 18,
    minute: 0,
  },
]
