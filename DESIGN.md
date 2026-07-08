# DESIGN.md — Collaborative Draft Manager

A shared library for browsing, searching, and editing AI-generated content drafts,
built to stay **correct and fast when several teammates edit at once**.

The design brief is explicit about priorities — *concurrent-edit safety and correct
paging before polish* — so this document leads with those two, then covers the rest of
the system feature by feature at a low-design level.

---

## 0. how the core requirements are met

| Requirement | Mechanism | Where |
|---|---|---|
| **No lost updates** | Optimistic concurrency: a single atomic `UPDATE … WHERE id = ? AND version = ?`; a stale save touches 0 rows and returns **409** | [`api/drafts/[id]/route.ts`](src/app/api/drafts/[id]/route.ts) |
| **Conflict surfaced + retry** | 409 body carries the server's `latest` draft; UI opens a conflict dialog and offers **Reload Latest** | [`drafts/[id]/page.tsx`](src/app/drafts/[id]/page.tsx) |
| **Correct paging over ~1,200** | Deterministic **compound sort** `updatedAt DESC, id ASC` (unique tiebreaker) + offset paging + indexes | [`api/drafts/route.ts`](src/app/api/drafts/route.ts) |
| **Optimistic UI + rollback** | Snapshot → apply locally → reconcile with server; roll back on 409 / error | [`drafts/[id]/page.tsx`](src/app/drafts/[id]/page.tsx) |
| **Bad input never corrupts a record** | Zod schema validates every write; `updateMany` only writes whitelisted columns | [`lib/validation.ts`](src/lib/validation.ts) |

---

## 1. Tech stack & architecture

| Layer | Choice | Why |
|---|---|---|
| Framework | **Next.js 16 (App Router)** | One repo for UI + API routes; server components + route handlers |
| UI | **React 19** + Tailwind CSS v4 + lucide-react | Fast to build a clean, accessible table + editor |
| Data | **PostgreSQL** via **Prisma 6** | Row-level locking + atomic conditional `UPDATE` — the primitive the whole concurrency story rests on |
| Validation | **Zod 4** | Single source of truth for the write contract |

```
Browser (React client components)
  ├─ /                       list: search, filter, paginate
  └─ /drafts/[id]            editor: optimistic save + conflict modal
        │  fetch()
        ▼
Next.js route handlers (/api/drafts, /api/drafts/[id])
  ├─ middleware.ts           request/timing log, X-Response-Time
  ├─ withHandler()           uniform try/catch → 500 envelope
  ├─ zod validation          reject malformed writes → 400
        │  Prisma Client (singleton)
        ▼
PostgreSQL — Draft table (indexed on status, type, updatedAt)
```

**Cross-cutting building blocks**

- [`lib/prisma.ts`](src/lib/prisma.ts) — singleton `PrismaClient` guarded against dev
  hot-reload creating duplicate clients and exhausting the connection pool.
- [`lib/withHandler.ts`](src/lib/withHandler.ts) — wraps every handler so an unexpected
  throw becomes a clean `500` envelope instead of a stack trace, and errors are logged once.
- [`middleware.ts`](src/middleware.ts) — logs `method path (ms)` and stamps
  `X-Response-Time` on every `/api/*` response, so latency is observable during grading.

---

## 2. Data model

`Draft` — [`prisma/schema.prisma`](prisma/schema.prisma):

| Column | Type | Notes |
|---|---|---|
| `id` | `Int` PK | Comes from the fixed seed (not auto-increment) so IDs match the given dataset |
| `title` | `String` | 1–200 chars (enforced by Zod) |
| `body` | `String` | Free text, min length 1 |
| `type` | `String` | `social` / `article` / `caption` |
| `status` | `String` | `Draft` / `In Review` / `Approved` / `Published` |
| `author` | `String` | Original creator from the seed |
| `tags` | `String` | Comma-joined (`"promo,brand"`) — see trade-off below |
| **`version`** | `Int` | **Optimistic-concurrency token**, bumped on every successful write |
| `createdAt` | `DateTime` | From seed |
| `updatedAt` | `DateTime` | Stamped server-side on each write |

**Indexes:** `@@index([status])`, `@@index([type])`, `@@index([updatedAt])`.
`status`/`type` back the equality filters; `updatedAt` backs the default sort order and
keeps the `ORDER BY … LIMIT` scan cheap.

