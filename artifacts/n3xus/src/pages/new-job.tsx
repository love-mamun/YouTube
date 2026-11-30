import { useLocation, Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { useCreateJob, useListJobs, getListJobsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Layout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  Play,
  Youtube,
  Facebook,
  Clock,
  Zap,
  Hand,
  Loader2,
  Clapperboard,
  AlertCircle,
  Plus,
  X,
  CheckCircle2,
  Video,
  ListPlus,
  BookmarkPlus,
  Sparkles,
  Cloud,
} from "lucide-react";
import {
  BUILTIN_NORMAL_PRESETS,
  METADATA_MODE_OPTIONS,
  formatDurationCompact,
  loadCustomNormalPresets,
  normalizeClientVideoUrlKey,
  saveCustomNormalPresets,
  type MetadataMode,
  type NormalPreset,
} from "@/lib/mission-utils";
import {
  AuthLoadingState,
  LockedWorkspaceState,
  useAuthStatus,
} from "@/lib/use-auth-status";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

interface PlaylistEntry {
  url: string;
  title: string;
  durationSecs: number | null;
}

const QUALITY_OPTIONS = [
  { value: "none", label: "No Download", desc: "Metadata & AI copy only", tag: "Fastest" },
  { value: "360p", label: "360p SD", desc: "Compact file size", tag: null },
  { value: "480p", label: "480p SD+", desc: "Standard definition", tag: null },
  { value: "720p", label: "720p HD", desc: "Balanced HD stream", tag: "Recommended" },
  { value: "1080p", label: "1080p Full HD", desc: "Crisp full HD stream", tag: null },
  { value: "1440p", label: "1440p 2K", desc: "High-detail 2K stream", tag: null },
  { value: "4k", label: "2160p 4K", desc: "Ultra HD source stream", tag: "4K" },
] as const;

const CODEC_OPTIONS = [
  { value: "any", label: "Auto", desc: "Best available stream" },
  { value: "av1", label: "AV1", desc: "Smallest file size" },
  { value: "vp9", label: "VP9", desc: "High quality & compatibility" },
  { value: "h264", label: "H.264", desc: "Universal playback" },
] as const;

const PLATFORM_OPTIONS = [
  {
    id: "youtube",
    label: "YouTube",
    desc: "Standard video upload",
    icon: Youtube,
    color: "text-red-500",
  },
  {
    id: "youtube-shorts",
    label: "YouTube Shorts",
    desc: "Vertical short-form (≤60s) · adds #Shorts",
    icon: Clapperboard,
    color: "text-red-400",
  },
  {
    id: "facebook",
    label: "Facebook",
    desc: "Facebook Page video post",
    icon: Facebook,
    color: "text-blue-500",
  },
];

const PUBLISH_MODES = [
  {
    value: "auto",
    label: "Auto Publish",
    desc: "Publish immediately once processing completes",
    icon: Zap,
  },
  {
    value: "scheduled",
    label: "Scheduled",
    desc: "Publish automatically at a scheduled date & time",
    icon: Clock,
  },
  {
    value: "manual",
    label: "Manual Approval",
    desc: "Review title, tags, and thumbnail before publishing",
    icon: Hand,
  },
];

function detectPlatform(url: string): "youtube" | "facebook" | "other" | null {
  if (!url.trim()) return null;
  if (/youtube\.com|youtu\.be/i.test(url)) return "youtube";
  if (/facebook\.com|fb\.watch|fb\.com/i.test(url)) return "facebook";
  return "other";
}

function PlatformCaption({ url }: { url: string }) {
  const p = detectPlatform(url);
  if (!p) return null;
  if (p === "youtube") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
        <Youtube className="w-3.5 h-3.5 text-red-500" /> YouTube detected
      </span>
    );
  }
  if (p === "facebook") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
        <Facebook className="w-3.5 h-3.5 text-blue-500" /> Facebook detected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
      <AlertCircle className="w-3.5 h-3.5" /> External video URL
    </span>
  );
}

interface UrlPreview {
  thumbnail: string;
  title: string;
}

type UrlStatus = "idle" | "launching" | "done" | "error";
interface UrlEntry {
  id: number;
  value: string;
  status: UrlStatus;
  error?: string;
  preview?: UrlPreview;
  previewFailed?: boolean;
  previewLoading?: boolean;
}

let nextId = 1;

