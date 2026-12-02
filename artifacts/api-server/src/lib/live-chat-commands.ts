import { getQuranSurah, parseSurahQuery } from "./sacred-live";

export type WorldClockSceneVisual =
  | "auto"
  | "makkah_haram"
  | "madinah_nabawi"
  | "cosmos_earth"
  | "coral_aquarium"
  | "lofi_study"
  | "custom_video";

export type SceneVoteKey = "makkah" | "madinah" | "earth" | "aquarium" | "lofi" | "space";
export type ReactionKind = "ameen" | "sub" | "heart" | "fire";

export interface LivePollState {
  active: boolean;
  question: string;
  option1: string;
  option2: string;
  count1: number;
  count2: number;
  startedAt: string | null;
}

export interface LiveShoutoutItem {
  id: string;
  viewer: string;
  text: string;
  kind: ReactionKind | "scene" | "surah" | "poll";
  timestamp: string;
}

export interface LiveInteractiveSnapshot {
  broadcastId: number;
  reactions: Record<ReactionKind, number>;
  recentShoutouts: LiveShoutoutItem[];
  sceneVotes: Record<SceneVoteKey, number>;
  activeSceneOverride: WorldClockSceneVisual | null;
  poll: LivePollState;
  breakingBanner: string | null;
  lastSubscriberCount: number | null;
  currentSurahNumber: number | null;
  currentSurahLabel: string | null;
  activePollSummaryLine: string;
  reactionsSummaryLine: string;
}

export type ParsedLiveChatCommand =
  | {
      type: "scene";
      scene: SceneVoteKey;
      sceneVisual: Exclude<WorldClockSceneVisual, "auto" | "custom_video">;
    }
  | {
      type: "reaction";
      reaction: ReactionKind;
      label: string;
    }
  | {
      type: "surah";
      query: string;
      surahNumber: number;
    }
  | {
      type: "poll";
      option: 1 | 2;
    };

export function mapSceneVoteToVisual(
  scene: SceneVoteKey
): Exclude<WorldClockSceneVisual, "auto" | "custom_video"> {
  switch (scene) {
    case "makkah":
      return "makkah_haram";
    case "madinah":
      return "madinah_nabawi";
    case "aquarium":
      return "coral_aquarium";
    case "lofi":
      return "lofi_study";
    case "earth":
    case "space":
    default:
      return "cosmos_earth";
  }
}

export function parseLiveChatCommand(messageText: string): ParsedLiveChatCommand | null {
  if (typeof messageText !== "string") return null;
  const trimmed = messageText.trim();
  if (!trimmed || trimmed.length > 96) return null;

  const lower = trimmed.toLowerCase();

  // Exact or leading command tokens
  if (/^!makkah\b/i.test(lower) || /^makkah\s*live$/i.test(lower)) {
    return { type: "scene", scene: "makkah", sceneVisual: "makkah_haram" };
  }
  if (/^!madinah\b/i.test(lower) || /^!medina\b/i.test(lower)) {
    return { type: "scene", scene: "madinah", sceneVisual: "madinah_nabawi" };
  }
  if (/^!earth\b/i.test(lower)) {
    return { type: "scene", scene: "earth", sceneVisual: "cosmos_earth" };
  }
  if (/^!space\b/i.test(lower)) {
    return { type: "scene", scene: "space", sceneVisual: "cosmos_earth" };
  }
  if (/^!aquarium\b/i.test(lower) || /^!ocean\b/i.test(lower)) {
    return { type: "scene", scene: "aquarium", sceneVisual: "coral_aquarium" };
  }
  if (/^!lofi\b/i.test(lower) || /^!rain\b/i.test(lower) || /^!study\b/i.test(lower)) {
    return { type: "scene", scene: "lofi", sceneVisual: "lofi_study" };
  }

  // Reactions
  if (/^!ameen\b/i.test(lower) || /^ameen[!.\s]*$/i.test(lower) || /^amin[!.\s]*$/i.test(lower)) {
    return { type: "reaction", reaction: "ameen", label: "Ameen" };
  }
  if (/^!sub\b/i.test(lower) || /^!subscribed\b/i.test(lower)) {
    return { type: "reaction", reaction: "sub", label: "Subscribed" };
  }
  if (/^!heart\b/i.test(lower) || /^!love\b/i.test(lower) || lower === "❤️" || lower === "<3") {
    return { type: "reaction", reaction: "heart", label: "Heart" };
  }
  if (/^!fire\b/i.test(lower) || /^!mashallah\b/i.test(lower) || lower === "🔥") {
    return { type: "reaction", reaction: "fire", label: "MashaAllah" };
  }

  // Surah request: "!surah 36", "!surah yasin", "!surah al-kahf"
  const surahMatch = trimmed.match(/^!surah\s+(.+)$/i);
  if (surahMatch) {
    const query = surahMatch[1].trim();
    const num = parseSurahQuery(query);
    if (num) {
      return { type: "surah", query, surahNumber: num };
    }
  }

  // Live Poll: "!poll 1", "!poll 2", "poll 1", "poll 2"
  const pollMatch = lower.match(/^!?poll\s*[:=\-]?\s*([12])[!.]*$/i);
  if (pollMatch) {
    return { type: "poll", option: pollMatch[1] === "2" ? 2 : 1 };
  }

  return null;
}

