import { spawn } from "child_process";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "fs";
import * as net from "net";
import * as path from "path";
import { resolveBestAudioStream } from "./ytdlp-downloader";
import { logger } from "./logger";
import {
  computeCategoryBroadcastState,
  getCategoryPreset,
  normalizeCategoryConfig,
  type LiveBroadcastThemeId,
  type LiveCategoryConfig,
} from "./live-categories";

import {
  normalizeChatQuizConfig,
  type ChatQuizConfig,
} from "./live-quiz-chat";
import {
  computeSacredTimesSnapshot,
  buildSurahAudioUrls,
  getQuranReciter,
  getQuranSurah,
  getSurahQueueOrdered,
  resolveSacredLiveFeed,
  SACRED_REFLECTIONS,
  type QuranReciterId,
  type SacredCityId,
} from "./sacred-live";
import {
  formatSubGoalBarText,
  formatTickerOverlayText,
  type WorldClockSceneVisual,
} from "./live-chat-commands";
import type { AudioRelayTrack } from "./live-audio-relay";

export type WorldClockScreenMode =
  | "makkah_madinah"
  | "world_clock"
  | "pomodoro"
  | "category_cards"
  | "quiz";
export type WorldClockTheme = LiveBroadcastThemeId;
export type WorldClockAudioMode = "ambient" | "url" | "quran_all";
export type WorldClockAmbientPreset =
  | "warm_drone"
  | "soft_rain"
  | "harmonic_chord"
  | "makkah_peace"
  | "ocean_waves"
  | "midnight_lofi"
  | "rain_thunder";

export interface WorldClockCity {
  id: string;
  label: string;
  timeZone: string;
}

export interface WorldClockAudioTrack {
  id: string;
  url: string;
  title: string | null;
}

export interface AiAutoRefreshConfig {
  enabled: boolean;
  intervalHours: number;
  provider: "gemini" | "nvidia";
  language: string;
  lastRefreshedAt: string | null;
  refreshCount: number;
  lastError: string | null;
}

export interface PomodoroConfig {
  focusMinutes: number;
  breakMinutes: number;
  longBreakMinutes: number;
  cyclesBeforeLongBreak: number;
  quoteRotateSeconds: number;
  quotes: string[];
  showLocalClock: boolean;
  localTimeZone: string;
  localCityLabel: string;
}

export interface SacredLiveConfig {
  cityId: SacredCityId;
  showMadinahClock: boolean;
  showPrayerTimes: boolean;
  showHijriDate: boolean;
  reflectionRotateSeconds: number;
  useLiveVideo: boolean;
}

export interface QuranPlaylistConfig {
  reciterId: QuranReciterId;
  startSurah: number;
  autoContinue: boolean;
}

export interface LiveSubGoalConfig {
  enabled: boolean;
  targetCount: number;
  label: string;
}

export interface LiveTickerConfig {
  enabled: boolean;
  items: string[];
  breakingText: string | null;
}

export interface LiveChatInteractiveConfig {
  enabled: boolean;
  allowSceneCommands: boolean;
  allowSurahCommands: boolean;
  autoSwitchVotes: number;
}

export interface WorldClockConfig {
  screenMode: WorldClockScreenMode;
  theme: WorldClockTheme;
  sceneVisual: WorldClockSceneVisual;
  headline: string;
  tagline: string;
  timeFormat: "12h" | "24h";
  showSeconds: boolean;
  cities: WorldClockCity[];
  audioMode: WorldClockAudioMode;
  audioUrl: string | null;
  audioTitle: string | null;
  audioPlaylist: WorldClockAudioTrack[];
  ambientPreset: WorldClockAmbientPreset;
  enableChimes: boolean;
  backgroundImageUrl: string | null;
  backgroundVideoUrl: string | null;
  pomodoro: PomodoroConfig;
  category?: LiveCategoryConfig;
  chatQuiz: ChatQuizConfig;
  autoRefresh: AiAutoRefreshConfig;
  sacred: SacredLiveConfig;
  quranConfig: QuranPlaylistConfig;
  subGoal: LiveSubGoalConfig;
  ticker: LiveTickerConfig;
  chatInteractive: LiveChatInteractiveConfig;
}

export interface WorldClockThemePalette {
  id: WorldClockTheme;
  name: string;
  bg: string;
  card: string;
  border: string;
  accent: string;
  text: string;
  muted: string;
}

export const WORLD_CLOCK_THEMES: Record<WorldClockTheme, WorldClockThemePalette> = {
  obsidian: {
    id: "obsidian",
    name: "Obsidian Studio",
    bg: "#0B111E",
    card: "#111A2E",
    border: "#23304C",
    accent: "#2DD4BF",
    text: "#F8FAFC",
    muted: "#94A3B8",
  },
  observatory: {
    id: "observatory",
    name: "Observatory Indigo",
    bg: "#090D18",
    card: "#121829",
    border: "#29324D",
    accent: "#60A5FA",
    text: "#F8FAFC",
    muted: "#94A3B8",
  },
  emerald: {
    id: "emerald",
    name: "Emerald Meridian",
    bg: "#081312",
    card: "#0F201D",
    border: "#1E3D37",
    accent: "#34D399",
    text: "#F4FBF9",
    muted: "#87AEA6",
  },
  amber_archive: {
    id: "amber_archive",
    name: "Amber Chronicle",
    bg: "#120F0A",
    card: "#1B160F",
    border: "#3A2E1E",
    accent: "#F59E0B",
    text: "#FAF8F5",
    muted: "#B5A692",
  },
  violet_cosmos: {
    id: "violet_cosmos",
    name: "Cosmos Violet",
    bg: "#0A0916",
    card: "#131126",
    border: "#2B274F",
    accent: "#A78BFA",
    text: "#F8FAFC",
    muted: "#9E9BBF",
  },
};

export const WORLD_CLOCK_DEFAULT_CITIES: WorldClockCity[] = [
  { id: "dhaka", label: "Dhaka", timeZone: "Asia/Dhaka" },
  { id: "london", label: "London", timeZone: "Europe/London" },
  { id: "new-york", label: "New York", timeZone: "America/New_York" },
  { id: "dubai", label: "Dubai", timeZone: "Asia/Dubai" },
  { id: "tokyo", label: "Tokyo", timeZone: "Asia/Tokyo" },
  { id: "sydney", label: "Sydney", timeZone: "Australia/Sydney" },
  { id: "singapore", label: "Singapore", timeZone: "Asia/Singapore" },
];

export const POMODORO_DEFAULT_QUOTES: string[] = [
  "Small daily progress builds extraordinary long-term mastery.",
  "Deep focus is a quiet superpower in a noisy world.",
  "Do one meaningful block well before checking the clock.",
  "Consistency beats intensity when you show up every session.",
  "Protect this 25-minute window like an unbreakable appointment.",
  "Rest intentionally so your next focus cycle starts sharp.",
  "Clarity comes from action, not from waiting to feel ready.",
  "Every completed timer is proof you kept a promise to yourself.",
  "Breathe slowly, clear distractions, finish what matters first.",
  "Slow, steady attention turns hard topics into second nature.",
];

export const WORLD_CLOCK_AMBIENT_PRESETS: Array<{
  id: WorldClockAmbientPreset;
  label: string;
  description: string;
}> = [
  {
    id: "makkah_peace",
    label: "Haramain Dusk Pad",
    description: "Warm Hijaz-inspired serene harmonic pad for Makkah & reflection streams",
  },
  {
    id: "ocean_waves",
    label: "Ocean Shore Waves",
    description: "Rhythmic slow rolling sea surf gently sweeping across warm stereo air",
  },
  {
    id: "midnight_lofi",
    label: "Midnight Study Chords",
    description: "Mellow Cmaj9 electric-piano sustain crafted for deep focus & chill rooms",
  },
  {
    id: "rain_thunder",
    label: "Evening Storm & Rain",
    description: "Rich night rainfall layered with gentle rolling distant thunder warmth",
  },
  {
    id: "warm_drone",
    label: "Warm Analog Drone",
    description: "Gentle stereo harmonic A-minor fifth pad (~44.1 kHz, zero download)",
  },
  {
    id: "soft_rain",
    label: "Soft Filtered Rain",
    description: "Band-passed pink breeze for calm 24/7 study & clock background",
  },
  {
    id: "harmonic_chord",
    label: "Celestial Harmonic Pad",
    description: "Slowly breathing Cmaj7 ambient sine sustain with stereo drift",
  },
];

function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "::1" ||
    host === "::" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (net.isIPv6(host)) {
    if (
      host === "::1" ||
      host === "::" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("::ffff:127.") ||
      host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:192.168.")
    ) {
      return true;
    }
  }
  return false;
}

export function validatePublicHttpUrl(
  raw: string
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "URL is required." };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid URL format." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Only https:// and http:// URLs are allowed." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Embedded URL credentials are not allowed." };
  }
  if (isPrivateHost(parsed.hostname)) {
    return { ok: false, error: "Private or loopback hosts are not allowed." };
  }
  return { ok: true, url: parsed.toString() };
}

export function isValidIanaTimeZone(tz: string): boolean {
  const clean = tz.trim();
  if (!clean) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: clean }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizePomodoroConfig(input: unknown): PomodoroConfig {
  const raw = (input && typeof input === "object" ? input : {}) as Partial<PomodoroConfig>;
  const focusMinutes = clampInt(raw.focusMinutes, 1, 120, 25);
  const breakMinutes = clampInt(raw.breakMinutes, 1, 60, 5);
  const longBreakMinutes = clampInt(raw.longBreakMinutes, 1, 90, 15);
  const cyclesBeforeLongBreak = clampInt(raw.cyclesBeforeLongBreak, 1, 8, 4);
  const quoteRotateSeconds = clampInt(raw.quoteRotateSeconds, 10, 600, 45);

  const quotes: string[] = [];
  if (Array.isArray(raw.quotes)) {
    for (const q of raw.quotes) {
      if (typeof q !== "string") continue;
      const trimmed = q.trim().replace(/\s+/g, " ").slice(0, 140);
      if (trimmed) quotes.push(trimmed);
      if (quotes.length >= 30) break;
    }
  }
  if (quotes.length === 0) {
    quotes.push(...POMODORO_DEFAULT_QUOTES);
  }

  const rawTz = typeof raw.localTimeZone === "string" ? raw.localTimeZone.trim() : "";
  const localTimeZone = rawTz && isValidIanaTimeZone(rawTz) ? rawTz : "Asia/Dhaka";
  const localCityLabel =
    typeof raw.localCityLabel === "string" && raw.localCityLabel.trim()
      ? raw.localCityLabel.trim().slice(0, 28)
      : localTimeZone.split("/").pop()?.replace(/_/g, " ") || "Dhaka";

  return {
    focusMinutes,
    breakMinutes,
    longBreakMinutes,
    cyclesBeforeLongBreak,
    quoteRotateSeconds,
    quotes,
    showLocalClock: raw.showLocalClock !== false,
    localTimeZone,
    localCityLabel,
  };
}

