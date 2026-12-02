import { GoogleGenAI, Type } from "@google/genai";
import { getConfig, getConfigWithSource } from "./app-config";
import {
  getCategoryPreset,
  normalizeCategoryCards,
  type LiveCategoryCard,
  type LiveCategoryId,
} from "./live-categories";

export type CategoryAiProvider = "gemini" | "nvidia";

export interface CategoryAiStatus {
  geminiConfigured: boolean;
  nvidiaConfigured: boolean;
}

export interface GenerateCategoryDeckParams {
  categoryId: LiveCategoryId;
  topicPrompt?: string;
  count?: number;
  language?: string;
  provider?: CategoryAiProvider;
  excludeHeadlines?: string[];
  allowFallback?: boolean;
}

export interface GenerateCategoryDeckResult {
  providerUsed: CategoryAiProvider;
  model: string;
  cards: LiveCategoryCard[];
}

async function getGeminiConfig(): Promise<{ apiKey: string; baseUrl?: string } | null> {
  const dbOrEnv = await getConfigWithSource("GEMINI_API_KEY");
  if (dbOrEnv.source === "db" && dbOrEnv.value) {
    return { apiKey: dbOrEnv.value };
  }
  const integrationKey = process.env.AI_INTEGRATIONS_GEMINI_API_KEY?.trim();
  const integrationBase = process.env.AI_INTEGRATIONS_GEMINI_BASE_URL?.trim();
  if (integrationKey && integrationBase) {
    return { apiKey: integrationKey, baseUrl: integrationBase };
  }
  if (dbOrEnv.value) {
    return { apiKey: dbOrEnv.value };
  }
  return null;
}

export async function getCategoryAiStatus(): Promise<CategoryAiStatus> {
  const [gemini, nvidia] = await Promise.all([
    getGeminiConfig(),
    getConfig("NVIDIA_API_KEY"),
  ]);
  return {
    geminiConfigured: Boolean(gemini),
    nvidiaConfigured: Boolean(nvidia && nvidia.trim()),
  };
}

