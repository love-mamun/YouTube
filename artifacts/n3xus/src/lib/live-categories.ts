export type LiveCategoryId =
  | "education"
  | "gaming"
  | "music"
  | "nature"
  | "space"
  | "news"
  | "technology"
  | "quiz"
  | "productivity"
  | "finance"
  | "history"
  | "relaxation"
  | "geography"
  | "science"
  | "creativity";

export type LiveBroadcastThemeId =
  | "obsidian"
  | "observatory"
  | "emerald"
  | "amber_archive"
  | "violet_cosmos";

export interface LiveCategoryCard {
  id: string;
  kicker: string;
  headline: string;
  body: string;
  takeaway: string;
  options?: [string, string, string, string];
  correctIndex?: number;
}

export interface LiveCategoryConfig {
  categoryId: LiveCategoryId;
  topicPrompt: string;
  cardDurationSecs: number;
  revealDurationSecs: number;
  showLocalClock: boolean;
  localTimeZone: string;
  localCityLabel: string;
  cards: LiveCategoryCard[];
}

export interface LiveCategoryPreset {
  id: LiveCategoryId;
  name: string;
  focusLabel: string;
  screenMode: "category_cards" | "quiz" | "pomodoro";
  headline: string;
  tagline: string;
  recommendedTheme: LiveBroadcastThemeId;
  recommendedAmbientPreset: "warm_drone" | "soft_rain" | "harmonic_chord";
  defaultCardDurationSecs: number;
  defaultRevealDurationSecs: number;
  defaultTopicPrompt: string;
  starterCards: LiveCategoryCard[];
}

export interface CategoryAiStatus {
  geminiConfigured: boolean;
  nvidiaConfigured: boolean;
}

export interface CategoryPreviewState {
  cardIndex: number;
  totalCards: number;
  cardPhase: "present" | "think" | "reveal";
  remainingSecs: number;
  phaseTotalSecs: number;
  progressPct: number;
  phaseBadge: string;
  counterText: string;
  card: LiveCategoryCard;
  correctIndex: number;
  revealBannerText: string;
}

export function computeCategoryPreviewState(params: {
  categoryId: LiveCategoryId;
  isQuiz: boolean;
  cards: LiveCategoryCard[];
  cardDurationSecs: number;
  revealDurationSecs: number;
  elapsedSecs: number;
  categoryName: string;
}): CategoryPreviewState {
  const safeCards: LiveCategoryCard[] =
    params.cards.length > 0
      ? params.cards
      : [
          {
            id: "empty",
            kicker: params.categoryName.toUpperCase(),
            headline: `Ready to broadcast ${params.categoryName}`,
            body: "Add cards below or click Generate with Gemini to populate your 24/7 deck.",
            takeaway: "Each slide cycles cleanly on stream at ~380 kbps.",
            options: params.isQuiz ? ["Option A", "Option B", "Option C", "Option D"] : undefined,
            correctIndex: 0,
          },
        ];

  const totalCards = safeCards.length;
  const thinkSecs = Math.max(8, params.cardDurationSecs);
  const revealSecs = params.isQuiz ? Math.max(3, params.revealDurationSecs || 7) : 0;
  const slotSecs = thinkSecs + revealSecs;
  const cycleSecs = Math.max(1, totalCards * slotSecs);
  const cyclePos = Math.max(0, Math.floor(params.elapsedSecs)) % cycleSecs;
  const cardIndex = Math.min(totalCards - 1, Math.floor(cyclePos / slotSecs));
  const inSlot = cyclePos % slotSecs;

  const isReveal = params.isQuiz && inSlot >= thinkSecs;
  const cardPhase: "present" | "think" | "reveal" = !params.isQuiz
    ? "present"
    : isReveal
      ? "reveal"
      : "think";

  const phaseTotalSecs = isReveal ? revealSecs : thinkSecs;
  const phaseElapsed = isReveal ? inSlot - thinkSecs : inSlot;
  const remainingSecs = Math.max(0, phaseTotalSecs - phaseElapsed);
  const progressPct = Math.max(
    0,
    Math.min(100, Math.round((phaseElapsed / Math.max(1, phaseTotalSecs)) * 100))
  );

  const card = safeCards[cardIndex];
  const letters = ["A", "B", "C", "D"] as const;
  const correctIndex =
    typeof card.correctIndex === "number" && card.correctIndex >= 0 && card.correctIndex <= 3
      ? card.correctIndex
      : 0;
  const optText = card.options?.[correctIndex] ?? `Option ${letters[correctIndex]}`;

  const counterText = `${params.isQuiz ? "QUESTION" : "CARD"} ${String(cardIndex + 1).padStart(2, "0")} / ${String(totalCards).padStart(2, "0")}`;
  const phaseBadge = !params.isQuiz
    ? `${params.categoryName.toUpperCase()} · NEXT IN ${String(remainingSecs).padStart(2, "0")}S`
    : isReveal
      ? `ANSWER REVEAL · NEXT IN ${String(remainingSecs).padStart(2, "0")}S`
      : `THINK TIME · REVEAL IN ${String(remainingSecs).padStart(2, "0")}S`;

  const revealBannerText = isReveal
    ? `CORRECT: [${letters[correctIndex]}] ${optText} — ${card.takeaway}`
    : params.isQuiz
      ? "TYPE YOUR ANSWER A / B / C / D IN LIVE CHAT!"
      : `KEY POINT: ${card.takeaway}`;

  return {
    cardIndex,
    totalCards,
    cardPhase,
    remainingSecs,
    phaseTotalSecs,
    progressPct,
    phaseBadge,
    counterText,
    card,
    correctIndex,
    revealBannerText,
  };
}
