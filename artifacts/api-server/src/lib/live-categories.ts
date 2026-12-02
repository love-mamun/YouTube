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

export const LIVE_CATEGORY_PRESETS: LiveCategoryPreset[] = [
  {
    id: "education",
    name: "Education",
    focusLabel: "Facts, Science, History",
    screenMode: "category_cards",
    headline: "EDUCATION · 24/7 KNOWLEDGE FEED",
    tagline: "Curated Science, History & Breakthrough Learning Cards",
    recommendedTheme: "observatory",
    recommendedAmbientPreset: "warm_drone",
    defaultCardDurationSecs: 25,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Fascinating verified facts across science, history, and human knowledge",
    starterCards: [
      {
        id: "edu-1",
        kicker: "LEARNING SCIENCE",
        headline: "Spaced repetition doubles long-term memory retention",
        body: "Reviewing concepts at expanding intervals of 1, 3, 7, and 21 days strengthens synaptic pathways far more effectively than single-night cramming sessions.",
        takeaway: "TIP: Test yourself before re-reading notes to activate active recall.",
      },
      {
        id: "edu-2",
        kicker: "HUMAN ANATOMY",
        headline: "Your brain consumes nearly 20% of daily body energy",
        body: "Despite accounting for roughly 2% of adult body weight, the brain burns around 300 to 400 calories a day maintaining electrical signals across 86 billion neurons.",
        takeaway: "FACT: Hydration and steady sleep directly sustain neural speed.",
      },
      {
        id: "edu-3",
        kicker: "ANCIENT ENGINEERING",
        headline: "Roman marine concrete grows stronger in seawater",
        body: "Volcanic ash mixed with lime reacts with ocean water to crystallize mineral interlocking plates inside harbors that have endured for over 2,000 years.",
        takeaway: "INSIGHT: Modern chemists study Roman mixes for low-carbon cement.",
      },
      {
        id: "edu-4",
        kicker: "MATHEMATICS",
        headline: "Honeybees build hexagons because it minimizes wax",
        body: "Among shapes that tile a flat plane without gaps, a regular hexagon encloses the largest possible area with the shortest perimeter wall length.",
        takeaway: "CONCEPT: Nature solves optimization equations through geometry.",
      },
      {
        id: "edu-5",
        kicker: "LITERACY & LANGUAGE",
        headline: "The oldest known library catalog dates back 4,000 years",
        body: "Clay tablets unearthed in ancient Mesopotamia listed literary works by opening line and shelf basket so scribes could retrieve epics rapidly.",
        takeaway: "HISTORY: Organizing metadata began millennia before digital databases.",
      },
      {
        id: "edu-6",
        kicker: "PHYSICS ESSENTIALS",
        headline: "Sound travels over four times faster in water than air",
        body: "Tightly packed liquid molecules transfer mechanical vibrations at roughly 1,480 meters per second in ocean water versus 343 meters per second in dry air.",
        takeaway: "SCIENCE: Whales communicate across entire ocean basins using low frequencies.",
      },
    ],
  },
  {
    id: "gaming",
    name: "Gaming",
    focusLabel: "Gaming highlights, Trivia",
    screenMode: "category_cards",
    headline: "GAMING STUDIO · LORE & TRIVIA 24/7",
    tagline: "Iconic Milestones, Speedrun Tech & Pro Esports Facts",
    recommendedTheme: "violet_cosmos",
    recommendedAmbientPreset: "harmonic_chord",
    defaultCardDurationSecs: 22,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Classic video game history, speedrun mechanics, and esports trivia",
    starterCards: [
      {
        id: "gam-1",
        kicker: "ARCADE ORIGINS",
        headline: "Pac-Man ghost colors dictate distinct pursuit AI",
        body: "Blinky chases your exact tile, Pinky targets four tiles ahead, Inky flanks using Blinky's vector, and Clyde retreats whenever he gets too close.",
        takeaway: "DESIGN: Simple opposing rules create lifelike emergent tension.",
      },
      {
        id: "gam-2",
        kicker: "GAME ENGINE MATH",
        headline: "Quake III popularized a legendary inverse square root trick",
        body: "To light 3D polygons smoothly at high frame rates on 1999 CPUs, developers approximated vector normalization using a clever bit-level magic constant.",
        takeaway: "DEV TRIVIA: Frame-budget discipline birthed timeless algorithm craft.",
      },
      {
        id: "gam-3",
        kicker: "OPEN WORLD TECH",
        headline: "Level-of-detail meshes keep massive maps at 60 FPS",
        body: "Distant mountains automatically swap to simpler polygon silhouettes while nearby characters keep full textures, sparing GPU memory bandwidth.",
        takeaway: "PRO TIP: Optimize draw calls before chasing raw polygon counts.",
      },
      {
        id: "gam-4",
        kicker: "ESPORTS PRECISION",
        headline: "Top rhythm and fighting players react within 150 ms",
        body: "Muscle memory built around audio cues shaves tens of milliseconds off visual-only reaction times during frame-tight defensive parries.",
        takeaway: "SKILL: Audio feedback trains timing faster than visuals alone.",
      },
      {
        id: "gam-5",
        kicker: "SPEEDRUN HISTORY",
        headline: "Hardware frame rules shaped modern speedrun leaderboards",
        body: "Communities verify world records down to individual 60 Hz display frames, separating glitchless runs from any-percent memory exploits.",
        takeaway: "COMMUNITY: Shared category rules keep decades-old titles competitive.",
      },
      {
        id: "gam-6",
        kicker: "CONSOLE MILESTONE",
        headline: "Tetris became the first video game played in space",
        body: "In 1993, cosmonaut Aleksandr Serebrov packed a handheld console and Tetris cartridge aboard the Mir space station for 196 days in orbit.",
        takeaway: "RECORD: Minimalist puzzle mechanics outlast hardware generations.",
      },
    ],
  },
  {
    id: "music",
    name: "Music",
    focusLabel: "Original Lo-Fi, Ambient",
    screenMode: "category_cards",
    headline: "ORIGINAL LO-FI & AMBIENT RADIO",
    tagline: "Continuous Chill Soundscapes, Harmony & Theory Notes",
    recommendedTheme: "obsidian",
    recommendedAmbientPreset: "warm_drone",
    defaultCardDurationSecs: 30,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Soothing Lo-Fi listening notes, harmonic progressions, and calm atmosphere",
    starterCards: [
      {
        id: "mus-1",
        kicker: "LO-FI ATMOSPHERE",
        headline: "Major seventh chords give chill beats their warm nostalgia",
        body: "Layering the seventh scale degree softly beside the root adds gentle bittersweet tension without needing fast tempo or heavy percussion.",
        takeaway: "NOW STREAMING: Slow harmonic sustain engineered for zero listener fatigue.",
      },
      {
        id: "mus-2",
        kicker: "ACOUSTIC SCIENCE",
        headline: "Low-pass filtering smooths harsh upper frequencies",
        body: "Rolling off brittle highs above 3 kHz mimics warm analog tape playback, making study playlists easy on the ears for hours on end.",
        takeaway: "SOUND CHECK: Subtle tape warmth lets speech and study stay clear.",
      },
      {
        id: "mus-3",
        kicker: "RHYTHM & GROOVE",
        headline: "Micro-timing swing breathes life into drum loops",
        body: "Shifting snare hits and hi-hats just 10 to 20 milliseconds off the rigid grid creates the relaxed human pocket prized in midnight beats.",
        takeaway: "GROOVE NOTE: 72 to 86 BPM aligns naturally with calm breathing.",
      },
      {
        id: "mus-4",
        kicker: "MODAL HARMONY",
        headline: "Dorian mode balances upbeat drive with mellow focus",
        body: "By raising the sixth note of a natural minor scale, composers craft reflective tracks that feel hopeful rather than overly somber.",
        takeaway: "CHORD RECIPE: Alternate minor 9th and major 7th voicings gently.",
      },
      {
        id: "mus-5",
        kicker: "STUDIO FOCUS",
        headline: "Pink noise blends naturally with room acoustics",
        body: "Equal energy per octave softens sudden background distractions in cafes or bedrooms, keeping concentration uninterrupted.",
        takeaway: "TIP: Switch ambient preset to Soft Rain for pink-filtered textures.",
      },
    ],
  },
  {
    id: "nature",
    name: "Nature",
    focusLabel: "Rain, Ocean, Forest",
    screenMode: "category_cards",
    headline: "NATURE SANCTUARY · 24/7 EARTH",
    tagline: "Rainstorms, Deep Oceans & Ancient Forest Ecosystems",
    recommendedTheme: "emerald",
    recommendedAmbientPreset: "soft_rain",
    defaultCardDurationSecs: 30,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Calming nature insights on rain acoustics, ocean currents, and forests",
    starterCards: [
      {
        id: "nat-1",
        kicker: "FOREST ECOLOGY",
        headline: "Underground fungi link forest trees into a shared network",
        body: "Mycorrhizal filaments exchange carbon, water, and defense warnings between towering canopy elders and shaded saplings across the forest floor.",
        takeaway: "ECOSYSTEM: Old-growth forests support young trees through soil networks.",
      },
      {
        id: "nat-2",
        kicker: "RAIN CHEMISTRY",
        headline: "Petrichor is the earthy scent released when rain hits dry soil",
        body: "Microscopic air bubbles trap plant oils and geosmin inside raindrops, bursting upward as a crisp aromatic mist when storms begin.",
        takeaway: "BREATHE: Natural rain acoustics lower cortisol and ease mental tension.",
      },
      {
        id: "nat-3",
        kicker: "DEEP OCEAN",
        headline: "Phytoplankton generate over half of Earth's oxygen",
        body: "Drifting through sunlit surface waters, microscopic marine algae absorb massive quantities of carbon dioxide and power entire ocean food webs.",
        takeaway: "BLUE PLANET: Healthy oceans regulate climate on a planetary scale.",
      },
      {
        id: "nat-4",
        kicker: "MOUNTAIN HYDROLOGY",
        headline: "Cloud forests comb drinking water straight from mist",
        body: "High-altitude mosses and fern canopies capture drifting fog droplets, releasing cool, crystal-clear streams steadily even during dry seasons.",
        takeaway: "PRESERVATION: A single mountain watershed sustains millions downstream.",
      },
      {
        id: "nat-5",
        kicker: "COASTAL GUARDIANS",
        headline: "Mangrove roots calm storm waves and shelter young marine life",
        body: "Tangled salt-tolerant roots trap sediment and reduce wave energy by up to 60%, protecting tropical shorelines around the globe.",
        takeaway: "SUNDARBANS NOTE: Tidal forests rank among Earth's richest carbon sinks.",
      },
    ],
  },
  {
    id: "space",
    name: "Space",
    focusLabel: "Galaxy, Planets, Astronomy",
    screenMode: "category_cards",
    headline: "DEEP SPACE OBSERVATORY · 24/7",
    tagline: "Galaxies, Exoplanets, Nebula Physics & Cosmic Telemetry",
    recommendedTheme: "violet_cosmos",
    recommendedAmbientPreset: "harmonic_chord",
    defaultCardDurationSecs: 26,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Astronomy, exoplanets, black holes, and James Webb space discoveries",
    starterCards: [
      {
        id: "spc-1",
        kicker: "DEEP FIELD ASTRONOMY",
        headline: "Over 100 billion galaxies populate the observable universe",
        body: "Every pinprick in deep infrared space telescope surveys spans a galaxy holding billions of stars, planets, and swirling interstellar nebulae.",
        takeaway: "SCALE: Light from the farthest imaged galaxies traveled over 13 billion years.",
      },
      {
        id: "spc-2",
        kicker: "SOLAR SYSTEM",
        headline: "A single day on Venus lasts longer than its entire year",
        body: "Venus spins backward so slowly that 243 Earth days pass between two sunrises, while its orbit around the Sun takes only 225 Earth days.",
        takeaway: "ORBIT FACT: Dense carbon clouds trap extreme greenhouse heat.",
      },
      {
        id: "spc-3",
        kicker: "NEUTRON STARS",
        headline: "One teaspoon of neutron star weighs roughly a billion tons",
        body: "Formed after massive supernovae crush protons and electrons together, neutron stars pack solar masses into spheres no wider than a city.",
        takeaway: "COSMOS: Rapidly spinning pulsars keep time better than most clocks.",
      },
      {
        id: "spc-4",
        kicker: "EXOPLANET HUNT",
        headline: "Astronomers have confirmed more than 5,700 exoplanets",
        body: "By measuring microscopic dips in starlight when planets transit across distant suns, telescopes infer atmospheres, clouds, and temperatures.",
        takeaway: "DISCOVERY: Infrared spectroscopy detects water vapor across light-years.",
      },
      {
        id: "spc-5",
        kicker: "VOYAGER LEGACY",
        headline: "Voyager 1 cruises through interstellar space over 24B km away",
        body: "Launched in 1977, the probe's radio whispers still cross the solar system in 22+ hours at the speed of light to reach Earth dishes.",
        takeaway: "MILESTONE: Human instruments continue sampling plasma beyond the heliosphere.",
      },
    ],
  },
  {
    id: "news",
    name: "News",
    focusLabel: "Verified News Updates",
    screenMode: "category_cards",
    headline: "VERIFIED GLOBAL BRIEF · 24/7",
    tagline: "Structured Science, Climate, Economy & Tech Bulletin Cards",
    recommendedTheme: "observatory",
    recommendedAmbientPreset: "warm_drone",
    defaultCardDurationSecs: 25,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Clear factual global news digests across technology, science, climate, and economy",
    starterCards: [
      {
        id: "nws-1",
        kicker: "CLEAN ENERGY DESK",
        headline: "Grid-scale battery installations set global capacity records",
        body: "Utility operators are pairing solar farms with multi-hour lithium iron phosphate storage to stabilize evening peak demand without fossil peaker plants.",
        takeaway: "KEY METRIC: Falling cell costs keep utility solar + storage competitive.",
      },
      {
        id: "nws-2",
        kicker: "ORBITAL INFRASTRUCTURE",
        headline: "High-throughput satellites expand rural broadband reach",
        body: "Low-Earth-orbit constellations increasingly deliver sub-50ms connectivity to maritime vessels, remote schools, and emergency disaster zones.",
        takeaway: "BRIEFING: Direct-to-device emergency messaging trials scale worldwide.",
      },
      {
        id: "nws-3",
        kicker: "BIOMEDICAL RESEARCH",
        headline: "Precision protein folding accelerates vaccine target design",
        body: "Structural biology labs combine cryo-electron microscopy with neural predictors to map viral binding pockets in days rather than years.",
        takeaway: "VERIFICATION: Refresh deck via Gemini for fresh topic briefings anytime.",
      },
      {
        id: "nws-4",
        kicker: "SEMICONDUCTOR SUPPLY",
        headline: "Chipmakers shift investment toward advanced 3D packaging",
        body: "Stacking memory directly beside compute chiplets cuts data movement energy per token inside next-generation servers and laptops.",
        takeaway: "TREND: Interconnect bandwidth now drives real-world efficiency gains.",
      },
      {
        id: "nws-5",
        kicker: "AVIATION & TRANSPORT",
        headline: "Port electrification corridors cut harbor diesel emissions",
        body: "Major shipping hubs are installing high-voltage shore power berths so container vessels shut down auxiliary engines while loading cargo.",
        takeaway: "SUMMARY: Cleaner coastal logistics lower particulate haze in port cities.",
      },
    ],
  },
  {
    id: "technology",
    name: "Technology",
    focusLabel: "AI, Coding, Tech Facts",
    screenMode: "category_cards",
    headline: "TECH & AI DISPATCH · 24/7 LIVE",
    tagline: "Software Engineering, AI Systems & Computing Architecture",
    recommendedTheme: "obsidian",
    recommendedAmbientPreset: "warm_drone",
    defaultCardDurationSecs: 24,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Modern AI engineering, TypeScript/systems architecture, and computer science facts",
    starterCards: [
      {
        id: "tec-1",
        kicker: "SYSTEMS ARCHITECTURE",
        headline: "Streaming pipelines process gigabytes inside megabytes of RAM",
        body: "By piping chunks straight from socket to encoder with strict backpressure bounds, lean media servers stay stable on 512 MB cloud containers.",
        takeaway: "RULE OF THUMB: Never buffer a whole video in memory when a pipe will do.",
      },
      {
        id: "tec-2",
        kicker: "AI ENGINEERING",
        headline: "Structured JSON schemas turn LLMs into reliable APIs",
        body: "Enforcing typed output schemas eliminates fragile regex parsing and guarantees UI cards receive clean titles, options, and labels.",
        takeaway: "PATTERN: Validate model responses at system boundaries every time.",
      },
      {
        id: "tec-3",
        kicker: "DATABASES",
        headline: "Composite B-Tree indexes speed multi-column filters 100x",
        body: "Ordering index keys cleanly from equality filters toward range sorts lets PostgreSQL skip full-table scans on live dashboards.",
        takeaway: "SQL TIP: Run EXPLAIN ANALYZE before adding redundant single-column indexes.",
      },
      {
        id: "tec-4",
        kicker: "COMPUTING HISTORY",
        headline: "Grace Hopper championed human-readable compilers in 1952",
        body: "Before COBOL and symbolic translators, programmers hand-coded octal machine numbers—compilers unlocked software engineering for everyone.",
        takeaway: "LEGACY: Clear abstractions multiply human engineering leverage.",
      },
      {
        id: "tec-5",
        kicker: "LOW-BANDWIDTH VIDEO",
        headline: "Still-image keyframe tuning slashes livestream bandwidth 8x",
        body: "When screen layouts update text smoothly once per second, x264 stillimage mode sends crisp 720p frames at roughly 300 kbps.",
        takeaway: "STREAM STATS: ~2.8 MB per minute keeps 24/7 channels remarkably light.",
      },
    ],
  },
  {
    id: "quiz",
    name: "Quiz",
    focusLabel: "MCQ, IQ, Riddles",
    screenMode: "quiz",
    headline: "LIVE QUIZ ARENA · MCQ & IQ 24/7",
    tagline: "Timed 4-Option Challenges, Live Countdown & Answer Reveal",
    recommendedTheme: "observatory",
    recommendedAmbientPreset: "harmonic_chord",
    defaultCardDurationSecs: 20,
    defaultRevealDurationSecs: 7,
    defaultTopicPrompt: "Engaging general knowledge MCQs, logic IQ puzzles, science & tech trivia",
    starterCards: [
      {
        id: "qiz-1",
        kicker: "SCIENCE MCQ",
        headline: "Which planet rotates on its side at nearly 98 degrees axial tilt?",
        body: "Think about which ice giant appears to roll along its orbital path around the Sun.",
        takeaway: "Uranus has an extreme ~98 degree axial tilt, causing 42-year polar seasons.",
        options: ["Neptune", "Uranus", "Saturn", "Mars"],
        correctIndex: 1,
      },
      {
        id: "qiz-2",
        kicker: "IQ & PATTERN",
        headline: "Complete the sequence: 2, 6, 12, 20, 30, __ ?",
        body: "Look closely at the differences added between each consecutive number.",
        takeaway: "Differences increase by +2 each step (+4, +6, +8, +10, +12 -> 42).",
        options: ["38", "40", "42", "44"],
        correctIndex: 2,
      },
      {
        id: "qiz-3",
        kicker: "TECH TRIVIA",
        headline: "Which HTTP status code indicates an unauthenticated request?",
        body: "Distinguish missing login credentials from authenticated permission denial.",
        takeaway: "401 Unauthorized means authentication is required; 403 means forbidden.",
        options: ["400 Bad Request", "401 Unauthorized", "403 Forbidden", "404 Not Found"],
        correctIndex: 1,
      },
      {
        id: "qiz-4",
        kicker: "LOGIC RIDDLE",
        headline: "I speak without a mouth and hear without ears. What am I?",
        body: "Think of an everyday physical phenomenon in valleys, caves, and halls.",
        takeaway: "An echo bounces sound waves back across open space without speech organs.",
        options: ["A Shadow", "An Echo", "Wind", "A Compass"],
        correctIndex: 1,
      },
      {
        id: "qiz-5",
        kicker: "GEOGRAPHY MCQ",
        headline: "Which river carries the largest volume of water on Earth?",
        body: "Compare total discharge volume entering the ocean rather than length alone.",
        takeaway: "The Amazon River discharges roughly 20% of all river water entering oceans.",
        options: ["Nile River", "Yangtze River", "Amazon River", "Congo River"],
        correctIndex: 2,
      },
      {
        id: "qiz-6",
        kicker: "WORLD HISTORY",
        headline: "In which year did humanity first land astronauts on the Moon?",
        body: "Recall the Apollo 11 mission milestone at Tranquility Base.",
        takeaway: "Apollo 11 landed on July 20, 1969, with Neil Armstrong and Buzz Aldrin.",
        options: ["1965", "1969", "1972", "1975"],
        correctIndex: 1,
      },
      {
        id: "qiz-7",
        kicker: "COMPUTING IQ",
        headline: "How many distinct values can be represented by a single 8-bit byte?",
        body: "Calculate 2 raised to the power of 8 bits.",
        takeaway: "2^8 = 256 possible values, spanning 0 through 255 in unsigned binary.",
        options: ["64", "128", "256", "512"],
        correctIndex: 2,
      },
      {
        id: "qiz-8",
        kicker: "BIOLOGY & NATURE",
        headline: "Which gas makes up roughly 78% of Earth's dry atmosphere?",
        body: "Remember oxygen is near 21%, leaving one dominant inert atmospheric gas.",
        takeaway: "Nitrogen accounts for ~78.08% of dry air near sea level.",
        options: ["Oxygen", "Carbon Dioxide", "Nitrogen", "Argon"],
        correctIndex: 2,
      },
    ],
  },
  {
    id: "productivity",
    name: "Productivity",
    focusLabel: "Pomodoro, Study Timer",
    screenMode: "pomodoro",
    headline: "24/7 FOCUS STUDY · POMODORO LIVE",
    tagline: "Deep Work Cycles, Break Timer & Rotating Study Quotes",
    recommendedTheme: "obsidian",
    recommendedAmbientPreset: "soft_rain",
    defaultCardDurationSecs: 45,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Motivating deep-focus study quotes and distraction-free habits",
    starterCards: [
      {
        id: "prd-1",
        kicker: "DEEP WORK",
        headline: "Protect this 25-minute window like an unbreakable appointment.",
        body: "Single-tasking on one concrete deliverable eliminates costly context switching.",
        takeaway: "Keep tabs closed until the short break bell chimes.",
      },
      {
        id: "prd-2",
        kicker: "MOMENTUM",
        headline: "Small daily progress builds extraordinary long-term mastery.",
        body: "Four calm focus blocks a day compound into hundreds of skilled hours yearly.",
        takeaway: "Start the hardest five minutes first—clarity follows motion.",
      },
      {
        id: "prd-3",
        kicker: "RECOVERY",
        headline: "Rest intentionally so your next focus cycle starts sharp.",
        body: "Step away from screens, stretch, and hydrate during your 5-minute breaks.",
        takeaway: "Avoid doom-scrolling during short breaks to keep attention fresh.",
      },
      {
        id: "prd-4",
        kicker: "CONSISTENCY",
        headline: "Consistency beats intensity when you show up every session.",
        body: "A steady routine outlasts bursts of burnout every single week.",
        takeaway: "Mark each completed round and celebrate sustainable habits.",
      },
    ],
  },
  {
    id: "finance",
    name: "Finance",
    focusLabel: "Financial Education",
    screenMode: "category_cards",
    headline: "FINANCIAL LITERACY · 24/7 ACADEMY",
    tagline: "Compounding, Budgeting, Risk Hygiene & Wealth Basics",
    recommendedTheme: "amber_archive",
    recommendedAmbientPreset: "warm_drone",
    defaultCardDurationSecs: 26,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Practical personal finance fundamentals, compounding math, and risk awareness",
    starterCards: [
      {
        id: "fin-1",
        kicker: "COMPOUNDING MATH",
        headline: "The Rule of 72 estimates how fast savings double",
        body: "Divide 72 by an annual return percentage to estimate doubling years: at 8% annualized growth, money doubles roughly every 9 years.",
        takeaway: "PRINCIPLE: Starting 10 years earlier often outweighs saving double later.",
      },
      {
        id: "fin-2",
        kicker: "EMERGENCY BUFFER",
        headline: "Liquid cash reserves prevent forced selling in downturns",
        body: "Keeping 3 to 6 months of core living expenses in accessible savings protects long-term investments from unexpected bills or job transitions.",
        takeaway: "HABIT: Automate emergency transfers the same morning income arrives.",
      },
      {
        id: "fin-3",
        kicker: "DEBT STRATEGY",
        headline: "High-APR revolving debt compounds against your wealth",
        body: "Paying off an 18% credit card balance delivers an immediate, risk-free 18% return that almost no market asset guarantees.",
        takeaway: "PRIORITY: Clear high-interest debt before chasing speculative assets.",
      },
      {
        id: "fin-4",
        kicker: "DIVERSIFICATION",
        headline: "Broad index funds spread risk across hundreds of firms",
        body: "Owning a low-fee basket across sectors reduces the danger that any single company's collapse derails decades of steady contributions.",
        takeaway: "COSTS MATTER: Low annual expense ratios compound in your favor.",
      },
      {
        id: "fin-5",
        kicker: "INFLATION AWARENESS",
        headline: "Purchasing power shrinks silently when yields trail inflation",
        body: "Evaluating investments in real, inflation-adjusted terms reveals whether savings are actually growing your future freedom.",
        takeaway: "NOTE: Educational content only—verify tax and local rules carefully.",
      },
    ],
  },
  {
    id: "history",
    name: "History",
    focusLabel: "Historical Facts",
    screenMode: "category_cards",
    headline: "WORLD HISTORY CHRONICLE · 24/7",
    tagline: "Civilizations, Trade Routes, Inventions & Turning Points",
    recommendedTheme: "amber_archive",
    recommendedAmbientPreset: "warm_drone",
    defaultCardDurationSecs: 26,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Verifiable historical events, ancient civilizations, and scientific turning points",
    starterCards: [
      {
        id: "his-1",
        kicker: "ANCIENT TRADE",
        headline: "Silk Road caravans carried paper, spices, astronomy, and glass",
        body: "Linking Chang'an to the Mediterranean across thousands of miles, oasis cities exchanged scholarly manuscripts alongside silk and metals.",
        takeaway: "TIMELINE: Overland trade networks reshaped Eurasia for over 1,500 years.",
      },
      {
        id: "his-2",
        kicker: "GOLDEN AGE OF SCIENCE",
        headline: "Baghdad's House of Wisdom translated & expanded world science",
        body: "In the 9th century, scholars including Al-Khwarizmi systematized algebra and astronomical tables that reshaped mathematics globally.",
        takeaway: "ORIGIN: The modern word 'algorithm' traces back to Al-Khwarizmi's name.",
      },
      {
        id: "his-3",
        kicker: "PRINTING REVOLUTION",
        headline: "Movable type slashed book production time by orders of magnitude",
        body: "Within fifty years of Gutenberg's 1440s press, millions of printed books circulated across Europe, accelerating literacy and scientific peer review.",
        takeaway: "TURNING POINT: Shared written diagrams prevented discoveries from dying out.",
      },
      {
        id: "his-4",
        kicker: "BENGAL MARITIME HERITAGE",
        headline: "Historic muslin weavers spun ultra-fine cotton coveted worldwide",
        body: "Artisans along the Meghna and Shitalakshya rivers crafted lightweight handloom textiles exported from Sonargaon across Asia and Europe.",
        takeaway: "CRAFT: Humidity along river deltas kept delicate threads unbroken.",
      },
      {
        id: "his-5",
        kicker: "NAVIGATION HISTORY",
        headline: "Marine chronometers finally solved longitude at sea in the 1700s",
        body: "John Harrison's precision sea clocks held accurate home-port time across tossing waves, ending centuries of perilous ocean dead-reckoning.",
        takeaway: "IMPACT: Safe transoceanic navigation reshaped global cartography.",
      },
    ],
  },
  {
    id: "relaxation",
    name: "Relaxation",
    focusLabel: "Aquarium, Underwater",
    screenMode: "category_cards",
    headline: "UNDERWATER SANCTUARY · 24/7 CALM",
    tagline: "Quiet Coral Reefs, Breath Pacing & Deep-Sea Tranquility",
    recommendedTheme: "emerald",
    recommendedAmbientPreset: "soft_rain",
    defaultCardDurationSecs: 32,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Peaceful underwater aquarium meditations, ocean stillness, and breath reminders",
    starterCards: [
      {
        id: "rel-1",
        kicker: "BREATH PACE · 4-4-6",
        headline: "Inhale smoothly for 4 seconds, pause, exhale slowly for 6",
        body: "Extending your exhale gently signals the vagus nerve to slow heart rate and settle racing thoughts into effortless calm.",
        takeaway: "UNDERWATER QUIET: Let background tension drift away with each slow breath.",
      },
      {
        id: "rel-2",
        kicker: "CORAL SANCTUARY",
        headline: "Sunbeams filter softly through turquoise reef shallows",
        body: "Schools of anthias weave through swaying sea fans while gentle currents carry warm oxygenated water across living limestone gardens.",
        takeaway: "STILLNESS: Rest your eyes away from harsh notifications for a full minute.",
      },
      {
        id: "rel-3",
        kicker: "TWILIGHT ZONE",
        headline: "Bioluminescent drifters glow faintly in peaceful dark waters",
        body: "Below 200 meters, ocean storms vanish completely into quiet currents illuminated only by soft sapphire flashes of deep-sea life.",
        takeaway: "NIGHT MODE: Ideal low-glare backdrop for late reading or unwinding.",
      },
      {
        id: "rel-4",
        kicker: "KELP CATHEDRAL",
        headline: "Giant kelp forests sway in slow rhythmic ocean swells",
        body: "Rising dozens of feet toward filtered sunlight, golden kelp canopies shelter sea otters and shimmering schools in tranquil shelter.",
        takeaway: "CALM AUDIO: Pair with Soft Filtered Rain or Celestial Harmonic Pad.",
      },
      {
        id: "rel-5",
        kicker: "POSTURE CHECK",
        headline: "Unclench your jaw and let both shoulders drop smoothly",
        body: "Notice any subtle tension around your neck or hands—exhale completely and soften your gaze before returning to rest.",
        takeaway: "SLEEP & STUDY: Steady low-contrast blues preserve night vision.",
      },
    ],
  },
  {
    id: "geography",
    name: "Geography",
    focusLabel: "Country Facts, World Map",
    screenMode: "category_cards",
    headline: "WORLD ATLAS & GEOGRAPHY · 24/7",
    tagline: "Countries, Capitals, Rivers, Tectonics & Global Landmarks",
    recommendedTheme: "observatory",
    recommendedAmbientPreset: "warm_drone",
    defaultCardDurationSecs: 25,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "World countries, physical geography, rivers, borders, and time zone wonders",
    starterCards: [
      {
        id: "geo-1",
        kicker: "WORLD ATLAS",
        headline: "Bangladesh anchors the largest river delta on the planet",
        body: "Where the Ganges, Brahmaputra, and Meghna converge into the Bay of Bengal, fertile alluvial plains span more than 100,000 square kilometers.",
        takeaway: "LOCATION: Dhaka sits near the center of this vibrant riverine network.",
      },
      {
        id: "geo-2",
        kicker: "TIME ZONES",
        headline: "China spans five geographic longitudes under one time zone",
        body: "Although the country stretches nearly 5,000 kilometers east to west, official clocks everywhere follow Beijing Standard Time (UTC+8).",
        takeaway: "CONTRAST: France holds the most total time zones (12) via overseas territories.",
      },
      {
        id: "geo-3",
        kicker: "TECTONICS",
        headline: "The Himalayan range continues rising millimeters every year",
        body: "As the Indian tectonic plate drives slowly northward under Eurasia, seismic uplift pushes Everest and surrounding peaks slightly higher each decade.",
        takeaway: "GEOLOGY: Marine fossils appear high on Himalayan limestone ridges.",
      },
      {
        id: "geo-4",
        kicker: "COUNTRIES & BORDERS",
        headline: "Lesotho is completely surrounded inside a single nation",
        body: "Tucked high inside the Maloti mountains of southern Africa, Lesotho sits entirely enclaved within South Africa at over 1,000 meters elevation.",
        takeaway: "FACT: Only three independent states globally are complete single-country enclaves.",
      },
      {
        id: "geo-5",
        kicker: "OCEAN STRAITS",
        headline: "Nearly a third of global sea trade transits the Strait of Malacca",
        body: "Separating the Malay Peninsula from Sumatra, this 800-kilometer waterway links Indian Ocean shipping routes directly to the Pacific.",
        takeaway: "MAP FOCUS: Narrow maritime chokepoints shape global logistics.",
      },
    ],
  },
  {
    id: "science",
    name: "Science",
    focusLabel: "Experiments, Discoveries",
    screenMode: "category_cards",
    headline: "SCIENCE LAB · DISCOVERIES 24/7",
    tagline: "Physics, Chemistry, Biology & Landmark Experiments",
    recommendedTheme: "emerald",
    recommendedAmbientPreset: "harmonic_chord",
    defaultCardDurationSecs: 25,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Classic science experiments, Nobel breakthroughs, chemistry, and physics laws",
    starterCards: [
      {
        id: "sci-1",
        kicker: "NOBEL PHYSICS",
        headline: "LIGO detects spacetime ripples smaller than a proton's width",
        body: "4-kilometer laser interferometers measure gravitational waves unleashed when distant black holes spiral together over a billion light-years away.",
        takeaway: "DISCOVERY: Astronomy can now 'hear' cosmic collisions alongside light.",
      },
      {
        id: "sci-2",
        kicker: "BIOLOGY",
        headline: "CRISPR began as a natural bacterial immune defense",
        body: "Microbes store snippets of past viral DNA inside genetic memory banks so Cas enzymes can slice matching invaders if they return.",
        takeaway: "BREAKTHROUGH: Studying humble microbes revolutionized genetic medicine.",
      },
      {
        id: "sci-3",
        kicker: "THERMODYNAMICS",
        headline: "Water boils below 70°C at Mount Everest's summit",
        body: "Because atmospheric air pressure drops sharply at 8,848 meters altitude, water vapor molecules escape into gas with much less heat energy.",
        takeaway: "EXPERIMENT: Pressure dictates phase changes just as much as temperature.",
      },
      {
        id: "sci-4",
        kicker: "MATERIALS SCIENCE",
        headline: "Graphene is a single atom thick yet stronger than steel",
        body: "Carbon atoms bonded in a flat hexagonal honeycomb conduct heat and electricity effortlessly across two-dimensional crystal sheets.",
        takeaway: "LAB NOTE: First isolated using simple adhesive tape on graphite flakes.",
      },
      {
        id: "sci-5",
        kicker: "OPTICS & LIGHT",
        headline: "Sunlight takes just 8 minutes and 20 seconds to reach Earth",
        body: "Photons race across 150 million kilometers of vacuum at 299,792 km per second, though energy bounced inside the Sun's core for millennia first.",
        takeaway: "FACT: Looking at distant stars is always looking back through cosmic time.",
      },
    ],
  },
  {
    id: "creativity",
    name: "Creativity",
    focusLabel: "Digital Art, Animation",
    screenMode: "category_cards",
    headline: "CREATIVE ATELIER · ART & MOTION 24/7",
    tagline: "Color Theory, Composition, 3D Lighting & Animation Craft",
    recommendedTheme: "violet_cosmos",
    recommendedAmbientPreset: "harmonic_chord",
    defaultCardDurationSecs: 26,
    defaultRevealDurationSecs: 0,
    defaultTopicPrompt: "Digital illustration, animation principles, typography, and color composition",
    starterCards: [
      {
        id: "cre-1",
        kicker: "COLOR COMPOSITION",
        headline: "The 60-30-10 rule anchors visual clarity across every canvas",
        body: "Dedicate 60% to calm dominant space, 30% to supporting tones, and reserve 10% for bold accent highlights where the viewer's eye should land.",
        takeaway: "STUDIO TIP: Test compositions in grayscale first to verify value contrast.",
      },
      {
        id: "cre-2",
        kicker: "ANIMATION CRAFT",
        headline: "Anticipation sells weight before a single frame moves forward",
        body: "A brief backward coil or subtle pause right before a jump signals momentum cleanly to the human eye even at simple frame rates.",
        takeaway: "PRINCIPLES: Ease-in and ease-out curves separate natural motion from stiff shifts.",
      },
      {
        id: "cre-3",
        kicker: "LIGHTING & DEPTH",
        headline: "Rim light cleanly separates foreground figures from dark backdrops",
        body: "Tracing a thin high-contrast edge opposite your main key light creates instant three-dimensional separation without adding visual clutter.",
        takeaway: "SCENE SETUP: Pair warm key illumination against cool ambient fill shadows.",
      },
      {
        id: "cre-4",
        kicker: "TYPOGRAPHY DESIGN",
        headline: "Scale contrast beats font variety on broadcast graphics",
        body: "Locking one display face with a readable body face and tabular monospace numbers keeps viewers focused on the message rather than font chaos.",
        takeaway: "READABILITY: Keep on-screen slide headlines crisp and balanced.",
      },
      {
        id: "cre-5",
        kicker: "DAILY SKETCHBOOK",
        headline: "Timed 10-minute thumbnail studies unlock rapid visual flow",
        body: "Sketching five miniature silhouettes before detailing saves hours by locking strong focal balance early in the creative process.",
        takeaway: "WORKFLOW: Ship rough ideas quickly, refine only the strongest frame.",
      },
    ],
  },
];

