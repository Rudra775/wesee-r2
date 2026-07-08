"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import { Search, ChevronLeft, ChevronRight } from "lucide-react";

type Draft = {
  id: number;
  title: string;
  type: string;
  status: string;
  author: string;
  version: number;
  updatedAt: string;
};

const PAGE_SIZE = 10;

function buildQuery(page: number, search: string, type: string, status: string, tag: string): string {
  const q = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  if (search) q.set("search", search);
  if (type)   q.set("type", type);
  if (status) q.set("status", status);
  if (tag)    q.set("tag", tag);
  return q.toString();
}

function statusClass(s: string): string {
  if (s === "Approved")  return "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400";
  if (s === "Published") return "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400";
  if (s === "Draft")     return "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-400";
  return "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400";
}

function SkeletonRow() {
  return (
    <tr aria-hidden="true">
      {[65, 30, 30, 25, 15, 30].map((w, i) => (
        <td key={i} className="px-6 py-4">
          <div className="h-3 bg-zinc-200 dark:bg-zinc-700 rounded animate-pulse" style={{ width: `${w}%` }} />
        </td>
      ))}
    </tr>
  );
}

export default function DraftsPage() {
  const router = useRouter();

  const [drafts, setDrafts]               = useState<Draft[]>([]);
  const [total, setTotal]                 = useState(0);
  const [totalPages, setTotalPages]       = useState(1);
  const [initialLoading, setInitialLoading] = useState(true);
  // useTransition marks filter and page changes as non-urgent.
  // React can keep the search input responsive while the fetch is pending.
  // isPending drives the table's opacity fade between filter changes.
  const [isPending, startTransition]      = useTransition();

  const [search, setSearch] = useState("");
  const [type, setType]     = useState("");
  const [status, setStatus] = useState("");
  const [tag, setTag]       = useState("");
  const [page, setPage]     = useState(1);
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      startTransition(() => { setDebouncedSearch(search); setPage(1); });
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // AbortController cancels the previous in-flight request before issuing a new one.
  // Without this, a slow earlier response could resolve after a faster later one
  // and overwrite the correct data on screen (classic race condition).
  // The `cancelled` flag handles the edge case where the component unmounts mid-fetch.
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    abortRef.current?.abort();
    abortRef.current = new AbortController();
    const signal = abortRef.current.signal;

    async function load() {
      try {
        const res = await fetch(`/api/drafts?${buildQuery(page, debouncedSearch, type, status, tag)}`, { signal });
        if (!res.ok) throw new Error("fetch failed");
        const json = await res.json();
        if (!cancelled) {
          setDrafts(json.data ?? []);
          setTotal(json.meta?.total ?? 0);
          setTotalPages(json.meta?.totalPages ?? 1);
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") return;
        console.error(err);
      } finally {
        if (!cancelled) setInitialLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [page, debouncedSearch, type, status, tag]);

  // Silently fetch the next page in the background after the user settles on a page.
  // The 500ms delay prevents hammering the server on rapid page flips.
  // Errors are intentionally swallowed — this is a best-effort warm-up only.
  const prefetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (page >= totalPages) return;
    if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
    prefetchTimer.current = setTimeout(() => {
      fetch(`/api/drafts?${buildQuery(page + 1, debouncedSearch, type, status, tag)}`).catch(() => {});
    }, 500);
    return () => { if (prefetchTimer.current) clearTimeout(prefetchTimer.current); };
  }, [page, totalPages, debouncedSearch, type, status, tag]);

  const handleStatusChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    startTransition(() => { setStatus(e.target.value); setPage(1); });
  }, []);
  const handleTypeChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    startTransition(() => { setType(e.target.value); setPage(1); });
  }, []);
  const handleTagChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    startTransition(() => { setTag(e.target.value); setPage(1); });
  }, []);
  const handlePrev = useCallback(() => { startTransition(() => setPage((p) => Math.max(1, p - 1))); }, []);
  const handleNext = useCallback(() => { startTransition(() => setPage((p) => Math.min(totalPages, p + 1))); }, [totalPages]);
  const handleRowHover = useCallback((id: number) => { router.prefetch(`/drafts/${id}`); }, [router]);
  const handleRowClick = useCallback((id: number) => { router.push(`/drafts/${id}`); }, [router]);

  const paginationLabel = useMemo(() => {
    if (total === 0) return "No results";
    const start = (page - 1) * PAGE_SIZE + 1;
    const end   = Math.min(page * PAGE_SIZE, total);
    return `Showing ${start}${String.fromCharCode(8211)}${end} of ${total} results`;
  }, [page, total]);

  return (
    <div className="min-h-screen bg-zinc-50 p-6 dark:bg-zinc-950 dark:text-zinc-50">
      <div className="max-w-6xl mx-auto space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">Drafts</h1>
          <p className="text-sm text-zinc-500 mt-0.5">Browse, search and edit your content drafts.</p>
        </div>

        <div role="search" aria-label="Filter drafts" className="grid grid-cols-1 md:grid-cols-4 gap-4 p-4 bg-white rounded-xl shadow-sm border border-zinc-200 dark:bg-zinc-900 dark:border-zinc-800">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" aria-hidden="true" />
            <input
              type="search"
              id="search-input"
              placeholder="Search title or body..."
              aria-label="Search drafts"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:border-zinc-700"
            />
          </div>

          <select aria-label="Filter by status" value={status} onChange={handleStatusChange}
            className="w-full px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:border-zinc-700">
            <option value="">All Statuses</option>
            <option value="Draft">Draft</option>
            <option value="In Review">In Review</option>
            <option value="Approved">Approved</option>
            <option value="Published">Published</option>
          </select>

          <select aria-label="Filter by type" value={type} onChange={handleTypeChange}
            className="w-full px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:border-zinc-700">
            <option value="">All Types</option>
            <option value="social">Social</option>
            <option value="article">Article</option>
            <option value="caption">Caption</option>
          </select>

          <input type="text" aria-label="Filter by tag" placeholder="Filter by tag..." value={tag} onChange={handleTagChange}
            className="w-full px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:border-zinc-700" />
        </div>

        <div className={`bg-white rounded-xl shadow-sm border border-zinc-200 overflow-hidden dark:bg-zinc-900 dark:border-zinc-800 transition-opacity duration-200 ${isPending && !initialLoading ? "opacity-60 pointer-events-none" : "opacity-100"}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left" aria-label="Drafts" aria-busy={initialLoading}>
              <thead className="bg-zinc-50 text-zinc-600 font-medium border-b border-zinc-200 dark:bg-zinc-900 dark:border-zinc-800 dark:text-zinc-400">
                <tr>
                  <th scope="col" className="px-6 py-4">Title</th>
                  <th scope="col" className="px-6 py-4">Type</th>
                  <th scope="col" className="px-6 py-4">Status</th>
                  <th scope="col" className="px-6 py-4">Author</th>
                  <th scope="col" className="px-6 py-4">Version</th>
                  <th scope="col" className="px-6 py-4">Updated At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {initialLoading ? (
                  Array.from({ length: PAGE_SIZE }).map((_, i) => <SkeletonRow key={i} />)
                ) : drafts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-20 text-center">
                      <div className="flex flex-col items-center gap-3">
                        <div className="h-14 w-14 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center">
                          <Search className="h-6 w-6 text-zinc-400" aria-hidden="true" />
                        </div>
                        <p className="font-medium text-zinc-700 dark:text-zinc-300">No drafts found</p>
                        <p className="text-sm text-zinc-400">Try adjusting your search or filters.</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  drafts.map((draft) => (
                    <tr
                      key={draft.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Edit draft: ${draft.title}`}
                      onClick={() => handleRowClick(draft.id)}
                      onMouseEnter={() => handleRowHover(draft.id)}
                      onFocus={() => handleRowHover(draft.id)}
                      onKeyDown={(e) => e.key === "Enter" && handleRowClick(draft.id)}
                      className="hover:bg-zinc-50 cursor-pointer transition-colors dark:hover:bg-zinc-800/50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500"
                    >
                      <td className="px-6 py-4">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">{draft.title}</span>
                      </td>
                      <td className="px-6 py-4">
                        <span className="px-2 py-1 bg-blue-100 text-blue-700 rounded-full text-xs font-medium dark:bg-blue-900/30 dark:text-blue-400">{draft.type}</span>
                      </td>
                      <td className="px-6 py-4">
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${statusClass(draft.status)}`}>{draft.status}</span>
                      </td>
                      <td className="px-6 py-4">{draft.author}</td>
                      <td className="px-6 py-4 tabular-nums">v{draft.version}</td>
                      <td className="px-6 py-4 text-zinc-500 tabular-nums">{new Date(draft.updatedAt).toLocaleDateString()}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="px-6 py-4 border-t border-zinc-200 bg-zinc-50 flex items-center justify-between dark:bg-zinc-900 dark:border-zinc-800">
            <p className="text-sm text-zinc-500 dark:text-zinc-400" aria-live="polite">
              <span className="font-medium">{paginationLabel}</span>
            </p>
            <nav aria-label="Pagination" className="flex gap-2 items-center">
              <button onClick={handlePrev} disabled={page === 1 || isPending} aria-label="Previous page"
                className="p-2 rounded-lg border border-zinc-200 bg-white text-zinc-600 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-zinc-50 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-700">
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="px-3 text-sm font-medium tabular-nums" aria-current="page">{page} / {totalPages}</span>
              <button onClick={handleNext} disabled={page >= totalPages || isPending} aria-label="Next page"
                className="p-2 rounded-lg border border-zinc-200 bg-white text-zinc-600 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-zinc-50 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-700">
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </nav>
          </div>
        </div>
      </div>
    </div>
  );
}