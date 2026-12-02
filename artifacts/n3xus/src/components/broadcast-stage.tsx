import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Hls from "hls.js";
import { Maximize2, Minimize2, Sparkles, Volume2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { LiveCategoryCard } from "@/lib/live-categories";
import {
  SACRED_REFLECTIONS,
  computeSacredTimesSnapshot,
  getQuranReciter,
  getQuranSurah,
  resolveSacredLiveFeed,
  type QuranReciterId,
  type SacredCityId,
} from "@/lib/sacred-live";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

export type WorldClockSceneVisual =
  | "auto"
  | "makkah_haram"
  | "madinah_nabawi"
  | "cosmos_earth"
  | "coral_aquarium"
  | "lofi_study"
  | "custom_video";

export interface StagePalette {
  name: string;
  bg: string;
  card: string;
  border: string;
  accent: string;
  text: string;
  muted: string;
}

export interface StageBurstItem {
  id: string;
  label: string;
  kind: "ameen" | "sub" | "heart" | "fire" | "surah" | "scene" | "poll";
}

export interface BroadcastStageProps {
  screenMode: "makkah_madinah" | "world_clock" | "pomodoro" | "category_cards" | "quiz";
  sceneVisual: WorldClockSceneVisual;
  palette: StagePalette;
  headline: string;
  tagline: string;
  timeFormat: "12h" | "24h";
  showSeconds: boolean;
  now: Date;
  backgroundImageUrl?: string;
  backgroundVideoUrl?: string;
  activeAudioLabel: string;
  analyserNode: AnalyserNode | null;
  audioEnergy?: number | null;
  stageToolbar?: ReactNode;
  sacred: {
    cityId: SacredCityId;
    showMadinahClock: boolean;
    showPrayerTimes: boolean;
    showHijriDate: boolean;
    reflectionRotateSeconds: number;
    useLiveVideo?: boolean;
    currentSurahNumber: number;
    reciterId: QuranReciterId;
    isQuranAllAudio: boolean;
    elapsedSecs: number;
  };
  worldClock: {
    cities: Array<{ id: string; label: string; timeZone: string }>;
    formatCityNow: (
      timeZone: string,
      now: Date,
      timeFormat: "12h" | "24h",
      showSeconds: boolean
    ) => { timeText: string; fullDate: string; shortDate: string; offsetText: string };
  };
  pomodoro: {
    focusMinutes: number;
    breakMinutes: number;
    longBreakMinutes: number;
    phaseLabel: string;
    nextLabel: string;
    remainingText: string;
    progressPct: number;
    quote: string;
    showLocalClock: boolean;
    localLabel: string;
    localTimeText: string;
  };
  category: {
    categoryId: string;
    categoryName: string;
    isQuiz: boolean;
    card: LiveCategoryCard;
    cardPhase: "present" | "think" | "reveal";
    remainingSecs: number;
    progressPct: number;
    phaseBadge: string;
    counterText: string;
    correctIndex: number;
    revealBannerText: string;
    showLocalClock: boolean;
    localLabel: string;
    localTimeText: string;
    chatQuizEnabled: boolean;
    quizVotes?: [number, number, number, number];
    quizTopPlayers?: Array<{ displayName: string; score: number; streak: number }>;
  };
  subGoal: {
    enabled: boolean;
    currentSubs: number | null;
    targetCount: number;
    label: string;
  };
  ticker: {
    enabled: boolean;
    items: string[];
    breakingText: string | null;
  };
  interactive: {
    reactions: Record<"ameen" | "sub" | "heart" | "fire", number>;
    poll: {
      active: boolean;
      question: string;
      option1: string;
      option2: string;
      count1: number;
      count2: number;
    };
    recentShoutouts: Array<{ id: string; viewer: string; text: string; kind: string }>;
  };
  burstQueue?: StageBurstItem[];
  onVoteQuizOption?: (letter: "A" | "B" | "C" | "D") => void;
  onVotePoll?: (option: 1 | 2) => void;
  onTriggerReaction?: (
    cmd: string,
    label: string,
    kind: "ameen" | "sub" | "heart" | "fire"
  ) => void;
}

type ResolvedBackdropKey =
  | "makkah_haram"
  | "madinah_nabawi"
  | "cosmos_earth"
  | "coral_aquarium"
  | "lofi_study";

function resolveStageSceneKey(
  sceneVisual: WorldClockSceneVisual,
  screenMode: BroadcastStageProps["screenMode"],
  sacredCityId: SacredCityId,
  categoryId: string
): ResolvedBackdropKey {
  if (sceneVisual !== "auto" && sceneVisual !== "custom_video") {
    return sceneVisual;
  }
  if (screenMode === "makkah_madinah") {
    return sacredCityId === "madinah" ? "madinah_nabawi" : "makkah_haram";
  }
  if (screenMode === "pomodoro") {
    return "lofi_study";
  }
  if (screenMode === "category_cards" || screenMode === "quiz") {
    if (categoryId === "nature" || categoryId === "relaxation") {
      return "coral_aquarium";
    }
    if (categoryId === "music" || categoryId === "creativity" || categoryId === "productivity") {
      return "lofi_study";
    }
    return "cosmos_earth";
  }
  return "cosmos_earth";
}

function getSceneAssetUrl(key: ResolvedBackdropKey): string {
  switch (key) {
    case "makkah_haram":
      return `${BASE}/scenes/makkah-haram.jpg`;
    case "madinah_nabawi":
      return `${BASE}/scenes/madinah-nabawi.jpg`;
    case "coral_aquarium":
      return `${BASE}/scenes/coral-aquarium.jpg`;
    case "lofi_study":
      return `${BASE}/scenes/lofi-study.jpg`;
    case "cosmos_earth":
    default:
      return `${BASE}/scenes/cosmos-earth.jpg`;
  }
}

function getSceneFallbackGradient(key: ResolvedBackdropKey): string {
  switch (key) {
    case "makkah_haram":
      return "radial-gradient(circle at 50% 35%, rgba(245, 158, 11, 0.28), rgba(15, 12, 8, 0.96) 72%)";
    case "madinah_nabawi":
      return "radial-gradient(circle at 50% 32%, rgba(52, 211, 153, 0.25), rgba(8, 19, 18, 0.96) 72%)";
    case "coral_aquarium":
      return "radial-gradient(circle at 35% 28%, rgba(45, 212, 191, 0.26), rgba(7, 17, 29, 0.96) 74%)";
    case "lofi_study":
      return "radial-gradient(circle at 75% 28%, rgba(167, 139, 250, 0.24), rgba(12, 11, 24, 0.96) 74%)";
    case "cosmos_earth":
    default:
      return "radial-gradient(circle at 60% 35%, rgba(59, 130, 246, 0.28), rgba(9, 13, 24, 0.97) 75%)";
  }
}

export function BroadcastStage(props: BroadcastStageProps) {
  const {
    screenMode,
    sceneVisual,
    palette,
    headline,
    tagline,
    timeFormat,
    showSeconds,
    now,
    backgroundImageUrl,
    backgroundVideoUrl,
    activeAudioLabel,
    analyserNode,
    audioEnergy,
    stageToolbar,
    sacred,
    worldClock,
    pomodoro,
    category,
    subGoal,
    ticker,
    interactive,
    burstQueue = [],
    onVoteQuizOption,
    onVotePoll,
    onTriggerReaction,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [liveVideoReady, setLiveVideoReady] = useState(false);
  const [bars, setBars] = useState<number[]>(() => new Array(24).fill(0.18));

  const resolvedSceneKey = resolveStageSceneKey(
    sceneVisual,
    screenMode,
    sacred.cityId,
    category.categoryId
  );

  const customImg = backgroundImageUrl?.trim() || "";
  const customVideo =
    sceneVisual === "custom_video" && backgroundVideoUrl?.trim() ? backgroundVideoUrl.trim() : "";
  const activeLiveFeed =
    !customImg && !customVideo && sacred.useLiveVideo !== false
      ? resolveSacredLiveFeed(sceneVisual, sacred.cityId, screenMode)
      : null;
  const liveOrCustomVideoUrl = customVideo || activeLiveFeed?.hlsUrl || "";
  const isLiveVideoPlaying = Boolean(liveOrCustomVideoUrl && liveVideoReady);
  const activeBackdropSrc = customImg || getSceneAssetUrl(resolvedSceneKey);

  // Attach HLS (Makkah / Madinah Live Feeds) or direct custom video to backdrop <video>
  useEffect(() => {
    const video = liveVideoRef.current;
    setLiveVideoReady(false);
    if (!video || !liveOrCustomVideoUrl) {
      if (video) {
        video.removeAttribute("src");
        video.load();
      }
      return;
    }

    let cancelled = false;
    let hls: Hls | null = null;
    let usedProxyFallback = false;

    const markReady = () => {
      if (!cancelled) setLiveVideoReady(true);
    };
    const markFailed = () => {
      if (!cancelled) setLiveVideoReady(false);
    };

    video.addEventListener("playing", markReady);
    video.addEventListener("canplay", markReady);
    video.addEventListener("error", markFailed);

    const isHls =
      Boolean(activeLiveFeed) || /\.m3u8(\?|$)/i.test(liveOrCustomVideoUrl);

    if (isHls && Hls.isSupported()) {
      hls = new Hls({
        lowLatencyMode: true,
        enableWorker: true,
        maxLiveSyncPlaybackRate: 1.5,
        xhrSetup: (xhr, url) => {
          if (url.startsWith("/") || url.includes("/api/live/sacred-hls/")) {
            xhr.withCredentials = true;
          }
        },
      });
      hls.attachMedia(video);
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        if (!cancelled) hls?.loadSource(liveOrCustomVideoUrl);
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (!cancelled) {
          void video.play().catch(() => {});
        }
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (cancelled || !data.fatal) return;
        if (activeLiveFeed && !usedProxyFallback) {
          usedProxyFallback = true;
          hls?.loadSource(`${BASE}${activeLiveFeed.proxyPath}`);
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls?.recoverMediaError();
          return;
        }
        setLiveVideoReady(false);
      });
    } else if (isHls && video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = liveOrCustomVideoUrl;
      void video.play().catch(() => {});
    } else {
      video.src = liveOrCustomVideoUrl;
      void video.play().catch(() => {});
    }

    return () => {
      cancelled = true;
      video.removeEventListener("playing", markReady);
      video.removeEventListener("canplay", markReady);
      video.removeEventListener("error", markFailed);
      if (hls) {
        hls.destroy();
      }
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [liveOrCustomVideoUrl, activeLiveFeed]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
  };

  // Ambient Canvas Particles
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    const width = 960;
    const height = 540;
    canvas.width = width;
    canvas.height = height;

    interface Particle {
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      alpha: number;
      phase: number;
    }

    const count =
      resolvedSceneKey === "lofi_study"
        ? 46
        : resolvedSceneKey === "cosmos_earth"
          ? 52
          : 34;

    const particles: Particle[] = Array.from({ length: count }, (_, idx) => ({
      x: ((idx * 173) % width) + Math.random() * 40,
      y: ((idx * 97) % height) + Math.random() * 40,
      vx:
        resolvedSceneKey === "lofi_study"
          ? -0.9
          : resolvedSceneKey === "cosmos_earth"
            ? 0.08 + (idx % 3) * 0.04
            : (Math.random() - 0.5) * 0.25,
      vy:
        resolvedSceneKey === "lofi_study"
          ? 3.1 + (idx % 4) * 0.6
          : resolvedSceneKey === "coral_aquarium"
            ? -0.45 - (idx % 3) * 0.15
            : -0.22 - (idx % 3) * 0.08,
      r: resolvedSceneKey === "lofi_study" ? 1 : 1.1 + (idx % 3) * 0.8,
      alpha: 0.25 + (idx % 5) * 0.1,
      phase: idx * 0.7,
    }));

    const drawFrame = (ts: number) => {
      ctx.clearRect(0, 0, width, height);

      if (resolvedSceneKey === "cosmos_earth") {
        // Soft orbital horizon arc
        const grad = ctx.createRadialGradient(width * 0.72, height * 0.88, 20, width * 0.72, height * 0.88, 340);
        grad.addColorStop(0, "rgba(96, 165, 250, 0.16)");
        grad.addColorStop(0.55, "rgba(45, 212, 191, 0.05)");
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      } else if (resolvedSceneKey === "makkah_haram" || resolvedSceneKey === "madinah_nabawi") {
        const glowColor =
          resolvedSceneKey === "madinah_nabawi"
            ? "rgba(52, 211, 153, 0.12)"
            : "rgba(245, 158, 11, 0.14)";
        const grad = ctx.createRadialGradient(width * 0.5, height * 0.18, 10, width * 0.5, height * 0.18, 360);
        grad.addColorStop(0, glowColor);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }

      for (const p of particles) {
        if (!reduceMotion) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.x < -10) p.x = width + 10;
          if (p.x > width + 10) p.x = -10;
          if (p.y < -10) p.y = height + 10;
          if (p.y > height + 10) p.y = -10;
        }

        const twinkle = 0.65 + 0.35 * Math.sin(ts * 0.0018 + p.phase);
        const alpha = Math.max(0.08, p.alpha * twinkle);

        if (resolvedSceneKey === "lofi_study") {
          ctx.strokeStyle = `rgba(186, 210, 255, ${alpha * 0.65})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - 4, p.y + 13);
          ctx.stroke();
        } else if (resolvedSceneKey === "coral_aquarium") {
          ctx.strokeStyle = `rgba(153, 246, 228, ${alpha})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * 1.4, 0, Math.PI * 2);
          ctx.stroke();
        } else if (resolvedSceneKey === "makkah_haram" || resolvedSceneKey === "madinah_nabawi") {
          const rgb = resolvedSceneKey === "madinah_nabawi" ? "167, 243, 208" : "253, 224, 130";
          ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = `rgba(226, 232, 240, ${alpha})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!reduceMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [resolvedSceneKey]);

  // Web Audio AnalyserNode or fallback ambient spectrum animation
  useEffect(() => {
    let rafId = 0;
    let lastUpdate = 0;
    const freqData = analyserNode ? new Uint8Array(analyserNode.frequencyBinCount) : null;

    const tickBars = (ts: number) => {
      if (ts - lastUpdate >= 70) {
        lastUpdate = ts;
        if (analyserNode && freqData) {
          analyserNode.getByteFrequencyData(freqData);
          const step = Math.max(1, Math.floor(freqData.length / 24));
          const next = Array.from({ length: 24 }, (_, idx) => {
            const val = freqData[Math.min(freqData.length - 1, idx * step)] || 0;
            return Math.max(0.14, Math.min(1, val / 215));
          });
          setBars(next);
        } else {
          const baseEnergy = typeof audioEnergy === "number" ? Math.max(0.2, Math.min(0.95, audioEnergy)) : 0.3;
          const next = Array.from({ length: 24 }, (_, idx) => {
            const wave =
              0.5 +
              0.35 * Math.sin(ts * 0.004 + idx * 0.55) +
              0.15 * Math.cos(ts * 0.007 - idx * 0.9);
            return Math.max(0.15, Math.min(1, wave * baseEnergy));
          });
          setBars(next);
        }
      }
      rafId = requestAnimationFrame(tickBars);
    };

    rafId = requestAnimationFrame(tickBars);
    return () => cancelAnimationFrame(rafId);
  }, [analyserNode, audioEnergy]);

  const heroCity = worldClock.cities[0] ?? { id: "dhaka", label: "Dhaka", timeZone: "Asia/Dhaka" };
  const heroNow = worldClock.formatCityNow(heroCity.timeZone, now, timeFormat, showSeconds);
  const utcNow = worldClock.formatCityNow("UTC", now, "24h", showSeconds);
  const secondaryCities = worldClock.cities.slice(1, 7);

  const sacredSnapshot = useMemo(
    () =>
      computeSacredTimesSnapshot({
        cityId: sacred.cityId,
        date: now,
        timeFormat,
      }),
    [sacred.cityId, now, timeFormat]
  );

  const currentSurah = getQuranSurah(sacred.currentSurahNumber);
  const currentReciter = getQuranReciter(sacred.reciterId);
  const reflectionIndex =
    Math.floor(Math.max(0, sacred.elapsedSecs) / Math.max(10, sacred.reflectionRotateSeconds)) %
    SACRED_REFLECTIONS.length;
  const currentReflection = SACRED_REFLECTIONS[reflectionIndex];

  const subPct =
    subGoal.currentSubs !== null && subGoal.targetCount > 0
      ? Math.max(0, Math.min(100, Math.round((subGoal.currentSubs / subGoal.targetCount) * 100)))
      : null;

  const pollTotal = interactive.poll.count1 + interactive.poll.count2;
  const pollPct1 = pollTotal > 0 ? Math.round((interactive.poll.count1 / pollTotal) * 100) : 50;
  const pollPct2 = pollTotal > 0 ? 100 - pollPct1 : 50;

  const tickerText = ticker.breakingText?.trim()
    ? `LIVE ALERT: ${ticker.breakingText.trim()}`
    : ticker.items.filter((i) => i.trim()).length > 0
      ? ticker.items.filter((i) => i.trim()).join("   ·   ")
      : "SUBSCRIBE & TURN ON NOTIFICATIONS  ·  TYPE !ameen !sub !makkah !madinah !surah 36 IN CHAT";

  return (
    <Card className="overflow-hidden border-border">
      {/* Monitor Header Bar */}
      <div className="px-4 py-2.5 border-b border-border/80 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground font-mono">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-foreground font-medium truncate">
            16:9 Animated Broadcast Stage (1280×720)
          </span>
          <span className="text-border hidden sm:inline">·</span>
          <span className="hidden sm:inline truncate">{palette.name}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {stageToolbar}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-muted/40 hover:text-foreground whitespace-nowrap shrink-0"
            title={isFullscreen ? "Exit Theater Fullscreen" : "Expand Stage Fullscreen"}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3 h-3" /> Exit
              </>
            ) : (
              <>
                <Maximize2 className="w-3 h-3" /> Theater
              </>
            )}
          </button>
        </div>
      </div>

      {/* 16:9 Live Visual Stage */}
      <div
        ref={containerRef}
        className="relative aspect-video w-full p-3.5 sm:p-5 flex flex-col justify-between overflow-hidden select-none"
        style={{
          backgroundColor: palette.bg,
          backgroundImage: getSceneFallbackGradient(resolvedSceneKey),
          color: palette.text,
        }}
      >
        {/* Background Media Layer (Live HLS Haramain Feed or Custom Video with Static Fallback) */}
        {liveOrCustomVideoUrl && (
          <video
            ref={liveVideoRef}
            autoPlay
            loop={Boolean(customVideo)}
            muted
            playsInline
            className={`absolute inset-0 w-full h-full object-cover pointer-events-none transition-opacity duration-700 ${
              liveVideoReady ? "opacity-90" : "opacity-0"
            }`}
          />
        )}
        <img
          src={activeBackdropSrc}
          alt=""
          referrerPolicy="no-referrer"
          className={`absolute inset-0 w-full h-full object-cover pointer-events-none transition-opacity duration-700 ${
            isLiveVideoPlaying ? "opacity-0" : "opacity-50"
          }`}
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />

        {/* Animated Particle Canvas (lighter over moving live video) */}
        <canvas
          ref={canvasRef}
          className={`absolute inset-0 w-full h-full pointer-events-none transition-opacity duration-700 ${
            isLiveVideoPlaying
              ? screenMode === "makkah_madinah"
                ? "opacity-20"
                : "opacity-35"
              : "opacity-80"
          }`}
        />

        {/* Measured Gradient Scrim for Crisp Typography (Edge-only in Makkah/Madinah so center stays clear) */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              screenMode === "makkah_madinah"
                ? isLiveVideoPlaying
                  ? "linear-gradient(180deg, rgba(6,10,18,0.44) 0%, rgba(6,10,18,0) 20%, rgba(6,10,18,0) 68%, rgba(6,10,18,0.68) 100%), linear-gradient(270deg, rgba(6,10,18,0.52) 0%, rgba(6,10,18,0.16) 36%, rgba(6,10,18,0) 62%)"
                  : "linear-gradient(180deg, rgba(6,10,18,0.54) 0%, rgba(6,10,18,0.12) 24%, rgba(6,10,18,0.16) 66%, rgba(6,10,18,0.78) 100%), linear-gradient(270deg, rgba(6,10,18,0.56) 0%, rgba(6,10,18,0.18) 38%, rgba(6,10,18,0) 64%)"
                : isLiveVideoPlaying
                  ? "linear-gradient(180deg, rgba(6,10,18,0.58) 0%, rgba(6,10,18,0.14) 48%, rgba(6,10,18,0.72) 100%)"
                  : "linear-gradient(180deg, rgba(6,10,18,0.68) 0%, rgba(6,10,18,0.34) 48%, rgba(6,10,18,0.84) 100%)",
          }}
        />

        {/* Floating Live Reaction Bursts */}
        {burstQueue.length > 0 && (
          <div className="pointer-events-none absolute right-5 bottom-16 z-30 flex flex-col-reverse items-end gap-1.5">
            {burstQueue.slice(-4).map((b) => (
              <div
                key={b.id}
                className="px-2.5 py-1 rounded border text-[11px] font-mono font-semibold shadow-md backdrop-blur-md transition-all duration-500 animate-in fade-in slide-in-from-bottom-2"
                style={{
                  backgroundColor: `${palette.card}E0`,
                  borderColor: palette.accent,
                  color: palette.text,
                }}
              >
                {b.label}
              </div>
            ))}
          </div>
        )}

        {/* Top Header Strip + Sub Goal */}
        <div className="relative z-10 space-y-1.5">
          <div
            className="flex items-center justify-between gap-3 pb-2 border-b"
            style={{ borderColor: `${palette.border}CC` }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="font-mono font-bold text-[10px] tracking-widest uppercase shrink-0"
                style={{ color: "#F87171" }}
              >
                {activeLiveFeed && liveVideoReady ? "LIVE FEED" : "ON AIR"}
              </span>
              <span
                className="font-display font-bold text-[11px] sm:text-xs tracking-wider uppercase truncate"
                style={{ color: palette.accent }}
              >
                {headline.trim() || "24/7 LIVE BROADCAST"}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {subGoal.enabled && (
                <div className="hidden md:flex items-center gap-2 text-[10px] font-mono tabular-nums">
                  <span style={{ color: palette.text }}>
                    {subGoal.currentSubs !== null
                      ? `SUBS ${subGoal.currentSubs.toLocaleString("en-US")} / ${subGoal.targetCount.toLocaleString("en-US")}`
                      : `${subGoal.label} · GOAL ${subGoal.targetCount.toLocaleString("en-US")}`}
                  </span>
                  {subPct !== null && (
                    <div
                      className="w-16 h-1.5 rounded-xs overflow-hidden"
                      style={{ backgroundColor: `${palette.bg}CC` }}
                    >
                      <div
                        className="h-full transition-all duration-500"
                        style={{ width: `${subPct}%`, backgroundColor: palette.accent }}
                      />
                    </div>
                  )}
                </div>
              )}
              <div
                className="text-[10px] sm:text-[11px] truncate text-right max-w-[260px]"
                style={{ color: palette.muted }}
              >
                {activeLiveFeed
                  ? `${activeLiveFeed.channelName} · ${tagline.trim()}`
                  : tagline.trim()}
              </div>
            </div>
          </div>

          {ticker.breakingText?.trim() && (
            <div
              className="rounded border px-3 py-1 text-[10px] sm:text-xs font-mono font-semibold truncate backdrop-blur-md"
              style={{
                backgroundColor: "rgba(185, 28, 28, 0.85)",
                borderColor: "rgba(252, 165, 165, 0.45)",
                color: "#FEF2F2",
              }}
            >
              LIVE ALERT · {ticker.breakingText.trim()}
            </div>
          )}
        </div>

        {/* Center Screen Content */}
        <div
          className={`relative z-10 flex-1 flex flex-col min-h-0 ${
            screenMode === "makkah_madinah" ? "justify-end gap-1.5 my-1" : "justify-center gap-2 my-1.5"
          }`}
        >
          {screenMode === "makkah_madinah" ? (
            <>
              {/* Top-to-Bottom Open Video Window on Left + Compact Transparent Right Side HUD */}
              <div className="flex-1 flex flex-col sm:flex-row items-end sm:items-stretch justify-end gap-2 min-h-0">
                {/* Right Side Transparent Dock: Sanctuary Clock, Madinah Clock & 5 Prayer Times */}
                <div className="w-full sm:w-[32%] lg:w-[29%] sm:min-w-[205px] max-w-[290px] ml-auto flex flex-col justify-center gap-1.5 min-h-0">
                  {/* Sanctuary Clocks + Next Adhan */}
                  <div
                    className="rounded-lg border px-2.5 py-2 backdrop-blur-md space-y-1.5"
                    style={{
                      backgroundColor: isLiveVideoPlaying ? `${palette.card}54` : `${palette.card}9E`,
                      borderColor: `${palette.border}99`,
                      borderTop: `2px solid ${palette.accent}`,
                    }}
                  >
                    <div className="min-w-0">
                      <div
                        className="text-[9px] font-display font-bold uppercase tracking-wider truncate"
                        style={{ color: palette.accent, textShadow: "0 1px 4px rgba(0,0,0,0.65)" }}
                      >
                        {sacredSnapshot.cityLabel} ·{" "}
                        {activeLiveFeed ? activeLiveFeed.channelName : "Haramain Live"}
                      </div>
                      <div
                        className="font-mono font-bold text-xl sm:text-2xl lg:text-[28px] leading-tight tracking-tight tabular-nums mt-0.5"
                        style={{ textShadow: "0 1px 6px rgba(0,0,0,0.75)" }}
                      >
                        {sacredSnapshot.makkahTimeText}
                      </div>
                      <div
                        className="text-[9px] truncate mt-0.5"
                        style={{ color: palette.muted, textShadow: "0 1px 3px rgba(0,0,0,0.65)" }}
                      >
                        {sacred.showHijriDate ? `${sacredSnapshot.hijriDateText} · ` : ""}
                        {sacredSnapshot.gregorianDateText}
                      </div>
                    </div>

                    {sacred.showMadinahClock && (
                      <div
                        className="pt-1.5 border-t flex items-center justify-between gap-2"
                        style={{ borderColor: `${palette.border}88` }}
                      >
                        <div className="min-w-0">
                          <div
                            className="text-[8px] font-display font-bold uppercase tracking-wider truncate"
                            style={{ color: palette.muted }}
                          >
                            Madinah Time
                          </div>
                          <div
                            className="font-mono font-bold text-xs sm:text-sm tabular-nums"
                            style={{ color: palette.accent }}
                          >
                            {sacredSnapshot.madinahTimeText}
                          </div>
                        </div>
                        <div className="text-right min-w-0">
                          <div
                            className="text-[8px] font-display font-bold uppercase tracking-wider truncate"
                            style={{ color: palette.muted }}
                          >
                            Next · {sacredSnapshot.nextPrayerLabel}
                          </div>
                          <div className="text-[10px] font-mono font-semibold tabular-nums">
                            {sacredSnapshot.countdownText}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Compact 2×3 Prayer Times Grid */}
                  {sacred.showPrayerTimes && (
                    <div
                      className="rounded-lg border p-1.5 backdrop-blur-md grid grid-cols-3 sm:grid-cols-2 gap-1"
                      style={{
                        backgroundColor: isLiveVideoPlaying ? `${palette.card}4D` : `${palette.card}9A`,
                        borderColor: `${palette.border}99`,
                      }}
                    >
                      {sacredSnapshot.prayers.map((p) => (
                        <div
                          key={p.key}
                          className="rounded px-1.5 py-1 flex items-center justify-between gap-1 text-[9px] sm:text-[10px] font-mono tabular-nums"
                          style={{
                            backgroundColor: p.isNext ? `${palette.accent}2E` : "rgba(0,0,0,0.16)",
                            border: p.isNext ? `1px solid ${palette.accent}AA` : "1px solid transparent",
                          }}
                        >
                          <span
                            className="font-display font-semibold uppercase truncate"
                            style={{ color: p.isNext ? palette.accent : palette.muted }}
                          >
                            {p.label}
                          </span>
                          <span className="font-bold shrink-0">{p.timeText}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Lower-Third Transparent Strip: All 114 Surahs + Quran Reflection */}
              <div
                className="rounded-md border px-3 py-1.5 backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4"
                style={{
                  backgroundColor: isLiveVideoPlaying ? `${palette.card}5C` : `${palette.card}A8`,
                  borderColor: `${palette.border}99`,
                  borderTop: `2px solid ${palette.accent}`,
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[9px] font-mono tabular-nums">
                    <span className="font-bold uppercase shrink-0" style={{ color: palette.accent }}>
                      {sacred.isQuranAllAudio
                        ? `SURAH ${String(currentSurah.number).padStart(3, "0")}/114`
                        : "RECITATION"}
                    </span>
                    <span className="truncate" style={{ color: palette.muted }}>
                      {currentReciter.name}
                    </span>
                  </div>
                  <div
                    className="text-[11px] sm:text-xs font-semibold truncate"
                    style={{ textShadow: "0 1px 4px rgba(0,0,0,0.65)" }}
                  >
                    {sacred.isQuranAllAudio
                      ? `${currentSurah.number}. ${currentSurah.name} — ${currentSurah.meaning} (${currentSurah.ayahs} Ayahs)`
                      : activeAudioLabel}
                  </div>
                </div>

                <div
                  className="hidden md:block sm:border-l sm:pl-3 min-w-0 max-w-[44%] text-right"
                  style={{ borderColor: `${palette.border}88` }}
                >
                  <div className="text-[9px] font-mono truncate" style={{ color: palette.accent }}>
                    {currentReflection.kicker} · {currentReflection.reference}
                  </div>
                  <div className="text-[10px] truncate" style={{ color: palette.text }}>
                    “{currentReflection.headline}”
                  </div>
                </div>
              </div>
            </>
          ) : screenMode === "quiz" ? (
            <>
              <div
                className="rounded-lg border px-4 py-2.5 sm:px-5 sm:py-3 backdrop-blur-md space-y-1.5"
                style={{
                  backgroundColor: `${palette.card}D2`,
                  borderColor: `${palette.border}DD`,
                  borderTop: `2px solid ${palette.accent}`,
                }}
              >
                <div
                  className="flex items-center justify-between gap-2 pb-1.5 border-b text-[9px] sm:text-[10px] font-mono tabular-nums"
                  style={{ borderColor: `${palette.border}BB` }}
                >
                  <span className="font-bold uppercase" style={{ color: palette.accent }}>
                    {category.card.kicker}
                  </span>
                  <span style={{ color: palette.muted }}>{category.counterText}</span>
                  <span
                    className="font-bold"
                    style={{
                      color:
                        category.cardPhase === "reveal"
                          ? "#34D399"
                          : category.remainingSecs <= 5
                            ? "#F59E0B"
                            : palette.accent,
                    }}
                  >
                    {category.phaseBadge}
                  </span>
                </div>
                <div className="font-display font-bold text-sm sm:text-base leading-snug line-clamp-2">
                  {category.card.headline}
                </div>
                {category.card.body && (
                  <div className="text-[10px] sm:text-xs line-clamp-1" style={{ color: palette.muted }}>
                    {category.card.body}
                  </div>
                )}
              </div>

              {/* Interactive A/B/C/D Answer Buttons */}
              <div className="grid grid-cols-2 gap-2">
                {(["A", "B", "C", "D"] as const).map((letter, idx) => {
                  const optLabel = category.card.options?.[idx] ?? `Option ${letter}`;
                  const isReveal = category.cardPhase === "reveal";
                  const isRight = idx === category.correctIndex;
                  const votes = category.quizVotes?.[idx] ?? 0;
                  return (
                    <button
                      key={letter}
                      type="button"
                      onClick={() => onVoteQuizOption?.(letter)}
                      className="rounded-md border px-3 py-2 flex items-center justify-between gap-2 font-mono text-[11px] sm:text-xs text-left backdrop-blur-md transition-colors hover:brightness-110"
                      style={{
                        backgroundColor:
                          isReveal && isRight ? `${palette.accent}2E` : `${palette.card}CC`,
                        borderColor: isReveal && isRight ? palette.accent : `${palette.border}DD`,
                        color: palette.text,
                      }}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="font-bold shrink-0"
                          style={{ color: isReveal && isRight ? palette.accent : palette.muted }}
                        >
                          {isReveal && isRight ? `✓ [${letter}]` : `[${letter}]`}
                        </span>
                        <span className="truncate">{optLabel}</span>
                      </span>
                      {votes > 0 && (
                        <span className="text-[10px] shrink-0 tabular-nums" style={{ color: palette.accent }}>
                          {votes}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                className="rounded-md border px-3.5 py-2 space-y-1 backdrop-blur-md"
                style={{
                  backgroundColor: `${palette.card}D6`,
                  borderColor: palette.accent,
                }}
              >
                <div className="flex items-center justify-between gap-2 text-[9px] sm:text-[10px] font-mono tabular-nums">
                  <div className="flex items-center gap-2 flex-1">
                    <div
                      className="h-1.5 flex-1 rounded-xs overflow-hidden"
                      style={{ backgroundColor: palette.bg }}
                    >
                      <div
                        className="h-full transition-all duration-300"
                        style={{
                          width: `${Math.max(4, category.progressPct)}%`,
                          backgroundColor: palette.accent,
                        }}
                      />
                    </div>
                    <span style={{ color: palette.accent }}>{category.remainingSecs}s</span>
                  </div>
                  {category.showLocalClock && (
                    <span style={{ color: palette.muted }}>
                      {category.localLabel.toUpperCase()} · {category.localTimeText}
                    </span>
                  )}
                </div>
                <div className="text-[11px] sm:text-xs font-semibold truncate">
                  {category.revealBannerText}
                </div>
              </div>
            </>
          ) : screenMode === "category_cards" ? (
            <>
              <div
                className="rounded-lg border px-4 py-3 sm:px-6 sm:py-4 flex-1 flex flex-col justify-between backdrop-blur-md"
                style={{
                  backgroundColor: `${palette.card}D2`,
                  borderColor: `${palette.border}DD`,
                  borderTop: `2px solid ${palette.accent}`,
                }}
              >
                <div
                  className="flex items-center justify-between gap-2 pb-2 border-b text-[9px] sm:text-[10px] font-mono tabular-nums"
                  style={{ borderColor: `${palette.border}BB` }}
                >
                  <span className="font-bold uppercase" style={{ color: palette.accent }}>
                    {category.card.kicker}
                  </span>
                  <span style={{ color: palette.muted }}>{category.counterText}</span>
                  <span className="font-bold" style={{ color: palette.accent }}>
                    {category.phaseBadge}
                  </span>
                </div>

                <div className="my-auto py-1 space-y-2">
                  <div className="font-display font-bold text-base sm:text-xl leading-snug line-clamp-2">
                    {category.card.headline}
                  </div>
                  <p
                    className="text-xs sm:text-sm leading-relaxed line-clamp-3"
                    style={{ color: palette.muted }}
                  >
                    {category.card.body}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 text-[10px] font-mono tabular-nums">
                  <div className="flex items-center gap-2 flex-1 max-w-sm">
                    <div
                      className="h-2 flex-1 rounded-xs overflow-hidden border"
                      style={{ backgroundColor: palette.bg, borderColor: palette.border }}
                    >
                      <div
                        className="h-full transition-all duration-300"
                        style={{
                          width: `${Math.max(4, category.progressPct)}%`,
                          backgroundColor: palette.accent,
                        }}
                      />
                    </div>
                    <span style={{ color: palette.accent }}>{category.remainingSecs}s</span>
                  </div>
                  {category.showLocalClock && (
                    <span style={{ color: palette.muted }}>
                      {category.localLabel.toUpperCase()} · {category.localTimeText}
                    </span>
                  )}
                </div>
              </div>

              <div
                className="rounded-md border px-4 py-2 text-[11px] sm:text-xs font-semibold truncate backdrop-blur-md"
                style={{
                  backgroundColor: `${palette.card}CC`,
                  borderColor: `${palette.border}DD`,
                  borderTop: `2px solid ${palette.accent}`,
                }}
              >
                {category.revealBannerText}
              </div>
            </>
          ) : screenMode === "pomodoro" ? (
            <>
              <div
                className="rounded-lg border px-4 py-3 sm:px-6 sm:py-4 flex flex-col justify-between flex-1 backdrop-blur-md"
                style={{
                  backgroundColor: `${palette.card}D0`,
                  borderColor: `${palette.border}DD`,
                  borderTop: `2px solid ${palette.accent}`,
                }}
              >
                <div
                  className="flex items-center justify-between gap-2 pb-2 border-b text-[10px] sm:text-xs font-mono"
                  style={{ borderColor: `${palette.border}BB` }}
                >
                  <span className="font-bold tracking-wider" style={{ color: palette.accent }}>
                    {pomodoro.phaseLabel}
                  </span>
                  <span style={{ color: palette.muted }}>{pomodoro.nextLabel}</span>
                </div>

                <div className="flex flex-col items-center justify-center my-auto py-2">
                  <div className="font-mono font-bold text-4xl sm:text-5xl lg:text-6xl tracking-tight tabular-nums">
                    {pomodoro.remainingText}
                  </div>
                  <div className="w-full max-w-md mt-3 space-y-1.5">
                    <div
                      className="w-full h-2.5 rounded-xs overflow-hidden border"
                      style={{ backgroundColor: palette.bg, borderColor: palette.border }}
                    >
                      <div
                        className="h-full transition-all duration-300"
                        style={{
                          width: `${Math.max(2, pomodoro.progressPct)}%`,
                          backgroundColor: palette.accent,
                        }}
                      />
                    </div>
                    <div
                      className="flex items-center justify-between text-[10px] font-mono tabular-nums"
                      style={{ color: palette.muted }}
                    >
                      <span>
                        TARGET {pomodoro.focusMinutes}M / {pomodoro.breakMinutes}M · LONG{" "}
                        {pomodoro.longBreakMinutes}M
                      </span>
                      <span style={{ color: palette.accent }}>{pomodoro.progressPct}%</span>
                    </div>
                  </div>
                </div>
              </div>

              <div
                className="rounded-md border px-4 py-2 backdrop-blur-md"
                style={{
                  backgroundColor: `${palette.card}CC`,
                  borderColor: `${palette.border}DD`,
                  borderTop: `2px solid ${palette.accent}`,
                }}
              >
                <div className="flex items-center justify-between gap-2 text-[9px] sm:text-[10px] font-display font-bold uppercase tracking-wider">
                  <span style={{ color: palette.accent }}>Study Quote Board</span>
                  {pomodoro.showLocalClock && (
                    <span className="font-mono" style={{ color: palette.muted }}>
                      {pomodoro.localLabel.toUpperCase()} · {pomodoro.localTimeText}
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-sm mt-1 leading-snug line-clamp-1">
                  “{pomodoro.quote}”
                </p>
              </div>
            </>
          ) : (
            <>
              {/* Hero World Clock */}
              <div
                className="rounded-lg border px-4 py-3 sm:px-5 sm:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 backdrop-blur-md"
                style={{
                  backgroundColor: `${palette.card}CE`,
                  borderColor: `${palette.border}DD`,
                  borderTop: `2px solid ${palette.accent}`,
                }}
              >
                <div className="min-w-0">
                  <div
                    className="text-[10px] sm:text-[11px] font-display font-bold uppercase tracking-wider truncate"
                    style={{ color: palette.accent }}
                  >
                    {heroCity.label} · {heroCity.timeZone}
                  </div>
                  <div className="font-mono font-bold text-3xl sm:text-4xl lg:text-5xl tracking-tight tabular-nums mt-0.5">
                    {heroNow.timeText}
                  </div>
                  <div className="text-[11px] sm:text-xs mt-1 truncate" style={{ color: palette.muted }}>
                    {heroNow.fullDate} · {heroNow.offsetText}
                  </div>
                </div>

                <div
                  className="sm:border-l sm:pl-5 shrink-0"
                  style={{ borderColor: `${palette.border}DD` }}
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

              {/* Secondary Cities */}
              <div
                className={`grid gap-2 ${
                  secondaryCities.length <= 1
                    ? "grid-cols-1"
                    : secondaryCities.length === 2
                      ? "grid-cols-2"
                      : "grid-cols-2 sm:grid-cols-3"
                }`}
              >
                {secondaryCities.map((city) => {
                  const fmt = worldClock.formatCityNow(city.timeZone, now, timeFormat, showSeconds);
                  return (
                    <div
                      key={city.id}
                      className="rounded-md border px-3 py-2 backdrop-blur-md"
                      style={{
                        backgroundColor: `${palette.card}C8`,
                        borderColor: `${palette.border}DD`,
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

          {/* Active Live Poll Strip (shown across any mode when poll is live) */}
          {interactive.poll.active && (
            <div
              className="rounded-md border px-3 py-1.5 backdrop-blur-md flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums"
              style={{
                backgroundColor: `${palette.card}DE`,
                borderColor: palette.accent,
              }}
            >
              <span className="font-bold truncate" style={{ color: palette.accent }}>
                LIVE POLL: {interactive.poll.question}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onVotePoll?.(1)}
                  className="px-2 py-0.5 rounded border hover:brightness-110 transition-colors whitespace-nowrap"
                  style={{ borderColor: palette.border, backgroundColor: `${palette.bg}AA` }}
                >
                  !poll 1 · {interactive.poll.option1} ({interactive.poll.count1} · {pollPct1}%)
                </button>
                <button
                  type="button"
                  onClick={() => onVotePoll?.(2)}
                  className="px-2 py-0.5 rounded border hover:brightness-110 transition-colors whitespace-nowrap"
                  style={{ borderColor: palette.border, backgroundColor: `${palette.bg}AA` }}
                >
                  !poll 2 · {interactive.poll.option2} ({interactive.poll.count2} · {pollPct2}%)
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Strip: Ticker + Live Audio Spectrum + Sync */}
        <div className="relative z-10 space-y-1.5">
          {ticker.enabled && (
            <div
              className="rounded border px-3 py-1 text-[10px] font-mono truncate backdrop-blur-md"
              style={{
                backgroundColor: `${palette.card}D0`,
                borderColor: `${palette.border}CC`,
                color: palette.text,
              }}
            >
              {tickerText}
            </div>
          )}

          <div
            className="flex items-center justify-between gap-3 pt-1.5 border-t text-[10px] sm:text-[11px]"
            style={{ borderColor: `${palette.border}CC`, color: palette.muted }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Volume2 className="w-3.5 h-3.5 shrink-0" style={{ color: palette.accent }} />
              <span className="truncate font-mono">{activeAudioLabel}</span>
            </div>

            {/* Real-Time Canvas/SVG-Free Spectrum Bars */}
            <div
              className="hidden sm:flex items-end gap-[2px] h-4 px-2 shrink-0"
              aria-label="Live audio frequency visualizer"
            >
              {bars.map((val, idx) => (
                <span
                  key={idx}
                  className="w-[3px] rounded-t-xs transition-[height] duration-75"
                  style={{
                    height: `${Math.max(3, Math.round(val * 16))}px`,
                    backgroundColor: palette.accent,
                    opacity: 0.45 + val * 0.55,
                  }}
                />
              ))}
            </div>

            <div className="flex items-center gap-2.5 font-mono tabular-nums shrink-0">
              <span className="hidden md:inline" style={{ color: palette.text }}>
                AMEEN {interactive.reactions.ameen} · SUB {interactive.reactions.sub} · HEART{" "}
                {interactive.reactions.heart}
              </span>
              <span>SYNC {now.toISOString().slice(11, 19)} UTC</span>
            </div>
          </div>
        </div>
      </div>

      {/* Stage Quick Reaction Bar (Viewer Engagement Simulator) */}
      <div className="px-4 py-2 border-t border-border/80 bg-muted/25 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 text-muted-foreground font-mono">
          <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
          <span>Interactive Chat Commands: !makkah · !madinah · !earth · !lofi · !surah 36 · !ameen · !sub</span>
        </div>
        {onTriggerReaction && (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onTriggerReaction("!ameen", "Ameen +1", "ameen")}
              className="px-2.5 py-1 rounded border border-border bg-background hover:bg-muted text-xs font-mono whitespace-nowrap shrink-0"
            >
              !ameen ({interactive.reactions.ameen})
            </button>
            <button
              type="button"
              onClick={() => onTriggerReaction("!sub", "New Sub!", "sub")}
              className="px-2.5 py-1 rounded border border-border bg-background hover:bg-muted text-xs font-mono whitespace-nowrap shrink-0"
            >
              !sub ({interactive.reactions.sub})
            </button>
            <button
              type="button"
              onClick={() => onTriggerReaction("!heart", "Heart +1", "heart")}
              className="px-2.5 py-1 rounded border border-border bg-background hover:bg-muted text-xs font-mono whitespace-nowrap shrink-0"
            >
              !heart ({interactive.reactions.heart})
            </button>
            <button
              type="button"
              onClick={() => onTriggerReaction("!fire", "MashaAllah!", "fire")}
              className="px-2.5 py-1 rounded border border-border bg-background hover:bg-muted text-xs font-mono whitespace-nowrap shrink-0"
            >
              !fire ({interactive.reactions.fire})
            </button>
          </div>
        )}
      </div>
    </Card>
  );
}
