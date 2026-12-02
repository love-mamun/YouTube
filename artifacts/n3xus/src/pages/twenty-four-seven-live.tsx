import { useState, useEffect, useCallback, useRef } from "react";
import { Link } from "wouter";
import { Layout } from "@/components/layout";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Clock,
  Music,
  Radio,
  Play,
  Square,
  FlaskConical,
  CheckCircle2,
  RefreshCw,
  Trash2,
  ExternalLink,
  AlertTriangle,
  Loader2,
  Settings as SettingsIcon,
  Camera,
  Plus,
  ArrowUp,
  ArrowDown,
  X,
  MessageSquare,
  Send,
  Users,
  ThumbsUp,
  Volume2,
  VolumeX,
  Search,
  Sparkles,
  Timer,
  SkipForward,
  RotateCcw,
  Pause,
  Brain,
  Gamepad2,
  CloudRain,
  Rocket,
  Newspaper,
  Cpu,
  Puzzle,
  Hourglass,
  TrendingUp,
  Landmark,
  Waves,
  Globe,
  Palette,
  Wand2,
  Pencil,
  Check,
  Trophy,
  Bell,
  ListMusic,
} from "lucide-react";
import {
  AuthLoadingState,
  LockedWorkspaceState,
  useAuthStatus,
} from "@/lib/use-auth-status";
import {
  computeCategoryPreviewState,
  type CategoryAiStatus,
  type LiveBroadcastThemeId,
  type LiveCategoryCard,
  type LiveCategoryConfig,
  type LiveCategoryId,
  type LiveCategoryPreset,
} from "@/lib/live-categories";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

type WorldClockScreenMode = "world_clock" | "pomodoro" | "category_cards" | "quiz";
type WorldClockTheme = LiveBroadcastThemeId;
type WorldClockAudioMode = "ambient" | "url";
type WorldClockAmbientPreset = "warm_drone" | "soft_rain" | "harmonic_chord";

interface WorldClockCity {
  id: string;
  label: string;
  timeZone: string;
}

interface PomodoroConfig {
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

interface WorldClockAudioTrack {
  id: string;
  url: string;
  title: string | null;
}

interface ChatQuizConfig {
  enabled: boolean;
  announceWinnersInChat: boolean;
  pointsPerCorrect: number;
  streakBonus: number;
}

interface AiAutoRefreshConfig {
  enabled: boolean;
  intervalHours: number;
  provider: "gemini" | "nvidia";
  language: string;
  lastRefreshedAt: string | null;
  refreshCount: number;
  lastError: string | null;
}

interface WorldClockConfig {
  screenMode?: WorldClockScreenMode;
  theme: WorldClockTheme;
  headline: string;
  tagline: string;
  timeFormat: "12h" | "24h";
  showSeconds: boolean;
  cities: WorldClockCity[];
  audioMode: WorldClockAudioMode;
  audioUrl: string | null;
  audioTitle: string | null;
  audioPlaylist?: WorldClockAudioTrack[];
  enableChimes?: boolean;
  ambientPreset: WorldClockAmbientPreset;
  backgroundImageUrl: string | null;
  pomodoro?: PomodoroConfig;
  category?: LiveCategoryConfig;
  chatQuiz?: ChatQuizConfig;
  autoRefresh?: AiAutoRefreshConfig;
}

interface YouTubeChannelItem {
  id: number;
  channelId: string | null;
  channelName: string;
  isDefault: boolean;
  isActive: boolean;
}

interface LiveFeederTelemetry {
  active: boolean;
  broadcastId: number | null;
  fps: number | null;
  bitrateKbps: number | null;
  timeText: string | null;
  loopCount: number;
  currentTrackIndex: number | null;
  totalTracks: number | null;
  currentTrackTitle: string | null;
  startedAt: string | null;
}

interface LiveBroadcastItem {
  id: number;
  channelId: number | null;
  youtubeBroadcastId: string | null;
  youtubeStreamId: string | null;
  title: string;
  description: string | null;
  privacyStatus: string;
  latencyPreference: string;
  sourceMode: "external" | "cloud_job" | "url" | "world_clock";
  sourceUrl: string | null;
  worldClockConfig: WorldClockConfig | null;
  autoThumbnail: boolean;
  thumbnailStatus: "none" | "pending" | "uploaded" | "error";
  thumbnailDataUrl: string | null;
  status: "ready" | "testing" | "live" | "complete";
  feederStatus: "idle" | "starting" | "streaming" | "stopped" | "error";
  autoResume: boolean;
  startedAt: string | null;
  endedAt: string | null;
  errorMessage: string | null;
  createdAt: string;
  watchUrl: string | null;
  telemetry: LiveFeederTelemetry | null;
}

interface LiveChatMessageItem {
  id: string;
  authorName: string;
  authorProfileImageUrl: string | null;
  isOwner: boolean;
  isModerator: boolean;
  messageText: string;
  publishedAt: string | null;
}

interface QuizPlayerScore {
  playerKey: string;
  displayName: string;
  score: number;
  correctCount: number;
  streak: number;
  lastAnsweredAt: string;
}

interface QuizLeaderboardSnapshot {
  broadcastId: number;
  enabled: boolean;
  currentRoundIndex: number;
  currentPhase: "think" | "reveal" | "idle";
  optionCounts: [number, number, number, number];
  totalVotesThisRound: number;
  topPlayers: QuizPlayerScore[];
  totalPlayers: number;
  lastRoundWinnerShoutout: string | null;
}

interface LiveMonitorSnapshot {
  broadcastId: number;
  youtubeBroadcastId: string | null;
  status: string;
  concurrentViewers: number | null;
  likeCount: number | null;
  activeLiveChatId: string | null;
  pollingIntervalMillis: number;
  chatMessages: LiveChatMessageItem[];
  chatSupported: boolean;
  note: string | null;
  quizLeaderboard?: QuizLeaderboardSnapshot | null;
}

const THEME_STYLES: Record<
  WorldClockTheme,
  {
    name: string;
    bg: string;
    card: string;
    border: string;
    accent: string;
    text: string;
    muted: string;
  }
> = {
  obsidian: {
    name: "Obsidian Studio",
    bg: "#0B111E",
    card: "#111A2E",
    border: "#23304C",
    accent: "#2DD4BF",
    text: "#F8FAFC",
    muted: "#94A3B8",
  },
  observatory: {
    name: "Observatory Indigo",
    bg: "#090D18",
    card: "#121829",
    border: "#29324D",
    accent: "#60A5FA",
    text: "#F8FAFC",
    muted: "#94A3B8",
  },
  emerald: {
    name: "Emerald Meridian",
    bg: "#081312",
    card: "#0F201D",
    border: "#1E3D37",
    accent: "#34D399",
    text: "#F4FBF9",
    muted: "#87AEA6",
  },
  amber_archive: {
    name: "Amber Chronicle",
    bg: "#120F0A",
    card: "#1B160F",
    border: "#3A2E1E",
    accent: "#F59E0B",
    text: "#FAF8F5",
    muted: "#B5A692",
  },
  violet_cosmos: {
    name: "Cosmos Violet",
    bg: "#0A0916",
    card: "#131126",
    border: "#2B274F",
    accent: "#A78BFA",
    text: "#F8FAFC",
    muted: "#9E9BBF",
  },
};

function renderCategoryIcon(id: LiveCategoryId, className = "w-4 h-4") {
  switch (id) {
    case "education":
      return <Brain className={className} />;
    case "gaming":
      return <Gamepad2 className={className} />;
    case "music":
      return <Music className={className} />;
    case "nature":
      return <CloudRain className={className} />;
    case "space":
      return <Rocket className={className} />;
    case "news":
      return <Newspaper className={className} />;
    case "technology":
      return <Cpu className={className} />;
    case "quiz":
      return <Puzzle className={className} />;
    case "productivity":
      return <Hourglass className={className} />;
    case "finance":
      return <TrendingUp className={className} />;
    case "history":
      return <Landmark className={className} />;
    case "relaxation":
      return <Waves className={className} />;
    case "geography":
      return <Globe className={className} />;
    case "science":
      return <FlaskConical className={className} />;
    case "creativity":
      return <Palette className={className} />;
  }
}

const QUICK_CITY_PRESETS: WorldClockCity[] = [
  { id: "dhaka", label: "Dhaka", timeZone: "Asia/Dhaka" },
  { id: "london", label: "London", timeZone: "Europe/London" },
  { id: "new-york", label: "New York", timeZone: "America/New_York" },
  { id: "dubai", label: "Dubai", timeZone: "Asia/Dubai" },
  { id: "tokyo", label: "Tokyo", timeZone: "Asia/Tokyo" },
  { id: "sydney", label: "Sydney", timeZone: "Australia/Sydney" },
  { id: "singapore", label: "Singapore", timeZone: "Asia/Singapore" },
  { id: "riyadh", label: "Riyadh", timeZone: "Asia/Riyadh" },
  { id: "paris", label: "Paris", timeZone: "Europe/Paris" },
  { id: "toronto", label: "Toronto", timeZone: "America/Toronto" },
  { id: "mumbai", label: "Mumbai", timeZone: "Asia/Kolkata" },
  { id: "los-angeles", label: "Los Angeles", timeZone: "America/Los_Angeles" },
];

const AMBIENT_PRESETS: Array<{
  id: WorldClockAmbientPreset;
  label: string;
  detail: string;
}> = [
  {
    id: "warm_drone",
    label: "Warm Analog Drone",
    detail: "Soft harmonic fifth sustain (zero network/RAM overhead)",
  },
  {
    id: "soft_rain",
    label: "Soft Filtered Rain",
    detail: "Warm low-pass pink noise breeze for calm study streams",
  },
  {
    id: "harmonic_chord",
    label: "Celestial Harmonic Pad",
    detail: "Slowly breathing Cmaj7 ambient chord with stereo motion",
  },
];

const DEFAULT_STUDY_QUOTES: string[] = [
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

const DEFAULT_WORLD_HEADLINE = "WORLD TIME · 24/7 LIVE";
const DEFAULT_WORLD_TAGLINE = "Synchronized Global Clock & Continuous Ambient Audio";
const DEFAULT_WORLD_TITLE = "24/7 World Time Clock Live · Multi-City Global Time & Ambient Audio";

const DEFAULT_POMO_HEADLINE = "24/7 FOCUS STUDY · POMODORO LIVE";
const DEFAULT_POMO_TAGLINE = "Deep Work Cycles, Break Timer & Ambient Soundscape";
const DEFAULT_POMO_TITLE = "24/7 Pomodoro Study With Me · Focus Timer, Quotes & Ambient Audio";

function formatMmSs(totalSecs: number): string {
  const safe = Math.max(0, Math.floor(totalSecs));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function computePomodoroPreview(params: {
  elapsedSecs: number;
  focusMinutes: number;
  breakMinutes: number;
  longBreakMinutes: number;
  cyclesBeforeLongBreak: number;
  quoteRotateSeconds: number;
  quotes: string[];
}) {
  const focusSecs = Math.max(60, params.focusMinutes * 60);
  const breakSecs = Math.max(60, params.breakMinutes * 60);
  const longBreakSecs = Math.max(60, params.longBreakMinutes * 60);
  const totalCycles = Math.max(1, params.cyclesBeforeLongBreak);
  const superCycle = (totalCycles - 1) * (focusSecs + breakSecs) + (focusSecs + longBreakSecs);
  let cursor = Math.max(0, Math.floor(params.elapsedSecs)) % Math.max(1, superCycle);

  let phase: "focus" | "short_break" | "long_break" = "focus";
  let cycleNumber = 1;
  let totalPhaseSecs = focusSecs;
  let phaseElapsed = 0;

  for (let i = 0; i < totalCycles; i++) {
    const isLast = i === totalCycles - 1;
    if (cursor < focusSecs) {
      phase = "focus";
      cycleNumber = i + 1;
      totalPhaseSecs = focusSecs;
      phaseElapsed = cursor;
      break;
    }
    cursor -= focusSecs;
    const brk = isLast ? longBreakSecs : breakSecs;
    if (cursor < brk) {
      phase = isLast ? "long_break" : "short_break";
      cycleNumber = i + 1;
      totalPhaseSecs = brk;
      phaseElapsed = cursor;
      break;
    }
    cursor -= brk;
  }

  const remainingSecs = Math.max(0, totalPhaseSecs - phaseElapsed);
  const progressPct = Math.max(0, Math.min(100, Math.round((phaseElapsed / Math.max(1, totalPhaseSecs)) * 100)));
  const activeQuotes = params.quotes.length > 0 ? params.quotes : DEFAULT_STUDY_QUOTES;
  const quoteIndex = Math.floor(Math.max(0, params.elapsedSecs) / Math.max(10, params.quoteRotateSeconds)) % activeQuotes.length;

  const phaseLabel =
    phase === "focus"
      ? `DEEP FOCUS · CYCLE ${cycleNumber} OF ${totalCycles}`
      : phase === "short_break"
        ? `SHORT BREAK · CYCLE ${cycleNumber} OF ${totalCycles}`
        : `LONG BREAK · ROUND COMPLETE`;

  const nextLabel =
    phase === "focus"
      ? `NEXT: ${cycleNumber === totalCycles ? `${params.longBreakMinutes}M LONG BREAK` : `${params.breakMinutes}M SHORT BREAK`}`
      : `NEXT: FOCUS CYCLE ${cycleNumber === totalCycles ? 1 : cycleNumber + 1}`;

  return {
    phase,
    phaseLabel,
    nextLabel,
    remainingText: formatMmSs(remainingSecs),
    progressPct,
    cycleNumber,
    totalPhaseSecs,
    quote: activeQuotes[quoteIndex],
  };
}

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function formatCityNow(
  timeZone: string,
  now: Date,
  timeFormat: "12h" | "24h",
  showSeconds: boolean
): { timeText: string; fullDate: string; shortDate: string; offsetText: string } {
  const timeText = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    ...(showSeconds ? { second: "2-digit" } : {}),
    hour12: timeFormat === "12h",
  })
    .format(now)
    .replace(/\u202f/g, " ");

  const fullDate = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(now);

  const shortDate = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(now);

  let offsetText = "UTC";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "shortOffset",
    }).formatToParts(now);
    offsetText = parts.find((p) => p.type === "timeZoneName")?.value || "UTC";
  } catch {
    offsetText = "UTC";
  }

  return { timeText, fullDate, shortDate, offsetText };
}