interface InternalInteractiveSession {
  broadcastId: number;
  reactions: Record<ReactionKind, number>;
  recentShoutouts: LiveShoutoutItem[];
  sceneVotes: Record<SceneVoteKey, number>;
  activeSceneOverride: WorldClockSceneVisual | null;
  poll: LivePollState;
  pollVoters: Set<string>;
  breakingBanner: string | null;
  lastSubscriberCount: number | null;
  currentSurahNumber: number | null;
  currentSurahLabel: string | null;
  seenMessageIds: Set<string>;
  seenOrder: string[];
  cooldowns: Map<string, number>;
}

const interactiveSessions = new Map<number, InternalInteractiveSession>();

function getOrCreateInteractiveSession(broadcastId: number): InternalInteractiveSession {
  let s = interactiveSessions.get(broadcastId);
  if (!s) {
    s = {
      broadcastId,
      reactions: { ameen: 0, sub: 0, heart: 0, fire: 0 },
      recentShoutouts: [],
      sceneVotes: { makkah: 0, madinah: 0, earth: 0, aquarium: 0, lofi: 0, space: 0 },
      activeSceneOverride: null,
      poll: {
        active: false,
        question: "",
        option1: "",
        option2: "",
        count1: 0,
        count2: 0,
        startedAt: null,
      },
      pollVoters: new Set(),
      breakingBanner: null,
      lastSubscriberCount: null,
      currentSurahNumber: null,
      currentSurahLabel: null,
      seenMessageIds: new Set(),
      seenOrder: [],
      cooldowns: new Map(),
    };
    interactiveSessions.set(broadcastId, s);
  }
  return s;
}

function pushShoutout(s: InternalInteractiveSession, item: LiveShoutoutItem) {
  s.recentShoutouts.unshift(item);
  if (s.recentShoutouts.length > 16) {
    s.recentShoutouts.length = 16;
  }
}