export function normalizeWorldClockConfig(input: unknown): WorldClockConfig {
  const raw = (input && typeof input === "object" ? input : {}) as Partial<WorldClockConfig>;
  const screenMode: WorldClockScreenMode =
    raw.screenMode === "makkah_madinah" ||
    raw.screenMode === "pomodoro" ||
    raw.screenMode === "category_cards" ||
    raw.screenMode === "quiz"
      ? raw.screenMode
      : "world_clock";
  const category =
    screenMode === "category_cards" || screenMode === "quiz" || raw.category
      ? normalizeCategoryConfig(raw.category, screenMode === "quiz" ? "quiz" : "education")
      : undefined;
  const preset = category ? getCategoryPreset(category.categoryId) : null;

  const theme: WorldClockTheme =
    raw.theme === "observatory" ||
    raw.theme === "emerald" ||
    raw.theme === "amber_archive" ||
    raw.theme === "violet_cosmos"
      ? raw.theme
      : screenMode === "makkah_madinah"
        ? "amber_archive"
        : preset?.recommendedTheme ?? "obsidian";
  const sceneVisual: WorldClockSceneVisual =
    raw.sceneVisual === "makkah_haram" ||
    raw.sceneVisual === "madinah_nabawi" ||
    raw.sceneVisual === "cosmos_earth" ||
    raw.sceneVisual === "coral_aquarium" ||
    raw.sceneVisual === "lofi_study" ||
    raw.sceneVisual === "custom_video"
      ? raw.sceneVisual
      : "auto";
  const timeFormat: "12h" | "24h" = raw.timeFormat === "24h" ? "24h" : "12h";
  const showSeconds = raw.showSeconds !== false;
  const defaultHeadline =
    screenMode === "makkah_madinah"
      ? "MAKKAH & MADINAH LIVE · 24/7"
      : screenMode === "pomodoro"
        ? "24/7 FOCUS STUDY · POMODORO LIVE"
        : preset
          ? preset.headline
          : "WORLD TIME · 24/7 LIVE";
  const defaultTagline =
    screenMode === "makkah_madinah"
      ? "All 114 Surahs Sequential · Haramain Clocks, Hijri & Adhan Countdown"
      : screenMode === "pomodoro"
        ? "Deep Work Cycles, Break Timer & Ambient Soundscape"
        : preset
          ? preset.tagline
          : "Synchronized Global Clock & Continuous Ambient Audio";
  const headline =
    typeof raw.headline === "string" && raw.headline.trim()
      ? raw.headline.trim().slice(0, 60)
      : defaultHeadline;
  const tagline =
    typeof raw.tagline === "string" && raw.tagline.trim()
      ? raw.tagline.trim().slice(0, 90)
      : defaultTagline;

  const audioMode: WorldClockAudioMode =
    raw.audioMode === "url" ? "url" : raw.audioMode === "quran_all" ? "quran_all" : "ambient";
  const ambientPreset: WorldClockAmbientPreset =
    raw.ambientPreset === "soft_rain" ||
    raw.ambientPreset === "harmonic_chord" ||
    raw.ambientPreset === "makkah_peace" ||
    raw.ambientPreset === "ocean_waves" ||
    raw.ambientPreset === "midnight_lofi" ||
    raw.ambientPreset === "rain_thunder"
      ? raw.ambientPreset
      : "warm_drone";

  let audioUrl: string | null = null;
  if (typeof raw.audioUrl === "string" && raw.audioUrl.trim()) {
    const check = validatePublicHttpUrl(raw.audioUrl);
    if (check.ok) audioUrl = check.url;
  }

  let backgroundImageUrl: string | null = null;
  if (typeof raw.backgroundImageUrl === "string" && raw.backgroundImageUrl.trim()) {
    const check = validatePublicHttpUrl(raw.backgroundImageUrl);
    if (check.ok) backgroundImageUrl = check.url;
  }

  let backgroundVideoUrl: string | null = null;
  if (typeof raw.backgroundVideoUrl === "string" && raw.backgroundVideoUrl.trim()) {
    const check = validatePublicHttpUrl(raw.backgroundVideoUrl);
    if (check.ok) backgroundVideoUrl = check.url;
  }

  const audioTitle =
    typeof raw.audioTitle === "string" && raw.audioTitle.trim()
      ? raw.audioTitle.trim().slice(0, 120)
      : null;

  const audioPlaylist: WorldClockAudioTrack[] = [];
  const seenAudioUrls = new Set<string>();
  if (Array.isArray(raw.audioPlaylist)) {
    for (let i = 0; i < raw.audioPlaylist.length && audioPlaylist.length < 12; i++) {
      const entry = raw.audioPlaylist[i];
      if (!entry || typeof entry !== "object") continue;
      if (typeof entry.url !== "string" || !entry.url.trim()) continue;
      const check = validatePublicHttpUrl(entry.url);
      if (!check.ok || seenAudioUrls.has(check.url)) continue;
      seenAudioUrls.add(check.url);
      const tTitle =
        typeof entry.title === "string" && entry.title.trim()
          ? entry.title.trim().slice(0, 120)
          : null;
      audioPlaylist.push({
        id:
          typeof entry.id === "string" && entry.id.trim()
            ? entry.id.trim().slice(0, 40)
            : `aud-${audioPlaylist.length + 1}`,
        url: check.url,
        title: tTitle,
      });
    }
  }
  if (audioPlaylist.length === 0 && audioUrl) {
    audioPlaylist.push({
      id: "aud-1",
      url: audioUrl,
      title: audioTitle,
    });
  }
  const effectiveAudioUrl = audioPlaylist[0]?.url ?? audioUrl;
  const effectiveAudioTitle = audioPlaylist[0]?.title ?? audioTitle;

  const enableChimes =
    typeof raw.enableChimes === "boolean"
      ? raw.enableChimes
      : screenMode === "pomodoro" || screenMode === "quiz" || screenMode === "makkah_madinah";

  const chatQuiz = normalizeChatQuizConfig(raw.chatQuiz, screenMode === "quiz");

  const rawRefresh = (
    raw.autoRefresh && typeof raw.autoRefresh === "object" ? raw.autoRefresh : {}
  ) as Partial<AiAutoRefreshConfig>;
  const autoRefresh: AiAutoRefreshConfig = {
    enabled: Boolean(rawRefresh.enabled),
    intervalHours: clampInt(rawRefresh.intervalHours, 1, 72, 6),
    provider: rawRefresh.provider === "nvidia" ? "nvidia" : "gemini",
    language:
      typeof rawRefresh.language === "string" && rawRefresh.language.trim()
        ? rawRefresh.language.trim().slice(0, 40)
        : "English",
    lastRefreshedAt:
      typeof rawRefresh.lastRefreshedAt === "string" && rawRefresh.lastRefreshedAt.trim()
        ? rawRefresh.lastRefreshedAt.trim().slice(0, 64)
        : null,
    refreshCount: clampInt(rawRefresh.refreshCount, 0, 1_000_000, 0),
    lastError:
      typeof rawRefresh.lastError === "string" && rawRefresh.lastError.trim()
        ? rawRefresh.lastError.trim().slice(0, 220)
        : null,
  };

  const rawSacred = (raw.sacred && typeof raw.sacred === "object" ? raw.sacred : {}) as Partial<SacredLiveConfig>;
  const validCities: SacredCityId[] = ["makkah", "madinah", "dhaka", "istanbul", "london", "new_york", "jakarta"];
  const sacred: SacredLiveConfig = {
    cityId: validCities.includes(rawSacred.cityId as SacredCityId) ? (rawSacred.cityId as SacredCityId) : "makkah",
    showMadinahClock: rawSacred.showMadinahClock !== false,
    showPrayerTimes: rawSacred.showPrayerTimes !== false,
    showHijriDate: rawSacred.showHijriDate !== false,
    reflectionRotateSeconds: clampInt(rawSacred.reflectionRotateSeconds, 10, 300, 35),
    useLiveVideo: rawSacred.useLiveVideo !== false,
  };

  const rawQuran = (raw.quranConfig && typeof raw.quranConfig === "object" ? raw.quranConfig : {}) as Partial<QuranPlaylistConfig>;
  const quranConfig: QuranPlaylistConfig = {
    reciterId:
      rawQuran.reciterId === "maher" || rawQuran.reciterId === "alafasy"
        ? rawQuran.reciterId
        : "sudais",
    startSurah: clampInt(rawQuran.startSurah, 1, 114, 1),
    autoContinue: rawQuran.autoContinue !== false,
  };

  const rawSub = (raw.subGoal && typeof raw.subGoal === "object" ? raw.subGoal : {}) as Partial<LiveSubGoalConfig>;
  const subGoal: LiveSubGoalConfig = {
    enabled: rawSub.enabled !== false,
    targetCount: clampInt(rawSub.targetCount, 10, 100_000_000, 1000),
    label:
      typeof rawSub.label === "string" && rawSub.label.trim()
        ? rawSub.label.trim().slice(0, 60)
        : "Subscribe to join 24/7 Live",
  };

  const rawTicker = (raw.ticker && typeof raw.ticker === "object" ? raw.ticker : {}) as Partial<LiveTickerConfig>;
  const tickerItems: string[] = [];
  if (Array.isArray(rawTicker.items)) {
    for (const item of rawTicker.items) {
      if (typeof item === "string" && item.trim()) {
        tickerItems.push(item.trim().slice(0, 100));
        if (tickerItems.length >= 10) break;
      }
    }
  }
  if (tickerItems.length === 0) {
    tickerItems.push(
      "Subscribe & turn on notifications for 24/7 Peace & Live Sessions",
      "Chat Commands: !ameen  !sub  !heart  !makkah  !madinah  !surah 36"
    );
  }
  const ticker: LiveTickerConfig = {
    enabled: rawTicker.enabled !== false,
    items: tickerItems,
    breakingText:
      typeof rawTicker.breakingText === "string" && rawTicker.breakingText.trim()
        ? rawTicker.breakingText.trim().slice(0, 110)
        : null,
  };

  const rawInteractive = (
    raw.chatInteractive && typeof raw.chatInteractive === "object" ? raw.chatInteractive : {}
  ) as Partial<LiveChatInteractiveConfig>;
  const chatInteractive: LiveChatInteractiveConfig = {
    enabled: rawInteractive.enabled !== false,
    allowSceneCommands: rawInteractive.allowSceneCommands !== false,
    allowSurahCommands: rawInteractive.allowSurahCommands !== false,
    autoSwitchVotes: clampInt(rawInteractive.autoSwitchVotes, 1, 50, 3),
  };

  const cities: WorldClockCity[] = [];
  const seenZones = new Set<string>();
  if (Array.isArray(raw.cities)) {
    for (let i = 0; i < raw.cities.length && cities.length < 7; i++) {
      const c = raw.cities[i];
      if (!c || typeof c !== "object") continue;
      const tz = typeof c.timeZone === "string" ? c.timeZone.trim() : "";
      if (!tz || !isValidIanaTimeZone(tz)) continue;
      const label =
        typeof c.label === "string" && c.label.trim()
          ? c.label.trim().slice(0, 28)
          : tz.split("/").pop()?.replace(/_/g, " ") || tz;
      const dedupeKey = `${label.toLowerCase()}::${tz.toLowerCase()}`;
      if (seenZones.has(dedupeKey)) continue;
      seenZones.add(dedupeKey);
      cities.push({
        id:
          typeof c.id === "string" && c.id.trim()
            ? c.id.trim().slice(0, 32)
            : `city-${cities.length + 1}`,
        label,
        timeZone: tz,
      });
    }
  }

  if (cities.length === 0) {
    for (const def of WORLD_CLOCK_DEFAULT_CITIES) {
      cities.push({ ...def });
    }
  }

  return {
    screenMode,
    theme,
    sceneVisual,
    headline,
    tagline,
    timeFormat,
    showSeconds,
    cities,
    audioMode,
    audioUrl: effectiveAudioUrl,
    audioTitle: effectiveAudioTitle,
    audioPlaylist,
    ambientPreset,
    enableChimes,
    backgroundImageUrl,
    backgroundVideoUrl,
    pomodoro: normalizePomodoroConfig(raw.pomodoro),
    ...(category ? { category } : {}),
    chatQuiz,
    autoRefresh,
    sacred,
    quranConfig,
    subGoal,
    ticker,
    chatInteractive,
  };
}

export function parseWorldClockConfigJson(raw: string | null | undefined): WorldClockConfig | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    return normalizeWorldClockConfig(parsed);
  } catch {
    return null;
  }
}

export function formatWorldClockCityDisplay(
  city: WorldClockCity,
  opts?: { date?: Date; timeFormat?: "12h" | "24h"; showSeconds?: boolean }
): { timeText: string; dateText: string; offsetText: string } {
  const now = opts?.date ?? new Date();
  const is24 = opts?.timeFormat === "24h";
  const showSeconds = opts?.showSeconds !== false;

  const timeFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: city.timeZone,
    hour: "2-digit",
    minute: "2-digit",
    ...(showSeconds ? { second: "2-digit" } : {}),
    hour12: !is24,
  });

  const dateFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: city.timeZone,
    weekday: "short",
    month: "short",
    day: "2-digit",
    year: "numeric",
  });

  const fullDateFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: city.timeZone,
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  let offsetText = "UTC";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: city.timeZone,
      timeZoneName: "shortOffset",
    }).formatToParts(now);
    offsetText = parts.find((p) => p.type === "timeZoneName")?.value || "UTC";
  } catch {
    offsetText = city.timeZone;
  }

  const timeText = timeFmt.format(now).replace(/\u202f/g, " ");
  const dateText = opts?.showSeconds === false ? dateFmt.format(now) : fullDateFmt.format(now);
  return {
    timeText,
    dateText,
    offsetText,
  };
}

export interface FormattedWorldClockFrameLines {
  heroTime: string;
  heroDate: string;
  utcTime: string;
  utcDate: string;
  footerStatus: string;
  secondary: Array<{ id: string; timeText: string; dateLine: string }>;
}

