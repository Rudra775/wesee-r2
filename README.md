# Collaborative Draft Manager — WeSee Round 2

A shared, high-performance content draft manager built with Next.js 16, Prisma 7, and PostgreSQL (Neon). Implements optimistic concurrency control (OCC) to protect against concurrent edits (no lost updates), stable pagination, search, and optimistic UI updates with rollback.

For in-depth architecture notes, concurrency sequence diagrams, database modeling trade-offs, and how we solved pagination anomalies, see the [DESIGN.md](DESIGN.md) file.

---

## Getting Started

### Prerequisites
* Node.js (v18 or higher recommended)
* A PostgreSQL database instance (Neon connection URL)

### Installation & Local Setup

1. **Clone the repository** and navigate into it:
   ```bash
   cd assessment-app
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure the environment**:
   Create a `.env` file in the root of the project and add your database connection string:
   ```env
   DATABASE_URL="postgresql://neondb_owner:..."
   ```

4. **Initialize database schema & seed data (optional)**:
   *Note: If you are using the pre-deployed Neon database instance, the schema is already migrated and seeded with ~1,200 records.*
   
   If setting up a fresh database, run:
   ```bash
   npx prisma migrate deploy   # Apply migrations
   npx prisma db seed          # Populate the database from seed_drafts.json
   ```

5. **Start the development server**:
   ```bash
   npm run dev
   ```

6. Open [http://localhost:3000](http://localhost:3000) in your browser to view the application.

---

## Features Built
* **Concurrent-Edit Safety:** Conditional DB update using a `version` field. Stale edits are rejected with a 409 status code.
* **Optimistic UI:** Local UI state updates instantly on save; rolls back smoothly if the request fails or conflicts.
* **Pagination Stability:** Uses a compound sort `(updatedAt DESC, id ASC)` to prevent duplicate or skipped items across pages.
* **Search & Filters:** Real-time debounced title/body search, tag filters, type, and status selectors.
* **Performance Enhancements:** `AbortController` request cancellation to prevent search races, `useTransition` for non-blocking UI interactions, and prefetching.
* **Developer Tooling:** Built-in console logger middleware to inspect endpoint execution latency (`X-Response-Time`).