function extractYouTubeId(url: string): string | null {
  const m = url.match(/(?:v=|youtu\.be\/|shorts\/)([^&?/]+)/);
  return m?.[1] ?? null;
}

const LS_PLATFORMS = "n3xus_platforms";
const LS_MODE = "n3xus_publishMode";

function loadSavedPlatforms(): string[] {
  try {
    const s = localStorage.getItem(LS_PLATFORMS);
    if (s) {
      const p = JSON.parse(s);
      if (Array.isArray(p) && p.length) return p;
    }
  } catch {
    /* noop */
  }
  return ["youtube"];
}

function loadSavedMode(): string {
  return localStorage.getItem(LS_MODE) || "manual";
}

export default function NewJob() {
  const { authed, isLoading: authChecking } = useAuthStatus();
  const [, navigate] = useLocation();
  const [urls, setUrls] = useState<UrlEntry[]>([
    { id: nextId++, value: "", status: "idle" },
  ]);
  const [quality, setQuality] = useState<string>("720p");
  const [codec, setCodec] = useState<string>("any");
  const [metadataMode, setMetadataMode] = useState<MetadataMode>("smart");
  const [publishMode, setPublishMode] = useState<string>(loadSavedMode);
  const [platforms, setPlatforms] = useState<string[]>(loadSavedPlatforms);
  const [scheduledAt, setScheduledAt] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  // Quick Presets state
  const [customPresets, setCustomPresets] = useState<NormalPreset[]>(loadCustomNormalPresets);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");

  // Playlist Importer state
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const [playlistUrl, setPlaylistUrl] = useState("");
  const [playlistLoading, setPlaylistLoading] = useState(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const [playlistTitle, setPlaylistTitle] = useState<string | null>(null);
  const [playlistEntries, setPlaylistEntries] = useState<PlaylistEntry[]>([]);
  const [selectedPlaylistUrls, setSelectedPlaylistUrls] = useState<Set<string>>(new Set());

  const previewTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const queryClient = useQueryClient();
  const createJob = useCreateJob();
  const [cloudRuntime, setCloudRuntime] = useState<{
    cloudStorageLabel: string | null;
    cloudStorageOffload: boolean;
  } | null>(null);

  useEffect(() => {
    if (!authed) return;
    let active = true;
    fetch(`${BASE}/api/jobs/runtime`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) {
          setCloudRuntime({
            cloudStorageLabel: d.cloudStorageLabel ?? null,
            cloudStorageOffload: Boolean(d.cloudStorageOffload),
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authed]);

  const { data: existingJobsRaw } = useListJobs(
    { limit: 100 },
    { query: { queryKey: getListJobsQueryKey({ limit: 100 }), enabled: authed } }
  );
  const existingJobsByUrl = useMemo(() => {
    const map = new Map<string, { id: number; status: string }>();
    if (!Array.isArray(existingJobsRaw)) return map;
    for (const j of existingJobsRaw) {
      if (j.youtubeUrl) {
        const key = normalizeClientVideoUrlKey(j.youtubeUrl);
        if (key && !map.has(key)) {
          map.set(key, { id: j.id, status: j.status });
        }
      }
    }
    return map;
  }, [existingJobsRaw]);

  const allPresets = useMemo(
    () => [...BUILTIN_NORMAL_PRESETS, ...customPresets],
    [customPresets]
  );

  const applyPreset = (preset: NormalPreset) => {
    setQuality(preset.quality);
    setCodec(preset.codec);
    setMetadataMode(preset.metadataMode);
    setPublishMode(preset.publishMode);
    setPlatforms(preset.platforms);
    localStorage.setItem(LS_PLATFORMS, JSON.stringify(preset.platforms));
    localStorage.setItem(LS_MODE, preset.publishMode);
    setActivePresetId(preset.id);
  };

  const handleSavePreset = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    const nextPreset: NormalPreset = {
      id: `custom-${Date.now()}`,
      name: trimmed,
      quality,
      codec,
      metadataMode,
      publishMode: publishMode as "auto" | "scheduled" | "manual",
      platforms: platforms.length > 0 ? platforms : ["youtube"],
    };
    const nextList = [...customPresets, nextPreset];
    setCustomPresets(nextList);
    saveCustomNormalPresets(nextList);
    setActivePresetId(nextPreset.id);
    setPresetName("");
    setSavingPreset(false);
  };

  const handleDeletePreset = (id: string) => {
    const nextList = customPresets.filter((p) => p.id !== id);
    setCustomPresets(nextList);
    saveCustomNormalPresets(nextList);
    if (activePresetId === id) setActivePresetId(null);
  };

  const handleExtractPlaylist = async () => {
    const trimmed = playlistUrl.trim();
    if (!trimmed) return;
    setPlaylistLoading(true);
    setPlaylistError(null);
    setPlaylistEntries([]);
    setPlaylistTitle(null);
    setSelectedPlaylistUrls(new Set());
    try {
      const res = await fetch(`${BASE}/api/jobs/extract-playlist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ url: trimmed, maxItems: 25 }),
      });
      const data = (await res.json()) as {
        error?: string;
        playlistTitle?: string | null;
        entries?: PlaylistEntry[];
      };
      if (!res.ok) {
        setPlaylistError(data.error || "Failed to extract playlist");
      } else {
        const list = Array.isArray(data.entries) ? data.entries : [];
        if (list.length === 0) {
          setPlaylistError("No videos found in that playlist or channel URL.");
        } else {
          setPlaylistTitle(data.playlistTitle ?? null);
          setPlaylistEntries(list);
          setSelectedPlaylistUrls(new Set(list.map((e) => e.url)));
        }
      }
    } catch {
      setPlaylistError("Network error while extracting playlist.");
    } finally {
      setPlaylistLoading(false);
    }
  };

  const togglePlaylistItem = (itemUrl: string) => {
    setSelectedPlaylistUrls((prev) => {
      const next = new Set(prev);
      if (next.has(itemUrl)) next.delete(itemUrl);
      else next.add(itemUrl);
      return next;
    });
  };

  const handleAddSelectedPlaylist = () => {
    const picked = playlistEntries.filter((e) => selectedPlaylistUrls.has(e.url));
    if (picked.length === 0) return;
    setUrls((prev) => {
      const existingKeys = new Set(
        prev.map((u) => normalizeClientVideoUrlKey(u.value)).filter(Boolean)
      );
      const nonEmpty = prev.filter((u) => u.value.trim().length > 0);
      const additions: UrlEntry[] = [];
      for (const item of picked) {
        const key = normalizeClientVideoUrlKey(item.url);
        if (key && existingKeys.has(key)) continue;
        if (key) existingKeys.add(key);
        additions.push({
          id: nextId++,
          value: item.url,
          status: "idle",
          preview: {
            thumbnail: "",
            title: item.title,
          },
        });
      }
      const merged = [...nonEmpty, ...additions];
      return merged.length > 0 ? merged : prev;
    });
    setPlaylistOpen(false);
  };

  const addUrl = () =>
    setUrls((prev) => [...prev, { id: nextId++, value: "", status: "idle" }]);

  const removeUrl = (id: number) => {
    clearTimeout(previewTimers.current[id]);
    setUrls((prev) => prev.filter((u) => u.id !== id));
  };

  const fetchPreview = (id: number, value: string) => {
    clearTimeout(previewTimers.current[id]);
    if (!value.trim() || !/youtube\.com|youtu\.be/i.test(value)) {
      setUrls((prev) =>
        prev.map((u) =>
          u.id === id
            ? { ...u, preview: undefined, previewFailed: false, previewLoading: false }
            : u
        )
      );
      return;
    }
    setUrls((prev) =>
      prev.map((u) =>
        u.id === id ? { ...u, previewLoading: true, previewFailed: false } : u
      )
    );
    previewTimers.current[id] = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(value)}&format=json`
        );
        if (res.ok) {
          const data = (await res.json()) as {
            title?: string;
            thumbnail_url?: string;
          };
          const vid = extractYouTubeId(value);
          setUrls((prev) =>
            prev.map((u) =>
              u.id === id
                ? {
                    ...u,
                    previewLoading: false,
                    preview: {
                      thumbnail: vid
                        ? `https://img.youtube.com/vi/${vid}/hqdefault.jpg`
                        : data.thumbnail_url ?? "",
                      title: data.title ?? "",
                    },
                  }
                : u
            )
          );
        } else {
          setUrls((prev) =>
            prev.map((u) =>
              u.id === id
                ? { ...u, previewLoading: false, preview: undefined }
                : u
            )
          );
        }
      } catch {
        setUrls((prev) =>
          prev.map((u) =>
            u.id === id ? { ...u, previewLoading: false, preview: undefined } : u
          )
        );
      }
    }, 600);
  };

  const setUrlValue = (id: number, value: string) => {
    setUrls((prev) =>
      prev.map((u) =>
        u.id === id ? { ...u, value, status: "idle", error: undefined } : u
      )
    );
    fetchPreview(id, value);
  };

  const togglePlatform = (p: string) => {
    setPlatforms((prev) => {
      const next = prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p];
      localStorage.setItem(LS_PLATFORMS, JSON.stringify(next));
      return next;
    });
  };

  const handleModeChange = (mode: string) => {
    setPublishMode(mode);
    localStorage.setItem(LS_MODE, mode);
  };

  const validUrls = urls.filter((u) => u.value.trim());
  const canSubmit = !isSubmitting && validUrls.length > 0 && platforms.length > 0;

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!canSubmit) return;
      setIsSubmitting(true);
      setGlobalError(null);

      let successCount = 0;
      let lastJobId: number | null = null;

      for (const entry of validUrls) {
        setUrls((prev) =>
          prev.map((u) =>
            u.id === entry.id ? { ...u, status: "launching" } : u
          )
        );
        try {
          const scheduledIso =
            publishMode === "scheduled" && scheduledAt
              ? (() => {
                  const ms = new Date(scheduledAt).getTime();
                  return Number.isNaN(ms) ? scheduledAt : new Date(ms).toISOString();
                })()
              : null;
          const payload = {
            youtubeUrl: entry.value.trim(),
            publishMode: publishMode as "auto" | "scheduled" | "manual",
            platforms: platforms.join(","),
            scheduledAt: scheduledIso,
            ...(quality !== "none"
              ? { quality: quality as "360p" | "480p" | "720p" | "1080p" | "1440p" | "4k" }
              : {}),
            ...(quality !== "none" && codec !== "any"
              ? { codec: codec as "av1" | "vp9" | "h264" }
              : {}),
            missionType: "normal" as const,
            metadataMode,
          };
          const job = await createJob.mutateAsync({
            data: payload as Parameters<typeof createJob.mutateAsync>[0]["data"],
          });
          setUrls((prev) =>
            prev.map((u) => (u.id === entry.id ? { ...u, status: "done" } : u))
          );
          lastJobId = job.id;
          successCount++;
        } catch (err) {
          const msg =
            (err as { message?: string })?.message ?? "Failed to launch";
          setUrls((prev) =>
            prev.map((u) =>
              u.id === entry.id ? { ...u, status: "error", error: msg } : u
            )
          );
        }
      }

      await queryClient.invalidateQueries({ queryKey: getListJobsQueryKey() });
      setIsSubmitting(false);

      if (successCount > 0) {
        if (successCount === 1 && lastJobId) navigate(`/jobs/${lastJobId}`);
        else navigate("/jobs");
      }
    },
    [
      canSubmit,
      validUrls,
      quality,
      codec,
      metadataMode,
      publishMode,
      platforms,
      scheduledAt,
      createJob,
      queryClient,
      navigate,
    ]
  );

  const completedCount = urls.filter((u) => u.status === "done").length;
  const errorCount = urls.filter((u) => u.status === "error").length;
  const selectedQualityObj =
    QUALITY_OPTIONS.find((q) => q.value === quality) ?? QUALITY_OPTIONS[3];
  const selectedCodecObj =
    CODEC_OPTIONS.find((c) => c.value === codec) ?? CODEC_OPTIONS[0];
  const selectedMetadataObj =
    METADATA_MODE_OPTIONS.find((m) => m.value === metadataMode) ?? METADATA_MODE_OPTIONS[0];
  const selectedModeObj =
    PUBLISH_MODES.find((m) => m.value === publishMode) ?? PUBLISH_MODES[2];

  if (authChecking) {
    return <AuthLoadingState />;
  }

  if (!authed) {
    return (
      <LockedWorkspaceState
        title="Workspace Locked"
        description="Sign in on the Settings page to create and launch new video missions."
      />
    );
  }

  return (
    <Layout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="space-y-6"
      >
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-semibold tracking-tight text-foreground">
            New Mission
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Download at your selected resolution without FFmpeg or cuts, populate metadata, and publish directly. Use 4K Studio for FFmpeg editing or trimming.
          </p>
        </div>

        {/* Quick Presets Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground mr-1 whitespace-nowrap">
            Presets:
          </span>
          {allPresets.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <div key={preset.id} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className={`min-h-[40px] px-3 text-xs font-medium border transition-colors whitespace-nowrap ${
                    preset.builtIn ? "rounded-lg" : "rounded-l-lg border-r-0"
                  } ${
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-card text-foreground hover:bg-muted/60"
                  }`}
                >
                  {preset.name}
                </button>
                {!preset.builtIn && (
                  <button
                    type="button"
                    onClick={() => handleDeletePreset(preset.id)}
                    aria-label={`Remove preset ${preset.name}`}
                    className={`min-h-[40px] px-2 rounded-r-lg border transition-colors text-muted-foreground hover:text-destructive ${
                      active
                        ? "border-primary bg-primary/10"
                        : "border-border bg-card hover:bg-muted/60"
                    }`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}

          {!savingPreset ? (
            <button
              type="button"
              onClick={() => setSavingPreset(true)}
              className="min-h-[40px] px-3 rounded-lg border border-dashed border-border text-xs font-medium text-muted-foreground hover:text-foreground hover:border-muted-foreground/60 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <BookmarkPlus className="w-3.5 h-3.5" /> Save Preset
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <Input
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleSavePreset();
                  } else if (e.key === "Escape") {
                    setSavingPreset(false);
                    setPresetName("");
                  }
                }}
                placeholder="Preset name..."
                className="h-10 w-40 text-xs bg-card border-border"
                autoFocus
              />
              <Button
                type="button"
                size="sm"
                onClick={handleSavePreset}
                disabled={!presetName.trim()}
                className="min-h-[40px] px-3 text-xs whitespace-nowrap"
              >
                Save
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSavingPreset(false);
                  setPresetName("");
                }}
                className="min-h-[40px] px-2.5 text-xs"
              >
                Cancel
              </Button>
            </div>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6 items-start"
        >
          {/* Left Configuration Column */}
          <div className="space-y-5 min-w-0">
            {/* Source Video URLs */}
            <Card className="p-4 sm:p-6 border-border bg-card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-display font-semibold text-foreground">
                    Source Video URLs
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Supports YouTube videos, YouTube Shorts, and Facebook videos.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {urls.length > 1 && (
                    <span className="text-xs font-mono tabular-nums text-muted-foreground">
                      {urls.length} links
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPlaylistOpen((v) => !v)}
                    className="gap-1.5 min-h-[40px] text-xs border-border bg-muted/30 hover:bg-muted whitespace-nowrap"
                  >
                    <ListPlus className="w-3.5 h-3.5 text-primary" />
                    Import Playlist
                  </Button>
                </div>
              </div>

              {playlistOpen && (
                <div className="pt-3.5 border-t border-border space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      value={playlistUrl}
                      onChange={(e) => setPlaylistUrl(e.target.value)}
                      placeholder="Paste YouTube playlist or channel /videos URL..."
                      className="flex-1 font-mono text-xs bg-card border-border min-h-[40px]"
                    />
                    <Button
                      type="button"
                      onClick={handleExtractPlaylist}
                      disabled={playlistLoading || !playlistUrl.trim()}
                      className="min-h-[40px] px-4 text-xs gap-1.5 whitespace-nowrap shrink-0"
                    >
                      {playlistLoading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Extracting…
                        </>
                      ) : (
                        "Extract Videos"
                      )}
                    </Button>
                  </div>

                  {playlistError && (
                    <p className="text-xs text-red-400 font-mono">{playlistError}</p>
                  )}

                  {playlistEntries.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-foreground truncate">
                          {playlistTitle || "Extracted Playlist"} ·{" "}
                          <span className="font-mono tabular-nums text-muted-foreground">
                            {playlistEntries.length} videos
                          </span>
                        </span>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedPlaylistUrls(
                                selectedPlaylistUrls.size === playlistEntries.length
                                  ? new Set()
                                  : new Set(playlistEntries.map((e) => e.url))
                              )
                            }
                            className="text-primary hover:underline font-medium whitespace-nowrap"
                          >
                            {selectedPlaylistUrls.size === playlistEntries.length
                              ? "Deselect All"
                              : "Select All"}
                          </button>
                          <Button
                            type="button"
                            size="sm"
                            onClick={handleAddSelectedPlaylist}
                            disabled={selectedPlaylistUrls.size === 0}
                            className="min-h-[36px] text-xs px-3 whitespace-nowrap"
                          >
                            Add Selected ({selectedPlaylistUrls.size})
                          </Button>
                        </div>
                      </div>

                      <div className="max-h-56 overflow-y-auto divide-y divide-border rounded-md border border-border bg-card">
                        {playlistEntries.map((item) => {
                          const checked = selectedPlaylistUrls.has(item.url);
                          const dur = formatDurationCompact(item.durationSecs);
                          return (
                            <label
                              key={item.url}
                              className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-muted/30 text-xs"
                            >
                              <Checkbox
                                checked={checked}
                                onCheckedChange={() => togglePlaylistItem(item.url)}
                                className="border-border shrink-0"
                              />
                              <span className="flex-1 min-w-0 truncate text-foreground">
                                {item.title}
                              </span>
                              {dur && (
                                <span className="font-mono tabular-nums text-muted-foreground shrink-0">
                                  {dur}
                                </span>
                              )}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-3">
                <AnimatePresence initial={false}>
                  {urls.map((entry, idx) => (
                    <motion.div
                      key={entry.id}
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.16 }}
                      className="overflow-hidden space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono tabular-nums text-muted-foreground w-5 text-right shrink-0">
                          {idx + 1}.
                        </span>
                        <Input
                          value={entry.value}
                          onChange={(e) => setUrlValue(entry.id, e.target.value)}
                          placeholder="Paste YouTube or Facebook video URL..."
                          disabled={
                            entry.status === "launching" || entry.status === "done"
                          }
                          className={`flex-1 font-mono text-sm bg-muted/60 border-border focus:border-primary min-w-0 min-h-[44px] h-11 ${
                            entry.status === "done" ? "opacity-60" : ""
                          } ${entry.status === "error" ? "border-red-500/60" : ""}`}
                        />
                        <div className="flex items-center gap-1 shrink-0">
                          {entry.status === "launching" && (
                            <Loader2 className="w-4 h-4 animate-spin text-primary" />
                          )}
                          {entry.status === "done" && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          )}
                          {entry.previewLoading && entry.status === "idle" && (
                            <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                          )}
                          {urls.length > 1 &&
                            entry.status !== "launching" &&
                            entry.status !== "done" && (
                              <button
                                type="button"
                                onClick={() => removeUrl(entry.id)}
                                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-muted-foreground hover:text-destructive rounded-lg hover:bg-destructive/10 transition-colors"
                                aria-label="Remove URL"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            )}
                        </div>
                      </div>

                      {entry.preview && entry.status === "idle" && (
                        <div className="ml-7 flex items-center gap-3 p-2.5 rounded-lg bg-muted/40">
                          {entry.preview.thumbnail && !entry.previewFailed ? (
                            <img
                              src={entry.preview.thumbnail}
                              alt={entry.preview.title || "Preview"}
                              className="w-20 aspect-video object-cover rounded shrink-0 bg-muted"
                              onError={() =>
                                setUrls((prev) =>
                                  prev.map((u) =>
                                    u.id === entry.id
                                      ? { ...u, previewFailed: true }
                                      : u
                                  )
                                )
                              }
                            />
                          ) : (
                            <div className="w-20 aspect-video rounded shrink-0 bg-muted flex items-center justify-center text-muted-foreground">
                              <Video className="w-4 h-4" />
                            </div>
                          )}
                          <p className="text-xs font-medium text-foreground line-clamp-2 leading-snug">
                            {entry.preview.title}
                          </p>
                        </div>
                      )}

                      {!entry.preview &&
                        entry.status === "idle" &&
                        entry.value && (
                          <div className="ml-7">
                            <PlatformCaption url={entry.value} />
                          </div>
                        )}

                      {entry.status === "error" && entry.error && (
                        <p className="text-xs text-red-400 font-mono ml-7 break-words">
                          {entry.error}
                        </p>
                      )}

                      {(() => {
                        const key = normalizeClientVideoUrlKey(entry.value);
                        const match = key ? existingJobsByUrl.get(key) : undefined;
                        if (!match || entry.status === "done") return null;
                        return (
                          <div className="ml-7 flex items-center gap-1.5 text-xs text-amber-400 font-mono">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Already in{" "}
                              <Link
                                href={`/jobs/${match.id}`}
                                className="underline hover:text-amber-300"
                              >
                                Mission #{match.id}
                              </Link>{" "}
                              · {match.status}
                            </span>
                          </div>
                        );
                      })()}
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>

              <button
                type="button"
                onClick={addUrl}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:text-primary/80 transition-colors disabled:opacity-40 min-h-[44px] px-1"
              >
                <Plus className="w-4 h-4" />
                Add another URL
              </button>
            </Card>

            {/* Download Quality & Codec */}
            <Card className="p-4 sm:p-6 border-border bg-card space-y-5">
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">
                  Download Quality
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Select stream resolution or skip video download for metadata-only workflows.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {QUALITY_OPTIONS.map((q) => {
                  const selected = quality === q.value;
                  return (
                    <button
                      type="button"
                      key={q.value}
                      onClick={() => setQuality(q.value)}
                      className={`text-left p-3.5 rounded-lg border transition-colors min-h-[58px] ${
                        selected
                          ? "border-primary bg-primary/10"
                          : "border-border bg-muted/25 hover:border-muted-foreground/40 hover:bg-muted/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-sm font-medium ${
                            selected ? "text-primary" : "text-foreground"
                          }`}
                        >
                          {q.label}
                        </span>
                        {q.tag && (
                          <span className="text-[11px] font-mono text-primary/90">
                            {q.tag}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {q.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              {quality !== "none" && (
                <div className="pt-4 border-t border-border space-y-3">
                  <div>
                    <h3 className="text-sm font-medium text-foreground">
                      Video Codec Preference
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Choose container compression or let yt-dlp select the best stream.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {CODEC_OPTIONS.map((c) => {
                      const selected = codec === c.value;
                      return (
                        <button
                          type="button"
                          key={c.value}
                          onClick={() => setCodec(c.value)}
                          className={`text-left p-3 rounded-lg border transition-colors min-h-[56px] ${
                            selected
                              ? "border-primary bg-primary/10"
                              : "border-border bg-muted/25 hover:border-muted-foreground/40 hover:bg-muted/40"
                          }`}
                        >
                          <span
                            className={`text-sm font-mono font-medium block ${
                              selected ? "text-primary" : "text-foreground"
                            }`}
                          >
                            {c.label}
                          </span>
                          <span className="text-xs text-muted-foreground mt-0.5 block">
                            {c.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-border space-y-3">
                <div>
                  <h3 className="text-sm font-medium text-foreground flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-primary" /> Metadata Mode
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Choose how titles, descriptions, and tags are prepared before publishing.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {METADATA_MODE_OPTIONS.map((opt) => {
                    const selected = metadataMode === opt.value;
                    return (
                      <button
                        type="button"
                        key={opt.value}
                        onClick={() => setMetadataMode(opt.value)}
                        className={`text-left p-3 rounded-lg border transition-colors min-h-[68px] ${
                          selected
                            ? "border-primary bg-primary/10"
                            : "border-border bg-muted/25 hover:border-muted-foreground/40 hover:bg-muted/40"
                        }`}
                      >
                        <span
                          className={`text-sm font-medium block ${
                            selected ? "text-primary" : "text-foreground"
                          }`}
                        >
                          {opt.label}
                        </span>
                        <span className="text-xs text-muted-foreground mt-0.5 block leading-snug">
                          {opt.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </Card>

            {/* Target Platforms & Publish Mode */}
            <Card className="p-4 sm:p-6 border-border bg-card space-y-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-display font-semibold text-foreground">
                    Publish Destinations
                  </h2>
                  <span className="text-xs text-muted-foreground">Saved</span>
                </div>

                <div className="space-y-2">
                  {PLATFORM_OPTIONS.map((p) => {
                    const Icon = p.icon;
                    const checked = platforms.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className={`flex items-center gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors min-h-[56px] ${
                          checked
                            ? "border-primary bg-primary/10"
                            : "border-border bg-muted/20 hover:border-muted-foreground/40"
                        }`}
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => togglePlatform(p.id)}
                          className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary shrink-0"
                        />
                        <Icon className={`w-4 h-4 shrink-0 ${p.color}`} />
                        <div className="min-w-0 flex-1">
                          <span className="text-sm font-medium text-foreground block">
                            {p.label}
                          </span>
                          <span className="text-xs text-muted-foreground block">
                            {p.desc}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 border-t border-border space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-foreground">
                    Publish Mode
                  </h3>
                  <span className="text-xs text-muted-foreground">Saved</span>
                </div>

                <RadioGroup
                  value={publishMode}
                  onValueChange={handleModeChange}
                  className="space-y-2"
                >
                  {PUBLISH_MODES.map((mode) => {
                    const Icon = mode.icon;
                    const selected = publishMode === mode.value;
                    return (
                      <label key={mode.value} className="cursor-pointer block">
                        <div
                          className={`flex items-start gap-3 p-3.5 rounded-lg border transition-colors min-h-[56px] ${
                            selected
                              ? "border-primary bg-primary/10"
                              : "border-border bg-muted/20 hover:border-muted-foreground/40"
                          }`}
                        >
                          <RadioGroupItem
                            value={mode.value}
                            id={mode.value}
                            className="mt-0.5 border-border shrink-0"
                          />
                          <Icon
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              selected
                                ? "text-primary"
                                : "text-muted-foreground"
                            }`}
                          />
                          <div className="flex-1 min-w-0">
                            <span className="text-sm font-medium text-foreground block">
                              {mode.label}
                            </span>
                            <span className="text-xs text-muted-foreground block mt-0.5">
                              {mode.desc}
                            </span>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </RadioGroup>

                {publishMode === "scheduled" && (
                  <div className="space-y-1.5 pt-1">
                    <Label className="text-xs font-medium text-muted-foreground">
                      Schedule Date & Time
                    </Label>
                    <Input
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="font-mono text-sm bg-muted/60 border-border focus:border-primary min-h-[44px] h-11"
                    />
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* Right Summary & Launch Column */}
          <Card className="p-4 sm:p-5 border-border bg-card space-y-4 lg:sticky lg:top-8">
            <h2 className="text-base font-display font-semibold text-foreground">
              Mission Summary
            </h2>

            <div className="divide-y divide-border text-sm">
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Queued Links</span>
                <span className="font-mono tabular-nums font-medium text-foreground">
                  {validUrls.length}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Download</span>
                <span className="font-mono font-medium text-foreground">
                  {selectedQualityObj.label}
                </span>
              </div>
              {quality !== "none" && (
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Codec</span>
                  <span className="font-mono font-medium text-foreground">
                    {selectedCodecObj.label}
                  </span>
                </div>
              )}
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Pipeline</span>
                <span className="font-mono text-xs font-medium text-foreground">
                  Direct · No FFmpeg / Cut
                </span>
              </div>
              {quality !== "none" && cloudRuntime?.cloudStorageOffload && cloudRuntime?.cloudStorageLabel && (
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-muted-foreground flex items-center gap-1">
                    <Cloud className="w-3.5 h-3.5 text-emerald-400" /> Storage
                  </span>
                  <span className="font-mono text-xs font-medium text-emerald-400 text-right">
                    {cloudRuntime.cloudStorageLabel} · 0 MB Disk Pipe
                  </span>
                </div>
              )}
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Metadata</span>
                <span className="font-mono text-xs font-medium text-foreground">
                  {selectedMetadataObj.shortLabel}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Targets</span>
                <span className="font-medium text-foreground text-right">
                  {platforms.length > 0
                    ? platforms
                        .map((p) =>
                          p === "youtube-shorts"
                            ? "Shorts"
                            : p === "youtube"
                            ? "YouTube"
                            : p.charAt(0).toUpperCase() + p.slice(1)
                        )
                        .join(", ")
                    : "None"}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Publish Mode</span>
                <span className="font-medium text-foreground">
                  {selectedModeObj.label}
                </span>
              </div>
            </div>

            <Button
              type="submit"
              disabled={!canSubmit}
              className="w-full gap-2 bg-primary text-primary-foreground hover:bg-primary/90 font-medium min-h-[48px] h-12 text-sm"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Launching {completedCount}/{validUrls.length}…
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  {validUrls.length > 1
                    ? `Launch ${validUrls.length} Missions`
                    : "Launch Mission"}
                </>
              )}
            </Button>

            {isSubmitting && (
              <p className="text-xs font-mono tabular-nums text-muted-foreground text-center">
                {completedCount} launched · {errorCount} failed ·{" "}
                {validUrls.length - completedCount - errorCount} queued
              </p>
            )}

            {globalError && (
              <div className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-3">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{globalError}</span>
              </div>
            )}
          </Card>
        </form>
      </motion.div>
    </Layout>
  );
}
