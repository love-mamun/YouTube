import { useState, useEffect, useCallback, useMemo } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { Layout } from "@/components/layout";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Link2,
  Sparkles,
  Camera,
  Upload,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  XCircle,
  ExternalLink,
  AlertTriangle,
  Loader2,
  Settings as SettingsIcon,
  CalendarClock,
  Layers,
  Eye,
  ThumbsUp,
  MessageSquare,
  Youtube,
  Facebook,
  ShieldCheck,
} from "lucide-react";
import {
  AuthLoadingState,
  LockedWorkspaceState,
  useAuthStatus,
} from "@/lib/use-auth-status";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

interface ChannelOption {
  id: number;
  channelId: string | null;
  channelName: string;
  isDefault: boolean;
  isActive: boolean;
}

interface DirectPublishEntry {
  id: number;
  sourceUrl: string;
  sourceTitle: string | null;
  platforms: "youtube" | "facebook" | "both";
  youtubeChannelId: number | null;
  facebookChannelId: number | null;
  title: string;
  description: string | null;
  tags: string | null;
  hashtags: string | null;
  privacyStatus: "public" | "unlisted" | "private";
  thumbnailMode: "frame" | "upload" | "url" | "none";
  thumbnailOffsetSecs: number;
  thumbnailDataUrl: string | null;
  thumbnailSourceUrl: string | null;
  publishMode: "now" | "scheduled";
  scheduledAt: string | null;
  status: "queued" | "resolving" | "streaming" | "published" | "partial" | "failed" | "cancelled";
  stageLabel: string;
  progressPct: number;
  retryCount: number;
  maxRetries: number;
  activeProxyMasked: string | null;
  proxyHealthNote: string | null;
  errorMessage: string | null;
  youtubeVideoId: string | null;
  youtubeVideoUrl: string | null;
  facebookVideoId: string | null;
  facebookVideoUrl: string | null;
  youtubeViews: number | null;
  youtubeLikes: number | null;
  youtubeComments: number | null;
  facebookViews: number | null;
  facebookLikes: number | null;
  facebookComments: number | null;
  statsUpdatedAt: string | null;
  publishedAt: string | null;
  createdAt: string;
}

function getStatusAccent(status: DirectPublishEntry["status"]): { label: string; textClass: string } {
  switch (status) {
    case "published":
      return { label: "PUBLISHED", textClass: "text-emerald-400" };
    case "partial":
      return { label: "PARTIAL", textClass: "text-amber-400" };
    case "streaming":
    case "resolving":
      return { label: status.toUpperCase(), textClass: "text-primary" };
    case "failed":
      return { label: "FAILED", textClass: "text-red-400" };
    case "cancelled":
      return { label: "CANCELLED", textClass: "text-muted-foreground" };
    default:
      return { label: "QUEUED", textClass: "text-amber-300" };
  }
}

