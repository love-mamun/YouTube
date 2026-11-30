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
import { Switch } from "@/components/ui/switch";
import { useState, useCallback, useRef, useMemo } from "react";
import {
  Youtube,
  Facebook,
  AlertCircle,
  Loader2,
  MonitorPlay,
  CheckCircle2,
  Video,
  Scissors,
  Volume2,
  Clapperboard,
  Clock,
  Zap,
  Hand,
  BookmarkPlus,
  Sparkles,
  X,
} from "lucide-react";
import {
  BUILTIN_4K_PRESETS,
  METADATA_MODE_OPTIONS,
  loadCustomFourKPresets,
  normalizeClientVideoUrlKey,
  saveCustomFourKPresets,
  type FourKPreset,
  type MetadataMode,
} from "@/lib/mission-utils";
import {
  AuthLoadingState,
  LockedWorkspaceState,
  useAuthStatus,
} from "@/lib/use-auth-status";

const QUALITY_OPTIONS = [
  {
    value: "360p",
    label: "360p SD",
    desc: "Smallest file size",
    bitrate: "1 Mbps",
  },
  {
    value: "480p",
    label: "480p SD+",
    desc: "Compact mobile format",
    bitrate: "2 Mbps",
  },
  {
    value: "720p",
    label: "720p HD",
    desc: "Standard high definition",
    bitrate: "5 Mbps",
  },
  {
    value: "1080p",
    label: "1080p Full HD",
    desc: "YouTube standard crisp HD",
    bitrate: "8 Mbps",
  },
  {
    value: "1440p",
    label: "1440p 2K",
    desc: "High-density 2K master",
    bitrate: "16 Mbps",
  },
  {
    value: "4k",
    label: "2160p 4K UHD",
    desc: "Maximum clarity master",
    bitrate: "35 Mbps",
  },
] as const;

const CODEC_OPTIONS = [
  { value: "any", label: "Auto", desc: "Best available stream" },
  { value: "av1", label: "AV1", desc: "Smallest source size" },
  { value: "vp9", label: "VP9", desc: "High quality & compatibility" },
  { value: "h264", label: "H.264", desc: "Universal playback" },
] as const;

type AspectMode = "source" | "vertical_blur" | "vertical_crop";

const ASPECT_OPTIONS: Array<{
  value: AspectMode;
  label: string;
  desc: string;
  preview: "source" | "blur" | "crop";
}> = [
  {
    value: "source",
    label: "Keep Source",
    desc: "Original aspect ratio",
    preview: "source",
  },
  {
    value: "vertical_blur",
    label: "9:16 Blurred",
    desc: "Sharp center + blurred backdrop",
    preview: "blur",
  },
  {
    value: "vertical_crop",
    label: "9:16 Center Crop",
    desc: "Full-bleed vertical punch-in",
    preview: "crop",
  },
];

const CLIP_MAX_PRESETS: Array<{ value: number | null; label: string }> = [
  { value: null, label: "Full" },
  { value: 30, label: "30s" },
  { value: 45, label: "45s" },
  { value: 59, label: "59s" },
];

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
    desc: "Publish immediately once FFmpeg processing finishes",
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

function parseTimecodeToSecs(raw: string): { valid: boolean; secs: number | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, secs: null };
  if (/^\d+$/.test(trimmed)) {
    const n = parseInt(trimmed, 10);
    return n >= 0 && n <= 36000 ? { valid: true, secs: n } : { valid: false, secs: null };
  }
  const parts = trimmed.split(":");
  if (parts.length === 2 && /^\d{1,3}$/.test(parts[0]) && /^\d{1,2}$/.test(parts[1])) {
    const m = parseInt(parts[0], 10);
    const s = parseInt(parts[1], 10);
    if (s < 60) {
      const total = m * 60 + s;
      return total <= 36000 ? { valid: true, secs: total } : { valid: false, secs: null };
    }
  }
  if (
    parts.length === 3 &&
    /^\d{1,2}$/.test(parts[0]) &&
    /^\d{1,2}$/.test(parts[1]) &&
    /^\d{1,2}$/.test(parts[2])
  ) {
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const s = parseInt(parts[2], 10);
    if (m < 60 && s < 60) {
      const total = h * 3600 + m * 60 + s;
      return total <= 36000 ? { valid: true, secs: total } : { valid: false, secs: null };
    }
  }
  return { valid: false, secs: null };
}

function detectPlatform(url: string): "youtube" | "facebook" | "other" | null {
  if (!url.trim()) return null;
  if (/youtube\.com|youtu\.be/i.test(url)) return "youtube";
  if (/facebook\.com|fb\.watch|fb\.com/i.test(url)) return "facebook";
  return "other";
}