export function formatWorldClockLines(
  config: WorldClockConfig,
  date: Date = new Date()
): FormattedWorldClockFrameLines {
  const heroCity = config.cities[0] ?? WORLD_CLOCK_DEFAULT_CITIES[0];
  const hero = formatWorldClockCityDisplay(heroCity, {
    date,
    timeFormat: config.timeFormat,
    showSeconds: config.showSeconds,
  });

  const utcCity: WorldClockCity = { id: "utc", label: "UTC", timeZone: "UTC" };
  const utc = formatWorldClockCityDisplay(utcCity, {
    date,
    timeFormat: "24h",
    showSeconds: config.showSeconds,
  });

  const utcShortDate = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);

  const secondaryCities = config.cities.slice(1, 7);
  const secondary = secondaryCities.map((city) => {
    const shortDate = new Intl.DateTimeFormat("en-US", {
      timeZone: city.timeZone,
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(date);
    const disp = formatWorldClockCityDisplay(city, {
      date,
      timeFormat: config.timeFormat,
      showSeconds: config.showSeconds,
    });
    return {
      id: city.id,
      timeText: disp.timeText,
      dateLine: `${shortDate}  ·  ${disp.offsetText}`,
    };
  });

  const isoStamp = date.toISOString().slice(0, 19).replace("T", " ") + " UTC";

  return {
    heroTime: hero.timeText,
    heroDate: `${hero.dateText}  ·  ${hero.offsetText}`,
    utcTime: `${utc.timeText} UTC`,
    utcDate: utcShortDate,
    footerStatus: `SYNC ${isoStamp}`,
    secondary,
  };
}

export type PomodoroPhase = "focus" | "short_break" | "long_break";

export interface PomodoroFrameState {
  phase: PomodoroPhase;
  phaseLabel: string;
  phaseSubLabel: string;
  remainingSecs: number;
  remainingText: string;
  progressPct: number;
  progressBarText: string;
  cycleNumber: number;
  totalCyclesBeforeLong: number;
  cycleMetaText: string;
  quoteIndex: number;
  quoteText: string;
  quoteLines: string[];
  localClockLine: string;
  footerStatus: string;
}

export function wrapStudyQuoteLines(quote: string, maxChars = 58, maxLines = 3): string[] {
  const words = quote.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  const usedCount = lines.join(" ").split(/\s+/).filter(Boolean).length + (current ? current.split(/\s+/).filter(Boolean).length : 0);
  if (current) {
    if (usedCount < words.length && current.length > maxChars - 3) {
      current = `${current.slice(0, maxChars - 3)}...`;
    } else if (usedCount < words.length) {
      current = `${current} ${words.slice(usedCount).join(" ")}`.slice(0, maxChars);
    }
    lines.push(current);
  }
  while (lines.length < maxLines) lines.push("");
  return lines.slice(0, maxLines);
}

function formatCountdownClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function computePomodoroState(
  config: WorldClockConfig,
  opts: { startedAtMs: number; nowMs?: number }
): PomodoroFrameState {
  const pomo = config.pomodoro ?? normalizePomodoroConfig({});
  const nowMs = opts.nowMs ?? Date.now();
  const focusSecs = Math.max(60, pomo.focusMinutes * 60);
  const breakSecs = Math.max(60, pomo.breakMinutes * 60);
  const longBreakSecs = Math.max(60, pomo.longBreakMinutes * 60);
  const totalCycles = Math.max(1, pomo.cyclesBeforeLongBreak);

  const superCycleSecs =
    (totalCycles - 1) * (focusSecs + breakSecs) + (focusSecs + longBreakSecs);
  const elapsedSecs = Math.max(0, Math.floor((nowMs - opts.startedAtMs) / 1000));
  let cursor = elapsedSecs % Math.max(1, superCycleSecs);

  let phase: PomodoroPhase = "focus";
  let cycleNumber = 1;
  let phaseTotalSecs = focusSecs;
  let phaseElapsedSecs = 0;

  for (let i = 0; i < totalCycles; i++) {
    const isLast = i === totalCycles - 1;
    if (cursor < focusSecs) {
      phase = "focus";
      cycleNumber = i + 1;
      phaseTotalSecs = focusSecs;
      phaseElapsedSecs = cursor;
      break;
    }
    cursor -= focusSecs;
    const brkLen = isLast ? longBreakSecs : breakSecs;
    if (cursor < brkLen) {
      phase = isLast ? "long_break" : "short_break";
      cycleNumber = i + 1;
      phaseTotalSecs = brkLen;
      phaseElapsedSecs = cursor;
      break;
    }
    cursor -= brkLen;
  }

  const remainingSecs = Math.max(0, phaseTotalSecs - phaseElapsedSecs);
  const progressPct = Math.max(
    0,
    Math.min(100, Math.round((phaseElapsedSecs / Math.max(1, phaseTotalSecs)) * 100))
  );
  const barSlots = 28;
  const filledSlots = Math.max(0, Math.min(barSlots, Math.round((progressPct / 100) * barSlots)));
  const progressBarText = `${"█".repeat(filledSlots)}${"░".repeat(barSlots - filledSlots)}  ${String(progressPct).padStart(3, " ")}%`;

  const phaseLabel =
    phase === "focus"
      ? `DEEP FOCUS  ·  CYCLE ${cycleNumber} OF ${totalCycles}`
      : phase === "short_break"
        ? `SHORT BREAK  ·  CYCLE ${cycleNumber} OF ${totalCycles}`
        : `LONG BREAK  ·  ROUND COMPLETE`;

  const phaseSubLabel =
    phase === "focus"
      ? `NEXT: ${cycleNumber === totalCycles ? `${pomo.longBreakMinutes}M LONG BREAK` : `${pomo.breakMinutes}M SHORT BREAK`}`
      : `NEXT: FOCUS CYCLE ${cycleNumber === totalCycles ? 1 : cycleNumber + 1}`;

  const cycleMetaText = `TARGET ${pomo.focusMinutes}M / ${pomo.breakMinutes}M · LONG ${pomo.longBreakMinutes}M`;

  const quotes = pomo.quotes.length > 0 ? pomo.quotes : POMODORO_DEFAULT_QUOTES;
  const quoteIndex = Math.floor(elapsedSecs / Math.max(10, pomo.quoteRotateSeconds)) % quotes.length;
  const quoteText = quotes[quoteIndex];
  const quoteLines = wrapStudyQuoteLines(`"${quoteText}"`, 58, 3);

  const nowDate = new Date(nowMs);
  let localClockLine = "";
  if (pomo.showLocalClock) {
    const loc = formatWorldClockCityDisplay(
      { id: "local", label: pomo.localCityLabel, timeZone: pomo.localTimeZone },
      { date: nowDate, timeFormat: config.timeFormat, showSeconds: false }
    );
    localClockLine = `${pomo.localCityLabel.toUpperCase()}  ·  ${loc.timeText}`;
  }

  const isoStamp = nowDate.toISOString().slice(0, 19).replace("T", " ") + " UTC";

  return {
    phase,
    phaseLabel,
    phaseSubLabel,
    remainingSecs,
    remainingText: formatCountdownClock(remainingSecs),
    progressPct,
    progressBarText,
    cycleNumber,
    totalCyclesBeforeLong: totalCycles,
    cycleMetaText,
    quoteIndex,
    quoteText,
    quoteLines,
    localClockLine,
    footerStatus: `SYNC ${isoStamp}`,
  };
}

export function buildAmbientAudioFilter(preset: WorldClockAmbientPreset): string {
  switch (preset) {
    case "makkah_peace":
      return "aevalsrc=0.07*sin(2*PI*146.83*t)+0.05*sin(2*PI*220*t)+0.035*sin(2*PI*293.66*t)*(0.8+0.2*sin(2*PI*0.09*t))+0.025*sin(2*PI*369.99*t)|0.07*sin(2*PI*147.0*t)+0.05*sin(2*PI*219.8*t)+0.035*sin(2*PI*294.1*t)*(0.8+0.2*cos(2*PI*0.09*t))+0.025*sin(2*PI*370.4*t):s=44100:c=stereo";
    case "ocean_waves":
      return "anoisesrc=color=pink:amplitude=0.06:sample_rate=44100,lowpass=f=680,tremolo=f=0.14:d=0.65,pan=stereo|c0=c0|c1=0.92*c0";
    case "midnight_lofi":
      return "aevalsrc=0.065*sin(2*PI*130.81*t)+0.045*sin(2*PI*164.81*t)+0.04*sin(2*PI*246.94*t)+0.03*sin(2*PI*293.66*t)*(0.7+0.3*sin(2*PI*0.11*t))|0.065*sin(2*PI*131.0*t)+0.045*sin(2*PI*165.1*t)+0.04*sin(2*PI*247.3*t)+0.03*sin(2*PI*294.1*t)*(0.7+0.3*cos(2*PI*0.11*t)):s=44100:c=stereo";
    case "rain_thunder":
      return "anoisesrc=color=brown:amplitude=0.08:sample_rate=44100,lowpass=f=900,highpass=f=60,tremolo=f=0.11:d=0.45,pan=stereo|c0=c0|c1=0.9*c0";
    case "soft_rain":
      return "anoisesrc=color=pink:amplitude=0.06:sample_rate=44100,lowpass=f=1150,highpass=f=120,pan=stereo|c0=c0|c1=c0";
    case "harmonic_chord":
      return "aevalsrc=0.07*sin(2*PI*130.81*t)+0.05*sin(2*PI*196*t)+0.04*sin(2*PI*246.94*t)+0.03*sin(2*PI*329.63*t)*(0.75+0.25*sin(2*PI*0.12*t))|0.07*sin(2*PI*131.0*t)+0.05*sin(2*PI*195.8*t)+0.04*sin(2*PI*247.1*t)+0.03*sin(2*PI*329.9*t)*(0.75+0.25*cos(2*PI*0.12*t)):s=44100:c=stereo";
    case "warm_drone":
    default:
      return "aevalsrc=0.09*sin(2*PI*110*t)+0.06*sin(2*PI*165*t)+0.04*sin(2*PI*220*t)+0.03*sin(2*PI*277.18*t)|0.09*sin(2*PI*110.3*t)+0.06*sin(2*PI*164.8*t)+0.04*sin(2*PI*220.4*t)+0.03*sin(2*PI*277.5*t):s=44100:c=stereo";
  }
}

export function resolveSceneBackdropFileName(
  sceneVisual: WorldClockSceneVisual,
  screenMode: WorldClockScreenMode,
  categoryId?: string,
  sacredCityId?: SacredCityId
): string {
  switch (sceneVisual) {
    case "makkah_haram":
      return "makkah-haram.jpg";
    case "madinah_nabawi":
      return "madinah-nabawi.jpg";
    case "coral_aquarium":
      return "coral-aquarium.jpg";
    case "lofi_study":
      return "lofi-study.jpg";
    case "cosmos_earth":
      return "cosmos-earth.jpg";
    case "auto":
    case "custom_video":
    default: {
      if (screenMode === "makkah_madinah") {
        return sacredCityId === "madinah" ? "madinah-nabawi.jpg" : "makkah-haram.jpg";
      }
      if (screenMode === "pomodoro") return "lofi-study.jpg";
      if (categoryId === "nature" || categoryId === "relaxation" || categoryId === "music") {
        return "coral-aquarium.jpg";
      }
      if (categoryId === "productivity" || categoryId === "creativity") {
        return "lofi-study.jpg";
      }
      return "cosmos-earth.jpg";
    }
  }
}

export function resolveLocalSceneAssetPath(
  sceneVisual: WorldClockSceneVisual,
  screenMode: WorldClockScreenMode,
  categoryId?: string,
  sacredCityId?: SacredCityId
): string | null {
  const fileName = resolveSceneBackdropFileName(sceneVisual, screenMode, categoryId, sacredCityId);
  const candidates = [
    path.resolve(process.cwd(), "artifacts/n3xus/public/scenes", fileName),
    path.resolve(process.cwd(), "../n3xus/public/scenes", fileName),
    path.resolve(process.cwd(), "dist/public/scenes", fileName),
    path.resolve(process.cwd(), "public/scenes", fileName),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function isDirectAudioStreamUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      host.includes("youtube.com") ||
      host === "youtu.be" ||
      host.includes("facebook.com") ||
      host === "fb.watch" ||
      host.includes("soundcloud.com") ||
      host.includes("vimeo.com") ||
      host.includes("twitch.tv")
    ) {
      return false;
    }
    const pathname = parsed.pathname.toLowerCase();
    return /\.(mp3|m4a|aac|ogg|opus|wav|flac|m3u8|pls|m3u)$/i.test(pathname);
  } catch {
    return false;
  }
}

export type PreparedWorldClockAudio =
  | {
      kind: "lavfi";
      lavfiInput: string;
      displayLabel: string;
      isInfinite: true;
      httpProxy: null;
      audioHeaders: null;
    }
  | {
      kind: "file";
      filePath: string;
      displayLabel: string;
      isInfinite: false;
      httpProxy: null;
      audioHeaders: null;
    }
  | {
      kind: "url";
      url: string;
      displayLabel: string;
      isInfinite: boolean;
      loopAudio: boolean;
      httpProxy: string | null;
      audioHeaders: string | null;
    }
  | {
      kind: "pcm_relay";
      url: string;
      displayLabel: string;
      isInfinite: true;
      httpProxy: null;
      audioHeaders: null;
    };

export function resolveLiveBackdropVideoUrl(config: WorldClockConfig): string | null {
  if (config.sceneVisual === "custom_video" && config.backgroundVideoUrl) {
    const check = validatePublicHttpUrl(config.backgroundVideoUrl);
    if (check.ok) return check.url;
  }
  if (config.backgroundImageUrl) {
    return null;
  }
  if (config.sacred?.useLiveVideo !== false) {
    const feed = resolveSacredLiveFeed(
      config.sceneVisual,
      config.sacred?.cityId,
      config.screenMode
    );
    if (feed) return feed.hlsUrl;
  }
  return null;
}