export function processInteractiveChatMessage(params: {
  broadcastId: number;
  messageId: string;
  playerKey: string;
  displayName: string;
  messageText: string;
  isOwner?: boolean;
  bypassCooldown?: boolean;
  cooldownMs?: number;
  autoSwitchThreshold?: number;
}): {
  matched: boolean;
  command: ParsedLiveChatCommand | null;
  switchedSceneVisual: Exclude<WorldClockSceneVisual, "auto" | "custom_video"> | null;
  requestedSurahNumber: number | null;
} {
  const s = getOrCreateInteractiveSession(params.broadcastId);
  if (s.seenMessageIds.has(params.messageId)) {
    return { matched: false, command: null, switchedSceneVisual: null, requestedSurahNumber: null };
  }
  s.seenMessageIds.add(params.messageId);
  s.seenOrder.push(params.messageId);
  if (s.seenOrder.length > 1500) {
    const oldest = s.seenOrder.shift();
    if (oldest) s.seenMessageIds.delete(oldest);
  }

  const cmd = parseLiveChatCommand(params.messageText);
  if (!cmd) {
    return { matched: false, command: null, switchedSceneVisual: null, requestedSurahNumber: null };
  }

  const cleanViewer = params.displayName.trim().replace(/[\r\n\t]+/g, " ").slice(0, 26) || "Viewer";
  const cleanKey = params.playerKey.trim().slice(0, 120) || cleanViewer;
  const nowMs = Date.now();
  const cooldownMs = params.cooldownMs ?? 15_000;

  if (!params.isOwner && !params.bypassCooldown) {
    const cdKey = `${cleanKey}::${cmd.type}`;
    const lastTs = s.cooldowns.get(cdKey) ?? 0;
    if (nowMs - lastTs < cooldownMs) {
      return { matched: false, command: null, switchedSceneVisual: null, requestedSurahNumber: null };
    }
    s.cooldowns.set(cdKey, nowMs);
    if (s.cooldowns.size > 1000) {
      const firstKey = s.cooldowns.keys().next().value;
      if (firstKey) s.cooldowns.delete(firstKey);
    }
  }

  let switchedSceneVisual: Exclude<WorldClockSceneVisual, "auto" | "custom_video"> | null = null;
  let requestedSurahNumber: number | null = null;
  const nowIso = new Date(nowMs).toISOString();

  if (cmd.type === "reaction") {
    s.reactions[cmd.reaction] += 1;
    pushShoutout(s, {
      id: params.messageId,
      viewer: cleanViewer,
      text: `${cmd.label}!`,
      kind: cmd.reaction,
      timestamp: nowIso,
    });
  } else if (cmd.type === "scene") {
    s.sceneVotes[cmd.scene] += 1;
    pushShoutout(s, {
      id: params.messageId,
      viewer: cleanViewer,
      text: `Voted !${cmd.scene} scene`,
      kind: "scene",
      timestamp: nowIso,
    });
    const threshold = Math.max(1, params.autoSwitchThreshold ?? 3);
    if (params.isOwner || s.sceneVotes[cmd.scene] >= threshold) {
      s.activeSceneOverride = cmd.sceneVisual;
      switchedSceneVisual = cmd.sceneVisual;
      // Reset counts after threshold triggers so future scene votes stay fair
      if (s.sceneVotes[cmd.scene] >= threshold) {
        s.sceneVotes = { makkah: 0, madinah: 0, earth: 0, aquarium: 0, lofi: 0, space: 0 };
      }
    }
  } else if (cmd.type === "surah") {
    const meta = getQuranSurah(cmd.surahNumber);
    requestedSurahNumber = meta.number;
    pushShoutout(s, {
      id: params.messageId,
      viewer: cleanViewer,
      text: `Requested Surah #${meta.number} ${meta.name}`,
      kind: "surah",
      timestamp: nowIso,
    });
  } else if (cmd.type === "poll") {
    if (s.poll.active && !s.pollVoters.has(cleanKey)) {
      s.pollVoters.add(cleanKey);
      if (cmd.option === 1) s.poll.count1 += 1;
      else s.poll.count2 += 1;
      pushShoutout(s, {
        id: params.messageId,
        viewer: cleanViewer,
        text: `Voted [${cmd.option}]`,
        kind: "poll",
        timestamp: nowIso,
      });
    }
  }

  return {
    matched: true,
    command: cmd,
    switchedSceneVisual,
    requestedSurahNumber,
  };
}

export function startLivePoll(
  broadcastId: number,
  question: string,
  option1: string,
  option2: string
): LiveInteractiveSnapshot {
  const s = getOrCreateInteractiveSession(broadcastId);
  s.pollVoters.clear();
  s.poll = {
    active: true,
    question: question.trim().slice(0, 90) || "Live Viewer Poll",
    option1: option1.trim().slice(0, 32) || "Option 1",
    option2: option2.trim().slice(0, 32) || "Option 2",
    count1: 0,
    count2: 0,
    startedAt: new Date().toISOString(),
  };
  return getLiveInteractiveSnapshot(broadcastId);
}

export function closeLivePoll(broadcastId: number): LiveInteractiveSnapshot {
  const s = getOrCreateInteractiveSession(broadcastId);
  s.poll = {
    ...s.poll,
    active: false,
  };
  return getLiveInteractiveSnapshot(broadcastId);
}

export function setLiveBreakingBanner(
  broadcastId: number,
  banner: string | null
): LiveInteractiveSnapshot {
  const s = getOrCreateInteractiveSession(broadcastId);
  const clean = banner ? banner.trim().replace(/[\r\n\t]+/g, " ").slice(0, 110) : null;
  s.breakingBanner = clean || null;
  return getLiveInteractiveSnapshot(broadcastId);
}

