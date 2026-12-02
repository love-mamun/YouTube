import { logger } from "./logger";

export interface ChatQuizConfig {
  enabled: boolean;
  announceWinnersInChat: boolean;
  pointsPerCorrect: number;
  streakBonus: number;
}

export interface QuizPlayerScore {
  playerKey: string;
  displayName: string;
  score: number;
  correctCount: number;
  streak: number;
  lastAnsweredAt: string;
}

export interface QuizLeaderboardSnapshot {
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

interface InternalQuizSession {
  broadcastId: number;
  currentRoundIndex: number;
  currentPhase: "think" | "reveal" | "idle";
  roundVotes: Map<string, 0 | 1 | 2 | 3>;
  roundDisplayNames: Map<string, string>;
  optionCounts: [number, number, number, number];
  players: Map<string, QuizPlayerScore>;
  seenMessageIds: Set<string>;
  seenOrder: string[];
  scoredRounds: Set<number>;
  announcedRounds: Set<number>;
  lastRoundWinnerShoutout: string | null;
}

const sessions = new Map<number, InternalQuizSession>();

function getOrCreateSession(broadcastId: number): InternalQuizSession {
  let session = sessions.get(broadcastId);
  if (!session) {
    session = {
      broadcastId,
      currentRoundIndex: 0,
      currentPhase: "idle",
      roundVotes: new Map(),
      roundDisplayNames: new Map(),
      optionCounts: [0, 0, 0, 0],
      players: new Map(),
      seenMessageIds: new Set(),
      seenOrder: [],
      scoredRounds: new Set(),
      announcedRounds: new Set(),
      lastRoundWinnerShoutout: null,
    };
    sessions.set(broadcastId, session);
  }
  return session;
}

export function normalizeChatQuizConfig(
  input: unknown,
  defaultEnabled = false
): ChatQuizConfig {
  const raw = (input && typeof input === "object" ? input : {}) as Partial<ChatQuizConfig>;
  const clamp = (val: unknown, min: number, max: number, fallback: number) => {
    const n = typeof val === "number" ? val : Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  };
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : defaultEnabled,
    announceWinnersInChat: raw.announceWinnersInChat !== false,
    pointsPerCorrect: clamp(raw.pointsPerCorrect, 1, 100, 10),
    streakBonus: clamp(raw.streakBonus, 0, 50, 5),
  };
}

/**
 * Parses a YouTube Live Chat message into an MCQ index 0..3 (A/B/C/D or 1..4).
 * Rejects normal multi-word chat conversation so casual chatter doesn't register false votes.
 */