export function buildWorldClockFfmpegArgs(opts: {
  backdropPngPath: string;
  liveFilterScriptPath: string;
  complexFilterScriptPath?: string | null;
  liveVideoUrl?: string | null;
  hudOverlayPngPath?: string | null;
  liveVideoComplexFilterScriptPath?: string | null;
  rtmpDestination: string;
  audio: PreparedWorldClockAudio;
}): string[] {
  const isLiveVideoMode = Boolean(
    opts.liveVideoUrl &&
      opts.hudOverlayPngPath &&
      (opts.liveVideoComplexFilterScriptPath || opts.complexFilterScriptPath)
  );

  const args: string[] = [
    "-hide_banner",
    "-loglevel",
    "info",
    "-nostdin",
  ];

  if (isLiveVideoMode && opts.liveVideoUrl) {
    const isHlsVideo = /\.m3u8(\?|$)/i.test(opts.liveVideoUrl);
    args.push("-thread_queue_size", "512", "-re");
    if (!isHlsVideo) {
      args.push(
        "-stream_loop",
        "-1",
        "-reconnect",
        "1",
        "-reconnect_streamed",
        "1",
        "-reconnect_delay_max",
        "5"
      );
    }
    args.push("-i", opts.liveVideoUrl);
  } else {
    args.push(
      "-re",
      "-loop",
      "1",
      "-framerate",
      "10",
      "-i",
      opts.backdropPngPath
    );
  }

  if (opts.audio.kind === "lavfi") {
    args.push("-f", "lavfi", "-i", opts.audio.lavfiInput);
  } else if (opts.audio.kind === "file") {
    args.push("-thread_queue_size", "512", "-stream_loop", "-1", "-i", opts.audio.filePath);
  } else if (opts.audio.kind === "pcm_relay") {
    args.push("-thread_queue_size", "512", "-f", "s16le", "-ar", "44100", "-ac", "2", "-i", opts.audio.url);
  } else {
    args.push("-thread_queue_size", "512");
    if (opts.audio.loopAudio && !/\.m3u8(\?|$)/i.test(opts.audio.url)) {
      args.push("-stream_loop", "-1");
    }
    if (opts.audio.httpProxy && /^https?:\/\//i.test(opts.audio.httpProxy)) {
      args.push("-http_proxy", opts.audio.httpProxy);
    }
    if (!/\.m3u8(\?|$)/i.test(opts.audio.url)) {
      args.push("-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5");
    }
    if (opts.audio.audioHeaders) {
      args.push("-headers", opts.audio.audioHeaders);
    }
    args.push("-i", opts.audio.url);
  }

  if (isLiveVideoMode && opts.hudOverlayPngPath) {
    args.push("-i", opts.hudOverlayPngPath);
    const scriptPath = opts.liveVideoComplexFilterScriptPath || opts.complexFilterScriptPath!;
    args.push(
      "-filter_complex_script",
      scriptPath,
      "-map",
      "[vout]",
      "-map",
      "[aout]"
    );
  } else if (opts.complexFilterScriptPath) {
    args.push(
      "-filter_complex_script",
      opts.complexFilterScriptPath,
      "-map",
      "[vout]",
      "-map",
      "[aout]"
    );
  } else {
    args.push(
      "-filter_script:v",
      opts.liveFilterScriptPath,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0"
    );
  }

  if (isLiveVideoMode) {
    args.push(
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-tune",
      "zerolatency",
      "-threads",
      "1",
      "-b:v",
      "900k",
      "-maxrate",
      "1300k",
      "-bufsize",
      "2600k",
      "-g",
      "30",
      "-pix_fmt",
      "yuv420p"
    );
  } else {
    args.push(
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-tune",
      "stillimage",
      "-threads",
      "1",
      "-b:v",
      "350k",
      "-maxrate",
      "500k",
      "-bufsize",
      "1000k",
      "-g",
      "20",
      "-pix_fmt",
      "yuv420p"
    );
  }

  args.push(
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ar",
    "44100",
    "-ac",
    "2",
    "-flvflags",
    "no_duration_filesize",
    "-f",
    "flv",
    opts.rtmpDestination
  );

  return args;
}

interface StudioFontPaths {
  sansBold: string;
  sansRegular: string;
  monoBold: string;
  monoRegular: string;
}

function resolveStudioFonts(): StudioFontPaths {
  const base = "/usr/share/fonts/truetype/dejavu";
  const sansBold = `${base}/DejaVuSans-Bold.ttf`;
  const sansRegular = `${base}/DejaVuSans.ttf`;
  const monoBold = `${base}/DejaVuSansMono-Bold.ttf`;
  const monoRegular = `${base}/DejaVuSansMono.ttf`;
  return {
    sansBold: existsSync(sansBold) ? sansBold : sansRegular,
    sansRegular: existsSync(sansRegular) ? sansRegular : sansBold,
    monoBold: existsSync(monoBold) ? monoBold : sansBold,
    monoRegular: existsSync(monoRegular) ? monoRegular : sansRegular,
  };
}

interface CardSlotLayout {
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
  compact: boolean;
}

function computeSecondaryCardSlots(count: number): CardSlotLayout[] {
  const safeCount = Math.max(0, Math.min(6, count));
  if (safeCount === 0) return [];
  const totalW = 1168;
  const startX = 56;
  const gapX = 20;

  if (safeCount <= 3) {
    const cols = safeCount;
    const cardW = Math.floor((totalW - (cols - 1) * gapX) / cols);
    return Array.from({ length: safeCount }, (_, i) => ({
      index: i,
      x: startX + i * (cardW + gapX),
      y: 374,
      w: cardW,
      h: 244,
      compact: false,
    }));
  }

  const cols = 3;
  const cardW = Math.floor((totalW - (cols - 1) * gapX) / cols);
  return Array.from({ length: safeCount }, (_, i) => {
    const row = Math.floor(i / 3);
    const col = i % 3;
    return {
      index: i,
      x: startX + col * (cardW + gapX),
      y: row === 0 ? 364 : 504,
      w: cardW,
      h: 124,
      compact: true,
    };
  });
}

function atomicWriteTextFile(filePath: string, content: string): void {
  const tmpPath = `${filePath}.tmp`;
  writeFileSync(tmpPath, content, "utf8");
  renameSync(tmpPath, filePath);
}

async function runFfmpegOneShot(args: string[], captureStdout = false, signal?: AbortSignal): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const proc = spawn("ffmpeg", args, {
      stdio: ["ignore", captureStdout ? "pipe" : "ignore", "pipe"],
    });
    const chunks: Buffer[] = [];
    let errTail = "";
    let settled = false;

    const timer = setTimeout(() => {
      try { proc.kill("SIGKILL"); } catch { /* noop */ }
      if (!settled) {
        settled = true;
        reject(new Error("FFmpeg world clock render timed out."));
      }
    }, 25_000);

    const onAbort = () => {
      try { proc.kill("SIGKILL"); } catch { /* noop */ }
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(new Error("Cancelled"));
      }
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    proc.stdout?.on("data", (d: Buffer) => chunks.push(d));
    proc.stderr?.on("data", (d: Buffer) => {
      errTail = (errTail + d.toString("utf8")).slice(-500);
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (settled) return;
      settled = true;
      if (code === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        reject(new Error(errTail || `FFmpeg exited with code ${code}`));
      }
    });
  });
}

async function downloadBackgroundImageIfProvided(
  url: string | null,
  destPath: string,
  signal?: AbortSignal
): Promise<boolean> {
  if (!url) return false;
  try {
    const check = validatePublicHttpUrl(url);
    if (!check.ok) return false;
    const res = await fetch(check.url, {
      redirect: "follow",
      headers: { "User-Agent": "N3XUS-Studio/1.0" },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
    });
    if (!res.ok) return false;
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.startsWith("image/")) return false;
    const arr = new Uint8Array(await res.arrayBuffer());
    if (arr.byteLength < 100 || arr.byteLength > 6 * 1024 * 1024) return false;
    writeFileSync(destPath, arr);
    return true;
  } catch {
    return false;
  }
}

export interface WorldClockTickMeta {
  screenMode: WorldClockScreenMode;
  pomodoroPhase?: PomodoroPhase;
  quizCardIndex?: number;
  quizPhase?: "think" | "reveal" | "present";
  quizCorrectIndex?: number;
  sacredNextPrayerLabel?: string;
}

export interface WorldClockWorkspace {
  workDir: string;
  backdropPngPath: string;
  hudOverlayPngPath: string | null;
  liveVideoUrl: string | null;
  liveFilterScriptPath: string;
  complexFilterScriptPath: string;
  liveVideoComplexFilterScriptPath: string | null;
  updateTick: (now?: Date) => WorldClockTickMeta;
  updateConfig: (nextConfig: WorldClockConfig) => void;
  setAudioDisplayLabel: (label: string) => void;
  setQuizLeaderboardOverlay: (leadersLine: string, votesLine: string) => void;
  setSubGoalOverlay: (text: string) => void;
  setTickerOverlay: (text: string) => void;
  setInteractiveOverlay: (text: string) => void;
  setSurahOverlay: (title: string, counter?: string) => void;
  cleanup: () => void;
}

function buildComplexFilterContent(
  liveFilters: string[],
  accentHex: string,
  liveVideoComposite = false
): string {
  const accent0x = accentHex.startsWith("#") ? `0x${accentHex.slice(1)}` : "0xF59E0B";
  if (liveVideoComposite) {
    return [
      `[0:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,fps=15,eq=brightness=-0.04:saturation=1.06[bgvid];`,
      `[bgvid][2:v]overlay=0:0,${liveFilters.join(",\n")},format=yuv420p[txt];`,
      `[1:a]asplit=2[aviz][aout];`,
      `[aviz]showfreqs=s=280x24:mode=bar:ascale=sqrt:fscale=log:colors=${accent0x}|0xF8FAFC,fps=15[spec];`,
      `[txt][spec]overlay=x=630:y=668[vout]`,
    ].join("\n");
  }
  return [
    `[0:v]${liveFilters.join(",\n")},format=yuv420p[txt];`,
    `[1:a]asplit=2[aviz][aout];`,
    `[aviz]showfreqs=s=280x24:mode=bar:ascale=sqrt:fscale=log:colors=${accent0x}|0xF8FAFC,fps=10[spec];`,
    `[txt][spec]overlay=x=630:y=668[vout]`,
  ].join("\n");
}

