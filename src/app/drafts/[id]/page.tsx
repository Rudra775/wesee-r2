"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  Save,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";

type Draft = {
  id: number;
  title: string;
  body: string;
  type: string;
  status: string;
  tags: string;
  version: number;
  updatedAt: string;
};

// ── Toast ─────────────────────────────────────────────────────────────────────
type ToastKind = "success" | "error";
interface ToastState { kind: ToastKind; msg: string; key: number }

function Toast({ toast, onDismiss }: { toast: ToastState; onDismiss: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 4000);
    return () => clearTimeout(t);
  }, [toast.key, onDismiss]);

  const isSuccess = toast.kind === "success";
  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`fixed bottom-6 right-6 z-50 flex items-start gap-3 px-4 py-3 rounded-xl shadow-lg border max-w-sm w-full animate-slide-in
        ${isSuccess
          ? "bg-green-50 border-green-200 text-green-800 dark:bg-green-950/50 dark:border-green-800 dark:text-green-300"
          : "bg-red-50 border-red-200 text-red-800 dark:bg-red-950/50 dark:border-red-800 dark:text-red-300"
        }`}
    >
      {isSuccess
        ? <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
        : <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
      }
      <span className="flex-1 text-sm font-medium">{toast.msg}</span>
      <button
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

export default function EditDraftPage({ params }: { params: Promise<{ id: string }> }) {
  const router   = useRouter();
  const { id }   = use(params);

  const [draft, setDraft]         = useState<Draft | null>(null);
  const [loading, setLoading]     = useState(true);
  const [isSaving, setIsSaving]   = useState(false);

  // Form state
  const [title, setTitle]   = useState("");
  const [body, setBody]     = useState("");
  const [type, setType]     = useState("");
  const [status, setStatus] = useState("");
  const [tags, setTags]     = useState("");

  // Toast
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastKey = useRef(0);
  const showToast = useCallback((kind: ToastKind, msg: string) => {
    setToast({ kind, msg, key: ++toastKey.current });
  }, []);

  // Conflict dialog
  const [showConflict, setShowConflict]   = useState(false);
  const [latestDraft, setLatestDraft]     = useState<Draft | null>(null);

  // Focus management: return focus to Save button after dismissing dialog
  const saveBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    async function fetchDraft() {
      try {
        const res = await fetch(`/api/drafts/${id}`);
        if (!res.ok) throw new Error("not found");
        const data: Draft = await res.json();
        setDraft(data);
        setTitle(data.title);
        setBody(data.body);
        setType(data.type);
        setStatus(data.status);
        setTags(data.tags);
      } catch {
        showToast("error", "Failed to load draft.");
      } finally {
        setLoading(false);
      }
    }
    fetchDraft();
  }, [id, showToast]);

  // ── Ctrl+S shortcut ────────────────────────────────────────────────────────
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        if (!isSaving && draft) saveBtnRef.current?.click();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isSaving, draft]);

  const handleSave = useCallback(async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!draft) return;

    setIsSaving(true);

    // Capture the current state before making any changes.
    // If the save fails for any reason, we restore from these snapshots
    // so the user ends up exactly where they started.
    const snapDraft = { ...draft };
    const snapForm  = { title, body, type, status, tags };

    // Apply the changes to the UI immediately without waiting for the server.
    // This makes the app feel instant. If the server rejects the save, we undo this.
    setDraft({ ...draft, title, body, type, status, tags, version: draft.version + 1, updatedAt: new Date().toISOString() });

    try {
      const res = await fetch(`/api/drafts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title, body, type, status, tags,
          // Send the version we originally loaded, not the optimistically incremented one.
          // The backend compares this against the stored version to detect concurrent edits.
          version: snapDraft.version,
        }),
      });

      // 409 means another client saved between when we loaded and when we tried to save.
      // Roll back the optimistic update and show the conflict dialog with the latest server state.
      if (res.status === 409) {
        // Rollback
        setDraft(snapDraft);
        setTitle(snapForm.title); setBody(snapForm.body);
        setType(snapForm.type);   setStatus(snapForm.status); setTags(snapForm.tags);
        const data = await res.json();
        setLatestDraft(data.latest);
        setShowConflict(true);
        return;
      }

      if (!res.ok) throw new Error("save failed");

      const updated: Draft = await res.json();
      setDraft(updated);
      showToast("success", "Draft saved successfully!");
    } catch {
      // Rollback
      setDraft(snapDraft);
      setTitle(snapForm.title); setBody(snapForm.body);
      setType(snapForm.type);   setStatus(snapForm.status); setTags(snapForm.tags);
      showToast("error", "Save failed. Changes rolled back.");
    } finally {
      setIsSaving(false);
    }
  }, [draft, id, title, body, type, status, tags, showToast]);

  const handleReloadLatest = useCallback(() => {
    if (!latestDraft) return;
    setDraft(latestDraft);
    setTitle(latestDraft.title); setBody(latestDraft.body);
    setType(latestDraft.type);   setStatus(latestDraft.status); setTags(latestDraft.tags);
    setLatestDraft(null);
    setShowConflict(false);
    saveBtnRef.current?.focus();
    showToast("success", "Loaded latest version. Review and save again.");
  }, [latestDraft, showToast]);

  const handleCloseConflict = useCallback(() => {
    setShowConflict(false);
    saveBtnRef.current?.focus();
  }, []);

  // ── Loading state ───────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-50 flex items-center justify-center dark:bg-zinc-950">
        <div className="flex flex-col items-center gap-3">
          {/* Skeleton form */}
          <div className="w-full max-w-3xl space-y-4 p-6 bg-white rounded-xl border border-zinc-200 dark:bg-zinc-900 dark:border-zinc-800">
            {[40, 20, 60, 100].map((h, i) => (
              <div key={i} className="h-3 bg-zinc-200 dark:bg-zinc-700 rounded animate-pulse" style={{ width: `${h}%` }} />
            ))}
            <div className="h-32 bg-zinc-200 dark:bg-zinc-700 rounded animate-pulse" />
          </div>
          <span className="text-sm text-zinc-400 flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading draft...
          </span>
        </div>
      </div>
    );
  }

  if (!draft) {
    return (
      <div className="min-h-screen bg-zinc-50 flex flex-col items-center justify-center gap-4 dark:bg-zinc-950 dark:text-zinc-50" role="alert">
        <AlertTriangle className="h-12 w-12 text-red-500" aria-hidden="true" />
        <h1 className="text-xl font-bold">Draft not found</h1>
        <p className="text-sm text-zinc-500">This draft may have been deleted or the ID is invalid.</p>
        <Link href="/" className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700">
          Back to list
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-50 p-6 dark:bg-zinc-950 dark:text-zinc-50">
      <div className="max-w-3xl mx-auto space-y-5">

        {/* Header */}
        <div className="flex items-center justify-between">
          <Link href="/" className="inline-flex items-center text-sm font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-300 transition-colors">
            <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
            Back to drafts
          </Link>
          <span className="text-xs text-zinc-400 dark:text-zinc-500 tabular-nums" aria-label={`Version ${draft.version}`}>
            v{draft.version} &bull; {new Date(draft.updatedAt).toLocaleString()}
          </span>
        </div>

        {/* Form */}
        <form
          onSubmit={handleSave}
          aria-label="Edit draft form"
          className="bg-white p-6 rounded-xl shadow-sm border border-zinc-200 space-y-5 dark:bg-zinc-900 dark:border-zinc-800 border-l-4 border-l-blue-500"
        >
          <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
            <h1 className="text-2xl font-bold tracking-tight">Edit Draft</h1>
            <span className="text-xs text-zinc-400" title="Save with Ctrl+S">Ctrl+S to save</span>
          </div>

          <div>
            <label htmlFor="draft-title" className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">Title</label>
            <input
              id="draft-title"
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-4 py-2 border border-zinc-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:border-zinc-700"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="draft-type" className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">Type</label>
              <select id="draft-type" value={type} onChange={(e) => setType(e.target.value)}
                className="w-full px-4 py-2 border border-zinc-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:border-zinc-700">
                <option value="social">Social</option>
                <option value="article">Article</option>
                <option value="caption">Caption</option>
              </select>
            </div>
            <div>
              <label htmlFor="draft-status" className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">Status</label>
              <select id="draft-status" value={status} onChange={(e) => setStatus(e.target.value)}
                className="w-full px-4 py-2 border border-zinc-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:border-zinc-700">
                <option value="Draft">Draft</option>
                <option value="In Review">In Review</option>
                <option value="Approved">Approved</option>
                <option value="Published">Published</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="draft-tags" className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Tags <span className="text-zinc-400 font-normal">(comma-separated)</span>
            </label>
            <input id="draft-tags" type="text" placeholder="e.g. promo,brand,evergreen" value={tags} onChange={(e) => setTags(e.target.value)}
              className="w-full px-4 py-2 border border-zinc-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:border-zinc-700" />
          </div>

          <div>
            <label htmlFor="draft-body" className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">Body</label>
            <textarea id="draft-body" required rows={8} value={body} onChange={(e) => setBody(e.target.value)}
              className="w-full px-4 py-2 border border-zinc-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:border-zinc-700 font-sans resize-y" />
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-zinc-100 dark:border-zinc-800">
            <button type="button" onClick={() => router.push("/")} disabled={isSaving}
              className="px-4 py-2 border border-zinc-200 text-zinc-700 rounded-lg text-sm font-medium hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
              Cancel
            </button>
            <button
              ref={saveBtnRef}
              type="submit"
              disabled={isSaving}
              aria-busy={isSaving}
              aria-label={isSaving ? "Saving..." : "Save Changes (Ctrl+S)"}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-70 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
              {isSaving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </div>

      {/* ── Version Conflict Modal ── */}
      {showConflict && latestDraft && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="conflict-title"
          aria-describedby="conflict-desc"
          className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
          onKeyDown={(e) => e.key === "Escape" && handleCloseConflict()}
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-2xl border border-zinc-200 space-y-5 dark:bg-zinc-900 dark:border-zinc-700">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-7 w-7 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 id="conflict-title" className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                  Someone updated this draft
                </h2>
                <p id="conflict-desc" className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                  Your changes were <span className="font-medium text-red-500">not saved</span>. Another user saved a newer version while you were editing.
                </p>
              </div>
            </div>

            <dl className="bg-zinc-50 rounded-lg border border-zinc-200 divide-y divide-zinc-200 text-sm dark:bg-zinc-800/50 dark:border-zinc-700 dark:divide-zinc-700">
              <div className="flex justify-between px-4 py-3">
                <dt className="text-zinc-500">Your version</dt>
                <dd className="font-semibold text-zinc-700 dark:text-zinc-200 tabular-nums">v{draft.version}</dd>
              </div>
              <div className="flex justify-between px-4 py-3">
                <dt className="text-zinc-500">Latest version</dt>
                <dd className="font-semibold text-amber-600 dark:text-amber-400 tabular-nums">v{latestDraft.version}</dd>
              </div>
            </dl>

            <p className="text-xs text-zinc-400 dark:text-zinc-500">
              Click <strong>Reload Latest</strong> to load the server version and re-apply your edits. Press <kbd className="px-1 py-0.5 bg-zinc-100 dark:bg-zinc-800 rounded text-xs font-mono">Esc</kbd> to cancel.
            </p>

            <div className="flex gap-3">
              <button onClick={handleCloseConflict} autoFocus
                className="flex-1 px-4 py-2 border border-zinc-200 text-zinc-700 rounded-lg text-sm font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-400">
                Cancel
              </button>
              <button onClick={handleReloadLatest}
                className="flex-1 inline-flex justify-center items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500">
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Reload Latest
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Toast notification ── */}
      {toast && <Toast toast={toast} onDismiss={() => setToast(null)} />}
    </div>
  );
}