export function parseChatQuizVote(messageText: string): 0 | 1 | 2 | 3 | null {
  if (typeof messageText !== "string") return null;
  const trimmed = messageText.trim();
  if (!trimmed || trimmed.length > 36) return null;

  const normalized = trimmed.replace(/\s+/g, " ");

  // Explicit prefixed formats: "A", "!A", "[B]", "(C)", "D!", "A.", "#a", "1", "!2"
  const directMatch = normalized.match(/^[!#(\[]?\s*([a-dA-D]|[1-4])\s*[)\].,!?:]*$/);
  if (directMatch) {
    const token = directMatch[1].toUpperCase();
    if (token === "A" || token === "1") return 0;
    if (token === "B" || token === "2") return 1;
    if (token === "C" || token === "3") return 2;
    if (token === "D" || token === "4") return 3;
  }

  // Explicit keyword formats: "option b", "ans: c", "answer a", "vote d", "choice 2"
  const keywordMatch = normalized.match(
    /^(?:option|opt|answer|ans|choice|vote)\s*[:=\-]?\s*([a-dA-D]|[1-4])[!.]*$/i
  );
  if (keywordMatch) {
    const token = keywordMatch[1].toUpperCase();
    if (token === "A" || token === "1") return 0;
    if (token === "B" || token === "2") return 1;
    if (token === "C" || token === "3") return 2;
    if (token === "D" || token === "4") return 3;
  }

  return null;
}

export function syncQuizRoundState(
  broadcastId: number,
  cardIndex: number,
  phase: "think" | "reveal" | "idle"
): { transitionedToThink: boolean; transitionedToReveal: boolean } {
  const session = getOrCreateSession(broadcastId);
  const prevRound = session.currentRoundIndex;
  const prevPhase = session.currentPhase;

  let transitionedToThink = false;
  let transitionedToReveal = false;

  if (prevRound !== cardIndex) {
    session.currentRoundIndex = cardIndex;
    session.roundVotes.clear();
    session.roundDisplayNames.clear();
    session.optionCounts = [0, 0, 0, 0];
    session.scoredRounds.delete(cardIndex);
    session.announcedRounds.delete(cardIndex);
    if (phase === "think") transitionedToThink = true;
  } else if (prevPhase !== phase) {
    if (phase === "think") {
      // Starting a new cycle on same single-question deck or new think phase
      if (prevPhase === "reveal") {
        session.roundVotes.clear();
        session.roundDisplayNames.clear();
        session.optionCounts = [0, 0, 0, 0];
        session.scoredRounds.delete(cardIndex);
        session.announcedRounds.delete(cardIndex);
      }
      transitionedToThink = true;
    } else if (phase === "reveal") {
      transitionedToReveal = true;
    }
  }

  session.currentPhase = phase;
  return { transitionedToThink, transitionedToReveal };
}

export function recordQuizChatVote(params: {
  broadcastId: number;
  messageId: string;
  playerKey: string;
  displayName: string;
  messageText: string;
  cardIndex: number;
  phase: "think" | "reveal" | "idle";
}): { accepted: boolean; choice: 0 | 1 | 2 | 3 | null } {
  const session = getOrCreateSession(params.broadcastId);

  if (session.seenMessageIds.has(params.messageId)) {
    return { accepted: false, choice: null };
  }
  session.seenMessageIds.add(params.messageId);
  session.seenOrder.push(params.messageId);
  if (session.seenOrder.length > 1500) {
    const oldest = session.seenOrder.shift();
    if (oldest) session.seenMessageIds.delete(oldest);
  }

  if (params.phase !== "think") {
    return { accepted: false, choice: null };
  }

  const choice = parseChatQuizVote(params.messageText);
  if (choice === null) {
    return { accepted: false, choice: null };
  }

  syncQuizRoundState(params.broadcastId, params.cardIndex, params.phase);

  const cleanKey = params.playerKey.trim().slice(0, 120);
  if (!cleanKey) return { accepted: false, choice: null };

  // Lock first valid answer per viewer per question round
  if (session.roundVotes.has(cleanKey)) {
    return { accepted: false, choice: null };
  }

  const cleanName = params.displayName.trim().replace(/[\r\n\t]+/g, " ").slice(0, 28) || "Player";
  session.roundVotes.set(cleanKey, choice);
  session.roundDisplayNames.set(cleanKey, cleanName);
  session.optionCounts[choice] += 1;

  return { accepted: true, choice };
}

export function finalizeQuizRound(params: {
  broadcastId: number;
  cardIndex: number;
  correctIndex: number;
  pointsPerCorrect?: number;
  streakBonus?: number;
}): {
  newlyScored: boolean;
  winnersThisRound: QuizPlayerScore[];
  shoutoutText: string | null;
} {
  const session = getOrCreateSession(params.broadcastId);
  if (session.scoredRounds.has(params.cardIndex)) {
    return {
      newlyScored: false,
      winnersThisRound: [],
      shoutoutText: session.lastRoundWinnerShoutout,
    };
  }
  session.scoredRounds.add(params.cardIndex);

  const basePts = Math.max(1, Math.round(params.pointsPerCorrect ?? 10));
  const bonusPts = Math.max(0, Math.round(params.streakBonus ?? 5));
  const correctIdx = Math.max(0, Math.min(3, Math.round(params.correctIndex))) as 0 | 1 | 2 | 3;
  const winnersThisRound: QuizPlayerScore[] = [];
  const nowIso = new Date().toISOString();

  for (const [playerKey, votedIdx] of session.roundVotes.entries()) {
    const displayName = session.roundDisplayNames.get(playerKey) || "Player";
    const existing = session.players.get(playerKey) ?? {
      playerKey,
      displayName,
      score: 0,
      correctCount: 0,
      streak: 0,
      lastAnsweredAt: nowIso,
    };
    existing.displayName = displayName;
    existing.lastAnsweredAt = nowIso;

    if (votedIdx === correctIdx) {
      const nextStreak = existing.streak + 1;
      const earned = basePts + (nextStreak >= 2 ? bonusPts : 0);
      existing.score += earned;
      existing.correctCount += 1;
      existing.streak = nextStreak;
      winnersThisRound.push({ ...existing });
    } else {
      existing.streak = 0;
    }

    session.players.set(playerKey, existing);
  }

  winnersThisRound.sort((a, b) => b.score - a.score || b.correctCount - a.correctCount);
  const letters = ["A", "B", "C", "D"] as const;
  let shoutoutText: string | null = null;
  if (winnersThisRound.length > 0) {
    const topNames = winnersThisRound
      .slice(0, 3)
      .map((w) => `@${w.displayName} (${w.score} pts)`)
      .join(", ");
    shoutoutText = `Correct Answer: [${letters[correctIdx]}]! Round winners: ${topNames}`;
    session.lastRoundWinnerShoutout = shoutoutText;
  } else if (session.roundVotes.size > 0) {
    shoutoutText = `Correct Answer: [${letters[correctIdx]}]! Better luck on the next question!`;
    session.lastRoundWinnerShoutout = shoutoutText;
  }

  logger.debug(
    {
      broadcastId: params.broadcastId,
      cardIndex: params.cardIndex,
      totalVotes: session.roundVotes.size,
      winners: winnersThisRound.length,
    },
    "Finalized live chat quiz round scores"
  );

  return {
    newlyScored: true,
    winnersThisRound,
    shoutoutText,
  };
}

export function markQuizRoundAnnounced(broadcastId: number, cardIndex: number): boolean {
  const session = getOrCreateSession(broadcastId);
  if (session.announcedRounds.has(cardIndex)) return false;
  session.announcedRounds.add(cardIndex);
  return true;
}

export function getQuizLeaderboardSnapshot(
  broadcastId: number,
  enabled = true
): QuizLeaderboardSnapshot {
  const session = getOrCreateSession(broadcastId);
  const topPlayers = Array.from(session.players.values())
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.correctCount - a.correctCount ||
        b.streak - a.streak ||
        a.displayName.localeCompare(b.displayName)
    )
    .slice(0, 12);

  const totalVotesThisRound =
    session.optionCounts[0] +
    session.optionCounts[1] +
    session.optionCounts[2] +
    session.optionCounts[3];

  return {
    broadcastId,
    enabled,
    currentRoundIndex: session.currentRoundIndex,
    currentPhase: session.currentPhase,
    optionCounts: [...session.optionCounts] as [number, number, number, number],
    totalVotesThisRound,
    topPlayers,
    totalPlayers: session.players.size,
    lastRoundWinnerShoutout: session.lastRoundWinnerShoutout,
  };
}

export function resetQuizLeaderboard(broadcastId: number): QuizLeaderboardSnapshot {
  sessions.delete(broadcastId);
  return getQuizLeaderboardSnapshot(broadcastId, true);
}

export function formatQuizVotesLine(snapshot: QuizLeaderboardSnapshot): string {
  const [a, b, c, d] = snapshot.optionCounts;
  return `CHAT VOTES (${snapshot.totalVotesThisRound}):   A: ${a}    B: ${b}    C: ${c}    D: ${d}`;
}

export function formatQuizLeaderboardBanner(
  snapshot: QuizLeaderboardSnapshot,
  maxChars = 104
): string {
  if (!snapshot.enabled) {
    return "CHAT SCORING PAUSED · Enable Live Chat Quiz in Studio to track A/B/C/D leaders";
  }
  if (snapshot.topPlayers.length === 0) {
    return "LIVE LEADERS: Type A, B, C or D in Live Chat during Think Time to score (+10 pts, +5 streak)!";
  }

  const parts: string[] = [];
  for (let i = 0; i < Math.min(4, snapshot.topPlayers.length); i++) {
    const p = snapshot.topPlayers[i];
    const clean = p.displayName.slice(0, 14);
    const streakTag = p.streak >= 2 ? ` x${p.streak}` : "";
    const candidate = `${i + 1}. ${clean} (${p.score}${streakTag})`;
    const joined = `LEADERS:  ${[...parts, candidate].join("   ·   ")}`;
    if (joined.length > maxChars && parts.length > 0) break;
    parts.push(candidate);
  }
  return `LEADERS:  ${parts.join("   ·   ")}`.slice(0, maxChars);
}