export async function createWorldClockWorkspace(
  workId: string,
  initialConfig: WorldClockConfig,
  audioDisplayLabel: string,
  signal?: AbortSignal,
  startedAtMs?: number
): Promise<WorldClockWorkspace> {
  let config = initialConfig;
  const workDir = path.join("/tmp", `n3xus-247-${workId}`);
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });

  const fonts = resolveStudioFonts();
  const palette = WORLD_CLOCK_THEMES[config.theme] ?? WORLD_CLOCK_THEMES.obsidian;
  const headlineFile = path.join(workDir, "label-headline.txt");
  const taglineFile = path.join(workDir, "label-tagline.txt");
  const footerLeftFile = path.join(workDir, "label-footer.txt");
  const subGoalFile = path.join(workDir, "overlay-subgoal.txt");
  const tickerFile = path.join(workDir, "overlay-ticker.txt");
  const interactiveFile = path.join(workDir, "overlay-interactive.txt");
  const surahTitleFile = path.join(workDir, "overlay-surah-title.txt");
  const surahCounterFile = path.join(workDir, "overlay-surah-counter.txt");

  writeFileSync(headlineFile, config.headline.toUpperCase(), "utf8");
  writeFileSync(taglineFile, config.tagline, "utf8");
  writeFileSync(footerLeftFile, `NOW PLAYING  ·  ${audioDisplayLabel.slice(0, 46)}`, "utf8");
  writeFileSync(
    subGoalFile,
    config.subGoal.enabled
      ? formatSubGoalBarText(null, config.subGoal.targetCount, config.subGoal.label)
      : "",
    "utf8"
  );
  writeFileSync(
    tickerFile,
    config.ticker.enabled
      ? formatTickerOverlayText(config.ticker.items, config.ticker.breakingText)
      : "",
    "utf8"
  );
  writeFileSync(
    interactiveFile,
    config.chatInteractive.enabled
      ? "CHAT COMMANDS: !ameen  !sub  !heart  !makkah  !madinah  !lofi  !surah 36"
      : "",
    "utf8"
  );

  const initialReciter = getQuranReciter(config.quranConfig?.reciterId);
  const initialSurah = getQuranSurah(config.quranConfig?.startSurah ?? 1);
  writeFileSync(
    surahTitleFile,
    `${initialSurah.number}. ${initialSurah.name} — ${initialSurah.meaning} (${initialSurah.ayahs} Ayahs · ${initialSurah.revelation})`,
    "utf8"
  );
  writeFileSync(
    surahCounterFile,
    `SURAH ${String(initialSurah.number).padStart(3, "0")} OF 114  ·  ${initialReciter.name.toUpperCase().slice(0, 32)}`,
    "utf8"
  );

  const setAudioDisplayLabel = (label: string) => {
    atomicWriteTextFile(footerLeftFile, `NOW PLAYING  ·  ${label.slice(0, 46)}`);
  };

  let quizLeadersText = "LIVE LEADERS: Type A, B, C or D in Live Chat during Think Time to score (+10 pts, +5 streak)!";
  let quizVotesText = "CHAT VOTES (0):   A: 0    B: 0    C: 0    D: 0";
  let quizLeadersFileRef: string | null = null;
  let quizVotesFileRef: string | null = null;

  const setQuizLeaderboardOverlay = (leadersLine: string, votesLine: string) => {
    quizLeadersText = leadersLine.slice(0, 108);
    quizVotesText = votesLine.slice(0, 96);
    if (quizLeadersFileRef) atomicWriteTextFile(quizLeadersFileRef, quizLeadersText);
    if (quizVotesFileRef) atomicWriteTextFile(quizVotesFileRef, quizVotesText);
  };

  const setSubGoalOverlay = (text: string) => {
    atomicWriteTextFile(subGoalFile, config.subGoal.enabled ? text.slice(0, 74) : "");
  };

  const setTickerOverlay = (text: string) => {
    atomicWriteTextFile(tickerFile, config.ticker.enabled ? text.slice(0, 118) : "");
  };

  const setInteractiveOverlay = (text: string) => {
    atomicWriteTextFile(interactiveFile, text.slice(0, 116));
  };

  const setSurahOverlay = (title: string, counter?: string) => {
    atomicWriteTextFile(surahTitleFile, title.slice(0, 88));
    if (counter !== undefined) {
      atomicWriteTextFile(surahCounterFile, counter.slice(0, 66));
    }
  };

  const customBgPath = path.join(workDir, "custom-bg");
  const hasCustomUrlBg = await downloadBackgroundImageIfProvided(config.backgroundImageUrl, customBgPath, signal);
  const localScenePath = hasCustomUrlBg
    ? null
    : resolveLocalSceneAssetPath(
        config.sceneVisual,
        config.screenMode,
        config.category?.categoryId,
        config.sacred?.cityId
      );
  const effectiveBgPath = hasCustomUrlBg ? customBgPath : localScenePath;

  const liveVideoUrl = resolveLiveBackdropVideoUrl(config);
  const backdropFilters: string[] = [];
  if (effectiveBgPath) {
    backdropFilters.push(
      `scale=1280:720:force_original_aspect_ratio=increase`,
      `crop=1280:720`,
      `drawbox=x=0:y=0:w=1280:h=720:color=${palette.bg}@0.44:t=fill`
    );
  }

  const headerStaticFilters: string[] = [
    `drawtext=fontfile=${fonts.sansBold}:textfile=${headlineFile}:fontsize=20:fontcolor=${palette.accent}:x=56:y=34`,
    `drawtext=fontfile=${fonts.sansRegular}:textfile=${taglineFile}:fontsize=14:fontcolor=${palette.muted}:x=1224-tw:y=36`,
    `drawbox=x=56:y=88:w=1168:h=1:color=${palette.border}@0.85:t=fill`,
  ];

  const footerStatusFile = path.join(workDir, "footer-status.txt");
  const bgInputArgs = effectiveBgPath
    ? ["-i", effectiveBgPath]
    : ["-f", "lavfi", "-i", `color=c=${palette.bg}:s=1280x720:r=1`];

  const renderBackdropAndOptionalHud = async (
    cardFilters: string[]
  ): Promise<{ backdropPngPath: string; hudOverlayPngPath: string | null }> => {
    const backdropVfPath = path.join(workDir, "backdrop.vf");
    const backdropPngPath = path.join(workDir, "backdrop.png");
    writeFileSync(backdropVfPath, [...backdropFilters, ...headerStaticFilters, ...cardFilters].join(",\n"), "utf8");

    await runFfmpegOneShot(
      [
        "-hide_banner",
        "-loglevel",
        "error",
        ...bgInputArgs,
        "-filter_script:v",
        backdropVfPath,
        "-frames:v",
        "1",
        "-y",
        backdropPngPath,
      ],
      false,
      signal
    );

    let hudOverlayPngPath: string | null = null;
    if (liveVideoUrl) {
      const isSacredMode = config.screenMode === "makkah_madinah";
      const hudCardFilters = cardFilters.map((f) =>
        f.replace(
          new RegExp(`color=${palette.card}@0\\.(?:7[0-9]|8[0-9])`, "g"),
          `color=${palette.card}@${isSacredMode ? "0.44" : "0.58"}`
        )
      );
      const hudFilters = [
        ...(isSacredMode
          ? [
              `drawbox=x=0:y=0:w=1280:h=86:color=${palette.bg}@0.48:t=fill`,
              `drawbox=x=0:y=536:w=1280:h=184:color=${palette.bg}@0.52:t=fill`,
            ]
          : [
              `drawbox=x=0:y=0:w=1280:h=92:color=${palette.bg}@0.68:t=fill`,
              `drawbox=x=0:y=650:w=1280:h=70:color=${palette.bg}@0.74:t=fill`,
            ]),
        ...headerStaticFilters,
        ...hudCardFilters,
      ];
      const hudVfPath = path.join(workDir, "hud-overlay.vf");
      hudOverlayPngPath = path.join(workDir, "hud-overlay.png");
      writeFileSync(hudVfPath, hudFilters.join(",\n"), "utf8");

      await runFfmpegOneShot(
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "lavfi",
          "-i",
          "color=c=black@0.0:s=1280x720:r=1,format=rgba",
          "-filter_script:v",
          hudVfPath,
          "-frames:v",
          "1",
          "-y",
          hudOverlayPngPath,
        ],
        false,
        signal
      );
    }

    return { backdropPngPath, hudOverlayPngPath };
  };

  const writeBothScripts = (liveFilters: string[]) => {
    const liveFilterScriptPath = path.join(workDir, "live.vf");
    const complexFilterScriptPath = path.join(workDir, "live.complex.vf");
    writeFileSync(liveFilterScriptPath, liveFilters.join(",\n"), "utf8");
    writeFileSync(
      complexFilterScriptPath,
      buildComplexFilterContent(liveFilters, palette.accent, false),
      "utf8"
    );
    let liveVideoComplexFilterScriptPath: string | null = null;
    if (liveVideoUrl) {
      liveVideoComplexFilterScriptPath = path.join(workDir, "live.video.complex.vf");
      writeFileSync(
        liveVideoComplexFilterScriptPath,
        buildComplexFilterContent(liveFilters, palette.accent, true),
        "utf8"
      );
    }
    return {
      liveFilterScriptPath,
      complexFilterScriptPath,
      liveVideoComplexFilterScriptPath,
    };
  };

  if (config.screenMode === "makkah_madinah") {
    const anchorMs = startedAtMs ?? Date.now();
    const sacredCfg = config.sacred;
    const primaryLabelFile = path.join(workDir, "sacred-city-hdr.txt");
    const prayerHdrFile = path.join(workDir, "sacred-prayer-hdr.txt");
    const surahHdrFile = path.join(workDir, "sacred-surah-hdr.txt");
    writeFileSync(
      primaryLabelFile,
      `${(sacredCfg.cityId === "madinah" ? "MADINAH AL-MUNAWWARAH" : "MAKKAH AL-MUKARRAMAH").toUpperCase()}  ·  HARAMAIN LIVE`,
      "utf8"
    );
    writeFileSync(prayerHdrFile, "DAILY PRAYER SCHEDULE", "utf8");
    writeFileSync(surahHdrFile, "ALL 114 SURAHS · CONTINUOUS RECITATION", "utf8");

    const heroClockFile = path.join(workDir, "sacred-hero-clock.txt");
    const hijriFile = path.join(workDir, "sacred-hijri.txt");
    const companionLabelFile = path.join(workDir, "sacred-companion-lbl.txt");
    const companionClockFile = path.join(workDir, "sacred-companion-clock.txt");
    const nextAdhanFile = path.join(workDir, "sacred-next-adhan.txt");
    const prayerRowFiles = [0, 1, 2, 3, 4, 5].map((i) => path.join(workDir, `sacred-prayer-${i}.txt`));
    const reflectionKickerFile = path.join(workDir, "sacred-refl-kicker.txt");
    const reflectionLineFile = path.join(workDir, "sacred-refl-line.txt");

    const sacredCardFilters: string[] = [
      // Right Side Dock Card 1: Sanctuary Clocks + Next Adhan (keeps center video clear)
      `drawbox=x=868:y=102:w=356:h=214:color=${palette.card}@0.78:t=fill`,
      `drawbox=x=868:y=102:w=356:h=214:color=${palette.border}@0.75:t=1`,
      `drawbox=x=868:y=102:w=356:h=2:color=${palette.accent}:t=fill`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${primaryLabelFile}:fontsize=13:fontcolor=${palette.accent}:x=886:y=114`,
      `drawbox=x=886:y=214:w=320:h=1:color=${palette.border}@0.7:t=fill`,
      // Right Side Dock Card 2: Daily Prayer Schedule
      `drawbox=x=868:y=326:w=356:h=202:color=${palette.card}@0.78:t=fill`,
      `drawbox=x=868:y=326:w=356:h=202:color=${palette.border}@0.75:t=1`,
      `drawbox=x=868:y=326:w=356:h=2:color=${palette.accent}@0.8:t=fill`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${prayerHdrFile}:fontsize=13:fontcolor=${palette.accent}:x=886:y=338`,
      // Bottom Lower-Third Card: All 114 Surahs + Quran Reflection
      `drawbox=x=56:y=538:w=1168:h=68:color=${palette.card}@0.78:t=fill`,
      `drawbox=x=56:y=538:w=1168:h=68:color=${palette.border}@0.75:t=1`,
      `drawbox=x=56:y=538:w=1168:h=2:color=${palette.accent}@0.85:t=fill`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${surahHdrFile}:fontsize=12:fontcolor=${palette.accent}:x=74:y=547`,
      // Bottom Lower-Third Ticker & Chat Commands Strip
      `drawbox=x=56:y=612:w=1168:h=32:color=${palette.card}@0.80:t=fill`,
      `drawbox=x=56:y=612:w=1168:h=32:color=${palette.border}@0.75:t=1`,
      `drawbox=x=56:y=652:w=1168:h=1:color=${palette.border}@0.85:t=fill`,
    ];

    const { backdropPngPath, hudOverlayPngPath } = await renderBackdropAndOptionalHud(sacredCardFilters);

    const updateTick = (now: Date = new Date()): WorldClockTickMeta => {
      const s = computeSacredTimesSnapshot({
        cityId: sacredCfg.cityId,
        date: now,
        timeFormat: config.timeFormat,
      });
      const heroTime = formatWorldClockCityDisplay(
        { id: sacredCfg.cityId, label: s.cityLabel, timeZone: s.timeZone },
        { date: now, timeFormat: config.timeFormat, showSeconds: config.showSeconds }
      );
      const companionTz = sacredCfg.cityId === "makkah" || sacredCfg.cityId === "madinah" ? "Asia/Riyadh" : "Asia/Riyadh";
      const companionLbl = sacredCfg.cityId === "madinah" ? "MAKKAH AL-MUKARRAMAH" : "MADINAH AL-MUNAWWARAH";
      const compTime = formatWorldClockCityDisplay(
        { id: "haram", label: companionLbl, timeZone: companionTz },
        { date: now, timeFormat: config.timeFormat, showSeconds: config.showSeconds }
      );

      atomicWriteTextFile(heroClockFile, heroTime.timeText);
      const dateStr = sacredCfg.showHijriDate
        ? `${s.hijriDateText}  ·  ${s.gregorianDateText}`
        : s.gregorianDateText;
      atomicWriteTextFile(hijriFile, dateStr.slice(0, 48));
      atomicWriteTextFile(companionLabelFile, sacredCfg.showMadinahClock ? companionLbl : "UTC REFERENCE");
      atomicWriteTextFile(
        companionClockFile,
        sacredCfg.showMadinahClock
          ? compTime.timeText
          : formatWorldClockCityDisplay({ id: "utc", label: "UTC", timeZone: "UTC" }, { date: now, timeFormat: "24h", showSeconds: config.showSeconds }).timeText
      );
      atomicWriteTextFile(
        nextAdhanFile,
        `NEXT ADHAN: ${s.nextPrayerLabel.toUpperCase()} ${s.nextPrayerTimeText} · IN ${s.countdownText}`
      );

      for (let i = 0; i < 6; i++) {
        const p = s.prayers[i];
        if (!p) {
          atomicWriteTextFile(prayerRowFiles[i], "");
          continue;
        }
        const marker = p.isNext ? ">" : " ";
        const paddedName = p.label.toUpperCase().padEnd(10, " ");
        atomicWriteTextFile(prayerRowFiles[i], `${marker} ${paddedName} ${p.timeText.padStart(9, " ")}`);
      }

      const elapsedSecs = Math.max(0, Math.floor((now.getTime() - anchorMs) / 1000));
      const reflIdx = Math.floor(elapsedSecs / Math.max(10, sacredCfg.reflectionRotateSeconds)) % SACRED_REFLECTIONS.length;
      const refl = SACRED_REFLECTIONS[reflIdx];
      atomicWriteTextFile(reflectionKickerFile, `${refl.kicker} (${refl.reference})`);
      atomicWriteTextFile(reflectionLineFile, `"${refl.headline}"`);
      atomicWriteTextFile(
        footerStatusFile,
        `SYNC ${now.toISOString().slice(0, 19).replace("T", " ")} UTC`
      );

      return {
        screenMode: "makkah_madinah",
        sacredNextPrayerLabel: s.nextPrayerLabel,
      };
    };

    updateTick(new Date());

    const liveFilters: string[] = [
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${subGoalFile}:reload=1:fontsize=14:fontcolor=${palette.text}:x=56:y=62`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${interactiveFile}:reload=1:fontsize=12:fontcolor=${palette.accent}:x=1224-tw:y=62`,
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${hijriFile}:reload=1:fontsize=12:fontcolor=${palette.muted}:x=886:y=134`,
      `drawtext=fontfile=${fonts.monoBold}:textfile=${heroClockFile}:reload=1:fontsize=46:fontcolor=${palette.text}:x=886:y=156`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${companionLabelFile}:reload=1:fontsize=11:fontcolor=${palette.muted}:x=886:y=224`,
      `drawtext=fontfile=${fonts.monoBold}:textfile=${companionClockFile}:reload=1:fontsize=25:fontcolor=${palette.accent}:x=886:y=242`,
      `drawtext=fontfile=${fonts.monoBold}:textfile=${nextAdhanFile}:reload=1:fontsize=12:fontcolor=${palette.accent}:x=886:y=286`,
      ...[0, 1, 2, 3, 4, 5].map(
        (i) =>
          `drawtext=fontfile=${fonts.monoBold}:textfile=${prayerRowFiles[i]}:reload=1:fontsize=16:fontcolor=${palette.text}:x=886:y=${364 + i * 25}`
      ),
      `drawtext=fontfile=${fonts.monoBold}:textfile=${surahCounterFile}:reload=1:fontsize=12:fontcolor=${palette.text}:x=1206-tw:y=547`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${surahTitleFile}:reload=1:fontsize=19:fontcolor=${palette.text}:x=74:y=564`,
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${reflectionLineFile}:reload=1:fontsize=13:fontcolor=${palette.muted}:x=74:y=588`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${reflectionKickerFile}:reload=1:fontsize=11:fontcolor=${palette.accent}:x=1206-tw:y=589`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${tickerFile}:reload=1:fontsize=14:fontcolor=${palette.text}:x=74:y=621`,
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${footerLeftFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=56:y=672`,
      `drawtext=fontfile=${fonts.monoRegular}:textfile=${footerStatusFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=1224-tw:y=672`,
    ];

    const { liveFilterScriptPath, complexFilterScriptPath, liveVideoComplexFilterScriptPath } =
      writeBothScripts(liveFilters);

    return {
      workDir,
      backdropPngPath,
      hudOverlayPngPath,
      liveVideoUrl,
      liveFilterScriptPath,
      complexFilterScriptPath,
      liveVideoComplexFilterScriptPath,
      updateTick,
      updateConfig: (nextConfig) => {
        config = nextConfig;
        updateTick(new Date());
      },
      setAudioDisplayLabel,
      setQuizLeaderboardOverlay,
      setSubGoalOverlay,
      setTickerOverlay,
      setInteractiveOverlay,
      setSurahOverlay,
      cleanup: () => {
        rmSync(workDir, { recursive: true, force: true });
      },
    };
  }

  if (config.screenMode === "pomodoro") {
    const anchorMs = startedAtMs ?? Date.now();
    const quoteBoardLabelFile = path.join(workDir, "label-quote-hdr.txt");
    writeFileSync(quoteBoardLabelFile, "STUDY QUOTE BOARD", "utf8");

    const phaseLabelFile = path.join(workDir, "pomo-phase.txt");
    const phaseSubFile = path.join(workDir, "pomo-sub.txt");
    const countdownFile = path.join(workDir, "pomo-countdown.txt");
    const progressBarFile = path.join(workDir, "pomo-bar.txt");
    const cycleMetaFile = path.join(workDir, "pomo-meta.txt");
    const localClockFile = path.join(workDir, "pomo-local-clock.txt");
    const quoteLineFiles = [
      path.join(workDir, "pomo-quote-1.txt"),
      path.join(workDir, "pomo-quote-2.txt"),
      path.join(workDir, "pomo-quote-3.txt"),
    ];

    const pomoCardFilters: string[] = [
      `drawbox=x=56:y=104:w=1168:h=318:color=${palette.card}@0.80:t=fill`,
      `drawbox=x=56:y=104:w=1168:h=318:color=${palette.border}:t=2`,
      `drawbox=x=56:y=104:w=4:h=318:color=${palette.accent}:t=fill`,
      `drawbox=x=96:y=170:w=1088:h=1:color=${palette.border}:t=fill`,
      `drawbox=x=56:y=436:w=1168:h=142:color=${palette.card}@0.80:t=fill`,
      `drawbox=x=56:y=436:w=1168:h=142:color=${palette.border}:t=2`,
      `drawbox=x=56:y=436:w=1168:h=3:color=${palette.accent}@0.7:t=fill`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${quoteBoardLabelFile}:fontsize=14:fontcolor=${palette.accent}:x=96:y=454`,
      `drawbox=x=56:y=590:w=1168:h=48:color=${palette.card}@0.84:t=fill`,
      `drawbox=x=56:y=590:w=1168:h=48:color=${palette.border}:t=2`,
      `drawbox=x=56:y=652:w=1168:h=1:color=${palette.border}:t=fill`,
    ];

    const { backdropPngPath, hudOverlayPngPath } = await renderBackdropAndOptionalHud(pomoCardFilters);

    const updateTick = (now: Date = new Date()): WorldClockTickMeta => {
      const state = computePomodoroState(config, {
        startedAtMs: anchorMs,
        nowMs: now.getTime(),
      });
      atomicWriteTextFile(phaseLabelFile, state.phaseLabel);
      atomicWriteTextFile(phaseSubFile, state.phaseSubLabel);
      atomicWriteTextFile(countdownFile, state.remainingText);
      atomicWriteTextFile(progressBarFile, state.progressBarText);
      atomicWriteTextFile(cycleMetaFile, state.cycleMetaText);
      atomicWriteTextFile(localClockFile, state.localClockLine);
      atomicWriteTextFile(footerStatusFile, state.footerStatus);
      for (let i = 0; i < 3; i++) {
        atomicWriteTextFile(quoteLineFiles[i], state.quoteLines[i] || "");
      }
      return {
        screenMode: "pomodoro",
        pomodoroPhase: state.phase,
      };
    };

    updateTick(new Date());

    const liveFilters: string[] = [
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${subGoalFile}:reload=1:fontsize=14:fontcolor=${palette.text}:x=56:y=62`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${phaseLabelFile}:reload=1:fontsize=20:fontcolor=${palette.accent}:x=96:y=130`,
      `drawtext=fontfile=${fonts.monoRegular}:textfile=${phaseSubFile}:reload=1:fontsize=16:fontcolor=${palette.muted}:x=1184-tw:y=133`,
      `drawtext=fontfile=${fonts.monoBold}:textfile=${countdownFile}:reload=1:fontsize=116:fontcolor=${palette.text}:x=(w-tw)/2:y=186`,
      `drawtext=fontfile=${fonts.monoRegular}:textfile=${progressBarFile}:reload=1:fontsize=22:fontcolor=${palette.accent}:x=(w-tw)/2:y=328`,
      `drawtext=fontfile=${fonts.monoRegular}:textfile=${cycleMetaFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=(w-tw)/2:y=372`,
      `drawtext=fontfile=${fonts.monoRegular}:textfile=${localClockFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=1184-tw:y=454`,
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${quoteLineFiles[0]}:reload=1:fontsize=22:fontcolor=${palette.text}:x=96:y=488`,
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${quoteLineFiles[1]}:reload=1:fontsize=22:fontcolor=${palette.text}:x=96:y=518`,
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${quoteLineFiles[2]}:reload=1:fontsize=19:fontcolor=${palette.muted}:x=96:y=548`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${tickerFile}:reload=1:fontsize=16:fontcolor=${palette.text}:x=86:y=605`,
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${footerLeftFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=56:y=672`,
      `drawtext=fontfile=${fonts.monoRegular}:textfile=${footerStatusFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=1224-tw:y=672`,
    ];

    const { liveFilterScriptPath, complexFilterScriptPath, liveVideoComplexFilterScriptPath } =
      writeBothScripts(liveFilters);

    return {
      workDir,
      backdropPngPath,
      hudOverlayPngPath,
      liveVideoUrl,
      liveFilterScriptPath,
      complexFilterScriptPath,
      liveVideoComplexFilterScriptPath,
      updateTick,
      updateConfig: (nextConfig) => {
        config = nextConfig;
        updateTick(new Date());
      },
      setAudioDisplayLabel,
      setQuizLeaderboardOverlay,
      setSubGoalOverlay,
      setTickerOverlay,
      setInteractiveOverlay,
      setSurahOverlay,
      cleanup: () => {
        rmSync(workDir, { recursive: true, force: true });
      },
    };
  }

  if (config.screenMode === "category_cards" || config.screenMode === "quiz") {
    const anchorMs = startedAtMs ?? Date.now();
    const isQuiz = config.screenMode === "quiz";
    let catConfig = normalizeCategoryConfig(
      config.category,
      isQuiz ? "quiz" : "education"
    );

    if (isQuiz) {
      const kickerFile = path.join(workDir, "quiz-kicker.txt");
      const counterFile = path.join(workDir, "quiz-counter.txt");
      const phaseFile = path.join(workDir, "quiz-phase.txt");
      const qLine1File = path.join(workDir, "quiz-q-1.txt");
      const qLine2File = path.join(workDir, "quiz-q-2.txt");
      const hintFile = path.join(workDir, "quiz-hint.txt");
      const optFiles = [0, 1, 2, 3].map((i) => path.join(workDir, `quiz-opt-${i}.txt`));
      const barFile = path.join(workDir, "quiz-bar.txt");
      const localClockFile = path.join(workDir, "quiz-local-clock.txt");
      const revealFile = path.join(workDir, "quiz-reveal.txt");
      const quizVotesFile = path.join(workDir, "quiz-votes.txt");
      const quizLeadersFile = path.join(workDir, "quiz-leaders.txt");
      quizVotesFileRef = quizVotesFile;
      quizLeadersFileRef = quizLeadersFile;

      const quizCardFilters: string[] = [
        `drawbox=x=56:y=104:w=1168:h=180:color=${palette.card}@0.82:t=fill`,
        `drawbox=x=56:y=104:w=1168:h=180:color=${palette.border}:t=2`,
        `drawbox=x=56:y=104:w=1168:h=3:color=${palette.accent}@0.8:t=fill`,
        `drawbox=x=92:y=154:w=1096:h=1:color=${palette.border}:t=fill`,
        `drawbox=x=56:y=294:w=574:h=80:color=${palette.card}@0.82:t=fill`,
        `drawbox=x=56:y=294:w=574:h=80:color=${palette.border}:t=2`,
        `drawbox=x=650:y=294:w=574:h=80:color=${palette.card}@0.82:t=fill`,
        `drawbox=x=650:y=294:w=574:h=80:color=${palette.border}:t=2`,
        `drawbox=x=56:y=384:w=574:h=80:color=${palette.card}@0.82:t=fill`,
        `drawbox=x=56:y=384:w=574:h=80:color=${palette.border}:t=2`,
        `drawbox=x=650:y=384:w=574:h=80:color=${palette.card}@0.82:t=fill`,
        `drawbox=x=650:y=384:w=574:h=80:color=${palette.border}:t=2`,
        `drawbox=x=56:y=474:w=1168:h=76:color=${palette.card}@0.84:t=fill`,
        `drawbox=x=56:y=474:w=1168:h=76:color=${palette.accent}@0.75:t=2`,
        `drawbox=x=56:y=560:w=1168:h=52:color=${palette.card}@0.84:t=fill`,
        `drawbox=x=56:y=560:w=1168:h=52:color=${palette.border}:t=2`,
        `drawbox=x=56:y=560:w=4:h=52:color=${palette.accent}:t=fill`,
        `drawbox=x=56:y=618:w=1168:h=28:color=${palette.card}@0.86:t=fill`,
        `drawbox=x=56:y=652:w=1168:h=1:color=${palette.border}:t=fill`,
      ];

      const { backdropPngPath, hudOverlayPngPath } = await renderBackdropAndOptionalHud(quizCardFilters);

      const updateTick = (now: Date = new Date()): WorldClockTickMeta => {
        const st = computeCategoryBroadcastState(catConfig, {
          startedAtMs: anchorMs,
          nowMs: now.getTime(),
          timeFormat: config.timeFormat,
          isQuiz: true,
        });
        atomicWriteTextFile(kickerFile, st.kickerText);
        atomicWriteTextFile(counterFile, st.counterText);
        atomicWriteTextFile(phaseFile, st.phaseBadge);
        atomicWriteTextFile(qLine1File, st.headlineLines[0] || "");
        atomicWriteTextFile(qLine2File, st.headlineLines[1] || "");
        atomicWriteTextFile(hintFile, st.bodyLines[0] || "");
        for (let i = 0; i < 4; i++) {
          atomicWriteTextFile(optFiles[i], st.options[i]?.formattedLine || "");
        }
        atomicWriteTextFile(barFile, st.progressBarText);
        atomicWriteTextFile(localClockFile, st.localClockLine);
        atomicWriteTextFile(revealFile, st.revealBannerText.slice(0, 102));
        atomicWriteTextFile(quizVotesFile, quizVotesText);
        atomicWriteTextFile(quizLeadersFile, quizLeadersText);
        atomicWriteTextFile(footerStatusFile, st.footerStatus);

        const activeCard = catConfig.cards[st.cardIndex];
        return {
          screenMode: "quiz",
          quizCardIndex: st.cardIndex,
          quizPhase: st.cardPhase,
          quizCorrectIndex: activeCard?.correctIndex ?? 0,
        };
      };

      updateTick(new Date());

      const optCoords = [
        { x: 86, y: 322 },
        { x: 680, y: 322 },
        { x: 86, y: 412 },
        { x: 680, y: 412 },
      ];

      const liveFilters: string[] = [
        `drawtext=fontfile=${fonts.sansRegular}:textfile=${subGoalFile}:reload=1:fontsize=14:fontcolor=${palette.text}:x=56:y=62`,
        `drawtext=fontfile=${fonts.sansBold}:textfile=${kickerFile}:reload=1:fontsize=17:fontcolor=${palette.accent}:x=92:y=120`,
        `drawtext=fontfile=${fonts.monoRegular}:textfile=${counterFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=(w-tw)/2:y=121`,
        `drawtext=fontfile=${fonts.monoBold}:textfile=${phaseFile}:reload=1:fontsize=16:fontcolor=${palette.accent}:x=1192-tw:y=121`,
        `drawtext=fontfile=${fonts.sansBold}:textfile=${qLine1File}:reload=1:fontsize=28:fontcolor=${palette.text}:x=92:y=170`,
        `drawtext=fontfile=${fonts.sansBold}:textfile=${qLine2File}:reload=1:fontsize=28:fontcolor=${palette.text}:x=92:y=206`,
        `drawtext=fontfile=${fonts.sansRegular}:textfile=${hintFile}:reload=1:fontsize=16:fontcolor=${palette.muted}:x=92:y=248`,
        ...optCoords.map(
          (pos, idx) =>
            `drawtext=fontfile=${fonts.monoBold}:textfile=${optFiles[idx]}:reload=1:fontsize=21:fontcolor=${palette.text}:x=${pos.x}:y=${pos.y}`
        ),
        `drawtext=fontfile=${fonts.monoRegular}:textfile=${barFile}:reload=1:fontsize=15:fontcolor=${palette.accent}:x=88:y=486`,
        `drawtext=fontfile=${fonts.monoRegular}:textfile=${localClockFile}:reload=1:fontsize=14:fontcolor=${palette.muted}:x=1192-tw:y=486`,
        `drawtext=fontfile=${fonts.sansBold}:textfile=${revealFile}:reload=1:fontsize=19:fontcolor=${palette.text}:x=88:y=518`,
        `drawtext=fontfile=${fonts.monoBold}:textfile=${quizVotesFile}:reload=1:fontsize=14:fontcolor=${palette.accent}:x=82:y=568`,
        `drawtext=fontfile=${fonts.sansBold}:textfile=${quizLeadersFile}:reload=1:fontsize=14:fontcolor=${palette.text}:x=82:y=589`,
        `drawtext=fontfile=${fonts.sansRegular}:textfile=${tickerFile}:reload=1:fontsize=13:fontcolor=${palette.muted}:x=82:y=624`,
        `drawtext=fontfile=${fonts.sansRegular}:textfile=${footerLeftFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=56:y=672`,
        `drawtext=fontfile=${fonts.monoRegular}:textfile=${footerStatusFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=1224-tw:y=672`,
      ];

      const { liveFilterScriptPath, complexFilterScriptPath, liveVideoComplexFilterScriptPath } =
        writeBothScripts(liveFilters);

      return {
        workDir,
        backdropPngPath,
        hudOverlayPngPath,
        liveVideoUrl,
        liveFilterScriptPath,
        complexFilterScriptPath,
        liveVideoComplexFilterScriptPath,
        updateTick,
        updateConfig: (nextConfig) => {
          config = nextConfig;
          catConfig = normalizeCategoryConfig(config.category, "quiz");
          updateTick(new Date());
        },
        setAudioDisplayLabel,
        setQuizLeaderboardOverlay,
        setSubGoalOverlay,
        setTickerOverlay,
        setInteractiveOverlay,
        setSurahOverlay,
        cleanup: () => {
          rmSync(workDir, { recursive: true, force: true });
        },
      };
    }

    // Category Showcase / Fact / News / Story Cards mode
    const kickerFile = path.join(workDir, "cat-kicker.txt");
    const counterFile = path.join(workDir, "cat-counter.txt");
    const phaseFile = path.join(workDir, "cat-phase.txt");
    const head1File = path.join(workDir, "cat-head-1.txt");
    const head2File = path.join(workDir, "cat-head-2.txt");
    const body1File = path.join(workDir, "cat-body-1.txt");
    const body2File = path.join(workDir, "cat-body-2.txt");
    const body3File = path.join(workDir, "cat-body-3.txt");
    const barFile = path.join(workDir, "cat-bar.txt");
    const localClockFile = path.join(workDir, "cat-local-clock.txt");
    const takeawayFile = path.join(workDir, "cat-takeaway.txt");

    const catCardFilters: string[] = [
      `drawbox=x=56:y=104:w=1168:h=396:color=${palette.card}@0.80:t=fill`,
      `drawbox=x=56:y=104:w=1168:h=396:color=${palette.border}:t=2`,
      `drawbox=x=56:y=104:w=1168:h=3:color=${palette.accent}@0.8:t=fill`,
      `drawbox=x=96:y=162:w=1088:h=1:color=${palette.border}:t=fill`,
      `drawbox=x=56:y=512:w=1168:h=68:color=${palette.card}@0.82:t=fill`,
      `drawbox=x=56:y=512:w=1168:h=68:color=${palette.border}:t=2`,
      `drawbox=x=56:y=512:w=4:h=68:color=${palette.accent}:t=fill`,
      `drawbox=x=56:y=590:w=1168:h=48:color=${palette.card}@0.84:t=fill`,
      `drawbox=x=56:y=590:w=1168:h=48:color=${palette.border}:t=2`,
      `drawbox=x=56:y=652:w=1168:h=1:color=${palette.border}:t=fill`,
    ];

    const { backdropPngPath, hudOverlayPngPath } = await renderBackdropAndOptionalHud(catCardFilters);

    const updateTick = (now: Date = new Date()): WorldClockTickMeta => {
      const st = computeCategoryBroadcastState(catConfig, {
        startedAtMs: anchorMs,
        nowMs: now.getTime(),
        timeFormat: config.timeFormat,
        isQuiz: false,
      });
      atomicWriteTextFile(kickerFile, st.kickerText);
      atomicWriteTextFile(counterFile, st.counterText);
      atomicWriteTextFile(phaseFile, st.phaseBadge);
      atomicWriteTextFile(head1File, st.headlineLines[0] || "");
      atomicWriteTextFile(head2File, st.headlineLines[1] || "");
      atomicWriteTextFile(body1File, st.bodyLines[0] || "");
      atomicWriteTextFile(body2File, st.bodyLines[1] || "");
      atomicWriteTextFile(body3File, st.bodyLines[2] || "");
      atomicWriteTextFile(barFile, st.progressBarText);
      atomicWriteTextFile(localClockFile, st.localClockLine);
      atomicWriteTextFile(takeawayFile, st.revealBannerText.slice(0, 102));
      atomicWriteTextFile(footerStatusFile, st.footerStatus);
      return {
        screenMode: "category_cards",
        quizCardIndex: st.cardIndex,
        quizPhase: st.cardPhase,
      };
    };

    updateTick(new Date());

    const liveFilters: string[] = [
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${subGoalFile}:reload=1:fontsize=14:fontcolor=${palette.text}:x=56:y=62`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${kickerFile}:reload=1:fontsize=18:fontcolor=${palette.accent}:x=96:y=124`,
      `drawtext=fontfile=${fonts.monoRegular}:textfile=${counterFile}:reload=1:fontsize=16:fontcolor=${palette.muted}:x=(w-tw)/2:y=125`,
      `drawtext=fontfile=${fonts.monoBold}:textfile=${phaseFile}:reload=1:fontsize=16:fontcolor=${palette.accent}:x=1184-tw:y=125`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${head1File}:reload=1:fontsize=34:fontcolor=${palette.text}:x=96:y=186`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${head2File}:reload=1:fontsize=34:fontcolor=${palette.text}:x=96:y=230`,
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${body1File}:reload=1:fontsize=22:fontcolor=${palette.muted}:x=96:y=294`,
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${body2File}:reload=1:fontsize=22:fontcolor=${palette.muted}:x=96:y=328`,
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${body3File}:reload=1:fontsize=22:fontcolor=${palette.muted}:x=96:y=362`,
      `drawtext=fontfile=${fonts.monoRegular}:textfile=${barFile}:reload=1:fontsize=18:fontcolor=${palette.accent}:x=96:y=456`,
      `drawtext=fontfile=${fonts.monoRegular}:textfile=${localClockFile}:reload=1:fontsize=16:fontcolor=${palette.muted}:x=1184-tw:y=458`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${takeawayFile}:reload=1:fontsize=18:fontcolor=${palette.text}:x=88:y=536`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${tickerFile}:reload=1:fontsize=16:fontcolor=${palette.text}:x=86:y=605`,
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${footerLeftFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=56:y=672`,
      `drawtext=fontfile=${fonts.monoRegular}:textfile=${footerStatusFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=1224-tw:y=672`,
    ];

    const { liveFilterScriptPath, complexFilterScriptPath, liveVideoComplexFilterScriptPath } =
      writeBothScripts(liveFilters);

    return {
      workDir,
      backdropPngPath,
      hudOverlayPngPath,
      liveVideoUrl,
      liveFilterScriptPath,
      complexFilterScriptPath,
      liveVideoComplexFilterScriptPath,
      updateTick,
      updateConfig: (nextConfig) => {
        config = nextConfig;
        catConfig = normalizeCategoryConfig(config.category, "education");
        updateTick(new Date());
      },
      setAudioDisplayLabel,
      setQuizLeaderboardOverlay,
      setSubGoalOverlay,
      setTickerOverlay,
      setInteractiveOverlay,
      setSurahOverlay,
      cleanup: () => {
        rmSync(workDir, { recursive: true, force: true });
      },
    };
  }

  // World Clock mode
  const heroCity = config.cities[0] ?? WORLD_CLOCK_DEFAULT_CITIES[0];
  const secondaryCities = config.cities.slice(1, 7);
  const slots = computeSecondaryCardSlots(secondaryCities.length).map((s) => ({
    ...s,
    y: s.compact ? (s.y === 364 ? 344 : 464) : 348,
    h: s.compact ? 110 : 228,
  }));

  const heroTimeFile = path.join(workDir, "hero-time.txt");
  const heroDateFile = path.join(workDir, "hero-date.txt");
  const utcTimeFile = path.join(workDir, "utc-time.txt");
  const utcDateFile = path.join(workDir, "utc-date.txt");
  const secondaryTimeFiles = secondaryCities.map((_, idx) => path.join(workDir, `city-${idx}-time.txt`));
  const secondaryDateFiles = secondaryCities.map((_, idx) => path.join(workDir, `city-${idx}-date.txt`));

  const heroLabelFile = path.join(workDir, "label-hero.txt");
  const utcLabelFile = path.join(workDir, "label-utc.txt");
  writeFileSync(heroLabelFile, `${heroCity.label.toUpperCase()}  ·  ${heroCity.timeZone.toUpperCase()}`, "utf8");
  writeFileSync(utcLabelFile, "COORDINATED UNIVERSAL TIME", "utf8");

  const secondaryLabelFiles = secondaryCities.map((city, idx) => {
    const f = path.join(workDir, `label-city-${idx}.txt`);
    writeFileSync(f, `${city.label.toUpperCase()}  ·  ${city.timeZone}`, "utf8");
    return f;
  });

  const worldClockCardFilters: string[] = [
    `drawbox=x=56:y=104:w=1168:h=222:color=${palette.card}@0.80:t=fill`,
    `drawbox=x=56:y=104:w=1168:h=222:color=${palette.border}:t=2`,
    `drawbox=x=56:y=104:w=4:h=222:color=${palette.accent}:t=fill`,
    `drawtext=fontfile=${fonts.sansBold}:textfile=${heroLabelFile}:fontsize=17:fontcolor=${palette.accent}:x=94:y=130`,
    `drawbox=x=832:y=136:w=1:h=158:color=${palette.border}:t=fill`,
    `drawtext=fontfile=${fonts.sansBold}:textfile=${utcLabelFile}:fontsize=13:fontcolor=${palette.muted}:x=864:y=138`,
  ];

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    worldClockCardFilters.push(
      `drawbox=x=${s.x}:y=${s.y}:w=${s.w}:h=${s.h}:color=${palette.card}@0.80:t=fill`,
      `drawbox=x=${s.x}:y=${s.y}:w=${s.w}:h=${s.h}:color=${palette.border}:t=2`,
      `drawbox=x=${s.x}:y=${s.y}:w=${s.w}:h=3:color=${palette.accent}@0.65:t=fill`,
      `drawtext=fontfile=${fonts.sansBold}:textfile=${secondaryLabelFiles[i]}:fontsize=14:fontcolor=${palette.accent}:x=${s.x + 22}:y=${s.y + 18}`
    );
  }

  worldClockCardFilters.push(
    `drawbox=x=56:y=590:w=1168:h=48:color=${palette.card}@0.84:t=fill`,
    `drawbox=x=56:y=590:w=1168:h=48:color=${palette.border}:t=2`,
    `drawbox=x=56:y=652:w=1168:h=1:color=${palette.border}:t=fill`
  );

  const { backdropPngPath, hudOverlayPngPath } = await renderBackdropAndOptionalHud(worldClockCardFilters);

  const updateTick = (now: Date = new Date()): WorldClockTickMeta => {
    const formatted = formatWorldClockLines(config, now);
    atomicWriteTextFile(heroTimeFile, formatted.heroTime);
    atomicWriteTextFile(heroDateFile, formatted.heroDate);
    atomicWriteTextFile(utcTimeFile, formatted.utcTime);
    atomicWriteTextFile(utcDateFile, formatted.utcDate);
    atomicWriteTextFile(footerStatusFile, formatted.footerStatus);
    for (let i = 0; i < secondaryCities.length; i++) {
      const line = formatted.secondary[i];
      if (!line) continue;
      atomicWriteTextFile(secondaryTimeFiles[i], line.timeText);
      atomicWriteTextFile(secondaryDateFiles[i], line.dateLine);
    }
    return { screenMode: "world_clock" };
  };

  updateTick(new Date());

  const liveFilters: string[] = [
    `drawtext=fontfile=${fonts.sansRegular}:textfile=${subGoalFile}:reload=1:fontsize=14:fontcolor=${palette.text}:x=56:y=62`,
    `drawtext=fontfile=${fonts.monoBold}:textfile=${heroTimeFile}:reload=1:fontsize=80:fontcolor=${palette.text}:x=94:y=172`,
    `drawtext=fontfile=${fonts.sansRegular}:textfile=${heroDateFile}:reload=1:fontsize=21:fontcolor=${palette.muted}:x=94:y=276`,
    `drawtext=fontfile=${fonts.monoBold}:textfile=${utcTimeFile}:reload=1:fontsize=34:fontcolor=${palette.accent}:x=864:y=184`,
    `drawtext=fontfile=${fonts.sansRegular}:textfile=${utcDateFile}:reload=1:fontsize=18:fontcolor=${palette.muted}:x=864:y=238`,
    `drawtext=fontfile=${fonts.sansBold}:textfile=${tickerFile}:reload=1:fontsize=16:fontcolor=${palette.text}:x=86:y=605`,
    `drawtext=fontfile=${fonts.sansRegular}:textfile=${footerLeftFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=56:y=672`,
    `drawtext=fontfile=${fonts.monoRegular}:textfile=${footerStatusFile}:reload=1:fontsize=15:fontcolor=${palette.muted}:x=1224-tw:y=672`,
  ];

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const timeSize = s.compact ? 30 : 42;
    const timeY = s.compact ? s.y + 42 : s.y + 68;
    const dateSize = s.compact ? 14 : 17;
    const dateY = s.compact ? s.y + 82 : s.y + 138;
    liveFilters.push(
      `drawtext=fontfile=${fonts.monoBold}:textfile=${secondaryTimeFiles[i]}:reload=1:fontsize=${timeSize}:fontcolor=${palette.text}:x=${s.x + 22}:y=${timeY}`,
      `drawtext=fontfile=${fonts.sansRegular}:textfile=${secondaryDateFiles[i]}:reload=1:fontsize=${dateSize}:fontcolor=${palette.muted}:x=${s.x + 22}:y=${dateY}`
    );
  }

  const { liveFilterScriptPath, complexFilterScriptPath, liveVideoComplexFilterScriptPath } =
    writeBothScripts(liveFilters);

  return {
    workDir,
    backdropPngPath,
    hudOverlayPngPath,
    liveVideoUrl,
    liveFilterScriptPath,
    complexFilterScriptPath,
    liveVideoComplexFilterScriptPath,
    updateTick,
    updateConfig: (nextConfig) => {
      config = nextConfig;
      updateTick(new Date());
    },
    setAudioDisplayLabel,
    setQuizLeaderboardOverlay,
    setSubGoalOverlay,
    setTickerOverlay,
    setInteractiveOverlay,
    setSurahOverlay,
    cleanup: () => {
      rmSync(workDir, { recursive: true, force: true });
    },
  };
}