export function setLiveSceneOverride(
  broadcastId: number,
  sceneVisual: WorldClockSceneVisual | null
): LiveInteractiveSnapshot {
  const s = getOrCreateInteractiveSession(broadcastId);
  s.activeSceneOverride = sceneVisual;
  return getLiveInteractiveSnapshot(broadcastId);
}

export function setLiveChannelStats(
  broadcastId: number,
  stats: {
    subscriberCount?: number | null;
    currentSurahNumber?: number | null;
    currentSurahLabel?: string | null;
  }
): void {
  const s = getOrCreateInteractiveSession(broadcastId);
  if (stats.subscriberCount !== undefined) s.lastSubscriberCount = stats.subscriberCount;
  if (stats.currentSurahNumber !== undefined) s.currentSurahNumber = stats.currentSurahNumber;
  if (stats.currentSurahLabel !== undefined) s.currentSurahLabel = stats.currentSurahLabel;
}

export function resetLiveInteractiveState(broadcastId: number): LiveInteractiveSnapshot {
  interactiveSessions.delete(broadcastId);
  return getLiveInteractiveSnapshot(broadcastId);
}

export function getLiveInteractiveSnapshot(broadcastId: number): LiveInteractiveSnapshot {
  const s = getOrCreateInteractiveSession(broadcastId);
  const latest = s.recentShoutouts[0];
  const pollTotal = s.poll.count1 + s.poll.count2;
  const activePollSummaryLine = s.poll.active
    ? `POLL: ${s.poll.question}   ·   !poll 1: ${s.poll.option1} (${s.poll.count1})   ·   !poll 2: ${s.poll.option2} (${s.poll.count2})   [${pollTotal} votes]`
    : latest
      ? `LIVE CHAT: @${latest.viewer} -> ${latest.text}   ·   Commands: !ameen  !sub  !makkah  !madinah  !surah <1-114>`
      : "CHAT COMMANDS: Type !ameen  !sub  !heart  !makkah  !madinah  !lofi  or  !surah 36";

  const reactionsSummaryLine = `AMEEN: ${s.reactions.ameen}  ·  SUB: ${s.reactions.sub}  ·  HEART: ${s.reactions.heart}  ·  MASHAALLAH: ${s.reactions.fire}`;

  return {
    broadcastId,
    reactions: { ...s.reactions },
    recentShoutouts: [...s.recentShoutouts],
    sceneVotes: { ...s.sceneVotes },
    activeSceneOverride: s.activeSceneOverride,
    poll: { ...s.poll },
    breakingBanner: s.breakingBanner,
    lastSubscriberCount: s.lastSubscriberCount,
    currentSurahNumber: s.currentSurahNumber,
    currentSurahLabel: s.currentSurahLabel,
    activePollSummaryLine,
    reactionsSummaryLine,
  };
}

export function formatSubGoalBarText(
  currentSubs: number | null,
  targetCount: number,
  label = "Subscribe to join 24/7 Live"
): string {
  const safeTarget = Math.max(10, Math.round(targetCount || 1000));
  if (currentSubs === null || currentSubs < 0) {
    return `${label.toUpperCase()}  ·  GOAL ${safeTarget.toLocaleString("en-US")} SUBS`;
  }
  const pct = Math.max(0, Math.min(100, Math.round((currentSubs / safeTarget) * 100)));
  const slots = 12;
  const filled = Math.max(0, Math.min(slots, Math.round((pct / 100) * slots)));
  const bar = `${"█".repeat(filled)}${"░".repeat(slots - filled)}`;
  return `SUB GOAL ${currentSubs.toLocaleString("en-US")} / ${safeTarget.toLocaleString("en-US")}  [${bar}] ${pct}%`;
}

export function formatTickerOverlayText(
  items: string[],
  breakingText?: string | null
): string {
  const cleanBreaking = breakingText?.trim();
  if (cleanBreaking) {
    return `LIVE ALERT: ${cleanBreaking}`.slice(0, 118);
  }
  const cleanItems = items.map((i) => i.trim()).filter(Boolean);
  if (cleanItems.length === 0) {
    return "SUBSCRIBE & TURN ON NOTIFICATIONS  ·  TYPE !ameen !sub !makkah !surah IN CHAT";
  }
  return cleanItems.join("   ·   ").slice(0, 118);
}