**Modelling decision — `tags` as a delimited string.**
The seed ships `tags` as a JSON array; on ingest ([`prisma/seed.ts`](prisma/seed.ts)) it is
flattened to a comma-joined string so a tag filter is a single `tags LIKE '%tag%'`. This is
the deliberate simplification for a 3-hour build — it avoids a join table and keeps the write
path trivial. The known cost: substring matching can over-match (`eve` would match
`evergreen`), and there's no per-tag index. The scale-correct model is a `Tag` table with a
`DraftTag` join (many-to-many) or a Postgres `text[]` column with a **GIN** index — noted in §10.

**Why `version` and not a timestamp/hash ETag?** A monotonic integer is unambiguous, trivial
to compare, human-readable in the UI ("v4 → v5"), and can't collide the way a same-millisecond
timestamp can. It doubles as the value shown to the user in the conflict dialog.

---

## 3. API design

Two resources, REST-shaped, JSON in/out.

### `GET /api/drafts` — list / search / filter / paginate
Query params (all optional): `search`, `type`, `status`, `tag`, `page` (≥1), `pageSize` (1–100, default 20).

```jsonc
// 200
{
  "data": [ { /* Draft */ } ],
  "meta": { "total": 1200, "page": 1, "pageSize": 10, "totalPages": 120 }
}
```

### `GET /api/drafts/:id` — single draft
`200` Draft · `400` non-numeric id · `404` not found.

### `PATCH /api/drafts/:id` — edit (the concurrency-critical path)
Body: `{ title, body, type, status, tags, version }` — `version` is the version the client
**loaded**.

| Status | Meaning | Body |
|---|---|---|
| `200` | Saved | the updated Draft (new `version`, new `updatedAt`) |
| `400` | Invalid id or body failed Zod | `{ error }` / `{ error: <flattened zod> }` |
| `404` | Draft no longer exists | `{ error }` |
| **`409`** | **Version conflict** — someone saved first | `{ error, latest: <current Draft> }` |

**Design choices**

- **`PATCH`, not `PUT`** — an edit is a conditional partial update guarded by `version`,
  not an idempotent full replace.
- **Whitelisted writes** — the handler only ever sets the five editable columns plus
  `version`/`updatedAt`. A client cannot set `id`, `author`, or `createdAt`, and cannot force
  `version` to an arbitrary value, so malformed or malicious input can't corrupt a record.
- **Uniform envelopes** — success returns the resource; errors return `{ error }`. Unexpected
  throws are funnelled through `withHandler` to a `500` so the client always gets JSON.

---

## 4. Concurrent-edit safety (the core)

**Goal:** if two users load draft #42 (both at `version = 4`) and both save, exactly one
succeeds; the other is rejected with a clear conflict and can recover. **No silent overwrite.**

### 4.1 Mechanism — compare-and-set in one SQL statement

The check and the write are a **single atomic conditional update** — not a read-then-write,
which would have a lost-update race in the gap between reading and writing.

```ts
// api/drafts/[id]/route.ts
const result = await prisma.draft.updateMany({
  where: { id: draftId, version: data.version },        // guard: id AND loaded version
  data:  { title, body, type, status, tags,
           version: { increment: 1 },                    // bump only if guard matched
           updatedAt: new Date() },
});
```

Prisma compiles this to:

```sql
UPDATE "Draft"
   SET title=$1, body=$2, type=$3, status=$4, tags=$5,
       version = version + 1, "updatedAt" = $6
 WHERE id = $7 AND version = $8;   -- returns affected row count
```

The `version` predicate is the concurrency check. The database takes a **row lock** for the
duration of the `UPDATE`; a second concurrent `UPDATE` blocks, and when it proceeds it
re-evaluates `WHERE version = 4` against the **now-committed** row (already at `version = 5`),
matches **zero rows**, and writes nothing. There is no window in which both writers can win.

### 4.2 Interpreting the result

```ts
if (result.count === 0) {
  const latest = await prisma.draft.findUnique({ where: { id: draftId } });
  if (!latest) return 404;                 // row was deleted → truly gone
  return 409 with { error, latest };       // row exists but version moved → conflict
}
return 200 with the freshly-updated row;   // count === 1
```

`count === 0` is ambiguous on its own (missing row *or* stale version), so we do one follow-up
read to disambiguate: **404** if the draft is gone, **409 + the current server state** if it
was updated underneath us. Shipping `latest` in the 409 lets the client show the newer version
without a second round-trip.