export async function generateWorldClockThumbnailBuffer(
  config: WorldClockConfig,
  signal?: AbortSignal
): Promise<Buffer> {
  const thumbId = `thumb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const audioLabel =
    config.audioMode === "ambient"
      ? WORLD_CLOCK_AMBIENT_PRESETS.find((p) => p.id === config.ambientPreset)?.label ?? "Ambient Audio"
      : config.audioTitle || "Looping Audio Stream";

  const ws = await createWorldClockWorkspace(thumbId, config, audioLabel, signal, Date.now() - 42_000);
  try {
    const jpegBuf = await runFfmpegOneShot(
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        ws.backdropPngPath,
        "-filter_script:v",
        ws.liveFilterScriptPath,
        "-frames:v",
        "1",
        "-q:v",
        "3",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "pipe:1",
      ],
      true,
      signal
    );
    return jpegBuf;
  } finally {
    ws.cleanup();
  }
}

async function downloadSmallAudioToWorkDir(
  url: string,
  destPath: string,
  headers: string | null,
  maxBytes: number,
  signal?: AbortSignal
): Promise<boolean> {
  try {
    const headerMap: Record<string, string> = { "User-Agent": "N3XUS-Studio/1.0" };
    if (headers) {
      for (const line of headers.split(/\r?\n/)) {
        const idx = line.indexOf(":");
        if (idx > 0) {
          const k = line.slice(0, idx).trim();
          const v = line.slice(idx + 1).trim();
          if (k && v) headerMap[k] = v;
        }
      }
    }

    const res = await fetch(url, {
      redirect: "follow",
      headers: headerMap,
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45_000)]) : AbortSignal.timeout(45_000),
    });
    if (!res.ok || !res.body) return false;
    const cl = res.headers.get("content-length");
    if (cl && parseInt(cl, 10) > maxBytes) return false;

    const reader = res.body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch { /* noop */ }
          return false;
        }
        chunks.push(Buffer.from(value));
      }
    }
    if (total < 4096) return false;
    writeFileSync(destPath, Buffer.concat(chunks));
    return true;
  } catch {
    return false;
  }
}

export async function prepareWorldClockAudioSource(
  config: WorldClockConfig,
  workDir: string,
  signal?: AbortSignal
): Promise<PreparedWorldClockAudio> {
  if (config.audioMode === "ambient" || !config.audioUrl) {
    const presetMeta = WORLD_CLOCK_AMBIENT_PRESETS.find((p) => p.id === config.ambientPreset);
    return {
      kind: "lavfi",
      lavfiInput: buildAmbientAudioFilter(config.ambientPreset),
      displayLabel: presetMeta?.label ?? "Built-in Ambient Soundscape",
      isInfinite: true,
      httpProxy: null,
      audioHeaders: null,
    };
  }

  const urlCheck = validatePublicHttpUrl(config.audioUrl);
  if (!urlCheck.ok) {
    throw new Error(`Invalid audio URL: ${urlCheck.error}`);
  }
  const targetUrl = urlCheck.url;
  const MAX_LOCAL_CACHE_BYTES = 28 * 1024 * 1024;

  if (isDirectAudioStreamUrl(targetUrl)) {
    const isHlsOrPlaylist = /\.(m3u8|pls|m3u)(\?|$)/i.test(targetUrl);
    if (!isHlsOrPlaylist) {
      const localAudioPath = path.join(workDir, "loop-audio.bin");
      const cached = await downloadSmallAudioToWorkDir(
        targetUrl,
        localAudioPath,
        null,
        MAX_LOCAL_CACHE_BYTES,
        signal
      );
      if (cached) {
        logger.info({ targetUrl }, "Cached finite direct audio track locally for zero-drop 24/7 loop");
        return {
          kind: "file",
          filePath: localAudioPath,
          displayLabel: config.audioTitle || path.basename(new URL(targetUrl).pathname) || "Looping Audio",
          isInfinite: false,
          httpProxy: null,
          audioHeaders: null,
        };
      }
    }

    return {
      kind: "url",
      url: targetUrl,
      displayLabel: config.audioTitle || "Live Audio Stream",
      isInfinite: true,
      loopAudio: !isHlsOrPlaylist,
      httpProxy: null,
      audioHeaders: null,
    };
  }

  // Platform / YouTube URL -> extract lightest audio-only stream via yt-dlp
  const resolved = await resolveBestAudioStream(targetUrl, { signal });
  const label = config.audioTitle || resolved.title || "Extracted Stream Audio";

  // Cache finite short/medium audio locally (up to 28 MB) when direct fetch works (no HTTP proxy needed),
  // avoiding YouTube signed CDN URL 6-hour expiration during 24/7 loops.
  if (
    !resolved.isLive &&
    !resolved.httpProxy &&
    (resolved.filesizeApproxBytes === null || resolved.filesizeApproxBytes <= MAX_LOCAL_CACHE_BYTES)
  ) {
    const localAudioPath = path.join(workDir, `loop-audio.${resolved.ext || "m4a"}`);
    const cached = await downloadSmallAudioToWorkDir(
      resolved.audioUrl,
      localAudioPath,
      resolved.audioHeaders,
      MAX_LOCAL_CACHE_BYTES,
      signal
    );
    if (cached) {
      logger.info({ label, ext: resolved.ext }, "Cached yt-dlp audio track locally for endless 24/7 loop");
      return {
        kind: "file",
        filePath: localAudioPath,
        displayLabel: label,
        isInfinite: false,
        httpProxy: null,
        audioHeaders: null,
      };
    }
  }

  return {
    kind: "url",
    url: resolved.audioUrl,
    displayLabel: label,
    isInfinite: resolved.isLive,
    loopAudio: !resolved.isLive,
    httpProxy: resolved.httpProxy,
    audioHeaders: resolved.audioHeaders,
  };
}

export function shouldUseAudioPcmRelay(config: WorldClockConfig): boolean {
  if (config.enableChimes) return true;
  if (config.audioMode === "quran_all") return true;
  if (config.audioMode === "url" && config.audioPlaylist.length > 1) return true;
  return false;
}

export function buildAudioRelayTracksForConfig(
  config: WorldClockConfig,
  workDir: string
): AudioRelayTrack[] {
  const ambientLabel =
    WORLD_CLOCK_AMBIENT_PRESETS.find((p) => p.id === config.ambientPreset)?.label ??
    "Built-in Ambient Soundscape";
  const ambientFilter = buildAmbientAudioFilter(config.ambientPreset);

  if (config.audioMode === "quran_all") {
    const reciter = getQuranReciter(config.quranConfig?.reciterId);
    const ordered = getSurahQueueOrdered(config.quranConfig?.startSurah ?? 1);
    return ordered.map((surah) => {
      const urls = buildSurahAudioUrls(reciter.id, surah.number);
      return {
        id: `surah-${surah.number}`,
        label: `Surah ${String(surah.number).padStart(3, "0")} · ${surah.name} (${reciter.name})`,
        resolveInput: async (sig) => {
          let chosenUrl = urls.primaryUrl;
          if (urls.fallbackUrl) {
            try {
              const head = await fetch(urls.primaryUrl, {
                method: "HEAD",
                signal: sig ? AbortSignal.any([sig, AbortSignal.timeout(5_000)]) : AbortSignal.timeout(5_000),
              });
              if (!head.ok) {
                chosenUrl = urls.fallbackUrl;
              }
            } catch {
              chosenUrl = urls.fallbackUrl;
            }
          }
          return {
            kind: "url" as const,
            input: chosenUrl,
            loopInput: false,
          };
        },
      };
    });
  }

  if (config.audioMode === "ambient" || config.audioPlaylist.length === 0) {
    return [
      {
        id: "ambient",
        label: ambientLabel,
        resolveInput: async () => ({
          kind: "lavfi",
          input: ambientFilter,
          loopInput: true,
        }),
      },
    ];
  }

  return config.audioPlaylist.map((track, idx) => {
    const singleTrackConfig: WorldClockConfig = {
      ...config,
      audioMode: "url",
      audioUrl: track.url,
      audioTitle: track.title,
      audioPlaylist: [track],
    };
    const trackDir = path.join(workDir, `track-${idx}`);
    return {
      id: track.id,
      label: track.title || `Track ${idx + 1}`,
      resolveInput: async (sig) => {
        mkdirSync(trackDir, { recursive: true });
        const prepared = await prepareWorldClockAudioSource(singleTrackConfig, trackDir, sig);
        if (prepared.kind === "file") {
          return {
            kind: "file",
            input: prepared.filePath,
            loopInput: config.audioPlaylist.length === 1,
            cleanup: () => rmSync(trackDir, { recursive: true, force: true }),
          };
        }
        if (prepared.kind === "url") {
          return {
            kind: "url",
            input: prepared.url,
            httpProxy: prepared.httpProxy,
            audioHeaders: prepared.audioHeaders,
            loopInput: config.audioPlaylist.length === 1 && prepared.loopAudio,
            cleanup: () => rmSync(trackDir, { recursive: true, force: true }),
          };
        }
        return {
          kind: "lavfi",
          input: ambientFilter,
          loopInput: true,
        };
      },
    };
  });
}
