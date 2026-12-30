# AI

## AI features and providers

Embeddings power semantic event and comment search, event and comment vectors,
and the taste vectors behind personalized recommendations. Generation powers
natural-language search parsing, recommendation reranking, copilot description
drafting, and notification copy.

Embeddings default to Cloudflare Workers AI (`EMBEDDING_PROVIDER=cloudflare`,
`EMBEDDING_MODEL=@cf/baai/bge-m3`, `CLOUDFLARE_ACCOUNT_ID`,
`CLOUDFLARE_API_TOKEN`). Generation defaults to Gemini
(`LLM_PROVIDER=gemini`, required `LLM_MODEL`, `GEMINI_API_KEY`). Set
`EMBEDDING_PROVIDER=openrouter` or `LLM_PROVIDER=openrouter` to use the existing
`OPENROUTER_*` credentials as a fallback provider. Providers are selected
explicitly per feature area; a failing provider does not switch to the other
provider automatically. AI failures degrade to keyword search, popular events,
templates, or an error result instead of breaking a page or write.

Each stored vector records its embedding model and dimensions, and similarity
queries only compare vectors matching both. Changing the embedding model (or its
dimensions) therefore requires re-embedding existing data. Until the order 2
re-embed script runs after this migration, pre-existing rows have no stored
dimensions and are not eligible for semantic matching: search over existing
content is keyword-only. Newly embedded or updated rows carry model and
dimensions immediately. This is the expected transition state, not a defect.

## Search calibration

Semantic event search runs one parameterized SQL statement: a hard-filtered
CTE computes cosine similarity (only for rows whose recorded model and
dimensions match the query) and a full-text keyword rank, applies the
calibrated cutoffs (`SEARCH_MIN_SIMILARITY` and `MIN_KEYWORD_RANK`), and returns
the ordered page plus total count in one round trip. Both cutoffs are chosen
from `npm run search:calibrate` against the seeded corpus; the recorded run
(table, corpus, model, date, and query set) lives in
`scripts/search-calibration-2026-12-28.md`. Invalid or missing
`SEARCH_MIN_SIMILARITY` values fall back to the default in
`src/lib/ai/search-config.ts`.

Scan cost: `Event.embedding` is an untyped `vector` column with no ANN index, so
the similarity expression scans every row passing the hard filters. This is an
accepted trade at the current corpus size; plan indexing/typing before the
eligible event count grows substantially.