export const LIVE_CATEGORY_MAP: Record<LiveCategoryId, LiveCategoryPreset> = Object.fromEntries(
  LIVE_CATEGORY_PRESETS.map((p) => [p.id, p])
) as Record<LiveCategoryId, LiveCategoryPreset>;

export function isValidLiveCategoryId(id: unknown): id is LiveCategoryId {
  return typeof id === "string" && id in LIVE_CATEGORY_MAP;
}

export function getCategoryPreset(id: unknown): LiveCategoryPreset {
  if (isValidLiveCategoryId(id)) return LIVE_CATEGORY_MAP[id];
  return LIVE_CATEGORY_MAP.education;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanSingleLine(raw: unknown, maxLen: number, fallback = ""): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

export function normalizeCategoryCards(
  input: unknown,
  categoryId: LiveCategoryId
): LiveCategoryCard[] {
  const preset = getCategoryPreset(categoryId);
  const cards: LiveCategoryCard[] = [];

  if (Array.isArray(input)) {
    for (let i = 0; i < input.length && cards.length < 30; i++) {
      const item = input[i];
      if (!item || typeof item !== "object") continue;
      const obj = item as Partial<LiveCategoryCard>;
      const headline = cleanSingleLine(obj.headline, 110);
      if (!headline) continue;

      const kicker = cleanSingleLine(obj.kicker, 48, preset.name.toUpperCase());
      const body = cleanSingleLine(obj.body, 240);
      const takeaway = cleanSingleLine(obj.takeaway, 110);
      const id = cleanSingleLine(obj.id, 40, `${categoryId}-${cards.length + 1}`);

      if (preset.screenMode === "quiz" || Array.isArray(obj.options)) {
        const rawOpts = Array.isArray(obj.options) ? obj.options : [];
        const opts: [string, string, string, string] = [
          cleanSingleLine(rawOpts[0], 68, "Option A"),
          cleanSingleLine(rawOpts[1], 68, "Option B"),
          cleanSingleLine(rawOpts[2], 68, "Option C"),
          cleanSingleLine(rawOpts[3], 68, "Option D"),
        ];
        const correctIdx =
          typeof obj.correctIndex === "number" && obj.correctIndex >= 0 && obj.correctIndex <= 3
            ? Math.round(obj.correctIndex)
            : 0;
        cards.push({
          id,
          kicker,
          headline,
          body,
          takeaway: takeaway || `Correct answer: ${["A", "B", "C", "D"][correctIdx]} (${opts[correctIdx]})`,
          options: opts,
          correctIndex: correctIdx,
        });
      } else {
        cards.push({
          id,
          kicker,
          headline,
          body: body || preset.focusLabel,
          takeaway: takeaway || `${preset.name} · Continuous 24/7 Live Feed`,
        });
      }
    }
  }

  if (cards.length === 0) {
    return preset.starterCards.map((c) => ({
      ...c,
      options: c.options ? ([...c.options] as [string, string, string, string]) : undefined,
    }));
  }
  return cards;
}

export function normalizeCategoryConfig(
  input: unknown,
  fallbackCategoryId: LiveCategoryId = "education"
): LiveCategoryConfig {
  const raw = (input && typeof input === "object" ? input : {}) as Partial<LiveCategoryConfig>;
  const categoryId: LiveCategoryId = isValidLiveCategoryId(raw.categoryId)
    ? raw.categoryId
    : fallbackCategoryId;
  const preset = getCategoryPreset(categoryId);

  const cardDurationSecs = clampInt(
    raw.cardDurationSecs,
    8,
    180,
    preset.defaultCardDurationSecs
  );
  const revealDurationSecs =
    preset.screenMode === "quiz"
      ? clampInt(raw.revealDurationSecs, 3, 30, preset.defaultRevealDurationSecs || 7)
      : 0;

  let localTimeZone = "Asia/Dhaka";
  if (typeof raw.localTimeZone === "string" && raw.localTimeZone.trim()) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: raw.localTimeZone.trim() }).format(new Date());
      localTimeZone = raw.localTimeZone.trim();
    } catch {
      localTimeZone = "Asia/Dhaka";
    }
  }
  const localCityLabel = cleanSingleLine(
    raw.localCityLabel,
    28,
    localTimeZone.split("/").pop()?.replace(/_/g, " ") || "Dhaka"
  );

  return {
    categoryId,
    topicPrompt: cleanSingleLine(raw.topicPrompt, 180, preset.defaultTopicPrompt),
    cardDurationSecs,
    revealDurationSecs,
    showLocalClock: raw.showLocalClock !== false,
    localTimeZone,
    localCityLabel,
    cards: normalizeCategoryCards(raw.cards, categoryId),
  };
}