### 4.3 Two-writer sequence

```
  User A (v4)                DB (draft#42, v4)              User B (v4)
     │  PATCH {version:4} ──────▶│                              │
     │                           │ UPDATE … WHERE version=4     │
     │                           │ → 1 row, now v5              │
     │◀──── 200 {version:5} ─────│                              │
     │                           │◀──── PATCH {version:4} ──────│
     │                           │ UPDATE … WHERE version=4     │
     │                           │ → 0 rows (row is v5)         │
     │                           │──── 409 {latest: v5} ───────▶│
     │                           │             UI: "Someone updated this draft" → Reload Latest
```

**No `SELECT … FOR UPDATE`, no transaction block, no app-level lock** is needed — correctness
comes from a single statement plus a monotonic `version`. That keeps the write path one round
trip and avoids lock contention under load.

---

## 5. Correct & fast search + pagination

**Goal:** over the full ~1,200 records, no item is duplicated or skipped across pages, and it
stays responsive.

### 5.1 Deterministic ordering — the correctness backbone

```ts
orderBy: [{ updatedAt: "desc" }, { id: "asc" }]
```

Offset pagination (`LIMIT/OFFSET`) is only correct if the sort defines a **total order**.
`updatedAt` alone is **not unique** — the seed has many rows sharing a timestamp, so their
relative order is undefined and the DB may return them in different orders on different
requests. That is precisely how items get **duplicated on one page and skipped on the next**.
Appending the unique primary key `id` as a tiebreaker makes the order **total and stable**, so
`skip/take` slices are guaranteed disjoint and exhaustive within a consistent read. This is the
single most important line for paging correctness.

### 5.2 Query construction

```ts
const where = {};
if (search) where.OR = [{ title: { contains: search } }, { body: { contains: search } }];
if (type)   where.type   = type;      // equality → uses type index
if (status) where.status = status;    // equality → uses status index
if (tag)    where.tags   = { contains: tag };

const [total, drafts] = await Promise.all([
  prisma.draft.count({ where }),
  prisma.draft.findMany({ where, orderBy, skip: (page-1)*pageSize, take: pageSize }),
]);
```

- **`count` + `findMany` run in parallel** (`Promise.all`) so total-for-pagination and the page
  slice cost one round trip of wall-clock time, not two.
- Filters compose in one `WHERE`; combined filter + search + paginate is a single query.

### 5.3 Input hardening

```ts
page     = max(Number(page)     || 1, 1);            // never < 1
pageSize = min(max(Number(pageSize) || 20, 1), 100); // clamp to 1..100
```

Garbage or hostile paging params (`page=-5`, `pageSize=100000`) can't produce a negative
`OFFSET` or an unbounded scan. `totalPages = ceil(total / pageSize)` is returned so the client
never has to guess the last page.

### 5.4 Performance

At ~1,200 rows the working set is tiny and every query is index-supported (equality filters hit
`type`/`status` indexes; the default sort walks the `updatedAt` index). Latency is dominated by
round-trip, not scan cost. The middleware's `X-Response-Time` header makes this measurable.

**Honest boundary.** The compound sort removes the *deterministic* dup/skip class (ties on
`updatedAt`). Because the sort key `updatedAt` is **mutable** (editing bumps it to now), a row
edited *between* two page fetches can still re-sort across requests — an inherent property of
offset pagination over a changing key, not a bug in the ordering. The complete fix is
**keyset/cursor pagination** on `(updatedAt, id)`; see §10.

---

## 6. Optimistic UI with rollback

Edit flow in [`drafts/[id]/page.tsx`](src/app/drafts/[id]/page.tsx), `handleSave`:

```
1. snapshot  = { ...draft }  and  { title, body, type, status, tags }   // capture pre-save truth
2. optimistic: setDraft({ ...draft, ...form, version+1, updatedAt: now }) // UI updates instantly
3. PATCH with version = snapshot.version   // send the version we LOADED, not the optimistic one
4. reconcile:
     200 → setDraft(server response)                       // adopt canonical row + toast
     409 → rollback to snapshot; open conflict modal(latest) // nothing lost
     other/throw → rollback to snapshot; error toast
```

Two details that make this correct rather than merely snappy:

- **Send the loaded version, not the optimistic one.** The optimistic UI shows `version + 1`,
  but the request carries `snapshot.version` (what we actually loaded). Sending the incremented
  value would defeat the server's conflict check.
- **Rollback is a full restore.** Both the `draft` object *and* every form field are restored
  from the snapshot, so a rejected save leaves the user exactly where they started — no partial,
  inconsistent state.

**Conflict resolution UX.** The 409 opens a modal ("Someone updated this draft") that contrasts
*your* version vs the *latest* version. **Reload Latest** loads the server's newer copy into the
form so the user can re-apply their edit against fresh state and save again — a clean, no-lost-work
retry loop. The dialog is a proper `role="dialog"` with `aria-modal`, Esc-to-close, and focus
returned to the Save button on dismiss.

---

## 7. Frontend correctness & performance (list)

The list ([`page.tsx`](src/app/page.tsx)) does more than render a table; it defends against the
races that break search UIs:

- **Debounced free-text inputs (300 ms).** Both free-text filters — the title/body **search**
  box and the **tag** box — are debounced: each keeps a raw `value` state (so typing is instant)
  and a separate `debouncedSearch` / `debouncedTag` state that only updates 300 ms after the user
  pauses. The fetch keys off the debounced values, so a burst of keystrokes fires one request, not
  one per character. Each debounce also resets to `page = 1`, so results always start from the
  first page of the new query. (The `type`/`status` dropdowns aren't debounced — a discrete
  selection is already a single deliberate event.)
- **Stale-response cancellation (`AbortController`).** Each new fetch aborts the previous
  in-flight one. Without this, a slow earlier response can resolve *after* a faster later one and
  overwrite the screen with wrong data — the classic search race. A `cancelled` flag additionally
  guards against `setState` after unmount.
- **`useTransition` for non-urgent updates.** Filter/page changes are marked as transitions so
  the search input stays responsive while a fetch is pending; `isPending` drives a subtle table
  fade instead of a jarring blank.
- **Prefetching.** After the user settles on a page (500 ms), the next page is fetched in the
  background; hovering a row prefetches its editor route. Both are best-effort and swallow errors.
- **Perceived performance & a11y.** Skeleton rows on first load, an explicit empty state, and
  ARIA throughout (`role="search"`, `aria-busy`, `aria-live` pagination summary, keyboard-openable
  rows).

---

## 8. Validation & data integrity

- **One schema owns the write contract** — [`lib/validation.ts`](src/lib/validation.ts):
  `title` 1–200, `body` ≥1, `type`/`status`/`tags` strings, `version` a **positive int**. A
  failed parse returns `400` with Zod's flattened field errors, so the client can point at the
  offending field.
- **Defense in depth.** Even a valid payload can only touch the five editable columns (§3);
  identity/audit columns (`id`, `author`, `createdAt`) are never client-writable, and `version`
  can only move via server-side `increment`. Bad input is rejected *and* can't reach a protected
  field.
- **Type coercion at the edges.** `id` and paging params are numeric-parsed and range-checked
  before they reach Prisma.

---

## 9. Setup — runs with one command

**Prerequisites:** Node 18+, a PostgreSQL database URL.

```bash
# 1. install
npm install

# 2. point Prisma at your database
echo 'DATABASE_URL="postgresql://user:pass@localhost:5432/wesee"' > .env

# 3. create schema + load the fixed 1,200-record seed
npx prisma migrate deploy      # apply migrations
npx prisma db seed             # loads data/seed_drafts.json (regenerate via `python generate_dataset.py`)

# 4. run
npm run dev                    # http://localhost:3000
```

`prisma db seed` runs [`prisma/seed.ts`](prisma/seed.ts), which truncates and bulk-inserts the
seed with `createMany`, flattening `tags` to the delimited form.

---

## 10. Trade-offs & what I cut for time

Core-first, exactly as the brief asked. Cut, with the reasoning:

| Cut / simplified | Why it was safe to cut | What I'd do with more time |
|---|---|---|
| **Real auth / sessions** | The brief centers on concurrency + paging; `author` ships in the seed | NextAuth session; stamp the acting editor from the session instead of trusting the client |
| **Create / Delete endpoints** | Grading drives *edits* on existing records | `POST`/`DELETE` with the same validation + optimistic patterns |
| **Normalized tags** | Delimited string keeps the 3-hour write path trivial | `Tag` + `DraftTag` join, or Postgres `text[]` + **GIN** index; exact-match tag filter |
| **Case-insensitive / fuzzy search** | `contains` (LIKE) is correct and fast enough at this scale | `mode: "insensitive"`, or a `pg_trgm`/`tsvector` **full-text index** for ranked search |
| **Live cross-session updates** | Conflicts are caught *on save*, which satisfies "no lost updates" | **SSE / WebSocket** (or short polling) to push a "draft changed" nudge to open editors |
| **Automated tests** | Time-boxed | A two-client integration test asserting one 200 + one 409, and a paging test asserting full coverage with no dup/skip |
| **Keyset pagination** | Offset paging is correct within a consistent read at 1,200 rows | Cursor on `(updatedAt, id)` to fully immunize paging against concurrent re-sorts and deep-offset cost |

---

## 11. How this maps to the grading rubric

- **"Two clients editing the same record — no lost update, conflicts surfaced."** §4: atomic
  `UPDATE … WHERE version = ?` guarantees exactly one winner; the loser gets `409 + latest` and a
  retry path. Reproduce: load `/drafts/1` in two tabs, save A, then save B → B shows the conflict
  dialog; the DB `version` advanced by exactly one.
- **"Search/pagination correctness + latency over the full dataset."** §5: total-order compound
  sort (unique `id` tiebreaker) → no dup/skip; indexed filters + parallel `count`/`findMany` +
  clamped paging → responsive. `X-Response-Time` makes latency visible.
- **"Explain your conflict strategy and make a small live change."** §4 is the strategy end to
  end; the code paths are small and localized ([`api/drafts/[id]/route.ts`](src/app/api/drafts/[id]/route.ts)
  for the check, [`drafts/[id]/page.tsx`](src/app/drafts/[id]/page.tsx) for the UX), so a live
  tweak — e.g. changing the 409 copy or adding a field to the whitelist — is a one-file change.

---

## 12. Concurrency & Lifecycle Diagrams

### Concurrency Strategy: Why it Works (Alice & Bob scenario)

```mermaid
graph LR
    subgraph DB["Database"]
        ROW["Draft row<br/>id=5, version=6"]
    end

    A["Alice<br/>loads v6"] -->|saves with version=6| UPD
    B["Bob<br/>loads v6"] -->|saves with version=6 first| UPD

    UPD{"updateMany<br/>WHERE id=5<br/>AND version=6"}

    UPD -->|Bob wins — count=1| OK["✅ Bob's save applied<br/>row now version=7"]
    UPD -->|Alice arrives — count=0| CONF["❌ Alice gets 409<br/>latest row returned<br/>UI shows conflict dialog"]

    OK --> ROW2["Draft row<br/>id=5, version=7"]
    CONF --> ROW2
```

### Save Lifecycle with Optimistic UI & Rollback

```mermaid
sequenceDiagram
    participant User
    participant EP as Edit Page (Client)
    participant API as PATCH /api/drafts/:id
    participant DB as Database

    User->>EP: Click Save (or Ctrl+S)
    EP->>EP: Snapshot current state (rollback backup)
    EP->>EP: Optimistic update — apply changes instantly<br/>version + 1, updatedAt = now
    EP-->>User: UI reflects new values instantly

    EP->>API: PATCH { title, body, type, status, tags, version: OLD_VERSION }

    alt Success (version matched)
        API->>DB: UPDATE WHERE id=? AND version=OLD_VERSION<br/>SET ..., version = version + 1
        DB-->>API: count = 1
        API->>DB: SELECT updated row
        DB-->>API: updated Draft
        API-->>EP: 200 { updated Draft }
        EP->>EP: Sync with real server state
        EP-->>User: Toast "Saved successfully!"

    else Conflict (version mismatch)
        API->>DB: UPDATE WHERE id=? AND version=OLD_VERSION
        DB-->>API: count = 0 (someone else saved first)
        API->>DB: SELECT latest row
        DB-->>API: latest Draft
        API-->>EP: 409 { error, latest: Draft }
        EP->>EP: ROLLBACK — restore snapshot
        EP-->>User: Conflict Dialog:<br/>"Your version: v6 / Latest: v7"<br/>[Reload Latest] [Cancel]

    else Network / Server Error
        API-->>EP: 5xx or throw
        EP->>EP: ROLLBACK — restore snapshot
        EP-->>User: Toast "Save failed. Changes rolled back."
    end
```