async function createGeminiClient(): Promise<GoogleGenAI> {
  const cfg = await getGeminiConfig();
  if (!cfg) {
    throw new Error(
      "Gemini API key is not configured. Save GEMINI_API_KEY in Settings > API Keys (or Secrets), or use the built-in curated starter deck."
    );
  }
  if (cfg.baseUrl) {
    return new GoogleGenAI({
      apiKey: cfg.apiKey,
      httpOptions: {
        apiVersion: "",
        baseUrl: cfg.baseUrl,
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return new GoogleGenAI({
    apiKey: cfg.apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function stripJsonFences(raw: string): string {
  return raw
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
}

function buildCategoryPrompt(params: {
  categoryId: LiveCategoryId;
  topicPrompt: string;
  count: number;
  language: string;
  excludeHeadlines?: string[];
}): string {
  const preset = getCategoryPreset(params.categoryId);
  const langNote =
    params.language && params.language.toLowerCase() !== "english"
      ? `Write all viewer-facing text cleanly in ${params.language} using concise readable phrasing.`
      : "Write crisp, engaging broadcast English.";
  const avoidList = (params.excludeHeadlines ?? [])
    .map((h) => h.trim())
    .filter(Boolean)
    .slice(0, 12);
  const avoidNote =
    avoidList.length > 0
      ? `Do NOT repeat or paraphrase any of these already-shown topics/questions: ${avoidList.map((h) => `"${h.slice(0, 80)}"`).join("; ")}.`
      : "";

  if (preset.screenMode === "quiz") {
    return [
      `You are generating an interactive 24/7 YouTube Live Quiz & IQ trivia deck (InVideo scene card style).`,
      `Category: ${preset.name} (${preset.focusLabel})`,
      `Topic Focus: ${params.topicPrompt}`,
      `Number of Questions: ${params.count}`,
      langNote,
      avoidNote,
      `Rules for each card:`,
      `- kicker: short uppercase section label (2-3 words, max 32 chars, e.g. "IQ PUZZLE", "TECH MCQ", "LOGIC RIDDLE")`,
      `- headline: clear question prompt (max 100 chars, no line breaks)`,
      `- body: short helpful hint or context line (max 120 chars)`,
      `- options: array of EXACTLY 4 distinct short answer strings (each max 56 chars)`,
      `- correctIndex: integer 0, 1, 2, or 3 matching the right option`,
      `- takeaway: concise one-sentence answer explanation (max 95 chars)`,
      `Ensure factual accuracy and fresh variety.`,
    ]
      .filter(Boolean)
      .join("\n");
  }

  if (preset.screenMode === "pomodoro") {
    return [
      `You are generating inspiring, distraction-free study quote cards for a 24/7 Pomodoro Focus Live stream.`,
      `Category: ${preset.name} (${preset.focusLabel})`,
      `Topic Focus: ${params.topicPrompt}`,
      `Number of Quotes: ${params.count}`,
      langNote,
      avoidNote,
      `Rules for each card:`,
      `- kicker: short study theme (2 words max, e.g. "DEEP WORK", "HABIT", "FOCUS")`,
      `- headline: inspiring original study quote (max 105 chars, readable on screen)`,
      `- body: practical 1-2 sentence focus technique explaining how to apply it (max 180 chars)`,
      `- takeaway: short actionable micro-prompt (max 90 chars)`,
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    `You are creating automated InVideo-style 24/7 broadcast visual scene cards for a continuous YouTube livestream.`,
    `Category: ${preset.name} (${preset.focusLabel})`,
    `Topic Focus: ${params.topicPrompt}`,
    `Number of Cards: ${params.count}`,
    langNote,
    avoidNote,
    `Rules for each card so it fits 1280x720 broadcast layout without clipping:`,
    `- kicker: concise uppercase topic label (2-3 words, max 34 chars)`,
    `- headline: strong hook headline summarizing the core fact/update/lesson (max 82 chars)`,
    `- body: informative 2-sentence explanation written for curious livestream viewers (110-190 chars)`,
    `- takeaway: punchy one-line key insight or callout (max 95 chars)`,
    `Keep facts accurate, evergreen/verified, engaging, and cleanly varied across cards.`,
  ]
    .filter(Boolean)
    .join("\n");
}

async function generateWithGemini(params: {
  categoryId: LiveCategoryId;
  topicPrompt: string;
  count: number;
  language: string;
  excludeHeadlines?: string[];
}): Promise<GenerateCategoryDeckResult> {
  const ai = await createGeminiClient();
  const preset = getCategoryPreset(params.categoryId);
  const isQuiz = preset.screenMode === "quiz";
  const prompt = buildCategoryPrompt(params);

  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: prompt,
    config: {
      systemInstruction:
        "Return strict JSON matching the provided schema. Keep all strings plain readable text without markdown formatting or emojis.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          cards: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                kicker: { type: Type.STRING, description: "Short uppercase badge text" },
                headline: { type: Type.STRING, description: "Primary headline or question" },
                body: { type: Type.STRING, description: "Readable card body or hint" },
                takeaway: { type: Type.STRING, description: "Concise takeaway or answer explanation" },
                ...(isQuiz
                  ? {
                      options: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                        description: "Exactly four short answer choices",
                      },
                      correctIndex: {
                        type: Type.INTEGER,
                        description: "Zero-based index 0..3 of the correct option",
                      },
                    }
                  : {}),
              },
              required: isQuiz
                ? ["kicker", "headline", "body", "takeaway", "options", "correctIndex"]
                : ["kicker", "headline", "body", "takeaway"],
            },
          },
        },
        required: ["cards"],
      },
    },
  });

  const rawText = (response.text ?? "").trim();
  if (!rawText) {
    throw new Error("Gemini returned an empty response. Please try again.");
  }

  let parsed: { cards?: unknown };
  try {
    parsed = JSON.parse(stripJsonFences(rawText)) as { cards?: unknown };
  } catch {
    throw new Error("Gemini returned malformed JSON while generating the category deck.");
  }

  if (!Array.isArray(parsed.cards) || parsed.cards.length === 0) {
    throw new Error("Gemini did not return any cards for this category.");
  }

  const normalized = normalizeCategoryCards(parsed.cards, params.categoryId);
  return {
    providerUsed: "gemini",
    model: "gemini-4-hydrogen",
    cards: normalized,
  };
}

