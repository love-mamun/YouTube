export type MetadataMode = "smart" | "ai" | "original";

export const METADATA_MODE_OPTIONS: Array<{
  value: MetadataMode;
  label: string;
  shortLabel: string;
  desc: string;
}> = [
  {
    value: "smart",
    label: "Smart",
    shortLabel: "Smart",
    desc: "AI title/tags for Shorts, clean original metadata for long videos",
  },
  {
    value: "ai",
    label: "AI SEO Rewrite",
    shortLabel: "AI SEO",
    desc: "Always generate fresh high-CTR title, description, and tags",
  },
  {
    value: "original",
    label: "Keep Original",
    shortLabel: "Original",
    desc: "Preserve source title and description without AI rewriting",
  },
];

export interface NormalPreset {
  id: string;
  name: string;
  builtIn?: boolean;
  quality: string;
  codec: string;
  metadataMode: MetadataMode;
  publishMode: "auto" | "scheduled" | "manual";
  platforms: string[];
}

export interface FourKPreset {
  id: string;
  name: string;
  builtIn?: boolean;
  quality: string;
  codec: string;
  aspectMode: "source" | "vertical_blur" | "vertical_crop";
  clipStartText: string;
  clipMaxSecs: number | null;
  audioNormalize: boolean;
  metadataMode: MetadataMode;
  publishMode: "auto" | "scheduled" | "manual";
  platforms: string[];
}

export const BUILTIN_NORMAL_PRESETS: NormalPreset[] = [
  {
    id: "builtin-1080p-direct",
    name: "1080p Direct",
    builtIn: true,
    quality: "1080p",
    codec: "any",
    metadataMode: "smart",
    publishMode: "manual",
    platforms: ["youtube"],
  },
  {
    id: "builtin-720p-auto",
    name: "720p Auto Publish",
    builtIn: true,
    quality: "720p",
    codec: "any",
    metadataMode: "smart",
    publishMode: "auto",
    platforms: ["youtube"],
  },
  {
    id: "builtin-ai-seo",
    name: "AI SEO Metadata",
    builtIn: true,
    quality: "1080p",
    codec: "any",
    metadataMode: "ai",
    publishMode: "manual",
    platforms: ["youtube"],
  },
];

export const BUILTIN_4K_PRESETS: FourKPreset[] = [
  {
    id: "builtin-4k-shorts-blur",
    name: "Shorts 9:16 Blur · 45s",
    builtIn: true,
    quality: "1080p",
    codec: "any",
    aspectMode: "vertical_blur",
    clipStartText: "",
    clipMaxSecs: 45,
    audioNormalize: true,
    metadataMode: "ai",
    publishMode: "manual",
    platforms: ["youtube-shorts"],
  },
  {
    id: "builtin-4k-reels-crop",
    name: "Reels 9:16 Crop · 30s",
    builtIn: true,
    quality: "1080p",
    codec: "any",
    aspectMode: "vertical_crop",
    clipStartText: "",
    clipMaxSecs: 30,
    audioNormalize: true,
    metadataMode: "smart",
    publishMode: "manual",
    platforms: ["facebook", "youtube-shorts"],
  },
  {
    id: "builtin-4k-master",
    name: "4K Clean Master",
    builtIn: true,
    quality: "4k",
    codec: "any",
    aspectMode: "source",
    clipStartText: "",
    clipMaxSecs: null,
    audioNormalize: false,
    metadataMode: "smart",
    publishMode: "manual",
    platforms: ["youtube"],
  },
];

const LS_NORMAL_PRESETS = "n3xus_normal_presets_v1";
const LS_4K_PRESETS = "n3xus_4k_presets_v1";

export function loadCustomNormalPresets(): NormalPreset[] {
  try {
    const raw = localStorage.getItem(LS_NORMAL_PRESETS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomNormalPresets(presets: NormalPreset[]): void {
  try {
    localStorage.setItem(LS_NORMAL_PRESETS, JSON.stringify(presets));
  } catch {
    /* noop */
  }
}

export function loadCustomFourKPresets(): FourKPreset[] {
  try {
    const raw = localStorage.getItem(LS_4K_PRESETS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomFourKPresets(presets: FourKPreset[]): void {
  try {
    localStorage.setItem(LS_4K_PRESETS, JSON.stringify(presets));
  } catch {
    /* noop */
  }
}

export function normalizeClientVideoUrlKey(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\.|^m\./i, "").toLowerCase();

    if (host === "youtu.be") {
      const id = parsed.pathname.split("/").filter(Boolean)[0];
      if (id) return `yt:${id}`;
    }

    if (host === "youtube.com" || host === "music.youtube.com") {
      const v = parsed.searchParams.get("v");
      if (v) return `yt:${v}`;

      const parts = parsed.pathname.split("/").filter(Boolean);
      if (
        (parts[0] === "shorts" || parts[0] === "live" || parts[0] === "embed") &&
        parts[1]
      ) {
        return `yt:${parts[1]}`;
      }
    }

    if (host === "facebook.com" || host === "fb.watch" || host === "fb.com") {
      parsed.hash = "";
      return `fb:${parsed.hostname.toLowerCase()}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`;
    }

    parsed.hash = "";
    return `${host}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

export function formatDurationCompact(secs?: number | null): string {
  if (secs == null || !Number.isFinite(secs) || secs <= 0) return "";
  const total = Math.round(secs);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatFreeDiskMB(freeDiskMB: number): string {
  if (!Number.isFinite(freeDiskMB) || freeDiskMB < 0) return "—";
  if (freeDiskMB >= 1024) {
    return `${(freeDiskMB / 1024).toFixed(2)} GB`;
  }
  return `${Math.round(freeDiskMB)} MB`;
}

export interface RuntimeMemoryStats {
  containerLimitMB: number;
  containerUsedMB: number;
  usagePct: number;
  pressureLevel: "nominal" | "elevated" | "critical";
  processRssMB: number;
  heapUsedMB: number;
  source: "cgroup" | "process_rss";
}

export interface AutoCleanupPolicy {
  enabled: boolean;
  ramThresholdPct: number;
  intervalMinutes: number;
}

export interface RuntimeStatusResponse {
  activeJobId: number | null;
  queuedJobIds: number[];
  freeDiskMB: number;
  persistentConfigured: boolean;
  lowRamMode: boolean;
  scheduledCount: number;
  scheduledDueCount: number;
  cloudStorageProvider: string | null;
  cloudStorageLabel: string | null;
  cloudStorageOffload: boolean;
  memory?: RuntimeMemoryStats;
  activeLiveBroadcastId?: number | null;
  activeLiveStreamTitle?: string | null;
  autoCleanup?: AutoCleanupPolicy;
}