function getStatusAccent(status: LiveBroadcastItem["status"]) {
  switch (status) {
    case "live":
      return { label: "LIVE", textClass: "text-red-400" };
    case "testing":
      return { label: "TESTING", textClass: "text-amber-400" };
    case "complete":
      return { label: "COMPLETE", textClass: "text-muted-foreground" };
    default:
      return { label: "READY", textClass: "text-primary" };
  }
}

export default function TwentyFourSevenLive() {
  const { authed, isLoading: authChecking } = useAuthStatus();
  const [locked, setLocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [broadcasts, setBroadcasts] = useState<LiveBroadcastItem[]>([]);
  const [channels, setChannels] = useState<YouTubeChannelItem[]>([]);
  const [now, setNow] = useState<Date>(() => new Date());

  // Visual screen mode + config state
  const [screenMode, setScreenMode] = useState<WorldClockScreenMode>("world_clock");
  const [theme, setTheme] = useState<WorldClockTheme>("obsidian");
  const [headline, setHeadline] = useState(DEFAULT_WORLD_HEADLINE);
  const [tagline, setTagline] = useState(DEFAULT_WORLD_TAGLINE);
  const [timeFormat, setTimeFormat] = useState<"12h" | "24h">("12h");
  const [showSeconds, setShowSeconds] = useState(true);
  const [backgroundImageUrl, setBackgroundImageUrl] = useState("");
  const [cities, setCities] = useState<WorldClockCity[]>(QUICK_CITY_PRESETS.slice(0, 7));

  // Pomodoro state
  const [pomoFocusMins, setPomoFocusMins] = useState(25);
  const [pomoBreakMins, setPomoBreakMins] = useState(5);
  const [pomoLongBreakMins, setPomoLongBreakMins] = useState(15);
  const [pomoCycles, setPomoCycles] = useState(4);
  const [pomoQuoteRotateSecs, setPomoQuoteRotateSecs] = useState(45);
  const [pomoQuotesText, setPomoQuotesText] = useState(DEFAULT_STUDY_QUOTES.join("\n"));
  const [pomoShowLocalClock, setPomoShowLocalClock] = useState(true);
  const [pomoLocalCityLabel, setPomoLocalCityLabel] = useState("Dhaka");
  const [pomoLocalTz, setPomoLocalTz] = useState("Asia/Dhaka");
  const [pomoPreviewRunning, setPomoPreviewRunning] = useState(true);
  const [pomoPreviewElapsed, setPomoPreviewElapsed] = useState(0);

  // 15 Automated Content Categories + Gemini/NVIDIA AI deck state
  const [categoryPresets, setCategoryPresets] = useState<LiveCategoryPreset[]>([]);
  const [aiStatus, setAiStatus] = useState<CategoryAiStatus>({
    geminiConfigured: true,
    nvidiaConfigured: false,
  });
  const [selectedCategoryId, setSelectedCategoryId] = useState<LiveCategoryId>("education");
  const [categoryTopicPrompt, setCategoryTopicPrompt] = useState(
    "Fascinating verified facts across science, history, and human knowledge"
  );
  const [categoryCardDurationSecs, setCategoryCardDurationSecs] = useState(25);
  const [categoryRevealDurationSecs, setCategoryRevealDurationSecs] = useState(7);
  const [categoryShowLocalClock, setCategoryShowLocalClock] = useState(true);
  const [categoryLocalCityLabel, setCategoryLocalCityLabel] = useState("Dhaka");
  const [categoryLocalTz, setCategoryLocalTz] = useState("Asia/Dhaka");
  const [categoryDecksById, setCategoryDecksById] = useState<
    Partial<Record<LiveCategoryId, LiveCategoryCard[]>>
  >({});
  const [categoryGeneratorLang, setCategoryGeneratorLang] = useState("English");
  const [categoryGeneratorCount, setCategoryGeneratorCount] = useState(10);
  const [categoryGeneratorProvider, setCategoryGeneratorProvider] = useState<"gemini" | "nvidia">(
    "gemini"
  );
  const [generatingDeck, setGeneratingDeck] = useState(false);
  const [generatorError, setGeneratorError] = useState<string | null>(null);
  const [generatorNotice, setGeneratorNotice] = useState<string | null>(null);
  const [editingCardIdx, setEditingCardIdx] = useState<number | null>(null);
  const [categoryPreviewRunning, setCategoryPreviewRunning] = useState(true);
  const [categoryPreviewElapsed, setCategoryPreviewElapsed] = useState(0);

  const [customCityLabel, setCustomCityLabel] = useState("");
  const [customCityTz, setCustomCityTz] = useState("Asia/Karachi");
  const [cityInputError, setCityInputError] = useState<string | null>(null);

  // Audio, playlist & chimes state
  const [audioMode, setAudioMode] = useState<WorldClockAudioMode>("ambient");
  const [ambientPreset, setAmbientPreset] = useState<WorldClockAmbientPreset>("warm_drone");
  const [audioUrl, setAudioUrl] = useState("");
  const [audioTitle, setAudioTitle] = useState("");
  const [audioPlaylist, setAudioPlaylist] = useState<WorldClockAudioTrack[]>([]);
  const [enableChimes, setEnableChimes] = useState(true);
  const [probingAudio, setProbingAudio] = useState(false);
  const [audioProbeInfo, setAudioProbeInfo] = useState<{
    title: string;
    isDirectAudio: boolean;
    durationSecs: number | null;
    acodec: string | null;
    isLive: boolean;
  } | null>(null);
  const [audioProbeError, setAudioProbeError] = useState<string | null>(null);

  // Interactive Chat Quiz & Scheduled AI Auto-Refresh state
  const [chatQuizEnabled, setChatQuizEnabled] = useState(true);
  const [chatQuizAnnounce, setChatQuizAnnounce] = useState(false);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(false);
  const [autoRefreshIntervalHours, setAutoRefreshIntervalHours] = useState<2 | 4 | 6 | 12 | 24>(6);

  // In-browser Web Audio preview
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Broadcast form state
  const [channelId, setChannelId] = useState<string>("");
  const [title, setTitle] = useState(DEFAULT_WORLD_TITLE);
  const [privacyStatus, setPrivacyStatus] = useState<"public" | "unlisted" | "private">("unlisted");
  const [latencyPreference, setLatencyPreference] = useState<"normal" | "low" | "ultraLow">("normal");
  const [autoThumbnail, setAutoThumbnail] = useState(true);
  const [autoStartFeeder, setAutoStartFeeder] = useState(true);
  const [autoResume, setAutoResume] = useState(true);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState(false);

  // Broadcast list actions & monitor
  const [actionBusy, setActionBusy] = useState<Record<number, string>>({});
  const [rowError, setRowError] = useState<Record<number, { message: string; needsReconnect?: boolean }>>({});
  const [expandedMonitorIds, setExpandedMonitorIds] = useState<Record<number, boolean>>({});
  const [monitorData, setMonitorData] = useState<Record<number, LiveMonitorSnapshot>>({});
  const [monitorLoading, setMonitorLoading] = useState<Record<number, boolean>>({});
  const [monitorError, setMonitorError] = useState<Record<number, string>>({});
  const [chatDrafts, setChatDrafts] = useState<Record<number, string>>({});
  const [chatSending, setChatSending] = useState<Record<number, boolean>>({});
  const [quizResetBusy, setQuizResetBusy] = useState<Record<number, boolean>>({});

  // Live 1-second clock & stage preview ticks
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
      if (pomoPreviewRunning) {
        setPomoPreviewElapsed((prev) => prev + 1);
      }
      if (categoryPreviewRunning) {
        setCategoryPreviewElapsed((prev) => prev + 1);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [pomoPreviewRunning, categoryPreviewRunning]);

  const applyCategoryPreset = useCallback(
    (preset: LiveCategoryPreset, keepExistingDeck = true) => {
      setSelectedCategoryId(preset.id);
      setScreenMode(preset.screenMode);
      setTheme(preset.recommendedTheme);
      setAmbientPreset(preset.recommendedAmbientPreset);
      setHeadline(preset.headline);
      setTagline(preset.tagline);
      setTitle(`24/7 ${preset.name} Live · ${preset.focusLabel} & Ambient Audio`);
      setCategoryTopicPrompt(preset.defaultTopicPrompt);
      setCategoryCardDurationSecs(preset.defaultCardDurationSecs);
      setCategoryRevealDurationSecs(preset.defaultRevealDurationSecs || 7);
      setCategoryPreviewElapsed(0);
      setPomoPreviewElapsed(0);
      setEditingCardIdx(null);
      setGeneratorError(null);
      setGeneratorNotice(null);
      setCategoryDecksById((prev) => {
        if (keepExistingDeck && prev[preset.id]?.length) return prev;
        return { ...prev, [preset.id]: preset.starterCards };
      });
    },
    []
  );

  const handleSwitchScreenMode = (nextMode: WorldClockScreenMode) => {
    if (nextMode === "world_clock") {
      setScreenMode("world_clock");
      setTheme("obsidian");
      setHeadline(DEFAULT_WORLD_HEADLINE);
      setTagline(DEFAULT_WORLD_TAGLINE);
      setTitle(DEFAULT_WORLD_TITLE);
      return;
    }
    if (nextMode === "pomodoro") {
      const prodPreset = categoryPresets.find((p) => p.id === "productivity");
      setSelectedCategoryId("productivity");
      setScreenMode("pomodoro");
      if (prodPreset) {
        setTheme(prodPreset.recommendedTheme);
        setHeadline(prodPreset.headline);
        setTagline(prodPreset.tagline);
      } else {
        setHeadline(DEFAULT_POMO_HEADLINE);
        setTagline(DEFAULT_POMO_TAGLINE);
      }
      setTitle(DEFAULT_POMO_TITLE);
      return;
    }
    const fallbackPreset =
      categoryPresets.find((p) => p.id === selectedCategoryId && p.id !== "productivity") ??
      categoryPresets[0];
    if (fallbackPreset) {
      applyCategoryPreset(fallbackPreset, true);
    } else {
      setScreenMode(nextMode);
    }
  };

  const stopAmbientPreview = useCallback(() => {
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setPreviewPlaying(false);
  }, []);

  useEffect(() => {
    return () => {
      stopAmbientPreview();
    };
  }, [stopAmbientPreview]);

  const toggleAmbientPreview = () => {
    if (previewPlaying) {
      stopAmbientPreview();
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = 0.14;
      master.connect(ctx.destination);

      if (ambientPreset === "soft_rain") {
        const bufferSize = ctx.sampleRate * 2;
        const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const output = noiseBuffer.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
          b6 = white * 0.115926;
        }
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        src.loop = true;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 1150;
        src.connect(lp);
        lp.connect(master);
        src.start();
      } else {
        const freqs =
          ambientPreset === "harmonic_chord"
            ? [130.81, 196.0, 246.94, 329.63]
            : [110.0, 165.0, 220.0, 277.18];
        for (const f of freqs) {
          const osc = ctx.createOscillator();
          osc.type = "sine";
          osc.frequency.value = f;
          const g = ctx.createGain();
          g.gain.value = 0.22 / freqs.length;
          osc.connect(g);
          g.connect(master);
          osc.start();
        }
      }

      audioCtxRef.current = ctx;
      setPreviewPlaying(true);
    } catch {
      stopAmbientPreview();
    }
  };

  useEffect(() => {
    if (previewPlaying) {
      stopAmbientPreview();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ambientPreset, audioMode]);

  const loadWorkspace = useCallback(async () => {
    try {
      const [bRes, cRes, catRes] = await Promise.all([
        fetch(`${BASE}/api/live/broadcasts`, { credentials: "include" }),
        fetch(`${BASE}/api/auth/youtube/channels`, { credentials: "include" }),
        fetch(`${BASE}/api/live/categories/presets`, { credentials: "include" }),
      ]);

      if (bRes.status === 401 || cRes.status === 401) {
        setLocked(true);
        setLoading(false);
        return;
      }

      setLocked(false);
      if (bRes.ok) {
        const all = (await bRes.json()) as LiveBroadcastItem[];
        setBroadcasts(Array.isArray(all) ? all.filter((b) => b.sourceMode === "world_clock") : []);
      }
      if (cRes.ok) {
        const cData = (await cRes.json()) as YouTubeChannelItem[];
        setChannels(Array.isArray(cData) ? cData : []);
        if (Array.isArray(cData) && cData.length > 0) {
          const def = cData.find((c) => c.isDefault) ?? cData[0];
          if (def) setChannelId((prev) => prev || String(def.id));
        }
      }
      if (catRes.ok) {
        const catData = (await catRes.json()) as {
          presets?: LiveCategoryPreset[];
          aiStatus?: CategoryAiStatus;
        };
        if (Array.isArray(catData.presets)) {
          setCategoryPresets(catData.presets);
          setCategoryDecksById((prev) => {
            const next = { ...prev };
            for (const preset of catData.presets!) {
              if (!next[preset.id]?.length) {
                next[preset.id] = preset.starterCards;
              }
            }
            return next;
          });
        }
        if (catData.aiStatus) {
          setAiStatus(catData.aiStatus);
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

  useEffect(() => {
    if (!authed || locked) return;
    const hasActiveStream = broadcasts.some(
      (b) => b.feederStatus === "starting" || b.feederStatus === "streaming" || b.telemetry?.active
    );
    if (!hasActiveStream) return;
    const timer = setInterval(() => {
      void loadWorkspace();
    }, 3000);
    return () => clearInterval(timer);
  }, [authed, locked, broadcasts, loadWorkspace]);

  const playTestChimePreview = () => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const notes = screenMode === "quiz" ? [523.25, 659.25, 783.99] : [659.25, 880.0];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const startAt = ctx.currentTime + idx * 0.14;
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, startAt);
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.linearRampToValueAtTime(0.18, startAt + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.65);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startAt);
        osc.stop(startAt + 0.7);
      });
      setTimeout(() => {
        void ctx.close().catch(() => {});
      }, 1500);
    } catch {
      /* ignore browser audio restrictions */
    }
  };

  const handleProbeAudio = async (addToQueue = false) => {
    const trimmedUrl = audioUrl.trim();
    if (!trimmedUrl) {
      setAudioProbeError("Paste a YouTube or direct audio URL first.");
      return;
    }
    if (addToQueue && audioPlaylist.length >= 12) {
      setAudioProbeError("Maximum 12 tracks allowed in the 24/7 audio playlist.");
      return;
    }
    setProbingAudio(true);
    setAudioProbeError(null);
    try {
      const res = await fetch(`${BASE}/api/live/world-clock/probe-audio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ url: trimmedUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAudioProbeError(data.error || "Could not probe audio URL.");
        setAudioProbeInfo(null);
      } else {
        setAudioProbeInfo(data);
        const resolvedTitle = audioTitle.trim() || data.title || "Audio Track";
        if (addToQueue) {
          setAudioPlaylist((prev) => [
            ...prev.slice(0, 11),
            {
              id: `trk-${Date.now().toString(36)}-${prev.length + 1}`,
              url: trimmedUrl,
              title: resolvedTitle.slice(0, 120),
            },
          ]);
          setAudioUrl("");
          setAudioTitle("");
        } else if (data.title && !audioTitle.trim()) {
          setAudioTitle(data.title);
        }
      }
    } catch {
      setAudioProbeError("Network error while resolving audio URL.");
    } finally {
      setProbingAudio(false);
    }
  };

  const handleAddTrackDirect = () => {
    const trimmedUrl = audioUrl.trim();
    if (!trimmedUrl) {
      setAudioProbeError("Paste a YouTube or direct audio URL first.");
      return;
    }
    if (audioPlaylist.length >= 12) {
      setAudioProbeError("Maximum 12 tracks allowed in the 24/7 audio playlist.");
      return;
    }
    setAudioProbeError(null);
    const label = audioTitle.trim() || audioProbeInfo?.title || trimmedUrl;
    setAudioPlaylist((prev) => [
      ...prev,
      {
        id: `trk-${Date.now().toString(36)}-${prev.length + 1}`,
        url: trimmedUrl,
        title: label.slice(0, 120),
      },
    ]);
    setAudioUrl("");
    setAudioTitle("");
    setAudioProbeInfo(null);
  };

  const moveAudioTrack = (idx: number, dir: -1 | 1) => {
    const next = idx + dir;
    if (next < 0 || next >= audioPlaylist.length) return;
    setAudioPlaylist((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(next, 0, item);
      return copy;
    });
  };

  const removeAudioTrack = (idx: number) => {
    setAudioPlaylist((prev) => prev.filter((_, i) => i !== idx));
  };

  const addCity = (city: WorldClockCity) => {
    setCityInputError(null);
    if (cities.length >= 7) {
      setCityInputError("Maximum 7 cities supported on the 16:9 board.");
      return;
    }
    if (cities.some((c) => c.timeZone.toLowerCase() === city.timeZone.toLowerCase() && c.label.toLowerCase() === city.label.toLowerCase())) {
      return;
    }
    setCities((prev) => [...prev, { ...city, id: `${city.id}-${Date.now().toString(36)}` }]);
  };

  const handleAddCustomCity = () => {
    const tz = customCityTz.trim();
    const label = customCityLabel.trim() || tz.split("/").pop()?.replace(/_/g, " ") || tz;
    if (!tz || !isValidTimeZone(tz)) {
      setCityInputError(`"${tz || "empty"}" is not a valid IANA timezone (try Asia/Dhaka, Europe/London).`);
      return;
    }
    addCity({ id: `custom-${Date.now().toString(36)}`, label: label.slice(0, 28), timeZone: tz });
    setCustomCityLabel("");
  };

  const moveCity = (idx: number, dir: -1 | 1) => {
    const next = idx + dir;
    if (next < 0 || next >= cities.length) return;
    setCities((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(next, 0, item);
      return copy;
    });
  };

  const removeCity = (idx: number) => {
    if (cities.length <= 1) return;
    setCities((prev) => prev.filter((_, i) => i !== idx));
  };

  const activeCategoryPreset =
    categoryPresets.find((p) => p.id === selectedCategoryId) ?? categoryPresets[0] ?? null;
  const activeCategoryCards: LiveCategoryCard[] =
    categoryDecksById[selectedCategoryId] ?? activeCategoryPreset?.starterCards ?? [];

  const updateActiveCategoryDeck = (updater: (cards: LiveCategoryCard[]) => LiveCategoryCard[]) => {
    setCategoryDecksById((prev) => {
      const base = prev[selectedCategoryId] ?? activeCategoryPreset?.starterCards ?? [];
      return { ...prev, [selectedCategoryId]: updater(base) };
    });
  };

  const handleGenerateCategoryDeck = async () => {
    setGeneratingDeck(true);
    setGeneratorError(null);
    setGeneratorNotice(null);
    try {
      const res = await fetch(`${BASE}/api/live/categories/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          categoryId: selectedCategoryId,
          topicPrompt: categoryTopicPrompt.trim() || activeCategoryPreset?.defaultTopicPrompt,
          count: categoryGeneratorCount,
          language: categoryGeneratorLang,
          provider: categoryGeneratorProvider,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setGeneratorError(data.error || "Could not generate category deck.");
        return;
      }
      const generatedCards = Array.isArray(data.cards) ? (data.cards as LiveCategoryCard[]) : [];
      if (generatedCards.length === 0) {
        setGeneratorError("AI returned an empty deck. Try refining your topic prompt.");
        return;
      }
      if (screenMode === "pomodoro") {
        setPomoQuotesText(generatedCards.map((c) => c.headline).join("\n"));
        setPomoPreviewElapsed(0);
      } else {
        setCategoryDecksById((prev) => ({ ...prev, [selectedCategoryId]: generatedCards }));
        setCategoryPreviewElapsed(0);
      }
      setEditingCardIdx(null);
      setGeneratorNotice(
        `Generated ${generatedCards.length} ${
          screenMode === "quiz" ? "MCQ questions" : "cards"
        } via ${data.providerUsed === "nvidia" ? "NVIDIA NIM" : "Gemini"} (${data.model}).`
      );
    } catch {
      setGeneratorError("Network error while contacting AI generator.");
    } finally {
      setGeneratingDeck(false);
    }
  };

  const handleCreateBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setNeedsReconnect(false);

    if (!title.trim()) {
      setFormError("Broadcast title is required.");
      return;
    }
    const effectiveUrlTracks: WorldClockAudioTrack[] =
      audioMode === "url"
        ? audioUrl.trim()
          ? [
              ...audioPlaylist,
              ...(audioPlaylist.some((t) => t.url === audioUrl.trim())
                ? []
                : [
                    {
                      id: `trk-primary-${Date.now().toString(36)}`,
                      url: audioUrl.trim(),
                      title: (audioTitle.trim() || audioProbeInfo?.title || "").slice(0, 120) || null,
                    },
                  ]),
            ].slice(0, 12)
          : audioPlaylist
        : [];

    if (audioMode === "url" && effectiveUrlTracks.length === 0) {
      setFormError("Add at least one audio or YouTube URL, or switch Audio Source to Built-in Ambient.");
      return;
    }
    if (
      (screenMode === "category_cards" || screenMode === "quiz") &&
      activeCategoryCards.length === 0
    ) {
      setFormError("Add at least one card to this category deck before launching.");
      return;
    }

    setCreating(true);
    try {
      const descriptionText =
        screenMode === "pomodoro"
          ? "24/7 Pomodoro Focus Study Timer, rotating motivational quotes & continuous ambient audio."
          : screenMode === "quiz"
            ? "24/7 Live Quiz Arena featuring timed MCQs, live chat A/B/C/D leaderboard & ambient audio."
            : screenMode === "category_cards"
              ? `24/7 ${activeCategoryPreset?.name || "Automated"} Live Studio featuring continuous curated & AI cards with ambient audio.`
              : "24/7 World Time Multi-City Clock & Date live broadcast with continuous ambient audio.";

      const primaryTrack = effectiveUrlTracks[0] ?? null;

      const res = await fetch(`${BASE}/api/live/broadcasts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          channelId: channelId ? Number(channelId) : null,
          title: title.trim(),
          description: descriptionText,
          privacyStatus,
          latencyPreference,
          enableDvr: true,
          madeForKids: false,
          sourceMode: "world_clock",
          loopStream: true,
          ffmpegMode: "transcode",
          autoThumbnail,
          autoStartFeeder,
          autoResume,
          worldClockConfig: {
            screenMode,
            theme,
            headline:
              headline.trim() ||
              (screenMode === "pomodoro"
                ? DEFAULT_POMO_HEADLINE
                : activeCategoryPreset?.headline || DEFAULT_WORLD_HEADLINE),
            tagline:
              tagline.trim() ||
              (screenMode === "pomodoro"
                ? DEFAULT_POMO_TAGLINE
                : activeCategoryPreset?.tagline || DEFAULT_WORLD_TAGLINE),
            timeFormat,
            showSeconds,
            cities,
            audioMode,
            audioUrl: primaryTrack ? primaryTrack.url : null,
            audioTitle: primaryTrack ? primaryTrack.title : null,
            audioPlaylist: effectiveUrlTracks,
            enableChimes,
            ambientPreset,
            backgroundImageUrl: backgroundImageUrl.trim() || null,
            pomodoro: {
              focusMinutes: pomoFocusMins,
              breakMinutes: pomoBreakMins,
              longBreakMinutes: pomoLongBreakMins,
              cyclesBeforeLongBreak: pomoCycles,
              quoteRotateSeconds: pomoQuoteRotateSecs,
              quotes: pomoQuotesText
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean),
              showLocalClock: pomoShowLocalClock,
              localTimeZone: isValidTimeZone(pomoLocalTz.trim()) ? pomoLocalTz.trim() : "Asia/Dhaka",
              localCityLabel: pomoLocalCityLabel.trim() || "Dhaka",
            },
            ...(screenMode === "category_cards" || screenMode === "quiz"
              ? {
                  category: {
                    categoryId: selectedCategoryId,
                    topicPrompt: categoryTopicPrompt.trim() || activeCategoryPreset?.defaultTopicPrompt,
                    cardDurationSecs: categoryCardDurationSecs,
                    revealDurationSecs: screenMode === "quiz" ? categoryRevealDurationSecs : 0,
                    showLocalClock: categoryShowLocalClock,
                    localTimeZone: isValidTimeZone(categoryLocalTz.trim())
                      ? categoryLocalTz.trim()
                      : "Asia/Dhaka",
                    localCityLabel: categoryLocalCityLabel.trim() || "Dhaka",
                    cards: activeCategoryCards,
                  },
                  autoRefresh: {
                    enabled: autoRefreshEnabled,
                    intervalHours: autoRefreshIntervalHours,
                    provider: categoryGeneratorProvider,
                    language: categoryGeneratorLang.trim() || "English",
                  },
                }
              : {}),
            ...(screenMode === "quiz"
              ? {
                  chatQuiz: {
                    enabled: chatQuizEnabled,
                    announceWinnersInChat: chatQuizAnnounce,
                    pointsPerCorrect: 10,
                    streakBonus: 5,
                  },
                }
              : {}),
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Could not launch 24/7 Live stream.");
        setNeedsReconnect(Boolean(data.needsReconnect));
      } else {
        await loadWorkspace();
      }
    } catch {
      setFormError("Network error while creating 24/7 Live broadcast.");
    } finally {
      setCreating(false);
    }
  };

  const runRowAction = async (
    id: number,
    actionKey: string,
    endpoint: string,
    options?: { method?: string; body?: unknown }
  ) => {
    setActionBusy((prev) => ({ ...prev, [id]: actionKey }));
    setRowError((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const res = await fetch(`${BASE}${endpoint}`, {
        method: options?.method ?? "POST",
        headers: options?.body ? { "Content-Type": "application/json" } : undefined,
        credentials: "include",
        body: options?.body ? JSON.stringify(options.body) : undefined,
      });
      if (res.status === 204) {
        await loadWorkspace();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setRowError((prev) => ({
          ...prev,
          [id]: { message: data.error || "Action failed", needsReconnect: Boolean(data.needsReconnect) },
        }));
      } else {
        await loadWorkspace();
      }
    } catch {
      setRowError((prev) => ({ ...prev, [id]: { message: "Network request failed" } }));
    } finally {
      setActionBusy((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const fetchMonitorSnapshot = useCallback(async (id: number) => {
    setMonitorLoading((prev) => ({ ...prev, [id]: true }));
    setMonitorError((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const res = await fetch(`${BASE}/api/live/broadcasts/${id}/monitor`, {
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        setMonitorError((prev) => ({ ...prev, [id]: data.error || "Could not load monitor." }));
      } else {
        setMonitorData((prev) => ({ ...prev, [id]: data as LiveMonitorSnapshot }));
      }
    } catch {
      setMonitorError((prev) => ({ ...prev, [id]: "Network error fetching live monitor." }));
    } finally {
      setMonitorLoading((prev) => ({ ...prev, [id]: false }));
    }
  }, []);

  useEffect(() => {
    const activeIds = Object.entries(expandedMonitorIds)
      .filter(([, open]) => open)
      .map(([id]) => Number(id));
    if (activeIds.length === 0) return;

    const timer = setInterval(() => {
      for (const id of activeIds) {
        void fetchMonitorSnapshot(id);
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [expandedMonitorIds, fetchMonitorSnapshot]);

  const handleToggleMonitor = (id: number) => {
    const nextOpen = !expandedMonitorIds[id];
    setExpandedMonitorIds((prev) => ({ ...prev, [id]: nextOpen }));
    if (nextOpen) {
      void fetchMonitorSnapshot(id);
    }
  };

  const handleSendChat = async (id: number) => {
    const draft = (chatDrafts[id] || "").trim();
    if (!draft) return;
    setChatSending((prev) => ({ ...prev, [id]: true }));
    try {
      const res = await fetch(`${BASE}/api/live/broadcasts/${id}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ message: draft }),
      });
      if (res.ok) {
        setChatDrafts((prev) => ({ ...prev, [id]: "" }));
        await fetchMonitorSnapshot(id);
      } else {
        const data = await res.json().catch(() => ({}));
        setMonitorError((prev) => ({ ...prev, [id]: data.error || "Failed to send chat message." }));
      }
    } finally {
      setChatSending((prev) => ({ ...prev, [id]: false }));
    }
  };

  if (authChecking) {
    return (
      <Layout>
        <AuthLoadingState />
      </Layout>
    );
  }

  if (locked || !authed) {
    return (
      <Layout>
        <LockedWorkspaceState />
      </Layout>
    );
  }

  const palette = THEME_STYLES[theme];
  const heroCity = cities[0] ?? QUICK_CITY_PRESETS[0];
  const heroNow = formatCityNow(heroCity.timeZone, now, timeFormat, showSeconds);
  const utcNow = formatCityNow("UTC", now, "24h", showSeconds);
  const secondaryCities = cities.slice(1, 7);
  const activeAudioLabel =
    audioMode === "ambient"
      ? AMBIENT_PRESETS.find((p) => p.id === ambientPreset)?.label ?? "Warm Analog Drone"
      : audioPlaylist.length > 0
        ? `${audioPlaylist[0].title || audioPlaylist[0].url}${audioPlaylist.length > 1 ? ` (+${audioPlaylist.length - 1} more)` : ""}`
        : audioTitle.trim() || audioProbeInfo?.title || audioUrl.trim() || "Paste Audio URL";

  const parsedPomoQuotes = pomoQuotesText
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const pomoState = computePomodoroPreview({
    elapsedSecs: pomoPreviewElapsed,
    focusMinutes: pomoFocusMins,
    breakMinutes: pomoBreakMins,
    longBreakMinutes: pomoLongBreakMins,
    cyclesBeforeLongBreak: pomoCycles,
    quoteRotateSeconds: pomoQuoteRotateSecs,
    quotes: parsedPomoQuotes,
  });
  const pomoLocalNow = formatCityNow(
    isValidTimeZone(pomoLocalTz.trim()) ? pomoLocalTz.trim() : "Asia/Dhaka",
    now,
    timeFormat,
    false
  );
  const categoryLocalNow = formatCityNow(
    isValidTimeZone(categoryLocalTz.trim()) ? categoryLocalTz.trim() : "Asia/Dhaka",
    now,
    timeFormat,
    false
  );
  const categoryPreviewState = computeCategoryPreviewState({
    categoryId: selectedCategoryId,
    isQuiz: screenMode === "quiz",
    cards: activeCategoryCards,
    cardDurationSecs: categoryCardDurationSecs,
    revealDurationSecs: categoryRevealDurationSecs,
    elapsedSecs: categoryPreviewElapsed,
    categoryName: activeCategoryPreset?.name || "Category",
  });

  const handleSkipPomoPreviewPhase = () => {
    setPomoPreviewElapsed((prev) => prev + Math.max(60, pomoState.totalPhaseSecs - (prev % Math.max(60, pomoState.totalPhaseSecs))));
  };

  const handleNextCategoryCardPreview = () => {
    const slotSecs =
      Math.max(8, categoryCardDurationSecs) +
      (screenMode === "quiz" ? Math.max(3, categoryRevealDurationSecs || 7) : 0);
    setCategoryPreviewElapsed((prev) => {
      if (screenMode === "quiz" && categoryPreviewState.cardPhase === "think") {
        return prev + categoryPreviewState.remainingSecs;
      }
      return prev + (slotSecs - (prev % slotSecs));
    });
  };

  return (
    <Layout>
      <div className="space-y-8">
        {/* Studio Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-border/80 pb-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5 text-primary text-xs font-mono uppercase tracking-wider">
              {screenMode === "pomodoro" ? (
                <Timer className="w-4 h-4" />
              ) : screenMode === "category_cards" || screenMode === "quiz" ? (
                renderCategoryIcon(selectedCategoryId, "w-4 h-4")
              ) : (
                <Clock className="w-4 h-4" />
              )}
              <span>Continuous Still-Image Engine</span>
            </div>
            <h1 className="text-3xl font-display font-bold tracking-tight text-foreground">
              {screenMode === "pomodoro"
                ? "24/7 Pomodoro Study & Quotes"
                : screenMode === "quiz"
                  ? "24/7 Live Quiz & IQ Arena"
                  : screenMode === "category_cards"
                    ? `24/7 ${activeCategoryPreset?.name || "Automated"} Live Studio`
                    : "24/7 Live World Clock"}
            </h1>
            <p className="text-sm text-muted-foreground max-w-2xl">
              {screenMode === "pomodoro"
                ? "Stream an automated Focus/Break Pomodoro study timer with rotating quotes and limitless looping audio to YouTube Live at ~380 kbps."
                : screenMode === "quiz"
                  ? "Broadcast timed 4-option MCQ, IQ, and riddle challenges with automatic answer reveals and live chat engagement at ~380 kbps."
                  : screenMode === "category_cards"
                    ? "Stream automated Gemini-generated and curated content cards across 15 categories paired with limitless ambient or URL audio at ~380 kbps."
                    : "Stream a synchronized Multi-City World Time & Date display with limitless looping background audio to YouTube Live at ultra-low bandwidth and RAM."}
            </p>

            {/* Visual Mode Switcher */}
            <div className="inline-grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 rounded-lg bg-muted/60 border border-border pt-1">
              <button
                type="button"
                onClick={() => handleSwitchScreenMode("world_clock")}
                className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  screenMode === "world_clock"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Clock className="w-3.5 h-3.5 text-primary shrink-0" />
                World Time Clock
              </button>
              <button
                type="button"
                onClick={() => handleSwitchScreenMode("category_cards")}
                className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  screenMode === "category_cards" || screenMode === "quiz"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                Automated Categories (15)
              </button>
              <button
                type="button"
                onClick={() => handleSwitchScreenMode("pomodoro")}
                className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  screenMode === "pomodoro"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Timer className="w-3.5 h-3.5 text-primary shrink-0" />
                Pomodoro Study Timer
              </button>
            </div>
          </div>
          <div className="text-left lg:text-right font-mono text-xs text-muted-foreground tabular-nums space-y-1 shrink-0">
            <div className="text-foreground font-medium">~380 kbps · ~2.8 MB/min</div>
            <div>720p · 10 FPS · stillimage x264</div>
          </div>
        </div>

        {/* 15 Automated Content Categories Channel Selector */}
        {categoryPresets.length > 0 && (
          <Card className="p-4 space-y-3 border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-display font-semibold text-sm text-foreground">
                  Automated Content Channels
                </span>
                <span className="text-xs text-muted-foreground">
                  · 15 Categories · Click any channel to configure &amp; preview live
                </span>
              </div>
              <span className="text-xs font-mono text-muted-foreground tabular-nums">
                {screenMode === "world_clock"
                  ? "Active: World Clock"
                  : `Selected: ${activeCategoryPreset?.name || selectedCategoryId}`}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
              {categoryPresets.map((preset) => {
                const isSelected =
                  screenMode !== "world_clock" && selectedCategoryId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyCategoryPreset(preset, true)}
                    className={`flex items-start gap-2.5 p-2.5 rounded-md border text-left transition-colors ${
                      isSelected
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-muted/25 text-foreground hover:bg-muted/60"
                    }`}
                  >
                    <span
                      className={`mt-0.5 shrink-0 ${
                        isSelected ? "text-primary" : "text-muted-foreground"
                      }`}
                    >
                      {renderCategoryIcon(preset.id, "w-4 h-4")}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{preset.name}</div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {preset.focusLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>
        )}

        {/* Channel Prerequisite Notice */}
        {!loading && channels.length === 0 && (
          <Card className="p-4 border-amber-500/40 bg-amber-500/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-sm">
                <div className="font-medium text-foreground">No Connected YouTube Live Channel</div>
                <p className="text-muted-foreground text-xs mt-0.5">
                  Connect a YouTube channel via Google OAuth first before launching a 24/7 broadcast.
                </p>
              </div>
            </div>
            <Link href="/channel">
              <Button variant="outline" size="sm" className="shrink-0">
                <SettingsIcon className="w-3.5 h-3.5 mr-1.5" />
                Connect Channel
              </Button>
            </Link>
          </Card>
        )}

        {/* Main Studio Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Live 16:9 Stage Preview + Config */}
          <div className="xl:col-span-7 space-y-6">
            {/* Live Interactive 16:9 Studio Monitor */}
            <Card className="overflow-hidden border-border">
              <div className="px-4 py-2.5 border-b border-border/80 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground font-mono">
                <span>16:9 Broadcast Stage Preview (1280×720)</span>
                {screenMode === "pomodoro" ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPomoPreviewRunning((p) => !p)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-muted/40 hover:text-foreground whitespace-nowrap"
                    >
                      {pomoPreviewRunning ? (
                        <>
                          <Pause className="w-3 h-3" /> Pause
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3" /> Tick
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleSkipPomoPreviewPhase}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-muted/40 hover:text-foreground whitespace-nowrap"
                    >
                      <SkipForward className="w-3 h-3" /> Next Phase
                    </button>
                    <button
                      type="button"
                      onClick={() => setPomoPreviewElapsed(0)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-muted/40 hover:text-foreground whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset
                    </button>
                  </div>
                ) : screenMode === "category_cards" || screenMode === "quiz" ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCategoryPreviewRunning((p) => !p)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-muted/40 hover:text-foreground whitespace-nowrap"
                    >
                      {categoryPreviewRunning ? (
                        <>
                          <Pause className="w-3 h-3" /> Pause
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3" /> Tick
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleNextCategoryCardPreview}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-muted/40 hover:text-foreground whitespace-nowrap"
                    >
                      <SkipForward className="w-3 h-3" />{" "}
                      {screenMode === "quiz" && categoryPreviewState.cardPhase === "think"
                        ? "Reveal Answer"
                        : "Next Card"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCategoryPreviewElapsed(0)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-muted/40 hover:text-foreground whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset
                    </button>
                  </div>
                ) : (
                  <span className="tabular-nums">
                    {cities.length} {cities.length === 1 ? "City" : "Cities"} · {palette.name}
                  </span>
                )}
              </div>
              <div
                className="relative aspect-video w-full p-4 sm:p-6 flex flex-col justify-between overflow-hidden select-none"
                style={{
                  backgroundColor: palette.bg,
                  color: palette.text,
                }}
              >
                {backgroundImageUrl.trim() && (
                  <>
                    <img
                      src={backgroundImageUrl.trim()}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{ backgroundColor: palette.bg, opacity: 0.65 }}
                    />
                  </>
                )}

                {/* Stage Top Header */}
                <div
                  className="relative z-10 flex items-center justify-between gap-3 pb-2.5 border-b"
                  style={{ borderColor: palette.border }}
                >
                  <div
                    className="font-display font-bold text-[11px] sm:text-xs tracking-wider uppercase truncate"
                    style={{ color: palette.accent }}
                  >
                    {headline.trim() ||
                      (screenMode === "pomodoro" ? DEFAULT_POMO_HEADLINE : DEFAULT_WORLD_HEADLINE)}
                  </div>
                  <div
                    className="text-[10px] sm:text-[11px] truncate text-right"
                    style={{ color: palette.muted }}
                  >
                    {tagline.trim() ||
                      (screenMode === "pomodoro" ? DEFAULT_POMO_TAGLINE : DEFAULT_WORLD_TAGLINE)}
                  </div>
                </div>

                {screenMode === "quiz" ? (
                  <>
                    {/* Quiz Question Card */}
                    <div
                      className="relative z-10 rounded-lg border px-4 py-2.5 sm:px-5 sm:py-3 my-1.5 space-y-1.5"
                      style={{
                        backgroundColor: `${palette.card}EE`,
                        borderColor: palette.border,
                        borderTop: `2px solid ${palette.accent}`,
                      }}
                    >
                      <div
                        className="flex items-center justify-between gap-2 pb-1.5 border-b text-[9px] sm:text-[10px] font-mono tabular-nums"
                        style={{ borderColor: palette.border }}
                      >
                        <span className="font-bold uppercase" style={{ color: palette.accent }}>
                          {categoryPreviewState.card.kicker}
                        </span>
                        <span style={{ color: palette.muted }}>{categoryPreviewState.counterText}</span>
                        <span
                          className="font-bold"
                          style={{
                            color:
                              categoryPreviewState.cardPhase === "reveal"
                                ? "#34D399"
                                : categoryPreviewState.remainingSecs <= 5
                                  ? "#F59E0B"
                                  : palette.accent,
                          }}
                        >
                          {categoryPreviewState.phaseBadge}
                        </span>
                      </div>
                      <div className="font-display font-bold text-sm sm:text-base leading-snug line-clamp-2">
                        {categoryPreviewState.card.headline}
                      </div>
                      {categoryPreviewState.card.body && (
                        <div className="text-[10px] sm:text-xs line-clamp-1" style={{ color: palette.muted }}>
                          {categoryPreviewState.card.body}
                        </div>
                      )}
                    </div>

                    {/* 2x2 Options Grid */}
                    <div className="relative z-10 grid grid-cols-2 gap-2 my-1">
                      {(["A", "B", "C", "D"] as const).map((letter, idx) => {
                        const optLabel =
                          categoryPreviewState.card.options?.[idx] ?? `Option ${letter}`;
                        const isReveal = categoryPreviewState.cardPhase === "reveal";
                        const isRight = idx === categoryPreviewState.correctIndex;
                        return (
                          <div
                            key={letter}
                            className="rounded-md border px-3 py-2 flex items-center gap-2 font-mono text-[11px] sm:text-xs transition-colors"
                            style={{
                              backgroundColor:
                                isReveal && isRight ? `${palette.accent}24` : `${palette.card}EA`,
                              borderColor: isReveal && isRight ? palette.accent : palette.border,
                              color: palette.text,
                            }}
                          >
                            <span
                              className="font-bold shrink-0"
                              style={{ color: isReveal && isRight ? palette.accent : palette.muted }}
                            >
                              {isReveal && isRight ? `✓ [${letter}]` : `[${letter}]`}
                            </span>
                            <span className="truncate">{optLabel}</span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Quiz Progress + Answer Reveal Banner */}
                    <div
                      className="relative z-10 rounded-md border px-3.5 py-2 space-y-1"
                      style={{
                        backgroundColor: `${palette.card}F0`,
                        borderColor: palette.accent,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[9px] sm:text-[10px] font-mono tabular-nums">
                        <div className="flex items-center gap-2 flex-1">
                          <div
                            className="h-1.5 flex-1 rounded-sm overflow-hidden"
                            style={{ backgroundColor: palette.bg }}
                          >
                            <div
                              className="h-full transition-all duration-300"
                              style={{
                                width: `${Math.max(4, categoryPreviewState.progressPct)}%`,
                                backgroundColor: palette.accent,
                              }}
                            />
                          </div>
                          <span style={{ color: palette.accent }}>
                            {categoryPreviewState.remainingSecs}s
                          </span>
                        </div>
                        {categoryShowLocalClock && (
                          <span style={{ color: palette.muted }}>
                            {(categoryLocalCityLabel.trim() || "Dhaka").toUpperCase()} ·{" "}
                            {categoryLocalNow.timeText}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] sm:text-xs font-semibold truncate">
                        {categoryPreviewState.revealBannerText}
                      </div>
                    </div>

                    {/* Chat Votes & Leaderboard Stage Preview Bar */}
                    {chatQuizEnabled && (
                      <div
                        className="relative z-10 rounded-md border px-3 py-1.5 mt-1 flex items-center justify-between gap-2 text-[9px] sm:text-[10px] font-mono tabular-nums"
                        style={{
                          backgroundColor: `${palette.card}EA`,
                          borderColor: palette.border,
                        }}
                      >
                        <span className="font-bold truncate" style={{ color: palette.accent }}>
                          CHAT VOTES · A 0 · B 0 · C 0 · D 0
                        </span>
                        <span className="truncate" style={{ color: palette.muted }}>
                          LEADERS: Top YouTube chat scorers appear here live
                        </span>
                      </div>
                    )}
                  </>
                ) : screenMode === "category_cards" ? (
                  <>
                    {/* Category Broadcast Card */}
                    <div
                      className="relative z-10 rounded-lg border px-4 py-3 sm:px-6 sm:py-4 my-1.5 flex-1 flex flex-col justify-between"
                      style={{
                        backgroundColor: `${palette.card}EE`,
                        borderColor: palette.border,
                        borderTop: `2px solid ${palette.accent}`,
                      }}
                    >
                      <div
                        className="flex items-center justify-between gap-2 pb-2 border-b text-[9px] sm:text-[10px] font-mono tabular-nums"
                        style={{ borderColor: palette.border }}
                      >
                        <span className="font-bold uppercase" style={{ color: palette.accent }}>
                          {categoryPreviewState.card.kicker}
                        </span>
                        <span style={{ color: palette.muted }}>{categoryPreviewState.counterText}</span>
                        <span className="font-bold" style={{ color: palette.accent }}>
                          {categoryPreviewState.phaseBadge}
                        </span>
                      </div>

                      <div className="my-auto py-1 space-y-2">
                        <div className="font-display font-bold text-base sm:text-xl leading-snug line-clamp-2">
                          {categoryPreviewState.card.headline}
                        </div>
                        <p
                          className="text-xs sm:text-sm leading-relaxed line-clamp-3"
                          style={{ color: palette.muted }}
                        >
                          {categoryPreviewState.card.body}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-2 text-[10px] font-mono tabular-nums">
                        <div className="flex items-center gap-2 flex-1 max-w-sm">
                          <div
                            className="h-2 flex-1 rounded-sm overflow-hidden border"
                            style={{ backgroundColor: palette.bg, borderColor: palette.border }}
                          >
                            <div
                              className="h-full transition-all duration-300"
                              style={{
                                width: `${Math.max(4, categoryPreviewState.progressPct)}%`,
                                backgroundColor: palette.accent,
                              }}
                            />
                          </div>
                          <span style={{ color: palette.accent }}>
                            {categoryPreviewState.remainingSecs}s
                          </span>
                        </div>
                        {categoryShowLocalClock && (
                          <span style={{ color: palette.muted }}>
                            {(categoryLocalCityLabel.trim() || "Dhaka").toUpperCase()} ·{" "}
                            {categoryLocalNow.timeText}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Key Takeaway Bar */}
                    <div
                      className="relative z-10 rounded-md border px-4 py-2 text-[11px] sm:text-xs font-semibold truncate"
                      style={{
                        backgroundColor: `${palette.card}EA`,
                        borderColor: palette.border,
                        boxShadow: `inset 3px 0 0 ${palette.accent}`,
                      }}
                    >
                      {categoryPreviewState.revealBannerText}
                    </div>
                  </>
                ) : screenMode === "pomodoro" ? (
                  <>
                    {/* Main Pomodoro Timer Card */}
                    <div
                      className="relative z-10 rounded-lg border px-4 py-3 sm:px-6 sm:py-4 my-2 flex flex-col justify-between flex-1"
                      style={{
                        backgroundColor: `${palette.card}EE`,
                        borderColor: palette.border,
                        boxShadow: `inset 3px 0 0 ${palette.accent}`,
                      }}
                    >
                      <div
                        className="flex items-center justify-between gap-2 pb-2 border-b text-[10px] sm:text-xs font-mono"
                        style={{ borderColor: palette.border }}
                      >
                        <span className="font-bold tracking-wider" style={{ color: palette.accent }}>
                          {pomoState.phaseLabel}
                        </span>
                        <span style={{ color: palette.muted }}>{pomoState.nextLabel}</span>
                      </div>

                      <div className="flex flex-col items-center justify-center my-auto py-2">
                        <div className="font-mono font-bold text-4xl sm:text-5xl lg:text-6xl tracking-tight tabular-nums">
                          {pomoState.remainingText}
                        </div>
                        <div className="w-full max-w-md mt-3 space-y-1.5">
                          <div
                            className="w-full h-2.5 rounded-sm overflow-hidden border"
                            style={{ backgroundColor: palette.bg, borderColor: palette.border }}
                          >
                            <div
                              className="h-full transition-all duration-300"
                              style={{
                                width: `${Math.max(2, pomoState.progressPct)}%`,
                                backgroundColor: palette.accent,
                              }}
                            />
                          </div>
                          <div
                            className="flex items-center justify-between text-[10px] font-mono tabular-nums"
                            style={{ color: palette.muted }}
                          >
                            <span>
                              TARGET {pomoFocusMins}M / {pomoBreakMins}M · LONG {pomoLongBreakMins}M
                            </span>
                            <span style={{ color: palette.accent }}>{pomoState.progressPct}%</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Quote Board Card */}
                    <div
                      className="relative z-10 rounded-md border px-4 py-2.5"
                      style={{
                        backgroundColor: `${palette.card}EA`,
                        borderColor: palette.border,
                        borderTop: `2px solid ${palette.accent}`,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[9px] sm:text-[10px] font-display font-bold uppercase tracking-wider">
                        <span style={{ color: palette.accent }}>Study Quote Board</span>
                        {pomoShowLocalClock && (
                          <span className="font-mono" style={{ color: palette.muted }}>
                            {(pomoLocalCityLabel.trim() || "Dhaka").toUpperCase()} · {pomoLocalNow.timeText}
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm mt-1 leading-snug line-clamp-2">
                        “{pomoState.quote}”
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Hero City Card */}
                    <div
                      className="relative z-10 rounded-lg border px-4 py-3 sm:px-5 sm:py-4 my-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      style={{
                        backgroundColor: `${palette.card}EE`,
                        borderColor: palette.border,
                        boxShadow: `inset 3px 0 0 ${palette.accent}`,
                      }}
                    >
                      <div className="min-w-0">
                        <div
                          className="text-[10px] sm:text-[11px] font-display font-bold uppercase tracking-wider truncate"
                          style={{ color: palette.accent }}
                        >
                          {heroCity.label} · {heroCity.timeZone}
                        </div>
                        <div className="font-mono font-bold text-3xl sm:text-4xl lg:text-5xl tracking-tight tabular-nums mt-1">
                          {heroNow.timeText}
                        </div>
                        <div className="text-[11px] sm:text-xs mt-1 truncate" style={{ color: palette.muted }}>
                          {heroNow.fullDate} · {heroNow.offsetText}
                        </div>
                      </div>

                      <div
                        className="sm:border-l sm:pl-5 shrink-0"
                        style={{ borderColor: palette.border }}
                      >
                        <div
                          className="text-[9px] sm:text-[10px] font-display font-bold uppercase tracking-wider"
                          style={{ color: palette.muted }}
                        >
                          Coordinated Universal Time
                        </div>
                        <div
                          className="font-mono font-bold text-base sm:text-xl tabular-nums mt-1"
                          style={{ color: palette.accent }}
                        >
                          {utcNow.timeText} UTC
                        </div>
                        <div className="text-[10px] sm:text-[11px] mt-0.5" style={{ color: palette.muted }}>
                          {utcNow.shortDate}
                        </div>
                      </div>
                    </div>

                    {/* Secondary Cities Grid */}
                    <div
                      className={`relative z-10 grid gap-2 sm:gap-2.5 ${
                        secondaryCities.length <= 1
                          ? "grid-cols-1"
                          : secondaryCities.length === 2
                            ? "grid-cols-2"
                            : "grid-cols-2 sm:grid-cols-3"
                      }`}
                    >
                      {secondaryCities.map((city) => {
                        const fmt = formatCityNow(city.timeZone, now, timeFormat, showSeconds);
                        return (
                          <div
                            key={city.id}
                            className="rounded-md border px-3 py-2"
                            style={{
                              backgroundColor: `${palette.card}EA`,
                              borderColor: palette.border,
                              borderTop: `2px solid ${palette.accent}`,
                            }}
                          >
                            <div
                              className="text-[9px] sm:text-[10px] font-display font-bold uppercase tracking-wide truncate"
                              style={{ color: palette.accent }}
                            >
                              {city.label}
                            </div>
                            <div className="font-mono font-bold text-sm sm:text-lg tabular-nums mt-0.5">
                              {fmt.timeText}
                            </div>
                            <div className="text-[9px] sm:text-[10px] truncate" style={{ color: palette.muted }}>
                              {fmt.shortDate} · {fmt.offsetText}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}

                {/* Stage Footer Strip */}
                <div
                  className="relative z-10 flex items-center justify-between gap-3 pt-2 mt-2 border-t text-[10px] sm:text-[11px]"
                  style={{ borderColor: palette.border, color: palette.muted }}
                >
                  <span className="truncate">24/7 LIVE AUDIO · {activeAudioLabel}</span>
                  <span className="font-mono tabular-nums shrink-0">
                    SYNC {now.toISOString().slice(11, 19)} UTC
                  </span>
                </div>
              </div>
            </Card>

            {/* Visual Board Customization */}
            <Card className="p-5 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-semibold text-base text-foreground">
                  {screenMode === "pomodoro"
                    ? "Pomodoro Timer & Quote Board Settings"
                    : screenMode === "category_cards" || screenMode === "quiz"
                      ? `${activeCategoryPreset?.name || "Category"} AI Deck & Screen Settings`
                      : "World Clock Board Settings"}
                </h2>
                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTimeFormat("12h")}
                      className={`px-2.5 py-1 rounded text-xs font-mono transition-colors ${
                        timeFormat === "12h"
                          ? "bg-primary text-primary-foreground font-semibold"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      12H
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimeFormat("24h")}
                      className={`px-2.5 py-1 rounded text-xs font-mono transition-colors ${
                        timeFormat === "24h"
                          ? "bg-primary text-primary-foreground font-semibold"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      24H
                    </button>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                    <Switch checked={showSeconds} onCheckedChange={setShowSeconds} />
                    <span>Seconds</span>
                  </label>
                </div>
              </div>

              {/* Theme Picker */}
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Studio Theme</Label>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {(Object.keys(THEME_STYLES) as WorldClockTheme[]).map((key) => {
                    const t = THEME_STYLES[key];
                    const active = theme === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setTheme(key)}
                        className={`p-2 rounded-lg border text-left transition-colors ${
                          active
                            ? "border-primary bg-primary/10"
                            : "border-border bg-muted/30 hover:border-border/80 hover:bg-muted/60"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="w-3 h-3 rounded-sm border border-white/20 shrink-0"
                            style={{ backgroundColor: t.accent }}
                          />
                          <span className="text-xs font-medium text-foreground truncate">{t.name}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Headline / Tagline / Background Image URL */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="wc-headline" className="text-xs text-muted-foreground">
                    Studio Headline
                  </Label>
                  <Input
                    id="wc-headline"
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    maxLength={60}
                    placeholder="WORLD TIME · 24/7 LIVE"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wc-tagline" className="text-xs text-muted-foreground">
                    Subtitle / Tagline
                  </Label>
                  <Input
                    id="wc-tagline"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    maxLength={90}
                    placeholder="Synchronized Global Clock & Ambient Audio"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wc-bg-url" className="text-xs text-muted-foreground">
                  Optional Background Image URL (Auto-dimmed behind dark studio scrim)
                </Label>
                <Input
                  id="wc-bg-url"
                  value={backgroundImageUrl}
                  onChange={(e) => setBackgroundImageUrl(e.target.value)}
                  placeholder="https://example.com/night-sky-backdrop.jpg"
                />
              </div>

              {screenMode === "category_cards" || screenMode === "quiz" ? (
                <div className="space-y-5 pt-2 border-t border-border/70">
                  {/* Gemini / NVIDIA AI Automated Deck Generator */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                          <Wand2 className="w-4 h-4 text-primary" />
                          <span>Automated AI Deck Generator (Gemini + Scene Cards)</span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Generate structured {screenMode === "quiz" ? "MCQ, IQ & Riddle questions" : `${activeCategoryPreset?.name || "category"} scene cards`} directly on the server.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeCategoryPreset) {
                            setCategoryDecksById((prev) => ({
                              ...prev,
                              [selectedCategoryId]: activeCategoryPreset.starterCards,
                            }));
                            setCategoryPreviewElapsed(0);
                            setGeneratorNotice("Restored curated starter deck.");
                            setGeneratorError(null);
                          }
                        }}
                        className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
                      >
                        Restore Starter Deck
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="cat-topic-prompt" className="text-xs text-muted-foreground">
                        Topic Focus / Custom Prompt
                      </Label>
                      <Input
                        id="cat-topic-prompt"
                        value={categoryTopicPrompt}
                        onChange={(e) => setCategoryTopicPrompt(e.target.value)}
                        maxLength={180}
                        placeholder="e.g., James Webb Telescope & Exoplanets"
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end">
                      <div className="space-y-1.5">
                        <Label htmlFor="cat-ai-provider" className="text-xs text-muted-foreground">
                          AI Provider
                        </Label>
                        <select
                          id="cat-ai-provider"
                          value={categoryGeneratorProvider}
                          onChange={(e) =>
                            setCategoryGeneratorProvider(e.target.value as "gemini" | "nvidia")
                          }
                          className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                        >
                          <option value="gemini">
                            Gemini {aiStatus.geminiConfigured ? "(Ready)" : "(Needs Key)"}
                          </option>
                          <option value="nvidia">
                            NVIDIA NIM {aiStatus.nvidiaConfigured ? "(Ready)" : "(Optional Key)"}
                          </option>
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="cat-gen-count" className="text-xs text-muted-foreground">
                          Cards / Count
                        </Label>
                        <select
                          id="cat-gen-count"
                          value={categoryGeneratorCount}
                          onChange={(e) => setCategoryGeneratorCount(Number(e.target.value))}
                          className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-xs font-mono text-foreground"
                        >
                          <option value={6}>6 cards</option>
                          <option value={10}>10 cards</option>
                          <option value={15}>15 cards</option>
                          <option value={20}>20 cards</option>
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="cat-gen-lang" className="text-xs text-muted-foreground">
                          Language
                        </Label>
                        <Input
                          id="cat-gen-lang"
                          value={categoryGeneratorLang}
                          onChange={(e) => setCategoryGeneratorLang(e.target.value)}
                          maxLength={40}
                          className="h-9 text-xs"
                          placeholder="English"
                        />
                      </div>

                      <Button
                        type="button"
                        onClick={() => void handleGenerateCategoryDeck()}
                        disabled={generatingDeck}
                        className="h-9 whitespace-nowrap"
                      >
                        {generatingDeck ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                            Generating...
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                            Generate Deck
                          </>
                        )}
                      </Button>
                    </div>

                    {!aiStatus.geminiConfigured && !aiStatus.nvidiaConfigured && (
                      <p className="text-xs text-muted-foreground">
                        Curated starter decks work offline anytime. To generate fresh AI decks, add your Gemini or NVIDIA key in{" "}
                        <Link href="/settings#section-credentials" className="text-primary underline hover:opacity-90">
                          Settings → API Keys &amp; Secrets
                        </Link>
                        .
                      </p>
                    )}

                    {generatorError && (
                      <p className="text-xs text-destructive">{generatorError}</p>
                    )}
                    {generatorNotice && (
                      <p className="text-xs text-primary">{generatorNotice}</p>
                    )}
                  </div>

                  {/* Timing & Local Clock Controls */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-border/60">
                    <div className="space-y-1.5">
                      <Label htmlFor="cat-card-secs" className="text-xs text-muted-foreground">
                        {screenMode === "quiz" ? "Think Time (sec)" : "Slide Pace (sec)"}
                      </Label>
                      <Input
                        id="cat-card-secs"
                        type="number"
                        min={8}
                        max={180}
                        value={categoryCardDurationSecs}
                        onChange={(e) =>
                          setCategoryCardDurationSecs(
                            Math.max(8, Math.min(180, Number(e.target.value) || 25))
                          )
                        }
                        className="font-mono text-xs"
                      />
                    </div>
                    {screenMode === "quiz" && (
                      <div className="space-y-1.5">
                        <Label htmlFor="cat-reveal-secs" className="text-xs text-muted-foreground">
                          Answer Reveal (sec)
                        </Label>
                        <Input
                          id="cat-reveal-secs"
                          type="number"
                          min={3}
                          max={30}
                          value={categoryRevealDurationSecs}
                          onChange={(e) =>
                            setCategoryRevealDurationSecs(
                              Math.max(3, Math.min(30, Number(e.target.value) || 7))
                            )
                          }
                          className="font-mono text-xs"
                        />
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <Label htmlFor="cat-local-city" className="text-xs text-muted-foreground">
                        Local Clock City
                      </Label>
                      <Input
                        id="cat-local-city"
                        value={categoryLocalCityLabel}
                        onChange={(e) => setCategoryLocalCityLabel(e.target.value)}
                        maxLength={28}
                        placeholder="Dhaka"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="cat-local-tz" className="text-xs text-muted-foreground">
                        Local IANA Zone
                      </Label>
                      <Input
                        id="cat-local-tz"
                        value={categoryLocalTz}
                        onChange={(e) => setCategoryLocalTz(e.target.value)}
                        placeholder="Asia/Dhaka"
                        className="font-mono text-xs"
                      />
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground cursor-pointer">
                    <span>Show local city time inside live broadcast card</span>
                    <Switch
                      checked={categoryShowLocalClock}
                      onCheckedChange={setCategoryShowLocalClock}
                    />
                  </label>

                  {/* Scheduled AI Auto-Refresh & Interactive Chat Quiz */}
                  <div className="space-y-3 pt-2 border-t border-border/60">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <label className="flex items-center gap-2.5 text-xs text-foreground cursor-pointer">
                        <Switch
                          checked={autoRefreshEnabled}
                          onCheckedChange={setAutoRefreshEnabled}
                        />
                        <span>Auto-refresh fresh AI deck on schedule (zero stream drop)</span>
                      </label>
                      {autoRefreshEnabled && (
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-muted-foreground">Every</span>
                          <select
                            value={autoRefreshIntervalHours}
                            onChange={(e) =>
                              setAutoRefreshIntervalHours(
                                Number(e.target.value) as 2 | 4 | 6 | 12 | 24
                              )
                            }
                            aria-label="AI refresh interval hours"
                            className="h-8 rounded-md border border-input bg-background px-2 text-xs font-mono text-foreground"
                          >
                            <option value={2}>2h</option>
                            <option value={4}>4h</option>
                            <option value={6}>6h</option>
                            <option value={12}>12h</option>
                            <option value={24}>24h</option>
                          </select>
                        </div>
                      )}
                    </div>

                    {screenMode === "quiz" && (
                      <div className="space-y-2.5 pt-2 border-t border-border/50">
                        <label className="flex items-center justify-between gap-3 text-xs text-foreground cursor-pointer">
                          <span>
                            Interactive YouTube Live Chat A / B / C / D voting &amp; on-screen leaderboard
                          </span>
                          <Switch
                            checked={chatQuizEnabled}
                            onCheckedChange={setChatQuizEnabled}
                          />
                        </label>
                        {chatQuizEnabled && (
                          <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground cursor-pointer">
                            <span>Auto-post round results &amp; top scorer shoutout in YouTube chat</span>
                            <Switch
                              checked={chatQuizAnnounce}
                              onCheckedChange={setChatQuizAnnounce}
                            />
                          </label>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Broadcast Deck Editor */}
                  <div className="space-y-2.5 pt-2 border-t border-border/60">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs text-muted-foreground">
                        Live Broadcast Deck ({activeCategoryCards.length}{" "}
                        {screenMode === "quiz" ? "questions" : "cards"} · Max 30)
                      </Label>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={activeCategoryCards.length >= 30}
                        onClick={() => {
                          const newIdx = activeCategoryCards.length;
                          const blank: LiveCategoryCard = {
                            id: `custom-${Date.now().toString(36)}`,
                            kicker: (activeCategoryPreset?.name || "CUSTOM").toUpperCase(),
                            headline:
                              screenMode === "quiz"
                                ? "New Quiz Question?"
                                : "New Automated Fact Headline",
                            body:
                              screenMode === "quiz"
                                ? "Short clue or context line."
                                : "Concise 2-sentence explanation shown on the 720p card.",
                            takeaway:
                              screenMode === "quiz"
                                ? "Short explanation revealed with answer."
                                : "Key insight highlighted at the bottom.",
                            ...(screenMode === "quiz"
                              ? {
                                  options: ["Choice A", "Choice B", "Choice C", "Choice D"],
                                  correctIndex: 0,
                                }
                              : {}),
                          };
                          updateActiveCategoryDeck((prev) => [...prev, blank]);
                          setEditingCardIdx(newIdx);
                        }}
                        className="h-7 text-xs whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5 mr-1" />
                        Add {screenMode === "quiz" ? "Question" : "Card"}
                      </Button>
                    </div>

                    <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                      {activeCategoryCards.map((card, idx) => {
                        const isEditing = editingCardIdx === idx;
                        return (
                          <div
                            key={`${card.id}-${idx}`}
                            className="rounded-md border border-border bg-muted/25 p-3 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-[11px] font-mono text-primary truncate">
                                  #{idx + 1} · {card.kicker}
                                </div>
                                <div className="text-xs font-medium text-foreground truncate">
                                  {card.headline}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setEditingCardIdx(isEditing ? null : idx)}
                                  className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted"
                                  title={isEditing ? "Done editing" : "Edit card"}
                                >
                                  {isEditing ? (
                                    <Check className="w-3.5 h-3.5 text-primary" />
                                  ) : (
                                    <Pencil className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() =>
                                    updateActiveCategoryDeck((prev) => {
                                      const copy = [...prev];
                                      const [item] = copy.splice(idx, 1);
                                      copy.splice(idx - 1, 0, item);
                                      return copy;
                                    })
                                  }
                                  className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === activeCategoryCards.length - 1}
                                  onClick={() =>
                                    updateActiveCategoryDeck((prev) => {
                                      const copy = [...prev];
                                      const [item] = copy.splice(idx, 1);
                                      copy.splice(idx + 1, 0, item);
                                      return copy;
                                    })
                                  }
                                  className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={activeCategoryCards.length <= 1}
                                  onClick={() => {
                                    updateActiveCategoryDeck((prev) =>
                                      prev.filter((_, i) => i !== idx)
                                    );
                                    if (editingCardIdx === idx) setEditingCardIdx(null);
                                  }}
                                  className="p-1.5 rounded text-muted-foreground hover:text-destructive hover:bg-muted disabled:opacity-30"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {isEditing && (
                              <div className="space-y-2 pt-2 border-t border-border/60">
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  <Input
                                    value={card.kicker}
                                    onChange={(e) =>
                                      updateActiveCategoryDeck((prev) =>
                                        prev.map((c, i) =>
                                          i === idx ? { ...c, kicker: e.target.value } : c
                                        )
                                      )
                                    }
                                    maxLength={48}
                                    placeholder="Kicker label"
                                    className="h-8 text-xs"
                                  />
                                  <Input
                                    value={card.headline}
                                    onChange={(e) =>
                                      updateActiveCategoryDeck((prev) =>
                                        prev.map((c, i) =>
                                          i === idx ? { ...c, headline: e.target.value } : c
                                        )
                                      )
                                    }
                                    maxLength={110}
                                    placeholder="Headline / Question"
                                    className="sm:col-span-2 h-8 text-xs"
                                  />
                                </div>
                                <Textarea
                                  rows={2}
                                  value={card.body}
                                  onChange={(e) =>
                                    updateActiveCategoryDeck((prev) =>
                                      prev.map((c, i) =>
                                        i === idx ? { ...c, body: e.target.value } : c
                                      )
                                    )
                                  }
                                  maxLength={240}
                                  placeholder="Explanation or clue"
                                  className="text-xs bg-background/60"
                                />
                                <Input
                                  value={card.takeaway}
                                  onChange={(e) =>
                                    updateActiveCategoryDeck((prev) =>
                                      prev.map((c, i) =>
                                        i === idx ? { ...c, takeaway: e.target.value } : c
                                      )
                                    )
                                  }
                                  maxLength={110}
                                  placeholder="Key takeaway / Answer explanation"
                                  className="h-8 text-xs"
                                />
                                {screenMode === "quiz" && card.options && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {(["A", "B", "C", "D"] as const).map((ltr, oIdx) => (
                                      <div key={ltr} className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateActiveCategoryDeck((prev) =>
                                              prev.map((c, i) =>
                                                i === idx ? { ...c, correctIndex: oIdx } : c
                                              )
                                            )
                                          }
                                          className={`px-2 h-8 rounded border text-xs font-mono shrink-0 ${
                                            card.correctIndex === oIdx
                                              ? "border-primary bg-primary text-primary-foreground font-bold"
                                              : "border-border bg-background text-muted-foreground"
                                          }`}
                                          title={`Mark ${ltr} as correct`}
                                        >
                                          {ltr}
                                        </button>
                                        <Input
                                          value={card.options?.[oIdx] ?? ""}
                                          onChange={(e) =>
                                            updateActiveCategoryDeck((prev) =>
                                              prev.map((c, i) => {
                                                if (i !== idx || !c.options) return c;
                                                const nextOpts = [...c.options] as [
                                                  string,
                                                  string,
                                                  string,
                                                  string,
                                                ];
                                                nextOpts[oIdx] = e.target.value;
                                                return { ...c, options: nextOpts };
                                              })
                                            )
                                          }
                                          maxLength={68}
                                          className="h-8 text-xs"
                                        />
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : screenMode === "pomodoro" ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="pomo-focus" className="text-xs text-muted-foreground">
                        Focus (min)
                      </Label>
                      <Input
                        id="pomo-focus"
                        type="number"
                        min={1}
                        max={120}
                        value={pomoFocusMins}
                        onChange={(e) => setPomoFocusMins(Math.max(1, Math.min(120, Number(e.target.value) || 25)))}
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pomo-break" className="text-xs text-muted-foreground">
                        Short Break (min)
                      </Label>
                      <Input
                        id="pomo-break"
                        type="number"
                        min={1}
                        max={60}
                        value={pomoBreakMins}
                        onChange={(e) => setPomoBreakMins(Math.max(1, Math.min(60, Number(e.target.value) || 5)))}
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pomo-long-break" className="text-xs text-muted-foreground">
                        Long Break (min)
                      </Label>
                      <Input
                        id="pomo-long-break"
                        type="number"
                        min={1}
                        max={90}
                        value={pomoLongBreakMins}
                        onChange={(e) => setPomoLongBreakMins(Math.max(1, Math.min(90, Number(e.target.value) || 15)))}
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pomo-cycles" className="text-xs text-muted-foreground">
                        Cycles / Round
                      </Label>
                      <Input
                        id="pomo-cycles"
                        type="number"
                        min={1}
                        max={8}
                        value={pomoCycles}
                        onChange={(e) => setPomoCycles(Math.max(1, Math.min(8, Number(e.target.value) || 4)))}
                        className="font-mono text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div className="space-y-1.5">
                      <Label htmlFor="pomo-quote-secs" className="text-xs text-muted-foreground">
                        Rotate Quotes Every (sec)
                      </Label>
                      <Input
                        id="pomo-quote-secs"
                        type="number"
                        min={10}
                        max={600}
                        value={pomoQuoteRotateSecs}
                        onChange={(e) => setPomoQuoteRotateSecs(Math.max(10, Math.min(600, Number(e.target.value) || 45)))}
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pomo-local-city" className="text-xs text-muted-foreground">
                        Local Clock City
                      </Label>
                      <Input
                        id="pomo-local-city"
                        value={pomoLocalCityLabel}
                        onChange={(e) => setPomoLocalCityLabel(e.target.value)}
                        maxLength={28}
                        placeholder="Dhaka"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pomo-local-tz" className="text-xs text-muted-foreground">
                        Local IANA Timezone
                      </Label>
                      <Input
                        id="pomo-local-tz"
                        value={pomoLocalTz}
                        onChange={(e) => setPomoLocalTz(e.target.value)}
                        placeholder="Asia/Dhaka"
                        className="font-mono text-xs"
                      />
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground cursor-pointer">
                    <span>Show local city time inside Quote Board header</span>
                    <Switch checked={pomoShowLocalClock} onCheckedChange={setPomoShowLocalClock} />
                  </label>

                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label htmlFor="pomo-quotes" className="text-xs text-muted-foreground">
                        Rotating Study Quotes (one per line · max 30)
                      </Label>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          disabled={generatingDeck}
                          onClick={() => void handleGenerateCategoryDeck()}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
                        >
                          {generatingDeck ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Sparkles className="w-3 h-3" />
                          )}
                          Generate Quotes with Gemini
                        </button>
                        <button
                          type="button"
                          onClick={() => setPomoQuotesText(DEFAULT_STUDY_QUOTES.join("\n"))}
                          className="text-[11px] font-medium text-muted-foreground hover:text-foreground hover:underline"
                        >
                          Reset Defaults
                        </button>
                      </div>
                    </div>
                    <Textarea
                      id="pomo-quotes"
                      rows={5}
                      value={pomoQuotesText}
                      onChange={(e) => setPomoQuotesText(e.target.value)}
                      className="text-xs leading-relaxed bg-muted/30"
                      placeholder="Enter motivational study quotes, one per line..."
                    />
                    {generatorError && (
                      <p className="text-xs text-destructive">{generatorError}</p>
                    )}
                    {generatorNotice && (
                      <p className="text-xs text-primary">{generatorNotice}</p>
                    )}
                  </div>
                </div>
              ) : (
                /* Active Cities List */
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground">
                      Displayed Cities (Top #1 is Featured Hero Clock · Max 7)
                    </Label>
                    <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                      {cities.length}/7
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {cities.map((city, idx) => (
                      <div
                        key={city.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-border bg-muted/30 text-sm"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono text-xs text-muted-foreground w-5 shrink-0 tabular-nums">
                            {idx === 0 ? "#1" : `#${idx + 1}`}
                          </span>
                          <span className="font-medium text-foreground truncate">{city.label}</span>
                          <span className="text-xs font-mono text-muted-foreground truncate">
                            {city.timeZone}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => moveCity(idx, -1)}
                            disabled={idx === 0}
                            aria-label={`Move ${city.label} up`}
                            className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveCity(idx, 1)}
                            disabled={idx === cities.length - 1}
                            aria-label={`Move ${city.label} down`}
                            className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeCity(idx)}
                            disabled={cities.length <= 1}
                            aria-label={`Remove ${city.label}`}
                            className="p-1.5 rounded text-muted-foreground hover:text-destructive hover:bg-muted disabled:opacity-30"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Quick-Add Preset Cities */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {QUICK_CITY_PRESETS.filter(
                      (preset) => !cities.some((c) => c.timeZone === preset.timeZone)
                    ).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => addCity(preset)}
                        className="px-2.5 py-1 rounded-md border border-border bg-card hover:bg-muted text-xs text-muted-foreground hover:text-foreground transition-colors"
                      >
                        + {preset.label}
                      </button>
                    ))}
                  </div>

                  {/* Custom City Adder */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
                    <Input
                      value={customCityLabel}
                      onChange={(e) => setCustomCityLabel(e.target.value)}
                      placeholder="City name (e.g. Dhaka)"
                      className="sm:col-span-5"
                    />
                    <Input
                      value={customCityTz}
                      onChange={(e) => setCustomCityTz(e.target.value)}
                      placeholder="IANA Zone (e.g. Asia/Dhaka)"
                      className="sm:col-span-5 font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleAddCustomCity}
                      className="sm:col-span-2"
                    >
                      <Plus className="w-4 h-4 mr-1" /> Add
                    </Button>
                  </div>
                  {cityInputError && (
                    <p className="text-xs text-destructive">{cityInputError}</p>
                  )}
                </div>
              )}
            </Card>
          </div>

          {/* Right: Limitless Audio + YouTube Launch Card */}
          <div className="xl:col-span-5 space-y-6">
            {/* Limitless Audio Card */}
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Music className="w-4 h-4 text-primary" />
                  <h2 className="font-display font-semibold text-base text-foreground">
                    Limitless 24/7 Audio
                  </h2>
                </div>
                <span className="text-xs font-mono text-muted-foreground">AAC 44.1 kHz</span>
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-muted/60 border border-border">
                <button
                  type="button"
                  onClick={() => setAudioMode("ambient")}
                  className={`py-2 px-3 rounded-md text-xs font-medium transition-colors ${
                    audioMode === "ambient"
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Built-in Ambient
                </button>
                <button
                  type="button"
                  onClick={() => setAudioMode("url")}
                  className={`py-2 px-3 rounded-md text-xs font-medium transition-colors ${
                    audioMode === "url"
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Paste Audio / YT URL
                </button>
              </div>

              {audioMode === "ambient" ? (
                <div className="space-y-3">
                  <div className="space-y-2">
                    {AMBIENT_PRESETS.map((preset) => {
                      const selected = ambientPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setAmbientPreset(preset.id)}
                          className={`w-full text-left p-3 rounded-lg border transition-colors ${
                            selected
                              ? "border-primary bg-primary/10"
                              : "border-border bg-muted/20 hover:bg-muted/50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-foreground">{preset.label}</span>
                            {selected && (
                              <span className="text-[11px] font-mono text-primary">Selected</span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">{preset.detail}</p>
                        </button>
                      );
                    })}
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={toggleAmbientPreview}
                    className="w-full"
                  >
                    {previewPlaying ? (
                      <>
                        <VolumeX className="w-4 h-4 mr-2 text-primary" />
                        Stop Ambient Sound Preview
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4 mr-2 text-primary" />
                        Preview Ambient Sound in Browser
                      </>
                    )}
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="wc-audio-url" className="text-xs text-muted-foreground">
                      YouTube Video/Live URL or Direct Audio (.mp3 / .m4a / Radio Stream)
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        id="wc-audio-url"
                        value={audioUrl}
                        onChange={(e) => {
                          setAudioUrl(e.target.value);
                          setAudioProbeError(null);
                        }}
                        placeholder="https://www.youtube.com/watch?v=... or https://.../ambient.mp3"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void handleProbeAudio(false)}
                        disabled={probingAudio}
                        className="shrink-0"
                      >
                        {probingAudio ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <>
                            <Search className="w-3.5 h-3.5 mr-1.5" />
                            Resolve
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  {audioProbeError && (
                    <p className="text-xs text-destructive">{audioProbeError}</p>
                  )}

                  {audioProbeInfo && (
                    <div className="p-3 rounded-lg border border-primary/30 bg-primary/8 text-xs space-y-1">
                      <div className="font-medium text-foreground truncate">{audioProbeInfo.title}</div>
                      <div className="text-muted-foreground font-mono">
                        {audioProbeInfo.isLive
                          ? "Continuous Live Audio Stream (Auto-Reconnect)"
                          : "Finite Track · Cached & Looped Endlessly"}
                        {audioProbeInfo.durationSecs
                          ? ` · ${Math.floor(audioProbeInfo.durationSecs / 60)}m ${audioProbeInfo.durationSecs % 60}s`
                          : ""}
                        {audioProbeInfo.acodec ? ` · ${audioProbeInfo.acodec}` : ""}
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="wc-audio-title" className="text-xs text-muted-foreground">
                      Display Track Label (shown on broadcast footer)
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        id="wc-audio-title"
                        value={audioTitle}
                        onChange={(e) => setAudioTitle(e.target.value)}
                        maxLength={120}
                        placeholder="Lo-Fi Midnight Rain Mix"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleAddTrackDirect}
                        disabled={!audioUrl.trim() || audioPlaylist.length >= 12}
                        className="shrink-0 whitespace-nowrap"
                        title="Add URL track to continuous looping playlist"
                      >
                        <Plus className="w-3.5 h-3.5 mr-1" />
                        Add Track
                      </Button>
                    </div>
                  </div>

                  {audioPlaylist.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                          <ListMusic className="w-3.5 h-3.5 text-primary" />
                          Audio Playlist Queue
                        </span>
                        <span className="font-mono tabular-nums">{audioPlaylist.length}/12</span>
                      </div>
                      <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                        {audioPlaylist.map((trk, idx) => (
                          <div
                            key={trk.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-border bg-muted/25 text-xs"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <span className="font-mono text-muted-foreground tabular-nums shrink-0">
                                #{idx + 1}
                              </span>
                              <span className="truncate font-medium text-foreground">
                                {trk.title || trk.url}
                              </span>
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveAudioTrack(idx, -1)}
                                className="p-1 rounded text-muted-foreground hover:text-foreground disabled:opacity-30"
                                aria-label="Move track up"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === audioPlaylist.length - 1}
                                onClick={() => moveAudioTrack(idx, 1)}
                                className="p-1 rounded text-muted-foreground hover:text-foreground disabled:opacity-30"
                                aria-label="Move track down"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeAudioTrack(idx)}
                                className="p-1 rounded text-muted-foreground hover:text-destructive"
                                aria-label="Remove track"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Queue up to 12 tracks or paste a single URL. Tracks transition smoothly through the continuous PCM relay without dropping YouTube RTMP.
                  </p>
                </div>
              )}

              {/* Transition Chimes Toggle & Browser Test */}
              <div className="pt-3 border-t border-border/70 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2.5 text-xs text-muted-foreground cursor-pointer">
                  <Switch checked={enableChimes} onCheckedChange={setEnableChimes} />
                  <span>Play subtle transition chimes (Pomodoro &amp; Quiz reveal)</span>
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={playTestChimePreview}
                  className="h-7 text-xs whitespace-nowrap"
                >
                  <Bell className="w-3 h-3 mr-1.5 text-primary" />
                  Test Chime
                </Button>
              </div>
            </Card>

            {/* Launch Broadcast Card */}
            <Card className="p-5">
              <form onSubmit={handleCreateBroadcast} className="space-y-4">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-primary" />
                  <h2 className="font-display font-semibold text-base text-foreground">
                    YouTube Live Destination
                  </h2>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="wc-channel" className="text-xs text-muted-foreground">
                    YouTube OAuth Channel
                  </Label>
                  <select
                    id="wc-channel"
                    value={channelId}
                    onChange={(e) => setChannelId(e.target.value)}
                    className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {channels.length === 0 && <option value="">No YouTube channels connected</option>}
                    {channels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.channelName}
                        {ch.isDefault ? " (Default)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="wc-title" className="text-xs text-muted-foreground">
                    YouTube Broadcast Title
                  </Label>
                  <Input
                    id="wc-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={100}
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="wc-privacy" className="text-xs text-muted-foreground">
                      Privacy
                    </Label>
                    <select
                      id="wc-privacy"
                      value={privacyStatus}
                      onChange={(e) =>
                        setPrivacyStatus(e.target.value as "public" | "unlisted" | "private")
                      }
                      className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      <option value="unlisted">Unlisted (Recommended for test)</option>
                      <option value="public">Public</option>
                      <option value="private">Private</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="wc-latency" className="text-xs text-muted-foreground">
                      Latency
                    </Label>
                    <select
                      id="wc-latency"
                      value={latencyPreference}
                      onChange={(e) =>
                        setLatencyPreference(e.target.value as "normal" | "low" | "ultraLow")
                      }
                      className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      <option value="normal">Normal (Most stable 24/7)</option>
                      <option value="low">Low</option>
                      <option value="ultraLow">Ultra-Low</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2.5 pt-1">
                  <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground cursor-pointer">
                    <span>
                      Auto-generate &amp; upload{" "}
                      {screenMode === "pomodoro"
                        ? "Pomodoro"
                        : screenMode === "quiz"
                          ? "Quiz Arena"
                          : screenMode === "category_cards"
                            ? activeCategoryPreset?.name || "Category"
                            : "World Clock"}{" "}
                      HD Thumbnail
                    </span>
                    <Switch checked={autoThumbnail} onCheckedChange={setAutoThumbnail} />
                  </label>
                  <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground cursor-pointer">
                    <span>Start 24/7 RTMP stream feeder immediately after creation</span>
                    <Switch checked={autoStartFeeder} onCheckedChange={setAutoStartFeeder} />
                  </label>
                  <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground cursor-pointer">
                    <span>Auto-resume saved 24/7 feeder after server restart</span>
                    <Switch checked={autoResume} onCheckedChange={setAutoResume} />
                  </label>
                </div>

                {formError && (
                  <div className="p-3 rounded-md border border-destructive/40 bg-destructive/10 text-xs text-destructive space-y-1.5">
                    <p>{formError}</p>
                    {needsReconnect && (
                      <Link href="/settings">
                        <span className="inline-flex items-center gap-1 font-medium underline cursor-pointer">
                          Reconnect YouTube Live OAuth Permissions →
                        </span>
                      </Link>
                    )}
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={creating || channels.length === 0}
                  className="w-full"
                >
                  {creating ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Creating 24/7 Live Broadcast...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 mr-2" />
                      Launch 24/7{" "}
                      {screenMode === "pomodoro"
                        ? "Pomodoro Study"
                        : screenMode === "quiz"
                          ? "Quiz Arena"
                          : screenMode === "category_cards"
                            ? `${activeCategoryPreset?.name || "Category"}`
                            : "World Clock"}{" "}
                      Broadcast
                    </>
                  )}
                </Button>
              </form>
            </Card>
          </div>
        </div>

        {/* Active & Saved 24/7 Live Broadcasts */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display font-semibold text-lg text-foreground">
                24/7 Live Streams
              </h2>
              <p className="text-xs text-muted-foreground">
                Start the feeder, verify active RTMP ingestion, switch to Testing / Go Live, or monitor viewers & chat.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void loadWorkspace()}>
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
              Refresh
            </Button>
          </div>

          {loading ? (
            <Card className="p-8 flex items-center justify-center text-muted-foreground text-sm">
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
              Loading 24/7 Live broadcasts...
            </Card>
          ) : broadcasts.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">
              No 24/7 World Clock broadcasts launched yet. Customize the cities & audio above and click Launch.
            </Card>
          ) : (
            <div className="space-y-4">
              {broadcasts.map((b) => {
                const statusInfo = getStatusAccent(b.status);
                const busy = actionBusy[b.id];
                const err = rowError[b.id];
                const isFeederActive =
                  b.feederStatus === "starting" ||
                  b.feederStatus === "streaming" ||
                  Boolean(b.telemetry?.active);
                const monitorOpen = Boolean(expandedMonitorIds[b.id]);
                const mon = monitorData[b.id];
                const wc = b.worldClockConfig;

                return (
                  <Card key={b.id} className="p-5 space-y-4">
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="flex items-start gap-4 min-w-0">
                        {b.thumbnailDataUrl ? (
                          <img
                            src={b.thumbnailDataUrl}
                            alt={b.title}
                            className="w-32 aspect-video rounded-md border border-border object-cover shrink-0 hidden sm:block"
                          />
                        ) : (
                          <div className="w-32 aspect-video rounded-md border border-border bg-muted/40 hidden sm:flex items-center justify-center shrink-0">
                            <Clock className="w-6 h-6 text-primary/70" />
                          </div>
                        )}

                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                            <span className={`font-semibold ${statusInfo.textClass}`}>
                              {statusInfo.label}
                            </span>
                            <span className="text-border">·</span>
                            <span className="text-muted-foreground capitalize">{b.privacyStatus}</span>
                            <span className="text-border">·</span>
                            <span className="text-muted-foreground">
                              Feeder:{" "}
                              <strong className="text-foreground font-medium">
                                {b.feederStatus}
                              </strong>
                            </span>
                            {b.status !== "complete" && (
                              <>
                                <span className="text-border">·</span>
                                <span className={b.autoResume ? "text-emerald-400" : "text-muted-foreground"}>
                                  {b.autoResume ? "Auto-Resume On" : "Auto-Resume Off"}
                                </span>
                              </>
                            )}
                            {b.telemetry?.active && (
                              <>
                                <span className="text-border">·</span>
                                <span className="text-primary tabular-nums">
                                  {b.telemetry.fps ?? "—"} FPS · {b.telemetry.bitrateKbps ?? "—"} kbps ·{" "}
                                  {b.telemetry.timeText ?? "00:00:00"}
                                </span>
                              </>
                            )}
                          </div>

                          <h3 className="font-display font-semibold text-base text-foreground truncate">
                            {b.title}
                          </h3>

                          {wc && (
                            <p className="text-xs text-muted-foreground truncate">
                              {wc.screenMode === "pomodoro"
                                ? `Pomodoro ${wc.pomodoro?.focusMinutes ?? 25}m/${wc.pomodoro?.breakMinutes ?? 5}m`
                                : wc.screenMode === "quiz" && wc.category
                                  ? `Quiz · ${wc.category.cards.length} MCQs · ${wc.category.cardDurationSecs}s/${wc.category.revealDurationSecs}s`
                                  : wc.screenMode === "category_cards" && wc.category
                                    ? `${categoryPresets.find((p) => p.id === wc.category?.categoryId)?.name || wc.category.categoryId} · ${wc.category.cards.length} Cards · ${wc.category.cardDurationSecs}s`
                                    : wc.cities.map((c) => c.label).join(", ")}{" "}
                              ·{" "}
                              {wc.audioMode === "ambient"
                                ? AMBIENT_PRESETS.find((p) => p.id === wc.ambientPreset)?.label ??
                                  wc.ambientPreset
                                : (wc.audioPlaylist?.length ?? 0) > 1
                                  ? `${wc.audioPlaylist!.length}-track Playlist (${wc.audioTitle || wc.audioPlaylist![0]?.title || "Queue"})`
                                  : wc.audioTitle || wc.audioUrl}
                              {wc.autoRefresh?.enabled
                                ? ` · AI Auto-Refresh ${wc.autoRefresh.intervalHours}h${wc.autoRefresh.refreshCount > 0 ? ` (${wc.autoRefresh.refreshCount}x)` : ""}`
                                : ""}
                            </p>
                          )}

                          {b.errorMessage && (
                            <p className="text-xs text-destructive break-words">{b.errorMessage}</p>
                          )}
                          {err && (
                            <p className="text-xs text-destructive break-words">{err.message}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {b.status !== "complete" && (
                          <>
                            {isFeederActive ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={Boolean(busy)}
                                onClick={() =>
                                  void runRowAction(b.id, "stop", `/api/live/broadcasts/${b.id}/stop-feeder`)
                                }
                              >
                                {busy === "stop" ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                                ) : (
                                  <Square className="w-3.5 h-3.5 mr-1.5" />
                                )}
                                Stop Feeder
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={Boolean(busy)}
                                onClick={() =>
                                  void runRowAction(b.id, "start", `/api/live/broadcasts/${b.id}/start-feeder`)
                                }
                              >
                                {busy === "start" ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                                ) : (
                                  <Play className="w-3.5 h-3.5 mr-1.5" />
                                )}
                                Start Feeder
                              </Button>
                            )}

                            {b.status === "ready" && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={Boolean(busy)}
                                onClick={() =>
                                  void runRowAction(
                                    b.id,
                                    "testing",
                                    `/api/live/broadcasts/${b.id}/transition`,
                                    { body: { targetStatus: "testing" } }
                                  )
                                }
                              >
                                {busy === "testing" ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                                ) : (
                                  <FlaskConical className="w-3.5 h-3.5 mr-1.5" />
                                )}
                                Test
                              </Button>
                            )}

                            {(b.status === "ready" || b.status === "testing") && (
                              <Button
                                size="sm"
                                disabled={Boolean(busy)}
                                onClick={() =>
                                  void runRowAction(
                                    b.id,
                                    "live",
                                    `/api/live/broadcasts/${b.id}/transition`,
                                    { body: { targetStatus: "live" } }
                                  )
                                }
                              >
                                {busy === "live" ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                                ) : (
                                  <Radio className="w-3.5 h-3.5 mr-1.5" />
                                )}
                                Go Live
                              </Button>
                            )}

                            {(b.status === "testing" || b.status === "live") && (
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={Boolean(busy)}
                                onClick={() =>
                                  void runRowAction(
                                    b.id,
                                    "complete",
                                    `/api/live/broadcasts/${b.id}/transition`,
                                    { body: { targetStatus: "complete" } }
                                  )
                                }
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                                End Stream
                              </Button>
                            )}

                            <Button
                              size="sm"
                              variant="outline"
                              disabled={Boolean(busy)}
                              onClick={() =>
                                void runRowAction(
                                  b.id,
                                  "autoResume",
                                  `/api/live/broadcasts/${b.id}/toggle-auto-resume`,
                                  { body: { autoResume: !b.autoResume } }
                                )
                              }
                              title="Toggle automatic feeder resume on server restart"
                            >
                              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                              {b.autoResume ? "Auto-Resume: On" : "Auto-Resume: Off"}
                            </Button>
                          </>
                        )}

                        <Button
                          size="sm"
                          variant="outline"
                          disabled={Boolean(busy)}
                          onClick={() =>
                            void runRowAction(
                              b.id,
                              "thumb",
                              `/api/live/broadcasts/${b.id}/capture-thumbnail`
                            )
                          }
                          title="Generate fresh World Clock HD thumbnail and upload to YouTube"
                        >
                          {busy === "thumb" ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                          ) : (
                            <Camera className="w-3.5 h-3.5 mr-1.5" />
                          )}
                          Thumbnail
                        </Button>

                        {(wc?.screenMode === "category_cards" || wc?.screenMode === "quiz") && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={Boolean(busy)}
                            onClick={() =>
                              void runRowAction(
                                b.id,
                                "refreshDeck",
                                `/api/live/broadcasts/${b.id}/refresh-deck`
                              )
                            }
                            title="Generate a fresh non-repeating AI deck and hot-swap live cards without stopping FFmpeg"
                          >
                            {busy === "refreshDeck" ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                            ) : (
                              <Wand2 className="w-3.5 h-3.5 mr-1.5" />
                            )}
                            Refresh AI Deck
                          </Button>
                        )}

                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleToggleMonitor(b.id)}
                        >
                          <MessageSquare className="w-3.5 h-3.5 mr-1.5" />
                          Monitor
                        </Button>

                        <Button
                          size="sm"
                          variant="outline"
                          disabled={Boolean(busy)}
                          onClick={() =>
                            void runRowAction(b.id, "sync", `/api/live/broadcasts/${b.id}/sync`)
                          }
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${busy === "sync" ? "animate-spin" : ""}`} />
                        </Button>

                        {b.watchUrl && (
                          <a
                            href={b.watchUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center justify-center h-8 px-2.5 rounded-md border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                            title="Open YouTube Watch Page"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}

                        <Button
                          size="sm"
                          variant="outline"
                          disabled={Boolean(busy)}
                          onClick={() =>
                            void runRowAction(b.id, "delete", `/api/live/broadcasts/${b.id}`, {
                              method: "DELETE",
                            })
                          }
                          aria-label="Delete broadcast"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-destructive" />
                        </Button>
                      </div>
                    </div>

                    {/* Live Monitor & Chat Panel */}
                    {monitorOpen && (
                      <div className="pt-4 border-t border-border/80 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-4 font-mono tabular-nums">
                            <span className="inline-flex items-center gap-1.5 text-foreground">
                              <Users className="w-3.5 h-3.5 text-primary" />
                              {mon?.concurrentViewers ?? 0} Watching
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-foreground">
                              <ThumbsUp className="w-3.5 h-3.5 text-primary" />
                              {mon?.likeCount ?? 0} Likes
                            </span>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void fetchMonitorSnapshot(b.id)}
                            disabled={monitorLoading[b.id]}
                          >
                            <RefreshCw
                              className={`w-3 h-3 mr-1.5 ${monitorLoading[b.id] ? "animate-spin" : ""}`}
                            />
                            Sync Chat
                          </Button>
                        </div>

                        {monitorError[b.id] && (
                          <p className="text-xs text-destructive">{monitorError[b.id]}</p>
                        )}
                        {mon?.note && (
                          <p className="text-xs text-muted-foreground">{mon.note}</p>
                        )}

                        {/* Interactive Chat Quiz Round Votes & Leaderboard */}
                        {mon?.quizLeaderboard && (
                          <div className="rounded-md border border-border bg-muted/20 p-3.5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                                <Trophy className="w-3.5 h-3.5 text-primary" />
                                <span>Live Chat Quiz Leaderboard</span>
                                <span className="font-mono text-muted-foreground tabular-nums">
                                  · Q#{mon.quizLeaderboard.currentRoundIndex + 1} ·{" "}
                                  {mon.quizLeaderboard.currentPhase.toUpperCase()} ·{" "}
                                  {mon.quizLeaderboard.totalVotesThisRound} votes
                                </span>
                              </div>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                disabled={Boolean(quizResetBusy[b.id])}
                                onClick={async () => {
                                  setQuizResetBusy((prev) => ({ ...prev, [b.id]: true }));
                                  try {
                                    const r = await fetch(`${BASE}/api/live/broadcasts/${b.id}/quiz-reset`, {
                                      method: "POST",
                                      credentials: "include",
                                    });
                                    if (r.ok) {
                                      await fetchMonitorSnapshot(b.id);
                                    }
                                  } finally {
                                    setQuizResetBusy((prev) => ({ ...prev, [b.id]: false }));
                                  }
                                }}
                              >
                                <RotateCcw className="w-3 h-3 mr-1" />
                                Reset Scores
                              </Button>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              {(["A", "B", "C", "D"] as const).map((ltr, oIdx) => {
                                const count = mon.quizLeaderboard?.optionCounts[oIdx] ?? 0;
                                const total = Math.max(1, mon.quizLeaderboard?.totalVotesThisRound ?? 0);
                                const pct =
                                  (mon.quizLeaderboard?.totalVotesThisRound ?? 0) > 0
                                    ? Math.round((count / total) * 100)
                                    : 0;
                                return (
                                  <div
                                    key={ltr}
                                    className="rounded border border-border bg-background/60 px-2.5 py-1.5 space-y-1 text-xs font-mono tabular-nums"
                                  >
                                    <div className="flex items-center justify-between">
                                      <span className="font-bold text-primary">Option {ltr}</span>
                                      <span className="text-foreground">
                                        {count} ({pct}%)
                                      </span>
                                    </div>
                                    <div className="h-1.5 w-full rounded-sm bg-muted overflow-hidden">
                                      <div
                                        className="h-full bg-primary transition-all duration-300"
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {mon.quizLeaderboard.topPlayers.length > 0 ? (
                              <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                  <thead>
                                    <tr className="border-b border-border text-left text-muted-foreground font-mono">
                                      <th className="py-1 pr-2">#</th>
                                      <th className="py-1 pr-2">Viewer</th>
                                      <th className="py-1 pr-2 text-right">Streak</th>
                                      <th className="py-1 text-right">Score</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border/50">
                                    {mon.quizLeaderboard.topPlayers.map((player, rankIdx) => (
                                      <tr key={player.playerKey}>
                                        <td className="py-1.5 pr-2 font-mono text-muted-foreground tabular-nums">
                                          #{rankIdx + 1}
                                        </td>
                                        <td className="py-1.5 pr-2 font-medium text-foreground truncate max-w-[180px]">
                                          {player.displayName}
                                        </td>
                                        <td className="py-1.5 pr-2 text-right font-mono text-muted-foreground tabular-nums">
                                          {player.streak > 0 ? `${player.streak}x` : "—"}
                                        </td>
                                        <td className="py-1.5 text-right font-mono font-semibold text-primary tabular-nums">
                                          {player.score} pts
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            ) : (
                              <p className="text-xs text-muted-foreground">
                                Waiting for viewers to type A, B, C, or D in YouTube Live Chat...
                              </p>
                            )}
                          </div>
                        )}

                        {mon && mon.chatMessages.length > 0 && (
                          <div className="max-h-48 overflow-y-auto space-y-1.5 rounded-md border border-border bg-muted/20 p-3">
                            {mon.chatMessages.map((msg) => (
                              <div key={msg.id} className="text-xs leading-relaxed">
                                <span className="font-semibold text-primary mr-2">
                                  {msg.authorName}:
                                </span>
                                <span className="text-foreground">{msg.messageText}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {mon?.chatSupported && (
                          <div className="flex gap-2">
                            <Input
                              value={chatDrafts[b.id] || ""}
                              onChange={(e) =>
                                setChatDrafts((prev) => ({ ...prev, [b.id]: e.target.value }))
                              }
                              placeholder="Reply in YouTube Live Chat..."
                              maxLength={200}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void handleSendChat(b.id);
                                }
                              }}
                            />
                            <Button
                              size="sm"
                              disabled={chatSending[b.id] || !(chatDrafts[b.id] || "").trim()}
                              onClick={() => void handleSendChat(b.id)}
                            >
                              {chatSending[b.id] ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Send className="w-3.5 h-3.5" />
                              )}
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </Layout>
  );
}