async function generateWithNvidiaNim(params: {
  categoryId: LiveCategoryId;
  topicPrompt: string;
  count: number;
  language: string;
  excludeHeadlines?: string[];
}): Promise<GenerateCategoryDeckResult> {
  const apiKey = (await getConfig("NVIDIA_API_KEY"))?.trim();
  if (!apiKey) {
    throw new Error(
      "NVIDIA_API_KEY is not configured. Add it in Settings > API Keys or switch provider to Gemini."
    );
  }

  const preset = getCategoryPreset(params.categoryId);
  const isQuiz = preset.screenMode === "quiz";
  const model = (await getConfig("NVIDIA_NIM_MODEL"))?.trim() || "meta/llama-3.3-70b-instruct";
  const prompt = `${buildCategoryPrompt(params)}\n\nReturn ONLY valid JSON: { "cards": [ { "kicker": string, "headline": string, "body": string, "takeaway": string${
    isQuiz ? ', "options": [string, string, string, string], "correctIndex": 0|1|2|3' : ""
  } } ] }`;

  const res = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content: "Return strict JSON only with plain readable text (no markdown or emoji).",
        },
        { role: "user", content: prompt },
      ],
      max_tokens: 3200,
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`NVIDIA NIM request failed (${res.status}): ${errText.slice(0, 220)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = json.choices?.[0]?.message?.content?.trim() ?? "";
  if (!content) {
    throw new Error("NVIDIA NIM returned an empty response.");
  }

  const parsed = JSON.parse(stripJsonFences(content)) as { cards?: unknown };
  if (!Array.isArray(parsed.cards) || parsed.cards.length === 0) {
    throw new Error("NVIDIA NIM returned zero cards.");
  }

  return {
    providerUsed: "nvidia",
    model,
    cards: normalizeCategoryCards(parsed.cards, params.categoryId),
  };
}

export async function generateCategoryDeck(
  params: GenerateCategoryDeckParams
): Promise<GenerateCategoryDeckResult> {
  const preset = getCategoryPreset(params.categoryId);
  const count = Math.max(4, Math.min(20, Math.round(params.count ?? 10)));
  const topicPrompt = (params.topicPrompt || "").trim() || preset.defaultTopicPrompt;
  const language = (params.language || "English").trim() || "English";
  const requestedProvider: CategoryAiProvider = params.provider === "nvidia" ? "nvidia" : "gemini";
  const excludeHeadlines = params.excludeHeadlines;

  const runPrimary = () =>
    requestedProvider === "nvidia"
      ? generateWithNvidiaNim({ categoryId: params.categoryId, topicPrompt, count, language, excludeHeadlines })
      : generateWithGemini({ categoryId: params.categoryId, topicPrompt, count, language, excludeHeadlines });

  if (!params.allowFallback) {
    return runPrimary();
  }

  try {
    return await runPrimary();
  } catch (primaryErr) {
    const status = await getCategoryAiStatus();
    const fallbackProvider: CategoryAiProvider | null =
      requestedProvider === "gemini" && status.nvidiaConfigured
        ? "nvidia"
        : requestedProvider === "nvidia" && status.geminiConfigured
          ? "gemini"
          : null;
    if (!fallbackProvider) throw primaryErr;
    return fallbackProvider === "nvidia"
      ? generateWithNvidiaNim({ categoryId: params.categoryId, topicPrompt, count, language, excludeHeadlines })
      : generateWithGemini({ categoryId: params.categoryId, topicPrompt, count, language, excludeHeadlines });
  }
}
