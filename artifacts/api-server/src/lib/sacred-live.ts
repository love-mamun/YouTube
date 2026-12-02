export interface QuranSurahMeta {
  number: number;
  name: string;
  meaning: string;
  ayahs: number;
  revelation: "Makkah" | "Madinah";
}

export type QuranReciterId = "sudais" | "maher" | "alafasy";

export interface QuranReciterPreset {
  id: QuranReciterId;
  name: string;
  title: string;
  baseUrl: string;
  fallbackBaseUrl?: string;
}

export const QURAN_RECITERS: QuranReciterPreset[] = [
  {
    id: "sudais",
    name: "Sheikh Abdul Rahman Al-Sudais",
    title: "Imam of Masjid al-Haram, Makkah",
    baseUrl: "https://server11.mp3quran.net/sds",
    fallbackBaseUrl: "https://download.quranicaudio.com/quran/abdurrahmaan_as-sudays",
  },
  {
    id: "maher",
    name: "Sheikh Maher Al-Muaiqly",
    title: "Imam of Masjid al-Haram, Makkah",
    baseUrl: "https://server12.mp3quran.net/maher",
  },
  {
    id: "alafasy",
    name: "Sheikh Mishary Rashid Alafasy",
    title: "Grand Mosque Studio Recitation",
    baseUrl: "https://server8.mp3quran.net/afs",
  },
];

type RawSurahTuple = [number, string, string, number, "M" | "D"];