export function wrapTextLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return Array.from({ length: maxLines }, () => "");
  }
  const lines: string[] = [];
  let current = "";
  let wordIndex = 0;

  while (wordIndex < words.length) {
    const word = words[wordIndex];
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
      wordIndex++;
    } else if (!current) {
      lines.push(word.slice(0, maxChars));
      wordIndex++;
      if (lines.length >= maxLines) break;
    } else {
      lines.push(current);
      current = "";
      if (lines.length >= maxLines - 1) {
        const remaining = words.slice(wordIndex).join(" ");
        const finalLine =
          remaining.length > maxChars ? `${remaining.slice(0, Math.max(1, maxChars - 3))}...` : remaining;
        lines.push(finalLine);
        wordIndex = words.length;
        break;
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  while (lines.length < maxLines) lines.push("");
  return lines.slice(0, maxLines);
}

export interface CategoryBroadcastFrameState {
  categoryId: LiveCategoryId;
  mode: "category_cards" | "quiz";
  cardIndex: number;
  totalCards: number;
  cardPhase: "present" | "think" | "reveal";
  remainingSecs: number;
  phaseTotalSecs: number;
  progressPct: number;
  progressBarText: string;
  phaseBadge: string;
  counterText: string;
  kickerText: string;
  headlineLines: string[];
  bodyLines: string[];
  takeawayLine: string;
  options: Array<{
    letter: "A" | "B" | "C" | "D";
    text: string;
    isCorrect: boolean;
    formattedLine: string;
  }>;
  revealBannerText: string;
  localClockLine: string;
  footerStatus: string;
}

export function computeCategoryBroadcastState(
  config: LiveCategoryConfig,
  opts: {
    startedAtMs: number;
    nowMs?: number;
    timeFormat?: "12h" | "24h";
    isQuiz?: boolean;
  }
): CategoryBroadcastFrameState {
  const nowMs = opts.nowMs ?? Date.now();
  const preset = getCategoryPreset(config.categoryId);
  const isQuiz = opts.isQuiz ?? preset.screenMode === "quiz";
  const cards = config.cards.length > 0 ? config.cards : preset.starterCards;
  const totalCards = cards.length;

  const thinkSecs = Math.max(8, config.cardDurationSecs);
  const revealSecs = isQuiz ? Math.max(3, config.revealDurationSecs || 7) : 0;
  const slotSecs = thinkSecs + revealSecs;

  const elapsedSecs = Math.max(0, Math.floor((nowMs - opts.startedAtMs) / 1000));
  const cycleSecs = Math.max(1, totalCards * slotSecs);
  const cyclePos = elapsedSecs % cycleSecs;
  const cardIndex = Math.min(totalCards - 1, Math.floor(cyclePos / slotSecs));
  const inSlotSecs = cyclePos % slotSecs;

  const isRevealPhase = isQuiz && inSlotSecs >= thinkSecs;
  const cardPhase: "present" | "think" | "reveal" = !isQuiz
    ? "present"
    : isRevealPhase
      ? "reveal"
      : "think";

  const phaseTotalSecs = isRevealPhase ? revealSecs : thinkSecs;
  const phaseElapsedSecs = isRevealPhase ? inSlotSecs - thinkSecs : inSlotSecs;
  const remainingSecs = Math.max(0, phaseTotalSecs - phaseElapsedSecs);
  const progressPct = Math.max(
    0,
    Math.min(100, Math.round((phaseElapsedSecs / Math.max(1, phaseTotalSecs)) * 100))
  );

  const barSlots = 24;
  const filledSlots = Math.max(0, Math.min(barSlots, Math.round((progressPct / 100) * barSlots)));
  const progressBarText = `${"█".repeat(filledSlots)}${"░".repeat(barSlots - filledSlots)}  ${String(remainingSecs).padStart(2, "0")}s`;

  const card = cards[cardIndex];
  const counterText = `${isQuiz ? "QUESTION" : "CARD"} ${String(cardIndex + 1).padStart(2, "0")} / ${String(totalCards).padStart(2, "0")}`;
  const phaseBadge = !isQuiz
    ? `${preset.name.toUpperCase()}  ·  NEXT IN ${String(remainingSecs).padStart(2, "0")}S`
    : isRevealPhase
      ? `ANSWER REVEAL  ·  NEXT IN ${String(remainingSecs).padStart(2, "0")}S`
      : `THINK TIME  ·  REVEAL IN ${String(remainingSecs).padStart(2, "0")}S`;

  const headlineLines = isQuiz
    ? wrapTextLines(card.headline, 54, 2)
    : wrapTextLines(card.headline, 44, 2);
  const bodyLines = isQuiz
    ? wrapTextLines(card.body || "", 72, 1)
    : wrapTextLines(card.body || "", 66, 3);

  const letters: Array<"A" | "B" | "C" | "D"> = ["A", "B", "C", "D"];
  const rawOptions = card.options ?? ["Option A", "Option B", "Option C", "Option D"];
  const correctIdx =
    typeof card.correctIndex === "number" && card.correctIndex >= 0 && card.correctIndex <= 3
      ? card.correctIndex
      : 0;

  const options = letters.map((letter, idx) => {
    const optText = rawOptions[idx] ?? `Option ${letter}`;
    const isCorrect = idx === correctIdx;
    const prefix = isRevealPhase && isCorrect ? `✓ [${letter}]` : `  [${letter}]`;
    const clipped = optText.length > 34 ? `${optText.slice(0, 31)}...` : optText;
    return {
      letter,
      text: optText,
      isCorrect,
      formattedLine: `${prefix}  ${clipped}`,
    };
  });

  const revealBannerText = isRevealPhase
    ? `CORRECT: [${letters[correctIdx]}] ${options[correctIdx].text}  —  ${card.takeaway}`
    : isQuiz
      ? `TYPE YOUR ANSWER A / B / C / D IN LIVE CHAT!`
      : `KEY POINT: ${card.takeaway}`;

  const nowDate = new Date(nowMs);
  let localClockLine = "";
  if (config.showLocalClock) {
    try {
      const timeFmt = new Intl.DateTimeFormat("en-US", {
        timeZone: config.localTimeZone,
        hour: "2-digit",
        minute: "2-digit",
        hour12: opts.timeFormat !== "24h",
      })
        .format(nowDate)
        .replace(/\u202f/g, " ");
      localClockLine = `${config.localCityLabel.toUpperCase()}  ·  ${timeFmt}`;
    } catch {
      localClockLine = "";
    }
  }

  const isoStamp = nowDate.toISOString().slice(0, 19).replace("T", " ") + " UTC";

  return {
    categoryId: config.categoryId,
    mode: isQuiz ? "quiz" : "category_cards",
    cardIndex,
    totalCards,
    cardPhase,
    remainingSecs,
    phaseTotalSecs,
    progressPct,
    progressBarText,
    phaseBadge,
    counterText,
    kickerText: card.kicker.toUpperCase(),
    headlineLines,
    bodyLines,
    takeawayLine: card.takeaway,
    options,
    revealBannerText,
    localClockLine,
    footerStatus: `SYNC ${isoStamp}`,
  };
}
