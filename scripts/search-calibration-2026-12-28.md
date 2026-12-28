# Search calibration artifact — 2026-12-28

- **Command:** `npm run search:calibrate` (`tsx scripts/search-calibration.ts`)
- **Date:** 2026-12-28
- **Corpus:** 13 public, upcoming seeded events (`npm run seed:demo`)
- **Embedding model:** `@cf/baai/bge-m3`
- **Dimensions:** 1024
- **Chosen cutoffs:** `DEFAULT_MIN_SIMILARITY = 0.5`, `MIN_KEYWORD_RANK = 0.06`
- **Notes:** Similarities may drift by a few ten-thousandths between provider
  runs; rankings, keyword ranks and cutoff decisions were stable. PostgreSQL
  `ts_rank` returns `1e-20` for no lexical match, displayed as `0.0000`.

## Query set

On-topic (10):

1. `live acoustic music in Berlin`
2. `AI retrieval engineering meetup`
3. `vegetarian supper club`
4. `contemporary art exhibition tour`
5. `morning yoga class`
6. `community repair cafe`
7. `startup founders breakfast`
8. `beginner SQL workshop`
9. `5k running group`
10. `board game night`

Off-topic (6):

1. `quantum chromodynamics lecture`
2. `corporate tax audit`
3. `medieval falconry tournament`
4. `deep sea coral taxonomy`
5. `penguin migration patterns`
6. `fusion reactor plasma instability`

## Recorded output