function formatDateCompact(val: string | null | undefined): string | null {
  if (!val) return null;
  const ts = Date.parse(val);
  if (!Number.isFinite(ts)) return null;
  return new Date(ts).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function parseClientUrlsPreview(rawText: string, startLocal: string, intervalMins: number) {
  const tokens = rawText
    .split(/[\r\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const valid: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    try {
      const u = new URL(t);
      if ((u.protocol === "https:" || u.protocol === "http:") && !seen.has(u.toString())) {
        seen.add(u.toString());
        valid.push(u.toString());
        if (valid.length >= 25) break;
      }
    } catch {
      /* ignore invalid lines until submitted */
    }
  }
  const parsedStart = startLocal ? Date.parse(startLocal) : NaN;
  const baseMs = Number.isFinite(parsedStart) ? parsedStart : Date.now() + 60_000;
  const stepMs = Math.max(5, intervalMins) * 60_000;
  return valid.map((url, idx) => ({
    url,
    scheduledIso: new Date(baseMs + idx * stepMs).toISOString(),
  }));
}

export default function DirectPublish() {
  const { authed, isLoading: authChecking } = useAuthStatus();
  const [locked, setLocked] = useState(false);

  const [entries, setEntries] = useState<DirectPublishEntry[]>([]);
  const [ytChannels, setYtChannels] = useState<ChannelOption[]>([]);
  const [fbPages, setFbPages] = useState<ChannelOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterTab, setFilterTab] = useState<"all" | "active" | "scheduled" | "published" | "failed">("all");

  // Composer mode
  const [composerMode, setComposerMode] = useState<"single" | "bulk">("single");
  const [platforms, setPlatforms] = useState<"both" | "youtube" | "facebook">("both");
  const [youtubeChannelId, setYoutubeChannelId] = useState("");
  const [facebookChannelId, setFacebookChannelId] = useState("");

  // Single URL & Metadata
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceTitle, setSourceTitle] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [hashtags, setHashtags] = useState("");
  const [privacyStatus, setPrivacyStatus] = useState<"public" | "unlisted" | "private">("public");

  // Thumbnail controls
  const [thumbnailMode, setThumbnailMode] = useState<"frame" | "upload" | "url" | "none">("frame");
  const [thumbnailOffsetSecs, setThumbnailOffsetSecs] = useState(10);
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState<string | null>(null);
  const [thumbnailSourceUrl, setThumbnailSourceUrl] = useState("");

  // Schedule controls
  const [publishMode, setPublishMode] = useState<"now" | "scheduled">("now");
  const [scheduledAt, setScheduledAt] = useState("");

  // Bulk batch controls
  const [bulkUrlsText, setBulkUrlsText] = useState("");
  const [bulkTitlePrefix, setBulkTitlePrefix] = useState("");
  const [bulkStartAt, setBulkStartAt] = useState("");
  const [bulkIntervalMinutes, setBulkIntervalMinutes] = useState(60);

  // Action states
  const [autofilling, setAutofilling] = useState(false);
  const [capturingFrame, setCapturingFrame] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formInfo, setFormInfo] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Record<number, string>>({});
  const [rowNotice, setRowNotice] = useState<Record<number, string>>({});

  const loadWorkspace = useCallback(async () => {
    try {
      const [listRes, ytRes, fbRes] = await Promise.all([
        fetch(`${BASE}/api/direct-publishes`, { credentials: "include" }),
        fetch(`${BASE}/api/auth/youtube/channels`, { credentials: "include" }),
        fetch(`${BASE}/api/auth/facebook/pages`, { credentials: "include" }),
      ]);

      if (listRes.status === 401 || ytRes.status === 401 || fbRes.status === 401) {
        setLocked(true);
        setLoading(false);
        return;
      }
      setLocked(false);

      if (listRes.ok) {
        const listData = (await listRes.json()) as DirectPublishEntry[];
        setEntries(Array.isArray(listData) ? listData : []);
      }
      if (ytRes.ok) {
        const ytData = (await ytRes.json()) as ChannelOption[];
        setYtChannels(Array.isArray(ytData) ? ytData : []);
        if (Array.isArray(ytData) && ytData.length > 0) {
          const def = ytData.find((c) => c.isDefault) ?? ytData[0];
          if (def) setYoutubeChannelId((prev) => prev || String(def.id));
        }
      }
      if (fbRes.ok) {
        const fbData = (await fbRes.json()) as ChannelOption[];
        setFbPages(Array.isArray(fbData) ? fbData : []);
        if (Array.isArray(fbData) && fbData.length > 0) {
          const def = fbData.find((c) => c.isDefault) ?? fbData[0];
          if (def) setFacebookChannelId((prev) => prev || String(def.id));
        }
      }
    } catch {
      /* ignore transient fetch issues */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authed) return;
    void loadWorkspace();
  }, [authed, loadWorkspace]);

  // Poll actively streaming or queued items every 3s
  useEffect(() => {
    if (!authed || locked) return;
    const hasActive = entries.some(
      (e) => e.status === "resolving" || e.status === "streaming" || (e.status === "queued" && e.publishMode === "now")
    );
    if (!hasActive) return;
    const timer = setInterval(() => {
      void loadWorkspace();
    }, 3000);
    return () => clearInterval(timer);
  }, [authed, locked, entries, loadWorkspace]);

  const bulkSlotsPreview = useMemo(
    () => parseClientUrlsPreview(bulkUrlsText, bulkStartAt, bulkIntervalMinutes),
    [bulkUrlsText, bulkStartAt, bulkIntervalMinutes]
  );

  const filteredEntries = useMemo(() => {
    return entries.filter((item) => {
      if (filterTab === "all") return true;
      if (filterTab === "active") {
        return item.status === "resolving" || item.status === "streaming" || (item.status === "queued" && item.publishMode === "now");
      }
      if (filterTab === "scheduled") {
        return item.status === "queued" && item.publishMode === "scheduled";
      }
      if (filterTab === "published") {
        return item.status === "published" || item.status === "partial";
      }
      return item.status === "failed" || item.status === "cancelled";
    });
  }, [entries, filterTab]);

  const handleAiAutofill = async () => {
    if (!sourceUrl.trim()) {
      setFormError("Paste a video URL first before running AI Auto-Fill.");
      return;
    }
    setAutofilling(true);
    setFormError(null);
    setFormInfo(null);
    try {
      const res = await fetch(`${BASE}/api/direct-publishes/autofill`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sourceUrl: sourceUrl.trim(),
          platforms,
          contextHint: title.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        sourceTitle?: string;
        activeProxyMasked?: string;
        ai?: { title?: string; description?: string; tags?: string; hashtags?: string };
        error?: string;
      };
      if (!res.ok) {
        setFormError(data.error || `AI Auto-Fill failed (${res.status})`);
        return;
      }
      if (data.sourceTitle) setSourceTitle(data.sourceTitle);
      if (data.ai?.title) setTitle(data.ai.title);
      if (data.ai?.description) setDescription(data.ai.description);
      if (data.ai?.tags) setTags(data.ai.tags);
      if (data.ai?.hashtags) setHashtags(data.ai.hashtags);
      setFormInfo(
        `AI metadata populated via ${data.activeProxyMasked || "Direct Connection"}.`
      );
    } catch {
      setFormError("Network error calling AI Auto-Fill.");
    } finally {
      setAutofilling(false);
    }
  };

  const handleCaptureFramePreview = async () => {
    if (!sourceUrl.trim()) {
      setFormError("Paste a video URL first to capture a thumbnail frame.");
      return;
    }
    setCapturingFrame(true);
    setFormError(null);
    setFormInfo(null);
    try {
      const res = await fetch(`${BASE}/api/direct-publishes/capture-frame`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sourceUrl: sourceUrl.trim(),
          offsetSecs: thumbnailOffsetSecs,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        thumbnailDataUrl?: string;
        bytes?: number;
        error?: string;
      };
      if (!res.ok || !data.thumbnailDataUrl) {
        setFormError(data.error || `Frame capture failed (${res.status})`);
        return;
      }
      setThumbnailMode("frame");
      setThumbnailDataUrl(data.thumbnailDataUrl);
      setFormInfo(
        `Captured 1280x720 frame (${Math.round((data.bytes ?? 0) / 1024)} KB JPEG).`
      );
    } catch {
      setFormError("Network error capturing thumbnail frame.");
    } finally {
      setCapturingFrame(false);
    }
  };

  const handleThumbnailFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    if (file.size > 2 * 1024 * 1024) {
      setFormError("Custom thumbnail file must be 2 MB or smaller for YouTube.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setThumbnailMode("upload");
        setThumbnailDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormInfo(null);

    if (!sourceUrl.trim()) {
      setFormError("Video URL is required.");
      return;
    }
    if (!title.trim()) {
      setFormError("Video Title is required (or click AI Auto-Fill).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${BASE}/api/direct-publishes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sourceUrl: sourceUrl.trim(),
          sourceTitle,
          platforms,
          youtubeChannelId: youtubeChannelId ? Number(youtubeChannelId) : null,
          facebookChannelId: facebookChannelId ? Number(facebookChannelId) : null,
          title: title.trim(),
          description: description.trim() || null,
          tags: tags.trim() || null,
          hashtags: hashtags.trim() || null,
          privacyStatus,
          thumbnailMode,
          thumbnailOffsetSecs,
          thumbnailDataUrl: thumbnailMode === "frame" || thumbnailMode === "upload" ? thumbnailDataUrl : null,
          thumbnailSourceUrl: thumbnailMode === "url" ? thumbnailSourceUrl.trim() || null : null,
          publishMode,
          scheduledAt: publishMode === "scheduled" && scheduledAt ? new Date(scheduledAt).toISOString() : null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFormError(data.error || `Queue request failed (${res.status})`);
        return;
      }
      setSourceUrl("");
      setSourceTitle(null);
      setTitle("");
      setDescription("");
      setTags("");
      setHashtags("");
      setThumbnailDataUrl(null);
      setThumbnailSourceUrl("");
      setFormInfo(
        publishMode === "scheduled"
          ? "Direct URL scheduled in publish queue."
          : "Streaming started cleanly in zero-disk queue."
      );
      await loadWorkspace();
    } catch {
      setFormError("Network error submitting direct URL upload.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormInfo(null);

    if (bulkSlotsPreview.length === 0) {
      setFormError("Paste at least one valid https:// or http:// video URL.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${BASE}/api/direct-publishes/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          urlsText: bulkUrlsText,
          platforms,
          youtubeChannelId: youtubeChannelId ? Number(youtubeChannelId) : null,
          facebookChannelId: facebookChannelId ? Number(facebookChannelId) : null,
          titlePrefix: bulkTitlePrefix.trim() || null,
          description: description.trim() || null,
          tags: tags.trim() || null,
          hashtags: hashtags.trim() || null,
          privacyStatus,
          thumbnailMode: thumbnailMode === "none" ? "none" : "frame",
          thumbnailOffsetSecs,
          startAt: bulkStartAt ? new Date(bulkStartAt).toISOString() : null,
          intervalMinutes: bulkIntervalMinutes,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { count?: number; error?: string };
      if (!res.ok) {
        setFormError(data.error || `Bulk scheduling failed (${res.status})`);
        return;
      }
      setBulkUrlsText("");
      setFormInfo(`Scheduled ${data.count ?? bulkSlotsPreview.length} direct URL uploads cleanly.`);
      await loadWorkspace();
    } catch {
      setFormError("Network error scheduling bulk URL batch.");
    } finally {
      setSubmitting(false);
    }
  };

  const runItemAction = async (
    id: number,
    action: "retry" | "cancel" | "sync-stats" | "delete"
  ) => {
    setBusyIds((prev) => ({ ...prev, [id]: action }));
    setRowNotice((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const url =
        action === "delete"
          ? `${BASE}/api/direct-publishes/${id}`
          : `${BASE}/api/direct-publishes/${id}/${action}`;
      const res = await fetch(url, {
        method: action === "delete" ? "DELETE" : "POST",
        credentials: "include",
      });
      if (!res.ok && res.status !== 204) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setRowNotice((prev) => ({
          ...prev,
          [id]: data.error || `Action failed (${res.status})`,
        }));
        return;
      }
      await loadWorkspace();
    } catch {
      setRowNotice((prev) => ({
        ...prev,
        [id]: "Network error communicating with server.",
      }));
    } finally {
      setBusyIds((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  if (authChecking) {
    return <AuthLoadingState />;
  }

  if (!authed || locked) {
    return (
      <LockedWorkspaceState
        title="Workspace Locked"
        description="Unlock N3XUS in Settings to stream Direct Video URLs to YouTube and Facebook."
      />
    );
  }

  return (
    <Layout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="space-y-6"
      >
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-display font-bold tracking-tight text-foreground">
              Direct URL Cross-Publisher
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Zero-disk streaming from remote URLs straight to YouTube and Facebook Pages with AI metadata, thumbnails, and live stats.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link href="/settings">
              <Button
                variant="outline"
                size="sm"
                className="min-h-[40px] gap-1.5 text-xs border-border bg-card hover:bg-muted whitespace-nowrap shrink-0"
              >
                <SettingsIcon className="w-3.5 h-3.5" />
                Channels &amp; Proxies
              </Button>
            </Link>
          </div>
        </div>

        {/* 2-Column Workspace: Composer (Left) · Transfer Health & Stats Feed (Right) */}
        <div className="grid grid-cols-1 xl:grid-cols-[460px_1fr] gap-6 items-start">
          {/* Composer Card */}
          <Card className="p-5 border-border bg-card space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-border">
              <div className="flex items-center gap-2 min-w-0">
                <Link2 className="w-4 h-4 text-primary shrink-0" />
                <h2 className="text-base font-display font-semibold text-foreground whitespace-nowrap">
                  Upload Composer
                </h2>
              </div>

              <div className="inline-flex self-start sm:self-auto rounded-md border border-border bg-muted/35 p-0.5">
                {(
                  [
                    { id: "single", label: "Single URL" },
                    { id: "bulk", label: "Bulk Multi-URL" },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      setComposerMode(mode.id);
                      setFormError(null);
                      setFormInfo(null);
                    }}
                    className={`px-2.5 min-h-[32px] rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      composerMode === mode.id
                        ? "bg-card text-foreground shadow-sm border border-border/80"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {ytChannels.length === 0 && fbPages.length === 0 && !loading && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/8 p-3.5 space-y-2 text-xs">
                <div className="flex items-start gap-2 text-amber-300">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Connect a YouTube channel or Facebook Page in Settings before publishing.
                  </span>
                </div>
                <Link href="/settings">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 text-xs border-amber-500/40 text-amber-200 hover:bg-amber-500/15"
                  >
                    Connect Accounts
                  </Button>
                </Link>
              </div>
            )}

            <form
              onSubmit={composerMode === "single" ? handleSingleSubmit : handleBulkSubmit}
              className="space-y-4"
            >
              {/* Target Platforms */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">
                  Target Platforms
                </Label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: "both", label: "YT + Facebook" },
                      { id: "youtube", label: "YouTube" },
                      { id: "facebook", label: "Facebook" },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPlatforms(p.id)}
                      className={`min-h-[40px] min-w-0 px-2.5 rounded-md border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                        p.id === "both" ? "col-span-2 sm:col-span-1" : ""
                      } ${
                        platforms === p.id
                          ? "border-primary bg-primary/12 text-primary"
                          : "border-border bg-muted/25 text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {p.id !== "facebook" && <Youtube className="w-3.5 h-3.5 shrink-0" />}
                      {p.id !== "youtube" && <Facebook className="w-3.5 h-3.5 shrink-0" />}
                      <span>{p.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Channel & Page Pickers */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {platforms !== "facebook" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-muted-foreground">
                        YouTube Channel
                      </Label>
                      <select
                        value={youtubeChannelId}
                        onChange={(e) => setYoutubeChannelId(e.target.value)}
                        className="w-full min-h-[42px] rounded-md border border-border bg-muted/40 px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        {ytChannels.length === 0 ? (
                          <option value="">Default / Not connected</option>
                        ) : (
                          ytChannels.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.channelName}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}

                  {platforms !== "youtube" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-muted-foreground">
                        Facebook Page
                      </Label>
                      <select
                        value={facebookChannelId}
                        onChange={(e) => setFacebookChannelId(e.target.value)}
                        className="w-full min-h-[42px] rounded-md border border-border bg-muted/40 px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        {fbPages.length === 0 ? (
                          <option value="">Default / Not connected</option>
                        ) : (
                          fbPages.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.channelName}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}
              </div>

              {/* Source URL Input (Single vs Bulk) */}
              {composerMode === "single" ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-medium text-muted-foreground">
                      Direct Video URL
                    </Label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleAiAutofill}
                      disabled={autofilling || !sourceUrl.trim()}
                      className="min-h-[32px] px-2.5 text-xs gap-1 border-primary/35 text-primary hover:bg-primary/10 whitespace-nowrap shrink-0"
                    >
                      {autofilling ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {autofilling ? "Analyzing…" : "AI Auto-Fill"}
                    </Button>
                  </div>
                  <Input
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://cdn.example.com/video.mp4 or social video URL"
                    className="min-h-[42px] font-mono text-xs bg-muted/40 border-border"
                    required
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-medium text-muted-foreground">
                      Bulk Video URLs (one per line, max 25)
                    </Label>
                    <span className="text-xs font-mono text-primary tabular-nums">
                      {bulkSlotsPreview.length} valid URLs
                    </span>
                  </div>
                  <Textarea
                    value={bulkUrlsText}
                    onChange={(e) => setBulkUrlsText(e.target.value)}
                    rows={4}
                    placeholder={"https://cdn.example.com/clip-1.mp4\nhttps://cdn.example.com/clip-2.mp4"}
                    className="font-mono text-xs bg-muted/40 border-border resize-y"
                    required
                  />
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-muted-foreground">
                      Optional Title Prefix
                    </Label>
                    <Input
                      value={bulkTitlePrefix}
                      onChange={(e) => setBulkTitlePrefix(e.target.value)}
                      placeholder="e.g. Daily Highlights"
                      maxLength={60}
                      className="min-h-[40px] text-xs bg-muted/40 border-border"
                    />
                  </div>
                </div>
              )}

              {/* Metadata Fields: Title, Description, Tags, Hashtags */}
              {composerMode === "single" && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <Label className="font-medium text-muted-foreground">
                      Video Title
                    </Label>
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {title.length}/100
                    </span>
                  </div>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Compelling title for YouTube and Facebook"
                    maxLength={100}
                    className="min-h-[42px] text-sm bg-muted/40 border-border"
                    required
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">
                  Description {composerMode === "bulk" ? "(applied to all items)" : ""}
                </Label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  maxLength={5000}
                  placeholder="Write description, timestamps, or call to action…"
                  className="text-xs bg-muted/40 border-border resize-y"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Tags (comma separated)
                  </Label>
                  <Input
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    placeholder="viral, tutorial, 4k, highlights"
                    className="min-h-[40px] text-xs bg-muted/40 border-border"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Hashtags
                  </Label>
                  <Input
                    value={hashtags}
                    onChange={(e) => setHashtags(e.target.value)}
                    placeholder="#trending #video #creator"
                    className="min-h-[40px] text-xs bg-muted/40 border-border"
                  />
                </div>
              </div>

              {/* Privacy & Thumbnail Studio */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    YouTube Privacy
                  </Label>
                  <select
                    value={privacyStatus}
                    onChange={(e) =>
                      setPrivacyStatus(e.target.value as "public" | "unlisted" | "private")
                    }
                    className="w-full min-h-[42px] rounded-md border border-border bg-muted/40 px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <option value="public">Public</option>
                    <option value="unlisted">Unlisted</option>
                    <option value="private">Private</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Thumbnail Mode
                  </Label>
                  <select
                    value={composerMode === "bulk" && (thumbnailMode === "upload" || thumbnailMode === "url") ? "frame" : thumbnailMode}
                    onChange={(e) =>
                      setThumbnailMode(
                        e.target.value as "frame" | "upload" | "url" | "none"
                      )
                    }
                    className="w-full min-h-[42px] rounded-md border border-border bg-muted/40 px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <option value="frame">Auto-Capture Frame</option>
                    {composerMode === "single" && (
                      <option value="upload">Upload Custom Image</option>
                    )}
                    {composerMode === "single" && (
                      <option value="url">Image URL</option>
                    )}
                    <option value="none">No Custom Thumbnail</option>
                  </select>
                </div>
              </div>

              {/* Thumbnail Sub-controls */}
              {thumbnailMode === "frame" && (
                <div className="space-y-2.5 pt-2 border-t border-border">
                  <div className="flex items-center gap-2">
                    <Label className="text-xs font-medium text-muted-foreground shrink-0">
                      Capture At
                    </Label>
                    <select
                      value={String(thumbnailOffsetSecs)}
                      onChange={(e) => setThumbnailOffsetSecs(Number(e.target.value))}
                      className="flex-1 min-h-[38px] rounded-md border border-border bg-muted/40 px-2.5 text-xs font-mono text-foreground"
                    >
                      <option value="5">00:05 (5s)</option>
                      <option value="10">00:10 (10s)</option>
                      <option value="30">00:30 (30s)</option>
                      <option value="60">01:00 (60s)</option>
                    </select>
                    {composerMode === "single" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleCaptureFramePreview}
                        disabled={capturingFrame || !sourceUrl.trim()}
                        className="min-h-[38px] px-3 text-xs gap-1.5 border-border whitespace-nowrap shrink-0"
                      >
                        {capturingFrame ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Camera className="w-3.5 h-3.5 text-primary" />
                        )}
                        Preview Frame
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {composerMode === "single" && thumbnailMode === "upload" && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <label className="flex items-center justify-center gap-2 border border-dashed border-border rounded-md px-3 py-3 text-xs text-muted-foreground hover:border-primary/50 hover:text-foreground cursor-pointer transition-colors">
                    <Upload className="w-4 h-4 text-primary" />
                    <span>Choose JPEG, PNG, or WebP (max 2 MB)</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleThumbnailFileChange}
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              {composerMode === "single" && thumbnailMode === "url" && (
                <div className="space-y-1.5 pt-2 border-t border-border">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Thumbnail Image URL
                  </Label>
                  <Input
                    value={thumbnailSourceUrl}
                    onChange={(e) => setThumbnailSourceUrl(e.target.value)}
                    placeholder="https://cdn.example.com/thumb.jpg"
                    className="min-h-[40px] font-mono text-xs bg-muted/40 border-border"
                  />
                </div>
              )}

              {composerMode === "single" &&
                ((thumbnailMode === "frame" || thumbnailMode === "upload") && thumbnailDataUrl) && (
                  <div className="relative aspect-video w-full rounded-md overflow-hidden border border-border bg-black/40">
                    <img
                      src={thumbnailDataUrl}
                      alt="Selected video thumbnail preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

              {composerMode === "single" && thumbnailMode === "url" && thumbnailSourceUrl.trim() && (
                <div className="relative aspect-video w-full rounded-md overflow-hidden border border-border bg-black/40">
                  <img
                    src={thumbnailSourceUrl.trim()}
                    alt="Thumbnail URL preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              {/* Scheduling Controls */}
              {composerMode === "single" ? (
                <div className="space-y-2.5 pt-2 border-t border-border">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPublishMode("now")}
                      className={`min-h-[38px] rounded-md border text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
                        publishMode === "now"
                          ? "border-primary bg-primary/12 text-primary"
                          : "border-border bg-muted/25 text-muted-foreground"
                      }`}
                    >
                      <Play className="w-3.5 h-3.5" />
                      Stream Now
                    </button>
                    <button
                      type="button"
                      onClick={() => setPublishMode("scheduled")}
                      className={`min-h-[38px] rounded-md border text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
                        publishMode === "scheduled"
                          ? "border-primary bg-primary/12 text-primary"
                          : "border-border bg-muted/25 text-muted-foreground"
                      }`}
                    >
                      <CalendarClock className="w-3.5 h-3.5" />
                      Schedule Slot
                    </button>
                  </div>

                  {publishMode === "scheduled" && (
                    <Input
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="min-h-[40px] font-mono text-xs bg-muted/40 border-border"
                      required
                    />
                  )}
                </div>
              ) : (
                <div className="space-y-3 pt-2 border-t border-border">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-muted-foreground">
                        First Publish Slot
                      </Label>
                      <Input
                        type="datetime-local"
                        value={bulkStartAt}
                        onChange={(e) => setBulkStartAt(e.target.value)}
                        className="min-h-[40px] font-mono text-xs bg-muted/40 border-border"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-muted-foreground">
                        Stagger Interval
                      </Label>
                      <select
                        value={String(bulkIntervalMinutes)}
                        onChange={(e) => setBulkIntervalMinutes(Number(e.target.value))}
                        className="w-full min-h-[40px] rounded-md border border-border bg-muted/40 px-2.5 text-xs text-foreground"
                      >
                        <option value="30">Every 30 min</option>
                        <option value="60">Every 1 hour</option>
                        <option value="120">Every 2 hours</option>
                        <option value="360">Every 6 hours</option>
                        <option value="720">Every 12 hours</option>
                        <option value="1440">Every 24 hours</option>
                      </select>
                    </div>
                  </div>

                  {bulkSlotsPreview.length > 0 && (
                    <div className="rounded-md border border-border bg-muted/20 p-2.5 max-h-32 overflow-y-auto space-y-1 text-[11px] font-mono tabular-nums">
                      {bulkSlotsPreview.slice(0, 5).map((slot, i) => (
                        <div key={slot.url} className="flex items-center justify-between gap-2 text-muted-foreground">
                          <span className="truncate text-foreground">
                            {i + 1}. {slot.url.replace(/^https?:\/\//i, "")}
                          </span>
                          <span className="shrink-0">
                            {formatDateCompact(slot.scheduledIso)}
                          </span>
                        </div>
                      ))}
                      {bulkSlotsPreview.length > 5 && (
                        <p className="text-muted-foreground">
                          + {bulkSlotsPreview.length - 5} more scheduled slots
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {formError && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {formInfo && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{formInfo}</span>
                </div>
              )}

              <Button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] text-sm font-medium gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : composerMode === "bulk" ? (
                  <Layers className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                {submitting
                  ? "Queueing Stream…"
                  : composerMode === "bulk"
                  ? `Schedule ${bulkSlotsPreview.length || ""} Direct URLs`
                  : publishMode === "scheduled"
                  ? "Schedule Direct URL Upload"
                  : "Stream & Publish Now"}
              </Button>
            </form>
          </Card>

          {/* Right Column: Live Transfer Health Monitor & Analytics Feed */}
          <Card className="p-5 border-border bg-card space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">
                  Transfer Health &amp; Analytics Queue
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Zero-disk stream stages, automatic multi-proxy failover telemetry, and live YouTube/Facebook views &amp; likes.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadWorkspace()}
                className="min-h-[36px] text-xs gap-1.5 border-border whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </Button>
            </div>

            {/* Segmented Filter Bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "active", label: "Streaming" },
                  { id: "scheduled", label: "Scheduled" },
                  { id: "published", label: "Published" },
                  { id: "failed", label: "Failed" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-3 min-h-[34px] rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filterTab === tab.id
                      ? "bg-primary/12 text-primary border border-primary/35"
                      : "bg-muted/25 text-muted-foreground border border-border hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                Loading direct upload queue…
              </div>
            ) : filteredEntries.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Link2 className="w-7 h-7 text-muted-foreground/60 mx-auto" />
                <p className="text-sm font-medium text-foreground">
                  No direct URL uploads in this view
                </p>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  Paste any direct video link on the left, customize Title, Description, Tags, and Thumbnail, and stream straight to YouTube and Facebook without saving to disk.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {filteredEntries.map((item) => {
                  const accent = getStatusAccent(item.status);
                  const busy = busyIds[item.id];
                  const isActive = item.status === "resolving" || item.status === "streaming";
                  const canRetry =
                    item.status === "failed" ||
                    item.status === "partial" ||
                    item.status === "cancelled";
                  const isPublished = item.status === "published" || item.status === "partial";
                  const thumbSrc =
                    item.thumbnailDataUrl ||
                    (item.thumbnailMode === "url" ? item.thumbnailSourceUrl : null);

                  return (
                    <div key={item.id} className="py-4 first:pt-1 last:pb-1 space-y-3">
                      <div className="space-y-2.5">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-28 sm:w-32 aspect-video rounded-md overflow-hidden bg-muted/45 border border-border shrink-0 flex items-center justify-center">
                            {thumbSrc ? (
                              <img
                                src={thumbSrc}
                                alt={`${item.title} thumbnail`}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Camera className="w-4 h-4 text-muted-foreground/60" />
                            )}
                          </div>

                          <div className="min-w-0 space-y-1 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span
                                className={`text-xs font-mono font-semibold tracking-wider shrink-0 ${accent.textClass}`}
                              >
                                {accent.label}
                              </span>
                              <span className="text-muted-foreground text-xs" aria-hidden="true">
                                ·
                              </span>
                              <h3 className="text-sm sm:text-base font-medium text-foreground truncate min-w-0">
                                {item.title}
                              </h3>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-muted-foreground tabular-nums">
                              <span>
                                {item.platforms === "both"
                                  ? "YouTube + Facebook"
                                  : item.platforms === "youtube"
                                  ? "YouTube"
                                  : "Facebook"}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{item.privacyStatus}</span>
                              {item.scheduledAt && item.status === "queued" && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-300">
                                    Slot {formatDateCompact(item.scheduledAt)}
                                  </span>
                                </>
                              )}
                              {item.retryCount > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    Retry {item.retryCount}/{item.maxRetries}
                                  </span>
                                </>
                              )}
                            </div>

                            <p className="text-[11px] font-mono text-muted-foreground truncate">
                              {item.sourceUrl}
                            </p>
                          </div>
                        </div>

                        {/* Action Toolbar */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isActive && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={Boolean(busy)}
                              onClick={() => void runItemAction(item.id, "cancel")}
                              className="min-h-[34px] text-xs gap-1 border-border whitespace-nowrap shrink-0"
                            >
                              <XCircle className="w-3.5 h-3.5 text-amber-400" />
                              Cancel
                            </Button>
                          )}

                          {canRetry && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={Boolean(busy)}
                              onClick={() => void runItemAction(item.id, "retry")}
                              className="min-h-[34px] text-xs gap-1 border-primary/40 text-primary hover:bg-primary/10 whitespace-nowrap shrink-0"
                            >
                              {busy === "retry" ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="w-3.5 h-3.5" />
                              )}
                              Retry Next Proxy
                            </Button>
                          )}

                          {isPublished && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={Boolean(busy)}
                              onClick={() => void runItemAction(item.id, "sync-stats")}
                              className="min-h-[34px] text-xs gap-1 border-border whitespace-nowrap shrink-0"
                            >
                              {busy === "sync-stats" ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3.5 h-3.5" />
                              )}
                              Sync Stats
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={Boolean(busy)}
                            onClick={() => void runItemAction(item.id, "delete")}
                            aria-label="Delete upload item"
                            className="min-h-[34px] px-2.5 text-xs text-muted-foreground hover:text-destructive shrink-0"
                          >
                            {busy === "delete" ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </Button>
                        </div>
                      </div>

                      {/* Stage & Proxy Telemetry Bar */}
                      <div className="space-y-1.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                          <span className="text-foreground">
                            {item.stageLabel}
                            {item.activeProxyMasked ? ` · Proxy: ${item.activeProxyMasked}` : ""}
                          </span>
                          <span className="text-muted-foreground">{item.progressPct}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                          <div
                            className={`h-full transition-all duration-300 ${
                              item.status === "failed"
                                ? "bg-red-500"
                                : item.status === "published"
                                ? "bg-emerald-500"
                                : "bg-primary"
                            }`}
                            style={{ width: `${Math.max(4, Math.min(100, item.progressPct))}%` }}
                          />
                        </div>
                        {item.proxyHealthNote && (
                          <p className="text-[11px] font-mono text-muted-foreground">
                            {item.proxyHealthNote}
                          </p>
                        )}
                      </div>

                      {/* Post-Upload Platform Watch Links & Live Views / Likes Metrics */}
                      {(item.youtubeVideoUrl || item.facebookVideoUrl) && (
                        <div className="pt-2 border-t border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono tabular-nums">
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            {item.youtubeVideoUrl && (
                              <div className="flex items-center gap-2">
                                <a
                                  href={item.youtubeVideoUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-red-400 hover:underline"
                                >
                                  YouTube <ExternalLink className="w-3 h-3" />
                                </a>
                                <span className="inline-flex items-center gap-1 text-foreground">
                                  <Eye className="w-3 h-3 text-muted-foreground" />
                                  {(item.youtubeViews ?? 0).toLocaleString()}
                                </span>
                                <span className="inline-flex items-center gap-1 text-foreground">
                                  <ThumbsUp className="w-3 h-3 text-muted-foreground" />
                                  {(item.youtubeLikes ?? 0).toLocaleString()}
                                </span>
                                <span className="inline-flex items-center gap-1 text-foreground">
                                  <MessageSquare className="w-3 h-3 text-muted-foreground" />
                                  {(item.youtubeComments ?? 0).toLocaleString()}
                                </span>
                              </div>
                            )}

                            {item.facebookVideoUrl && (
                              <div className="flex items-center gap-2">
                                <a
                                  href={item.facebookVideoUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                                >
                                  Facebook <ExternalLink className="w-3 h-3" />
                                </a>
                                <span className="inline-flex items-center gap-1 text-foreground">
                                  <Eye className="w-3 h-3 text-muted-foreground" />
                                  {(item.facebookViews ?? 0).toLocaleString()}
                                </span>
                                <span className="inline-flex items-center gap-1 text-foreground">
                                  <ThumbsUp className="w-3 h-3 text-muted-foreground" />
                                  {(item.facebookLikes ?? 0).toLocaleString()}
                                </span>
                                <span className="inline-flex items-center gap-1 text-foreground">
                                  <MessageSquare className="w-3 h-3 text-muted-foreground" />
                                  {(item.facebookComments ?? 0).toLocaleString()}
                                </span>
                              </div>
                            )}
                          </div>

                          {item.statsUpdatedAt && (
                            <span className="text-[11px] text-muted-foreground shrink-0">
                              Synced {formatDateCompact(item.statsUpdatedAt)}
                            </span>
                          )}
                        </div>
                      )}

                      {(item.errorMessage || rowNotice[item.id]) && (
                        <div className="rounded-md bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-300 flex items-start gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                          <span className="break-words">
                            {rowNotice[item.id] ?? item.errorMessage}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </motion.div>
    </Layout>
  );
}