const RAW_SURAHS: RawSurahTuple[] = [
  [1, "Al-Fatihah", "The Opening", 7, "M"],
  [2, "Al-Baqarah", "The Cow", 286, "D"],
  [3, "Ali 'Imran", "Family of Imran", 200, "D"],
  [4, "An-Nisa", "The Women", 176, "D"],
  [5, "Al-Ma'idah", "The Table Spread", 120, "D"],
  [6, "Al-An'am", "The Cattle", 165, "M"],
  [7, "Al-A'raf", "The Heights", 206, "M"],
  [8, "Al-Anfal", "The Spoils of War", 75, "D"],
  [9, "At-Tawbah", "The Repentance", 129, "D"],
  [10, "Yunus", "Jonah", 109, "M"],
  [11, "Hud", "Hud", 123, "M"],
  [12, "Yusuf", "Joseph", 111, "M"],
  [13, "Ar-Ra'd", "The Thunder", 43, "D"],
  [14, "Ibrahim", "Abraham", 52, "M"],
  [15, "Al-Hijr", "The Rocky Tract", 99, "M"],
  [16, "An-Nahl", "The Bee", 128, "M"],
  [17, "Al-Isra", "The Night Journey", 111, "M"],
  [18, "Al-Kahf", "The Cave", 110, "M"],
  [19, "Maryam", "Mary", 98, "M"],
  [20, "Ta-Ha", "Ta-Ha", 135, "M"],
  [21, "Al-Anbiya", "The Prophets", 112, "M"],
  [22, "Al-Hajj", "The Pilgrimage", 78, "D"],
  [23, "Al-Mu'minun", "The Believers", 118, "M"],
  [24, "An-Nur", "The Light", 64, "D"],
  [25, "Al-Furqan", "The Criterion", 77, "M"],
  [26, "Ash-Shu'ara", "The Poets", 227, "M"],
  [27, "An-Naml", "The Ant", 93, "M"],
  [28, "Al-Qasas", "The Stories", 88, "M"],
  [29, "Al-'Ankabut", "The Spider", 69, "M"],
  [30, "Ar-Rum", "The Romans", 60, "M"],
  [31, "Luqman", "Luqman", 34, "M"],
  [32, "As-Sajdah", "The Prostration", 30, "M"],
  [33, "Al-Ahzab", "The Combined Forces", 73, "D"],
  [34, "Saba", "Sheba", 54, "M"],
  [35, "Fatir", "Originator", 45, "M"],
  [36, "Ya-Sin", "Ya Sin", 83, "M"],
  [37, "As-Saffat", "Those Drawn Up in Ranks", 182, "M"],
  [38, "Sad", "The Letter Sad", 88, "M"],
  [39, "Az-Zumar", "The Groups", 75, "M"],
  [40, "Ghafir", "The Forgiver", 85, "M"],
  [41, "Fussilat", "Explained in Detail", 54, "M"],
  [42, "Ash-Shuraa", "The Consultation", 53, "M"],
  [43, "Az-Zukhruf", "Ornaments of Gold", 89, "M"],
  [44, "Ad-Dukhan", "The Smoke", 59, "M"],
  [45, "Al-Jathiyah", "The Crouching", 37, "M"],
  [46, "Al-Ahqaf", "The Wind-Curved Sandhills", 35, "M"],
  [47, "Muhammad", "Muhammad", 38, "D"],
  [48, "Al-Fath", "The Victory", 29, "D"],
  [49, "Al-Hujurat", "The Rooms", 18, "D"],
  [50, "Qaf", "The Letter Qaf", 45, "M"],
  [51, "Adh-Dhariyat", "The Winnowing Winds", 60, "M"],
  [52, "At-Tur", "The Mount", 49, "M"],
  [53, "An-Najm", "The Star", 62, "M"],
  [54, "Al-Qamar", "The Moon", 55, "M"],
  [55, "Ar-Rahman", "The Beneficent", 78, "D"],
  [56, "Al-Waqi'ah", "The Inevitable", 96, "M"],
  [57, "Al-Hadid", "The Iron", 29, "D"],
  [58, "Al-Mujadila", "The Pleading Woman", 22, "D"],
  [59, "Al-Hashr", "The Exile", 24, "D"],
  [60, "Al-Mumtahanah", "She That Is Examined", 13, "D"],
  [61, "As-Saf", "The Ranks", 14, "D"],
  [62, "Al-Jumu'ah", "The Congregation", 11, "D"],
  [63, "Al-Munafiqun", "The Hypocrites", 11, "D"],
  [64, "At-Taghabun", "The Mutual Disillusion", 18, "D"],
  [65, "At-Talaq", "The Divorce", 12, "D"],
  [66, "At-Tahrim", "The Prohibition", 12, "D"],
  [67, "Al-Mulk", "The Sovereignty", 30, "M"],
  [68, "Al-Qalam", "The Pen", 52, "M"],
  [69, "Al-Haqqah", "The Reality", 52, "M"],
  [70, "Al-Ma'arij", "The Ascending Stairways", 44, "M"],
  [71, "Nuh", "Noah", 28, "M"],
  [72, "Al-Jinn", "The Jinn", 28, "M"],
  [73, "Al-Muzzammil", "The Enshrouded One", 20, "M"],
  [74, "Al-Muddaththir", "The Cloaked One", 56, "M"],
  [75, "Al-Qiyamah", "The Resurrection", 40, "M"],
  [76, "Al-Insan", "The Man", 31, "D"],
  [77, "Al-Mursalat", "The Emissaries", 50, "M"],
  [78, "An-Naba", "The Tidings", 40, "M"],
  [79, "An-Nazi'at", "Those Who Drag Forth", 46, "M"],
  [80, "'Abasa", "He Frowned", 42, "M"],
  [81, "At-Takwir", "The Overthrowing", 29, "M"],
  [82, "Al-Infitar", "The Cleaving", 19, "M"],
  [83, "Al-Mutaffifin", "The Defrauding", 36, "M"],
  [84, "Al-Inshiqaq", "The Sundering", 25, "M"],
  [85, "Al-Buruj", "The Mansions of the Stars", 22, "M"],
  [86, "At-Tariq", "The Nightcommer", 17, "M"],
  [87, "Al-A'la", "The Most High", 19, "M"],
  [88, "Al-Ghashiyah", "The Overwhelming", 26, "M"],
  [89, "Al-Fajr", "The Dawn", 30, "M"],
  [90, "Al-Balad", "The City", 20, "M"],
  [91, "Ash-Shams", "The Sun", 15, "M"],
  [92, "Al-Layl", "The Night", 21, "M"],
  [93, "Ad-Duhaa", "The Morning Hours", 11, "M"],
  [94, "Ash-Sharh", "The Relief", 8, "M"],
  [95, "At-Tin", "The Fig", 8, "M"],
  [96, "Al-'Alaq", "The Clot", 19, "M"],
  [97, "Al-Qadr", "The Power", 5, "M"],
  [98, "Al-Bayyinah", "The Clear Proof", 8, "D"],
  [99, "Az-Zalzalah", "The Earthquake", 8, "D"],
  [100, "Al-'Adiyat", "The Courser", 11, "M"],
  [101, "Al-Qari'ah", "The Calamity", 11, "M"],
  [102, "At-Takathur", "The Rivalry in World Increase", 8, "M"],
  [103, "Al-'Asr", "The Declining Day", 3, "M"],
  [104, "Al-Humazah", "The Traducer", 9, "M"],
  [105, "Al-Fil", "The Elephant", 5, "M"],
  [106, "Quraysh", "Quraysh", 4, "M"],
  [107, "Al-Ma'un", "The Small Kindnesses", 7, "M"],
  [108, "Al-Kawthar", "The Abundance", 3, "M"],
  [109, "Al-Kafirun", "The Disbelievers", 6, "M"],
  [110, "An-Nasr", "The Divine Support", 3, "D"],
  [111, "Al-Masad", "The Palm Fiber", 5, "M"],
  [112, "Al-Ikhlas", "The Sincerity", 4, "M"],
  [113, "Al-Falaq", "The Daybreak", 5, "M"],
  [114, "An-Nas", "Mankind", 6, "M"],
];