```text
Calibration corpus: public, upcoming events (model=@cf/baai/bge-m3, dims=1024)
Current cutoffs: similarity >= 0.5, keyword_rank >= 0.06
Note: PostgreSQL ts_rank returns 1e-20 for no lexical match; values below 0.0001 display as 0.0000.

[on-topic] "live acoustic music in Berlin"  (eligible=13, max_keyword=0.0984)
  Top 5 by similarity:
  1. similarity=0.6860 keyword_rank=0.0984  Kreuzberg Acoustic Sessions: Winter Edition
  2. similarity=0.5056 keyword_rank=0.0000  Charlottenburg Chamber Quartet: Schubert & Brahms
  3. similarity=0.4990 keyword_rank=0.0217  Berlin AI Builders Meetup: Retrieval in Production
  4. similarity=0.4967 keyword_rank=0.0000  Sunday Morning Yoga in Volkspark Friedrichshain
  5. similarity=0.4917 keyword_rank=0.0000  Spree Riverside 5K Training Run
  Top 5 by keyword_rank:
  1. similarity=0.6860 keyword_rank=0.0984  Kreuzberg Acoustic Sessions: Winter Edition
  2. similarity=0.4990 keyword_rank=0.0217  Berlin AI Builders Meetup: Retrieval in Production
  Pass current cutoffs: similarity=2, keyword=1, combined=2

[on-topic] "AI retrieval engineering meetup"  (eligible=13, max_keyword=0.2716)
  Top 5 by similarity:
  1. similarity=0.7014 keyword_rank=0.2716  Berlin AI Builders Meetup: Retrieval in Production
  2. similarity=0.4793 keyword_rank=0.0000  Hands-On Intro to SQL for Event Organisers
  3. similarity=0.4300 keyword_rank=0.0000  Founders' Coffee: Bootstrapping to Profitability
  4. similarity=0.4032 keyword_rank=0.0000  123
  5. similarity=0.3787 keyword_rank=0.0000  Spree Riverside 5K Training Run
  Top 5 by keyword_rank:
  1. similarity=0.7014 keyword_rank=0.2716  Berlin AI Builders Meetup: Retrieval in Production
  Pass current cutoffs: similarity=1, keyword=1, combined=1

[on-topic] "vegetarian supper club"  (eligible=13, max_keyword=0.0997)
  Top 5 by similarity:
  1. similarity=0.5600 keyword_rank=0.0997  Neukölln Winter Supper Club
  2. similarity=0.4598 keyword_rank=0.0000  Vietnamese Street Food Workshop
  3. similarity=0.4393 keyword_rank=0.0000  Founders' Coffee: Bootstrapping to Profitability
  4. similarity=0.4221 keyword_rank=0.0000  Pankow Neighborhood Repair Café
  5. similarity=0.4033 keyword_rank=0.0000  Sunday Morning Yoga in Volkspark Friedrichshain
  Top 5 by keyword_rank:
  1. similarity=0.5600 keyword_rank=0.0997  Neukölln Winter Supper Club
  Pass current cutoffs: similarity=1, keyword=1, combined=1

[on-topic] "contemporary art exhibition tour"  (eligible=13, max_keyword=0.1842)
  Top 5 by similarity:
  1. similarity=0.5902 keyword_rank=0.1842  Museum Night: Contemporary Printmaking Tour
  2. similarity=0.3778 keyword_rank=0.0000  Charlottenburg Chamber Quartet: Schubert & Brahms
  3. similarity=0.3742 keyword_rank=0.0000  Kreuzberg Acoustic Sessions: Winter Edition
  4. similarity=0.3686 keyword_rank=0.0000  Sunday Morning Yoga in Volkspark Friedrichshain
  5. similarity=0.3580 keyword_rank=0.0000  Berlin AI Builders Meetup: Retrieval in Production
  Top 5 by keyword_rank:
  1. similarity=0.5902 keyword_rank=0.1842  Museum Night: Contemporary Printmaking Tour
  Pass current cutoffs: similarity=1, keyword=1, combined=1

[on-topic] "morning yoga class"  (eligible=13, max_keyword=0.0991)
  Top 5 by similarity:
  1. similarity=0.6303 keyword_rank=0.0991  Sunday Morning Yoga in Volkspark Friedrichshain
  2. similarity=0.4757 keyword_rank=0.0000  Founders' Coffee: Bootstrapping to Profitability
  3. similarity=0.4480 keyword_rank=0.0000  Vietnamese Street Food Workshop
  4. similarity=0.4145 keyword_rank=0.0000  Spree Riverside 5K Training Run
  5. similarity=0.4080 keyword_rank=0.0000  Hands-On Intro to SQL for Event Organisers
  Top 5 by keyword_rank:
  1. similarity=0.6303 keyword_rank=0.0991  Sunday Morning Yoga in Volkspark Friedrichshain
  Pass current cutoffs: similarity=1, keyword=1, combined=1

[on-topic] "community repair cafe"  (eligible=13, max_keyword=0.0000)
  Top 5 by similarity:
  1. similarity=0.6856 keyword_rank=0.0000  Pankow Neighborhood Repair Café
  2. similarity=0.5248 keyword_rank=0.0000  Founders' Coffee: Bootstrapping to Profitability
  3. similarity=0.4465 keyword_rank=0.0000  Neukölln Winter Supper Club
  4. similarity=0.4396 keyword_rank=0.0000  Berlin AI Builders Meetup: Retrieval in Production
  5. similarity=0.4233 keyword_rank=0.0000  Kreuzberg Acoustic Sessions: Winter Edition
  Top 5 by keyword_rank:
  (no eligible rows)
  Pass current cutoffs: similarity=2, keyword=0, combined=2

[on-topic] "startup founders breakfast"  (eligible=13, max_keyword=0.1549)
  Top 5 by similarity:
  1. similarity=0.7001 keyword_rank=0.1549  Founders' Coffee: Bootstrapping to Profitability
  2. similarity=0.4681 keyword_rank=0.0000  Berlin AI Builders Meetup: Retrieval in Production
  3. similarity=0.4054 keyword_rank=0.0000  Spree Riverside 5K Training Run
  4. similarity=0.3980 keyword_rank=0.0000  Hands-On Intro to SQL for Event Organisers
  5. similarity=0.3886 keyword_rank=0.0000  Neukölln Winter Supper Club
  Top 5 by keyword_rank:
  1. similarity=0.7001 keyword_rank=0.1549  Founders' Coffee: Bootstrapping to Profitability
  Pass current cutoffs: similarity=1, keyword=1, combined=1

[on-topic] "beginner SQL workshop"  (eligible=13, max_keyword=0.2391)
  Top 5 by similarity:
  1. similarity=0.7468 keyword_rank=0.2391  Hands-On Intro to SQL for Event Organisers
  2. similarity=0.4517 keyword_rank=0.0000  Berlin AI Builders Meetup: Retrieval in Production
  3. similarity=0.4432 keyword_rank=0.0000  Founders' Coffee: Bootstrapping to Profitability
  4. similarity=0.4384 keyword_rank=0.0000  Vietnamese Street Food Workshop
  5. similarity=0.4111 keyword_rank=0.0000  Board Game Night: Strategy & Snacks
  Top 5 by keyword_rank:
  1. similarity=0.7468 keyword_rank=0.2391  Hands-On Intro to SQL for Event Organisers
  Pass current cutoffs: similarity=1, keyword=1, combined=1

[on-topic] "5k running group"  (eligible=13, max_keyword=0.2984)
  Top 5 by similarity:
  1. similarity=0.6231 keyword_rank=0.2984  Spree Riverside 5K Training Run
  2. similarity=0.4283 keyword_rank=0.0000  Sunday Morning Yoga in Volkspark Friedrichshain
  3. similarity=0.4171 keyword_rank=0.0000  123
  4. similarity=0.4086 keyword_rank=0.0000  Founders' Coffee: Bootstrapping to Profitability
  5. similarity=0.4011 keyword_rank=0.0000  Berlin AI Builders Meetup: Retrieval in Production
  Top 5 by keyword_rank:
  1. similarity=0.6231 keyword_rank=0.2984  Spree Riverside 5K Training Run
  Pass current cutoffs: similarity=1, keyword=1, combined=1

[on-topic] "board game night"  (eligible=13, max_keyword=0.3013)
  Top 5 by similarity:
  1. similarity=0.6576 keyword_rank=0.3013  Board Game Night: Strategy & Snacks
  2. similarity=0.4870 keyword_rank=0.0000  Kreuzberg Acoustic Sessions: Winter Edition
  3. similarity=0.4513 keyword_rank=0.0000  Museum Night: Contemporary Printmaking Tour
  4. similarity=0.4480 keyword_rank=0.0000  Charlottenburg Chamber Quartet: Schubert & Brahms
  5. similarity=0.4473 keyword_rank=0.0000  Neukölln Winter Supper Club
  Top 5 by keyword_rank:
  1. similarity=0.6576 keyword_rank=0.3013  Board Game Night: Strategy & Snacks
  Pass current cutoffs: similarity=1, keyword=1, combined=1

[off-topic] "quantum chromodynamics lecture"  (eligible=13, max_keyword=0.0000)
  Top 5 by similarity:
  1. similarity=0.4478 keyword_rank=0.0000  Charlottenburg Chamber Quartet: Schubert & Brahms
  2. similarity=0.4367 keyword_rank=0.0000  Hands-On Intro to SQL for Event Organisers
  3. similarity=0.4268 keyword_rank=0.0000  Kreuzberg Acoustic Sessions: Winter Edition
  4. similarity=0.4186 keyword_rank=0.0000  Berlin AI Builders Meetup: Retrieval in Production
  5. similarity=0.3954 keyword_rank=0.0000  Sunday Morning Yoga in Volkspark Friedrichshain
  Top 5 by keyword_rank:
  (no eligible rows)
  Pass current cutoffs: similarity=0, keyword=0, combined=0
  RETURNED: 0 rows

[off-topic] "corporate tax audit"  (eligible=13, max_keyword=0.0000)
  Top 5 by similarity:
  1. similarity=0.4038 keyword_rank=0.0000  Founders' Coffee: Bootstrapping to Profitability
  2. similarity=0.3940 keyword_rank=0.0000  Hands-On Intro to SQL for Event Organisers
  3. similarity=0.3794 keyword_rank=0.0000  Berlin AI Builders Meetup: Retrieval in Production
  4. similarity=0.3457 keyword_rank=0.0000  Museum Night: Contemporary Printmaking Tour
  5. similarity=0.3361 keyword_rank=0.0000  Kreuzberg Acoustic Sessions: Winter Edition
  Top 5 by keyword_rank:
  (no eligible rows)
  Pass current cutoffs: similarity=0, keyword=0, combined=0
  RETURNED: 0 rows

[off-topic] "medieval falconry tournament"  (eligible=13, max_keyword=0.0000)
  Top 5 by similarity:
  1. similarity=0.3111 keyword_rank=0.0000  Board Game Night: Strategy & Snacks
  2. similarity=0.3069 keyword_rank=0.0000  123
  3. similarity=0.3025 keyword_rank=0.0000  Hands-On Intro to SQL for Event Organisers
  4. similarity=0.2888 keyword_rank=0.0000  Charlottenburg Chamber Quartet: Schubert & Brahms
  5. similarity=0.2842 keyword_rank=0.0000  Neukölln Winter Supper Club
  Top 5 by keyword_rank:
  (no eligible rows)
  Pass current cutoffs: similarity=0, keyword=0, combined=0
  RETURNED: 0 rows

[off-topic] "deep sea coral taxonomy"  (eligible=13, max_keyword=0.0000)
  Top 5 by similarity:
  1. similarity=0.2704 keyword_rank=0.0000  Hands-On Intro to SQL for Event Organisers
  2. similarity=0.2332 keyword_rank=0.0000  123
  3. similarity=0.2275 keyword_rank=0.0000  Vietnamese Street Food Workshop
  4. similarity=0.2218 keyword_rank=0.0000  Neukölln Winter Supper Club
  5. similarity=0.2198 keyword_rank=0.0000  Sunday Morning Yoga in Volkspark Friedrichshain
  Top 5 by keyword_rank:
  (no eligible rows)
  Pass current cutoffs: similarity=0, keyword=0, combined=0
  RETURNED: 0 rows

[off-topic] "penguin migration patterns"  (eligible=13, max_keyword=0.0000)
  Top 5 by similarity:
  1. similarity=0.3439 keyword_rank=0.0000  Spree Riverside 5K Training Run
  2. similarity=0.3153 keyword_rank=0.0000  Berlin AI Builders Meetup: Retrieval in Production
  3. similarity=0.2980 keyword_rank=0.0000  Sunday Morning Yoga in Volkspark Friedrichshain
  4. similarity=0.2888 keyword_rank=0.0000  Neukölln Winter Supper Club
  5. similarity=0.2849 keyword_rank=0.0000  123
  Top 5 by keyword_rank:
  (no eligible rows)
  Pass current cutoffs: similarity=0, keyword=0, combined=0
  RETURNED: 0 rows

[off-topic] "fusion reactor plasma instability"  (eligible=13, max_keyword=0.0000)
  Top 5 by similarity:
  1. similarity=0.3284 keyword_rank=0.0000  Berlin AI Builders Meetup: Retrieval in Production
  2. similarity=0.3140 keyword_rank=0.0000  Sunday Morning Yoga in Volkspark Friedrichshain
  3. similarity=0.3007 keyword_rank=0.0000  Founders' Coffee: Bootstrapping to Profitability
  4. similarity=0.2926 keyword_rank=0.0000  Pankow Neighborhood Repair Café
  5. similarity=0.2698 keyword_rank=0.0000  Hands-On Intro to SQL for Event Organisers
  Top 5 by keyword_rank:
  (no eligible rows)
  Pass current cutoffs: similarity=0, keyword=0, combined=0
  RETURNED: 0 rows
```