function extractYouTubeId(url: string): string | null {
  const m = url.match(/(?:v=|youtu\.be\/|shorts\/)([^&?/]+)/);
  return m?.[1] ?? null;
}

interface UrlPreview {
  thumbnail: string;
  title: string;
}

export default function FourKMission() {
  const { authed, isLoading: authChecking } = useAuthStatus();
  const [, navigate] = useLocation();
  const [url, setUrl] = useState("");
  const [quality, setQuality] = useState("1080p");
  const [codec, setCodec] = useState("any");
  const [aspectMode, setAspectMode] = useState<AspectMode>("source");
  const [clipStartText, setClipStartText] = useState("");
  const [clipMaxSecs, setClipMaxSecs] = useState<number | null>(null);
  const [audioNormalize, setAudioNormalize] = useState(false);
  const [metadataMode, setMetadataMode] = useState<MetadataMode>("smart");
  const [platforms, setPlatforms] = useState<string[]>(["youtube"]);
  const [publishMode, setPublishMode] = useState<string>("manual");
  const [scheduledAt, setScheduledAt] = useState("");
  const [preview, setPreview] = useState<UrlPreview | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quick Presets state
  const [customPresets, setCustomPresets] = useState<FourKPreset[]>(loadCustomFourKPresets);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");

  const queryClient = useQueryClient();
  const createJob = useCreateJob();
  const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { data: existingJobsRaw } = useListJobs(
    { limit: 100 },
    { query: { queryKey: getListJobsQueryKey({ limit: 100 }), enabled: authed } }
  );
  const duplicateJob = useMemo(() => {
    const key = normalizeClientVideoUrlKey(url);
    if (!key || !Array.isArray(existingJobsRaw)) return null;
    return (
      existingJobsRaw.find(
        (j) => j.youtubeUrl && normalizeClientVideoUrlKey(j.youtubeUrl) === key
      ) ?? null
    );
  }, [url, existingJobsRaw]);

  const allPresets = useMemo(
    () => [...BUILTIN_4K_PRESETS, ...customPresets],
    [customPresets]
  );

  const applyPreset = (preset: FourKPreset) => {
    setQuality(preset.quality);
    setCodec(preset.codec);
    setAspectMode(preset.aspectMode);
    setClipStartText(preset.clipStartText);
    setClipMaxSecs(preset.clipMaxSecs);
    setAudioNormalize(preset.audioNormalize);
    setMetadataMode(preset.metadataMode);
    setPublishMode(preset.publishMode);
    setPlatforms(preset.platforms);
    setActivePresetId(preset.id);
  };

  const handleSavePreset = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    const nextPreset: FourKPreset = {
      id: `custom-4k-${Date.now()}`,
      name: trimmed,
      quality,
      codec,
      aspectMode,
      clipStartText,
      clipMaxSecs,
      audioNormalize,
      metadataMode,
      publishMode: publishMode as "auto" | "scheduled" | "manual",
      platforms: platforms.length > 0 ? platforms : ["youtube"],
    };
    const nextList = [...customPresets, nextPreset];
    setCustomPresets(nextList);
    saveCustomFourKPresets(nextList);
    setActivePresetId(nextPreset.id);
    setPresetName("");
    setSavingPreset(false);
  };

  const handleDeletePreset = (id: string) => {
    const nextList = customPresets.filter((p) => p.id !== id);
    setCustomPresets(nextList);
    saveCustomFourKPresets(nextList);
    if (activePresetId === id) setActivePresetId(null);
  };

  const platform = detectPlatform(url);
  const parsedStart = parseTimecodeToSecs(clipStartText);

  const fetchPreview = useCallback(async (val: string) => {
    setPreviewFailed(false);
    if (!val.trim() || !/youtube\.com|youtu\.be/i.test(val)) {
      setPreview(null);
      return;
    }
    setPreviewLoading(true);
    try {
      const res = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(val)}&format=json`
      );
      if (res.ok) {
        const data = (await res.json()) as { title?: string };
        const vid = extractYouTubeId(val);
        setPreview({
          thumbnail: vid ? `https://img.youtube.com/vi/${vid}/hqdefault.jpg` : "",
          title: data.title ?? "",
        });
      } else {
        setPreview(null);
      }
    } catch {
      setPreview(null);
    } finally {
      setPreviewLoading(false);
    }
  }, []);

  const handleUrlChange = (val: string) => {
    setUrl(val);
    setError(null);
    if (previewTimer.current) clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(() => fetchPreview(val), 600);
  };

  const togglePlatform = (p: string) => {
    setPlatforms((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
    );
  };

  const selectedQuality =
    QUALITY_OPTIONS.find((q) => q.value === quality) ?? QUALITY_OPTIONS[3];
  const selectedCodec =
    CODEC_OPTIONS.find((c) => c.value === codec) ?? CODEC_OPTIONS[0];
  const selectedAspect =
    ASPECT_OPTIONS.find((a) => a.value === aspectMode) ?? ASPECT_OPTIONS[0];
  const selectedMetadata =
    METADATA_MODE_OPTIONS.find((m) => m.value === metadataMode) ?? METADATA_MODE_OPTIONS[0];
  const selectedMode =
    PUBLISH_MODES.find((m) => m.value === publishMode) ?? PUBLISH_MODES[2];

  const canSubmit =
    !launching &&
    url.trim().length > 0 &&
    platforms.length > 0 &&
    parsedStart.valid;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setLaunching(true);
    setError(null);
    try {
      const scheduledIso =
        publishMode === "scheduled" && scheduledAt
          ? (() => {
              const ms = new Date(scheduledAt).getTime();
              return Number.isNaN(ms) ? scheduledAt : new Date(ms).toISOString();
            })()
          : null;
      const payload = {
        youtubeUrl: url.trim(),
        publishMode: publishMode as "auto" | "scheduled" | "manual",
        platforms: platforms.join(","),
        scheduledAt: scheduledIso,
        quality: quality as "360p" | "480p" | "720p" | "1080p" | "1440p" | "4k",
        ...(codec !== "any" ? { codec: codec as "av1" | "vp9" | "h264" } : {}),
        missionType: "4k" as const,
        aspectMode,
        clipStartSecs: parsedStart.secs,
        clipMaxSecs,
        audioNormalize,
        metadataMode,
      };
      const job = await createJob.mutateAsync({
        data: payload as Parameters<typeof createJob.mutateAsync>[0]["data"],
      });
      await queryClient.invalidateQueries({ queryKey: getListJobsQueryKey() });
      navigate(`/jobs/${job.id}`);
    } catch (err) {
      setLaunching(false);
      setError(
        (err as { message?: string })?.message ?? "Failed to launch mission"
      );
    }
  };

  if (authChecking) {
    return <AuthLoadingState />;
  }

  if (!authed) {
    return (
      <LockedWorkspaceState
        title="Workspace Locked"
        description="Sign in on the Settings page to configure and launch 4K Studio missions."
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
            4K Studio
          </h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
            All FFmpeg processing lives here: clip cutting, 9:16 vertical reframing, loudness normalization, speed and pitch tuning, metadata stripping, and dual-corner watermarking.
          </p>
        </div>

        {/* 4K Studio Quick Presets Bar */}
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
          {/* Left Studio Inputs */}
          <div className="space-y-5 min-w-0">
            <Card className="p-4 sm:p-6 border-border bg-card space-y-4">
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">
                  Source Video URL
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Paste a YouTube or Facebook link to prepare high-bitrate FFmpeg processing.
                </p>
              </div>

              <div className="space-y-3">
                <div className="relative">
                  <Input
                    type="url"
                    placeholder="Paste YouTube or Facebook URL..."
                    value={url}
                    onChange={(e) => handleUrlChange(e.target.value)}
                    className="font-mono text-sm bg-muted/60 border-border focus:border-primary pr-28 min-h-[44px] h-11"
                    autoComplete="off"
                    autoFocus
                  />
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
                    {platform === "youtube" && (
                      <>
                        <Youtube className="w-3.5 h-3.5 text-red-500" />
                        <span>YouTube</span>
                      </>
                    )}
                    {platform === "facebook" && (
                      <>
                        <Facebook className="w-3.5 h-3.5 text-blue-500" />
                        <span>Facebook</span>
                      </>
                    )}
                    {platform === "other" && (
                      <>
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>URL</span>
                      </>
                    )}
                  </div>
                </div>

                {previewLoading && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />{" "}
                    Fetching preview…
                  </div>
                )}

                {duplicateJob && (
                  <div className="flex items-center gap-1.5 text-xs text-amber-400 font-mono">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Already in{" "}
                      <Link
                        href={`/jobs/${duplicateJob.id}`}
                        className="underline hover:text-amber-300"
                      >
                        Mission #{duplicateJob.id}
                      </Link>{" "}
                      · {duplicateJob.status}
                    </span>
                  </div>
                )}

                <AnimatePresence>
                  {preview && !previewLoading && (
                    <motion.div
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="flex gap-3 items-center p-3 rounded-lg bg-muted/40"
                    >
                      {preview.thumbnail && !previewFailed ? (
                        <img
                          src={preview.thumbnail}
                          alt={preview.title || "Preview"}
                          className="w-24 aspect-video object-cover rounded shrink-0 bg-muted"
                          onError={() => setPreviewFailed(true)}
                        />
                      ) : (
                        <div className="w-24 aspect-video rounded shrink-0 bg-muted flex items-center justify-center text-muted-foreground">
                          <Video className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground line-clamp-2 leading-snug">
                          {preview.title}
                        </p>
                        <p className="text-xs font-mono text-muted-foreground mt-0.5">
                          Ready for {selectedQuality.label}
                        </p>
                      </div>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </Card>

            {/* Target Resolution & Codec */}
            <Card className="p-4 sm:p-6 border-border bg-card space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-display font-semibold text-foreground">
                    Target Resolution
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Select output frame scale and target video bitrate.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-primary">
                  {selectedQuality.bitrate}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {QUALITY_OPTIONS.map((opt) => {
                  const isSelected = quality === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setQuality(opt.value)}
                      className={`text-left p-3.5 rounded-lg border transition-colors min-h-[60px] ${
                        isSelected
                          ? "border-primary bg-primary/10"
                          : "border-border bg-muted/25 hover:border-muted-foreground/40 hover:bg-muted/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-sm font-medium ${
                            isSelected ? "text-primary" : "text-foreground"
                          }`}
                        >
                          {opt.label}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-muted-foreground">
                          {opt.bitrate}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="pt-4 border-t border-border space-y-3">
                <div>
                  <h3 className="text-sm font-medium text-foreground">
                    Source Codec Preference
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Pick the incoming stream codec before FFmpeg re-encoding.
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
            </Card>

            {/* FFmpeg Cut, Framing & Loudness Studio */}
            <Card className="p-4 sm:p-6 border-border bg-card space-y-5">
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">
                  FFmpeg Framing, Cut &amp; Audio{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    · Shorts, Reels &amp; Highlights
                  </span>
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Reframe landscape clips into 9:16 vertical video, trim highlight windows, and normalize loudness.
                </p>
              </div>

              {/* Aspect Ratio Selector */}
              <div className="space-y-2">
                <Label className="text-xs font-medium text-muted-foreground">
                  Output Framing
                </Label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {ASPECT_OPTIONS.map((opt) => {
                    const selected = aspectMode === opt.value;
                    return (
                      <button
                        type="button"
                        key={opt.value}
                        onClick={() => setAspectMode(opt.value)}
                        className={`text-left p-3.5 rounded-lg border transition-colors min-h-[68px] flex items-center gap-3 ${
                          selected
                            ? "border-primary bg-primary/10"
                            : "border-border bg-muted/25 hover:border-muted-foreground/40 hover:bg-muted/40"
                        }`}
                      >
                        <div
                          className={`shrink-0 flex items-center justify-center rounded border ${
                            opt.preview === "source" ? "w-8 h-5" : "w-5 h-8"
                          } ${
                            selected
                              ? "border-primary bg-primary/20"
                              : "border-muted-foreground/40 bg-muted/50"
                          }`}
                          aria-hidden="true"
                        >
                          {opt.preview === "blur" && (
                            <div className="w-full h-2.5 bg-primary/60" />
                          )}
                          {opt.preview === "crop" && (
                            <div className="w-full h-full bg-primary/35" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <span
                            className={`text-sm font-medium block ${
                              selected ? "text-primary" : "text-foreground"
                            }`}
                          >
                            {opt.label}
                          </span>
                          <span className="text-xs text-muted-foreground block mt-0.5 leading-snug">
                            {opt.desc}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Clip Trim Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-border">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="clip-start-time"
                    className="text-xs font-medium text-muted-foreground flex items-center gap-1.5"
                  >
                    <Scissors className="w-3.5 h-3.5 text-primary" /> Start Time (optional)
                  </Label>
                  <Input
                    id="clip-start-time"
                    value={clipStartText}
                    onChange={(e) => setClipStartText(e.target.value)}
                    placeholder="0:00 or seconds (e.g. 1:15)"
                    className={`font-mono text-sm bg-muted/60 border-border focus:border-primary min-h-[44px] h-11 ${
                      !parsedStart.valid ? "border-red-500/60" : ""
                    }`}
                  />
                  {!parsedStart.valid && (
                    <p className="text-xs text-red-400 font-mono">
                      Use MM:SS, HH:MM:SS, or seconds.
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Max Clip Length
                  </Label>
                  <div className="grid grid-cols-4 gap-2">
                    {CLIP_MAX_PRESETS.map((preset) => {
                      const selected = clipMaxSecs === preset.value;
                      return (
                        <button
                          type="button"
                          key={preset.label}
                          onClick={() => setClipMaxSecs(preset.value)}
                          className={`min-h-[44px] h-11 rounded-lg border font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                            selected
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border bg-muted/25 text-foreground hover:border-muted-foreground/40"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Loudness Normalization Switch */}
              <div className="flex items-center justify-between gap-4 pt-3 border-t border-border">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Volume2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">
                      Normalize audio to -14 LUFS
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Balances speech and music volume to YouTube Shorts &amp; Reels standards.
                    </p>
                  </div>
                </div>
                <Switch
                  checked={audioNormalize}
                  onCheckedChange={setAudioNormalize}
                  aria-label="Normalize audio loudness"
                />
              </div>

              {/* Metadata Mode */}
              <div className="pt-4 border-t border-border space-y-3">
                <div>
                  <h3 className="text-sm font-medium text-foreground flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-primary" /> Metadata Mode
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Choose how titles, descriptions, and tags are generated alongside FFmpeg processing.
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
                <h2 className="text-base font-display font-semibold text-foreground">
                  Publish Destinations
                </h2>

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
                <h3 className="text-sm font-medium text-foreground">
                  Publish Mode
                </h3>

                <RadioGroup
                  value={publishMode}
                  onValueChange={setPublishMode}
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
                            id={`4k-${mode.value}`}
                            className="mt-0.5 border-border shrink-0"
                          />
                          <Icon
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              selected ? "text-primary" : "text-muted-foreground"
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
                      Schedule Date &amp; Time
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

          {/* Right Pipeline Spec & Launch Column */}
          <Card className="p-4 sm:p-5 border-border bg-card space-y-4 lg:sticky lg:top-8">
            <div>
              <h2 className="text-base font-display font-semibold text-foreground">
                FFmpeg Pipeline Spec
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Applied automatically across all 4K Studio missions.
              </p>
            </div>

            <div className="divide-y divide-border text-sm">
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Resolution</span>
                <span className="font-mono font-medium text-foreground">
                  {selectedQuality.label}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Target Bitrate</span>
                <span className="font-mono tabular-nums font-medium text-foreground">
                  {selectedQuality.bitrate}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Codec</span>
                <span className="font-mono font-medium text-foreground">
                  {selectedCodec.label}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Framing</span>
                <span className="font-mono font-medium text-foreground">
                  {selectedAspect.label}
                </span>
              </div>
              {(clipMaxSecs !== null || (parsedStart.secs !== null && parsedStart.secs > 0)) && (
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Clip Window</span>
                  <span className="font-mono tabular-nums font-medium text-foreground">
                    {parsedStart.secs ? `From ${clipStartText.trim()}` : "From 0:00"}
                    {clipMaxSecs ? ` · Max ${clipMaxSecs}s` : ""}
                  </span>
                </div>
              )}
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground whitespace-nowrap">Video</span>
                <span className="font-mono text-xs text-foreground whitespace-nowrap">
                  2% speed · 2px crop
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground whitespace-nowrap">Audio</span>
                <span className="font-mono text-xs text-foreground whitespace-nowrap text-right">
                  {audioNormalize ? "Pitch shift · -14 LUFS" : "Pitch shift · normalized"}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground whitespace-nowrap">Container</span>
                <span className="font-mono text-xs text-foreground whitespace-nowrap">
                  Stripped · clean ID
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground whitespace-nowrap">Title &amp; Tags</span>
                <span className="font-mono text-xs text-foreground whitespace-nowrap">
                  {selectedMetadata.shortLabel}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground whitespace-nowrap">Watermark</span>
                <span className="font-mono text-xs text-foreground whitespace-nowrap">
                  Dual-corner logo
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground whitespace-nowrap">Targets</span>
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
                  {selectedMode.label}
                </span>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-3">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <Button
              type="submit"
              disabled={!canSubmit}
              className="w-full gap-2 bg-primary text-primary-foreground hover:bg-primary/90 font-medium min-h-[48px] h-12 text-sm"
            >
              {launching ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Launching…
                </>
              ) : (
                <>
                  <MonitorPlay className="w-4 h-4" />
                  Launch 4K Mission
                </>
              )}
            </Button>
          </Card>
        </form>
      </motion.div>
    </Layout>
  );
}