export const QURAN_SURAHS: QuranSurahMeta[] = RAW_SURAHS.map(
  ([number, name, meaning, ayahs, rev]) => ({
    number,
    name,
    meaning,
    ayahs,
    revelation: rev === "M" ? "Makkah" : "Madinah",
  })
);

export function getQuranSurah(surahNumber: number): QuranSurahMeta {
  const safe = Math.max(1, Math.min(114, Math.round(surahNumber || 1)));
  return QURAN_SURAHS[safe - 1];
}

export function getQuranReciter(id: unknown): QuranReciterPreset {
  if (id === "maher" || id === "alafasy" || id === "sudais") {
    return QURAN_RECITERS.find((r) => r.id === id) ?? QURAN_RECITERS[0];
  }
  return QURAN_RECITERS[0];
}

export function buildSurahAudioUrls(reciterId: QuranReciterId, surahNumber: number): {
  primaryUrl: string;
  fallbackUrl: string | null;
  paddedNumber: string;
} {
  const reciter = getQuranReciter(reciterId);
  const safe = Math.max(1, Math.min(114, Math.round(surahNumber || 1)));
  const paddedNumber = String(safe).padStart(3, "0");
  return {
    primaryUrl: `${reciter.baseUrl}/${paddedNumber}.mp3`,
    fallbackUrl: reciter.fallbackBaseUrl ? `${reciter.fallbackBaseUrl}/${paddedNumber}.mp3` : null,
    paddedNumber,
  };
}

export function getSurahQueueOrdered(startSurah = 1): QuranSurahMeta[] {
  const safeStart = Math.max(1, Math.min(114, Math.round(startSurah || 1)));
  const idx = safeStart - 1;
  return [...QURAN_SURAHS.slice(idx), ...QURAN_SURAHS.slice(0, idx)];
}

export function parseSurahQuery(query: string): number | null {
  const clean = query.trim().toLowerCase();
  if (!clean) return null;
  const num = Number(clean);
  if (Number.isInteger(num) && num >= 1 && num <= 114) {
    return num;
  }
  const normalized = clean.replace(/[^a-z0-9]/g, "");
  if (!normalized) return null;
  const found = QURAN_SURAHS.find((s) => {
    const n1 = s.name.toLowerCase().replace(/[^a-z0-9]/g, "");
    const n2 = s.meaning.toLowerCase().replace(/[^a-z0-9]/g, "");
    return n1 === normalized || n1.includes(normalized) || n2.includes(normalized);
  });
  return found ? found.number : null;
}

export type SacredCityId =
  | "makkah"
  | "madinah"
  | "dhaka"
  | "istanbul"
  | "london"
  | "new_york"
  | "jakarta";

export interface SacredCityCoords {
  id: SacredCityId;
  label: string;
  lat: number;
  lng: number;
  timeZone: string;
  fajrAngle: number;
  ishaFixedMins?: number;
  ishaAngle?: number;
}

export const SACRED_CITIES: SacredCityCoords[] = [
  {
    id: "makkah",
    label: "Makkah",
    lat: 21.4225,
    lng: 39.8262,
    timeZone: "Asia/Riyadh",
    fajrAngle: 18.5,
    ishaFixedMins: 90,
  },
  {
    id: "madinah",
    label: "Madinah",
    lat: 24.4672,
    lng: 39.6111,
    timeZone: "Asia/Riyadh",
    fajrAngle: 18.5,
    ishaFixedMins: 90,
  },
  {
    id: "dhaka",
    label: "Dhaka",
    lat: 23.8103,
    lng: 90.4125,
    timeZone: "Asia/Dhaka",
    fajrAngle: 18,
    ishaAngle: 18,
  },
  {
    id: "istanbul",
    label: "Istanbul",
    lat: 41.0082,
    lng: 28.9784,
    timeZone: "Europe/Istanbul",
    fajrAngle: 18,
    ishaAngle: 17,
  },
  {
    id: "london",
    label: "London",
    lat: 51.5074,
    lng: -0.1278,
    timeZone: "Europe/London",
    fajrAngle: 18,
    ishaAngle: 17,
  },
  {
    id: "new_york",
    label: "New York",
    lat: 40.7128,
    lng: -74.006,
    timeZone: "America/New_York",
    fajrAngle: 15,
    ishaAngle: 15,
  },
  {
    id: "jakarta",
    label: "Jakarta",
    lat: -6.2088,
    lng: 106.8456,
    timeZone: "Asia/Jakarta",
    fajrAngle: 20,
    ishaAngle: 18,
  },
];

export function getSacredCity(id: unknown): SacredCityCoords {
  return SACRED_CITIES.find((c) => c.id === id) ?? SACRED_CITIES[0];
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

function dsin(d: number): number {
  return Math.sin(d * DEG2RAD);
}
function dcos(d: number): number {
  return Math.cos(d * DEG2RAD);
}
function dtan(d: number): number {
  return Math.tan(d * DEG2RAD);
}
function darcsin(x: number): number {
  return Math.asin(Math.max(-1, Math.min(1, x))) * RAD2DEG;
}
function darccos(x: number): number {
  return Math.acos(Math.max(-1, Math.min(1, x))) * RAD2DEG;
}
function darctan2(y: number, x: number): number {
  return Math.atan2(y, x) * RAD2DEG;
}
function fixAngle(a: number): number {
  const res = a - 360 * Math.floor(a / 360);
  return res < 0 ? res + 360 : res;
}

function getTimeZoneOffsetHours(date: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const val = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
    const h = val("hour") === 24 ? 0 : val("hour");
    const utcEquivalent = Date.UTC(val("year"), val("month") - 1, val("day"), h, val("minute"), val("second"));
    return (utcEquivalent - date.getTime()) / 3_600_000;
  } catch {
    return 3;
  }
}

function getLocalDateParts(date: Date, timeZone: string): { year: number; month: number; day: number; secondsSinceMidnight: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const val = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  const hour = val("hour") === 24 ? 0 : val("hour");
  const minute = val("minute");
  const second = val("second");
  return {
    year: val("year"),
    month: val("month"),
    day: val("day"),
    secondsSinceMidnight: hour * 3600 + minute * 60 + second,
  };
}

function julianDate(year: number, month: number, day: number): number {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const a = Math.floor(y / 100);
  const b = 2 - a + Math.floor(a / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + b - 1524.5;
}

function computeSolarPosition(jd: number): { decl: number; eqTime: number } {
  const d = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * d);
  const q = fixAngle(280.459 + 0.98564736 * d);
  const l = fixAngle(q + 1.915 * dsin(g) + 0.02 * dsin(2 * g));
  const e = 23.439 - 0.00000036 * d;
  const ra = darctan2(dcos(e) * dsin(l), dcos(l)) / 15;
  const decl = darcsin(dsin(e) * dsin(l));
  const eqTime = q / 15 - (ra - 24 * Math.floor(ra / 24));
  const wrappedEq = eqTime > 12 ? eqTime - 24 : eqTime < -12 ? eqTime + 24 : eqTime;
  return { decl, eqTime: wrappedEq };
}

function computeDailyHours(city: SacredCityCoords, year: number, month: number, day: number, tzOffset: number) {
  const jd = julianDate(year, month, day) - city.lng / (15 * 24);
  const { decl, eqTime } = computeSolarPosition(jd + 0.5);
  const dhuhr = 12 + tzOffset - city.lng / 15 - eqTime;

  const sunAngleOffset = (angle: number): number => {
    const cosVal = (-dsin(angle) - dsin(city.lat) * dsin(decl)) / (dcos(city.lat) * dcos(decl));
    if (cosVal >= 1 || cosVal <= -1) return 6;
    return darccos(cosVal) / 15;
  };

  const sunrise = dhuhr - sunAngleOffset(0.833);
  const sunset = dhuhr + sunAngleOffset(0.833);
  const fajr = dhuhr - sunAngleOffset(city.fajrAngle);
  const isha = city.ishaFixedMins
    ? sunset + city.ishaFixedMins / 60
    : dhuhr + sunAngleOffset(city.ishaAngle ?? 18);

  const asrAlt = darctan2(1, 1 + dtan(Math.abs(city.lat - decl)));
  const asrCos = (dsin(asrAlt) - dsin(city.lat) * dsin(decl)) / (dcos(city.lat) * dcos(decl));
  const asrOffset = asrCos >= 1 || asrCos <= -1 ? 3.5 : darccos(asrCos) / 15;
  const asr = dhuhr + asrOffset;

  return { fajr, sunrise, dhuhr, asr, sunset, isha };
}

function formatFloatHour(hourVal: number, timeFormat: "12h" | "24h"): { text: string; secsSinceMidnight: number } {
  const wrapped = ((hourVal % 24) + 24) % 24;
  const totalMins = Math.round(wrapped * 60) % (24 * 60);
  const h24 = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  const secsSinceMidnight = h24 * 3600 + m * 60;
  if (timeFormat === "24h") {
    return {
      text: `${String(h24).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
      secsSinceMidnight,
    };
  }
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return {
    text: `${h12}:${String(m).padStart(2, "0")} ${period}`,
    secsSinceMidnight,
  };
}

function formatHmsCountdown(totalSecs: number): string {
  const safe = Math.max(0, Math.floor(totalSecs));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export interface PrayerTimeEntry {
  key: "fajr" | "sunrise" | "dhuhr" | "asr" | "maghrib" | "isha";
  label: string;
  timeText: string;
  secsSinceMidnight: number;
  isNext: boolean;
}

export interface SacredTimesSnapshot {
  cityLabel: string;
  timeZone: string;
  makkahTimeText: string;
  madinahTimeText: string;
  hijriDateText: string;
  gregorianDateText: string;
  prayers: PrayerTimeEntry[];
  nextPrayerLabel: string;
  nextPrayerTimeText: string;
  countdownText: string;
  nextPrayerBanner: string;
}

export function formatHijriDate(date: Date, timeZone = "Asia/Riyadh"): string {
  try {
    return new Intl.DateTimeFormat("en-US-u-ca-islamic-umalqura", {
      timeZone,
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(date);
  }
}

export function computeSacredTimesSnapshot(opts?: {
  cityId?: SacredCityId;
  date?: Date;
  timeFormat?: "12h" | "24h";
}): SacredTimesSnapshot {
  const city = getSacredCity(opts?.cityId ?? "makkah");
  const date = opts?.date ?? new Date();
  const timeFormat = opts?.timeFormat ?? "12h";

  const localParts = getLocalDateParts(date, city.timeZone);
  const tzOffset = getTimeZoneOffsetHours(date, city.timeZone);
  const rawHours = computeDailyHours(city, localParts.year, localParts.month, localParts.day, tzOffset);

  const fajrF = formatFloatHour(rawHours.fajr, timeFormat);
  const sunriseF = formatFloatHour(rawHours.sunrise, timeFormat);
  const dhuhrF = formatFloatHour(rawHours.dhuhr, timeFormat);
  const asrF = formatFloatHour(rawHours.asr, timeFormat);
  const maghribF = formatFloatHour(rawHours.sunset, timeFormat);
  const ishaF = formatFloatHour(rawHours.isha, timeFormat);

  const candidates: Array<Omit<PrayerTimeEntry, "isNext">> = [
    { key: "fajr", label: "Fajr", timeText: fajrF.text, secsSinceMidnight: fajrF.secsSinceMidnight },
    { key: "sunrise", label: "Sunrise", timeText: sunriseF.text, secsSinceMidnight: sunriseF.secsSinceMidnight },
    { key: "dhuhr", label: "Dhuhr", timeText: dhuhrF.text, secsSinceMidnight: dhuhrF.secsSinceMidnight },
    { key: "asr", label: "Asr", timeText: asrF.text, secsSinceMidnight: asrF.secsSinceMidnight },
    { key: "maghrib", label: "Maghrib", timeText: maghribF.text, secsSinceMidnight: maghribF.secsSinceMidnight },
    { key: "isha", label: "Isha", timeText: ishaF.text, secsSinceMidnight: ishaF.secsSinceMidnight },
  ];

  // Track the 5 obligatory prayers (skip Sunrise as next adhan target)
  const prayerOnly = candidates.filter((c) => c.key !== "sunrise");
  let nextCandidate = prayerOnly.find((c) => c.secsSinceMidnight > localParts.secondsSinceMidnight);
  let remainingSecs: number;

  if (nextCandidate) {
    remainingSecs = nextCandidate.secsSinceMidnight - localParts.secondsSinceMidnight;
  } else {
    nextCandidate = prayerOnly[0]; // Next day's Fajr
    remainingSecs = 86_400 - localParts.secondsSinceMidnight + nextCandidate.secsSinceMidnight;
  }

  const prayers: PrayerTimeEntry[] = candidates.map((c) => ({
    ...c,
    isNext: c.key === nextCandidate.key,
  }));

  const formatClock = (tz: string) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: timeFormat === "12h",
    })
      .format(date)
      .replace(/\u202f/g, " ");

  const gregorianDateText = new Intl.DateTimeFormat("en-US", {
    timeZone: city.timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);

  const hijriDateText = formatHijriDate(date, city.timeZone);
  const countdownText = formatHmsCountdown(remainingSecs);

  return {
    cityLabel: city.label,
    timeZone: city.timeZone,
    makkahTimeText: formatClock("Asia/Riyadh"),
    madinahTimeText: formatClock("Asia/Riyadh"),
    hijriDateText,
    gregorianDateText,
    prayers,
    nextPrayerLabel: nextCandidate.label,
    nextPrayerTimeText: nextCandidate.timeText,
    countdownText,
    nextPrayerBanner: `${city.label.toUpperCase()} NEXT ADHAN: ${nextCandidate.label.toUpperCase()} AT ${nextCandidate.timeText}  ·  IN ${countdownText}`,
  };
}

export const SACRED_REFLECTIONS: Array<{ kicker: string; headline: string; reference: string }> = [
  {
    kicker: "QURAN REFLECTION",
    headline: "Verily, in the remembrance of Allah do hearts find rest.",
    reference: "Surah Ar-Ra'd · 13:28",
  },
  {
    kicker: "HARAMAIN SANCTUARY",
    headline: "Indeed, with every hardship comes ease.",
    reference: "Surah Ash-Sharh · 94:6",
  },
  {
    kicker: "PEACE & MERCY",
    headline: "So remember Me; I will remember you. And be grateful to Me.",
    reference: "Surah Al-Baqarah · 2:152",
  },
  {
    kicker: "SUPPLICATION",
    headline: "My Lord, increase me in knowledge, peace, and steadfastness.",
    reference: "Surah Ta-Ha · 20:114",
  },
  {
    kicker: "NIGHT SERENITY",
    headline: "And He is with you wherever you are; Allah is Seeing of all you do.",
    reference: "Surah Al-Hadid · 57:4",
  },
];

export type SacredFeedSceneId = "makkah_haram" | "madinah_nabawi";

export interface SacredLiveFeedMeta {
  id: SacredFeedSceneId;
  city: "makkah" | "madinah";
  label: string;
  channelName: string;
  hlsUrl: string;
  proxyPath: string;
}

export const SACRED_LIVE_VIDEO_FEEDS: Record<SacredFeedSceneId, SacredLiveFeedMeta> = {
  makkah_haram: {
    id: "makkah_haram",
    city: "makkah",
    label: "Masjid al-Haram · Makkah Live",
    channelName: "Saudi Quran TV",
    hlsUrl: "https://cdn-globecast.akamaized.net/live/eds/saudi_quran/hls_roku/index.m3u8",
    proxyPath: "/api/live/sacred-hls/makkah/index.m3u8",
  },
  madinah_nabawi: {
    id: "madinah_nabawi",
    city: "madinah",
    label: "Al-Masjid an-Nabawi · Madinah Live",
    channelName: "Saudi Sunnah TV",
    hlsUrl: "https://cdn-globecast.akamaized.net/live/eds/saudi_sunnah/hls_roku/index.m3u8",
    proxyPath: "/api/live/sacred-hls/madinah/index.m3u8",
  },
};

export function resolveSacredLiveFeed(
  sceneVisual: string | undefined,
  sacredCityId?: SacredCityId,
  screenMode?: string
): SacredLiveFeedMeta | null {
  if (sceneVisual === "makkah_haram") {
    return SACRED_LIVE_VIDEO_FEEDS.makkah_haram;
  }
  if (sceneVisual === "madinah_nabawi") {
    return SACRED_LIVE_VIDEO_FEEDS.madinah_nabawi;
  }
  if (sceneVisual === "auto" && screenMode === "makkah_madinah") {
    return sacredCityId === "madinah"
      ? SACRED_LIVE_VIDEO_FEEDS.madinah_nabawi
      : SACRED_LIVE_VIDEO_FEEDS.makkah_haram;
  }
  return null;
}

