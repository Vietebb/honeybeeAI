import type { KnowledgeDomain } from "../ai/types";

export interface SeedCorpusEntry {
  domain: KnowledgeDomain;
  title: string;
  topic: string;
  content: string;
  sourceUrl: string | null;
  metadata: {
    era?: string;
    trackNumber?: number;
    producer?: string;
    creator?: string;
    difficulty?: string;
    keywords: string[];
  };
}

export const HONEYBEE_SEED_CORPUS: SeedCorpusEntry[] = [
  // =========================================================================
  // OLIVIA RODRIGO — SOUR (2021) & GUTS (2023) CURATED STUDIO CRATE
  // (Analytical songwriting, arrangement, and theme notes; zero lyric dumps)
  // =========================================================================
  {
    domain: "olivia_lyric",
    title: "SOUR (2021) — Album Architecture & Dan Nigro Bedroom-Pop Grit",
    topic: "SOUR Overview & Production",
    content:
      "Olivia Rodrigo's debut album SOUR (May 2021), co-written and produced with Dan Nigro, runs on emotional whiplash: 11 tracks jumping from 90s alt-rock angst ('brutal', 'good 4 u') to stripped-back garage-studio piano ballads ('traitor', 'drivers license', 'happier'). Nigro leaned into close-miked vocals, warm tape-style compression, and sudden dynamic drops so even stadium-sized heartbreak feels recorded inside a locked bedroom.",
    sourceUrl: null,
    metadata: {
      era: "SOUR (2021)",
      producer: "Dan Nigro",
      keywords: [
        "olivia rodrigo",
        "sour",
        "dan nigro",
        "album",
        "production",
        "bedroom pop",
        "pop punk",
        "heartbreak",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "drivers license (SOUR, Track 3) — Bridge Escalation & Suburban Specificity",
    topic: "drivers license — Structure & Motifs",
    content:
      "Co-written by Olivia Rodrigo and Dan Nigro, 'drivers license' turns an ordinary teenage milestone—driving alone past suburban streets and red traffic lights—into a cinematic heartbreak arc. Structurally, it holds back in a quiet piano verse and low-key chorus, saving its orchestral swell, stacked harmonies, and vocal belt for the bridge. Its power comes from hyper-specific everyday detail rather than vague breakup cliches.",
    sourceUrl: null,
    metadata: {
      era: "SOUR (2021)",
      trackNumber: 3,
      producer: "Dan Nigro",
      keywords: [
        "drivers license",
        "sour",
        "bridge",
        "piano",
        "suburban",
        "red lights",
        "dan nigro",
        "crescendo",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "deja vu (SOUR, Track 5) — Recycled Rituals & Psychedelic Layering",
    topic: "deja vu — Arrangement & Memory Irony",
    content:
      "Instead of singing about raw shock, 'deja vu' focuses on the petty, piercing irony of watching an ex replay your shared rituals—strawberry ice cream, old Billy Joel tracks, trading jackets, reruns of Glee—with someone new. Musically it starts with a sparse, breezy acoustic guitar and shimmering synths before stacking overlapping backing vocals and crunchy percussion into a hypnotic, spiraling outro.",
    sourceUrl: null,
    metadata: {
      era: "SOUR (2021)",
      trackNumber: 5,
      producer: "Dan Nigro",
      keywords: [
        "deja vu",
        "sour",
        "billy joel",
        "strawberry ice cream",
        "memories",
        "repetition",
        "irony",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "traitor (SOUR, Track 2) — Emotional Betrayal in a Slow 6/8 Sway",
    topic: "traitor — Grey-Area Heartbreak",
    content:
      "'traitor' dissects a heartbreak that lacks a clean technical rule violation: no official cheating on paper, yet an immediate emotional overlap that still feels like betrayal. The 6/8 slow-dance sway, gentle acoustic guitar, and aching vocal harmonies lull the listener before the bridge breaks into raw, strained anger—capturing the frustration of being told 'you can't be mad' when intuition says otherwise.",
    sourceUrl: null,
    metadata: {
      era: "SOUR (2021)",
      trackNumber: 2,
      producer: "Dan Nigro",
      keywords: [
        "traitor",
        "sour",
        "betrayal",
        "6/8",
        "ballad",
        "vocal",
        "bridge",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "good 4 u (SOUR, Track 6) — Pop-Punk Sarcasm & Sonic Contrast",
    topic: "good 4 u — Bassline & Cathartic Rage",
    content:
      "Built around a tight, sneering bass groove in the verses that explodes into early-2000s pop-punk power chords in the chorus, 'good 4 u' weaponizes fake cheerfulness as sarcasm. The narrator congratulates an ex on moving on effortlessly while seething beneath the surface—highlighting Rodrigo's knack for pairing bright, punchy hooks with bitter, unfiltered confession.",
    sourceUrl: null,
    metadata: {
      era: "SOUR (2021)",
      trackNumber: 6,
      producer: "Dan Nigro",
      keywords: [
        "good 4 u",
        "sour",
        "pop punk",
        "sarcasm",
        "bassline",
        "anger",
        "chorus",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "brutal & jealousy, jealousy (SOUR) — Teenage Friction & Comparison Traps",
    topic: "brutal & jealousy, jealousy — Anxiety & Alt-Rock",
    content:
      "'brutal' opens SOUR with a dramatic string fake-out before slamming into distorted 90s alt-rock riffs that puncture the myth of carefree golden youth. Later on the tracklist, 'jealousy, jealousy' shifts that restlessness to social media comparison—driven by a restless, climbing bassline and chaotic piano outro that mirror an endless late-night scroll through curated perfection.",
    sourceUrl: null,
    metadata: {
      era: "SOUR (2021)",
      producer: "Dan Nigro",
      keywords: [
        "brutal",
        "jealousy jealousy",
        "sour",
        "social media",
        "comparison",
        "alt rock",
        "teenage",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "GUTS (2023) — Live-Band Assault, Fame Vertigo & Sharper Wit",
    topic: "GUTS Overview & Sonic Evolution",
    content:
      "If SOUR felt like an intimate bedroom diary, GUTS (September 2023) sounds like a live band tearing through a rehearsal room with fuzz pedals cranked. Co-written and produced with Dan Nigro, GUTS zooms out from a single breakup to tackle sudden fame, perfectionism, awkward twenty-something social anxiety, and self-sabotage—sharpening Olivia's self-deprecating humor and theatrical rock instincts.",
    sourceUrl: null,
    metadata: {
      era: "GUTS (2023)",
      producer: "Dan Nigro",
      keywords: [
        "guts",
        "olivia rodrigo",
        "dan nigro",
        "fame",
        "rock",
        "fuzz",
        "humor",
        "spilled",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "vampire (GUTS, Track 3) — Tempo Acceleration & Theatrical Crescendo",
    topic: "vampire — Pacing & Exploitation Metaphor",
    content:
      "'vampire' executes a striking structural trick: it opens as a stark, slow piano lament, then locks into a pulsing quarter-note kick drum that accelerates into an urgent, sweeping pop-rock storm. Using the Gothic vampire motif as a metaphor for an older, image-obsessed exploiter, Rodrigo turns disillusionment into theatrical crescendo without losing personal specificity.",
    sourceUrl: null,
    metadata: {
      era: "GUTS (2023)",
      trackNumber: 3,
      producer: "Dan Nigro",
      keywords: [
        "vampire",
        "guts",
        "tempo",
        "piano",
        "crescendo",
        "gothic",
        "bridge",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "all-american bitch & ballad of a homeschooled girl (GUTS) — Politeness vs. Chaos",
    topic: "all-american bitch & ballad of a homeschooled girl",
    content:
      "Album opener 'all-american bitch' alternates between sweet, folksy acoustic verses satirizing impossible 'graceful' expectations and jagged punk-rock chorus outbursts culminating in literal cathartic screams. Track 5, 'ballad of a homeschooled girl', channels that same raw guitar energy into cringe-comedy honesty about social awkwardness—turning oversharing and party blunders into fist-pumping pop-punk.",
    sourceUrl: null,
    metadata: {
      era: "GUTS (2023)",
      producer: "Dan Nigro",
      keywords: [
        "all-american bitch",
        "ballad of a homeschooled girl",
        "guts",
        "satire",
        "awkward",
        "punk",
        "contrast",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "lacy, making the bed & teenage dream (GUTS) — Envy, Self-Sabotage & Growing Pains",
    topic: "lacy, making the bed & teenage dream — Introspective GUTS",
    content:
      "The quieter emotional spine of GUTS reveals deep self-interrogation. 'lacy' floats on dreamy acoustic strums to capture the unsettling blur between admiring someone and envying them until obsession turns inward. 'making the bed' confronts self-inflicted exhaustion after getting everything you wished for, while closing track 'teenage dream' pairs delicate piano with a devastating closing crescendo about the fear of peaking at nineteen.",
    sourceUrl: null,
    metadata: {
      era: "GUTS (2023)",
      producer: "Dan Nigro",
      keywords: [
        "lacy",
        "making the bed",
        "teenage dream",
        "guts",
        "envy",
        "self sabotage",
        "growing up",
        "nineteen",
      ],
    },
  },

  // =========================================================================
  // COMPETITIVE PROGRAMMING & MATH INTUITION + VERIFIED BEGINNER YOUTUBE
  // (Mathematical structure, invariants, Big-O bounds; ZERO fenced code)
  // =========================================================================
  {
    domain: "cp_math",
    title: "Two Pointers — Monotonic Elimination & Sorted Invariant",
    topic: "Two Pointers",
    content:
      "Two pointers compress an O(n^2) search over pairs (i, j) into O(n) by exploiting monotonicity. On a sorted array for target sum T: if A[l] + A[r] < T, then pairing A[l] with any k <= r is also < T, so index l is mathematically dead and advancing l loses zero valid solutions. Symmetrically, if A[l] + A[r] > T, index r cannot pair with any k >= l, so decrementing r is lossless. Recommended beginner video: NeetCode's Two Pointers Blind 75 walkthrough.",
    sourceUrl: "https://www.youtube.com/watch?v=onftvZX7xVE",
    metadata: {
      creator: "NeetCode",
      difficulty: "beginner",
      keywords: [
        "two pointers",
        "sorted",
        "pair sum",
        "monotonic",
        "invariant",
        "neetcode",
        "youtube",
        "beginner",
      ],
    },
  },
  {
    domain: "cp_math",
    title: "Sliding Window — Subarray Feasibility & Amortized O(n) Motion",
    topic: "Sliding Window",
    content:
      "Sliding window applies when subarray feasibility is monotone under inclusion (shrinking a valid window stays valid, or expanding an invalid window toward feasibility). Maintain a contiguous interval [l, r] and state invariant (sum, frequency map, or distinct count). Because both l and r only move rightward from 0 to n, total pointer steps are at most 2n, giving O(n) amortized time. Recommended beginner video: NeetCode's Sliding Window Blind 75 session.",
    sourceUrl: "https://www.youtube.com/watch?v=PX9YPqjqxNU",
    metadata: {
      creator: "NeetCode",
      difficulty: "beginner",
      keywords: [
        "sliding window",
        "subarray",
        "contiguous",
        "amortized",
        "neetcode",
        "youtube",
        "beginner",
      ],
    },
  },
  {
    domain: "cp_math",
    title: "Binary Search & Search on Answer — The Monotone Predicate Lemma",
    topic: "Binary Search",
    content:
      "Binary search is not just for sorted arrays; it works on ANY integer domain [L, R] equipped with a monotone boolean predicate P(x) that transitions once from false to true (or true to false). Maintain loop invariant P(lo) != P(hi) with half-open or closed bounds so search space size halves each step in ceil(log2(R - L + 1)) checks. Crucial beginner watch: Errichto's Binary Search Lecture for clean invariant proofs (plus NeetCode LC 704 for basics).",
    sourceUrl: "https://www.youtube.com/watch?v=GU7DpgHINWQ",
    metadata: {
      creator: "Errichto",
      difficulty: "beginner",
      keywords: [
        "binary search",
        "monotone",
        "predicate",
        "search on answer",
        "errichto",
        "invariant",
        "youtube",
        "beginner",
      ],
    },
  },
  {
    domain: "cp_math",
    title: "Binary Search Basics (LC 704) — Halving Intervals Without Off-By-One Bugs",
    topic: "Binary Search Fundamentals",
    content:
      "Off-by-one bugs vanish when you treat binary search as preserving an exact invariant: every discarded element lies strictly outside [l, r], and mid is computed safely without overflow as l + floor((r - l) / 2). Each iteration strictly shrinks (r - l + 1) by at least half, guaranteeing O(log n) worst-case steps and O(1) space. Beginner YouTube guide: NeetCode's Binary Search (LeetCode 704).",
    sourceUrl: "https://www.youtube.com/watch?v=s4DPM8ct1pI",
    metadata: {
      creator: "NeetCode",
      difficulty: "beginner",
      keywords: [
        "binary search",
        "leetcode 704",
        "mid",
        "off by one",
        "neetcode",
        "youtube",
        "beginner",
      ],
    },
  },
  {
    domain: "cp_math",
    title: "Prefix Sums & Algebraic Cancellation — Subarray Sum Equals K",
    topic: "Prefix Sums",
    content:
      "Define prefix sum P[i] = sum of A[0..i-1] with P[0] = 0. By linearity of addition, any subarray sum A[l..r-1] equals P[r] - P[l]. Searching for subarrays summing to K reduces to counting earlier indices l where P[l] = P[r] - K! Storing prefix counts in a hash map collapses an O(n^2) enumeration to O(n) time and O(n) space—even with negative numbers where sliding window fails. Beginner video: NeetCode's Subarray Sum Equals K (LC 560).",
    sourceUrl: "https://www.youtube.com/watch?v=fFVZt-6sgyo",
    metadata: {
      creator: "NeetCode",
      difficulty: "beginner",
      keywords: [
        "prefix sum",
        "subarray sum equals k",
        "difference array",
        "hash map",
        "neetcode",
        "youtube",
        "beginner",
      ],
    },
  },
  {
    domain: "cp_math",
    title: "Dynamic Programming Foundations — DAG States & Recurrence Transitions",
    topic: "Dynamic Programming",
    content:
      "Dynamic programming succeeds whenever subproblems form a Directed Acyclic Graph (DAG) with optimal substructure: the optimal value at state s depends strictly on already-settled smaller states, with zero cyclic dependencies. Separate three pieces explicitly before writing anything: (1) exact mathematical meaning of dp[s], (2) recurrence / transition over choices, and (3) base cases + topological evaluation order. Essential beginner lecture: Errichto's DP Lecture #1 & #2.",
    sourceUrl: "https://www.youtube.com/watch?v=OzuHsOzuzIE",
    metadata: {
      creator: "Errichto",
      difficulty: "beginner",
      keywords: [
        "dynamic programming",
        "dp",
        "recurrence",
        "state",
        "dag",
        "errichto",
        "youtube",
        "beginner",
      ],
    },
  },
  {
    domain: "cp_math",
    title: "Coin Change & Counting vs. Optimization DP — Avoiding Double Counting",
    topic: "DP Counting & Transitions",
    content:
      "In knapsack and coin-change recurrences, loop ordering controls whether order matters: iterating outer over target sum counts permutations (ordered sequences), whereas iterating outer over coin types enforces an increasing index order and counts combinations (multisets) without double counting. Watch Errichto's DP Lecture #2 (https://www.youtube.com/watch?v=YBSt1jYwVfU) or NeetCode's House Robber (https://www.youtube.com/watch?v=73r3KWiEvyk) for crisp 1D state transitions.",
    sourceUrl: "https://www.youtube.com/watch?v=YBSt1jYwVfU",
    metadata: {
      creator: "Errichto",
      difficulty: "beginner",
      keywords: [
        "coin change",
        "knapsack",
        "house robber",
        "dynamic programming",
        "double counting",
        "errichto",
        "youtube",
      ],
    },
  },
  {
    domain: "cp_math",
    title: "Colin Galen DP & CP Roadmap — Bridging Math Proofs to Contest Speed",
    topic: "DP Practice & CP Roadmap",
    content:
      "To build genuine competitive programming intuition, treat DP states like mathematical invariants: prove what information from past decisions suffices to determine future feasibility (Markov property). Colin Galen's Noob-to-Expert DP Stream walks step-by-step from brute-force recursion trees to clean state compression (https://www.youtube.com/watch?v=zDEQaDl3cso), paired with his Beginner-to-Grandmaster Roadmap (https://www.youtube.com/watch?v=bSdp2WeyuJY).",
    sourceUrl: "https://www.youtube.com/watch?v=zDEQaDl3cso",
    metadata: {
      creator: "Colin Galen",
      difficulty: "beginner",
      keywords: [
        "colin galen",
        "dynamic programming",
        "roadmap",
        "codeforces",
        "beginner",
        "youtube",
      ],
    },
  },
  {
    domain: "cp_math",
    title: "Graphs: BFS Layers, DFS Trees & Topological Sort (Kahn's Invariant)",
    topic: "Graphs & Topological Ordering",
    content:
      "Breadth-First Search explores vertices in non-decreasing hop distance d(s, v), which proves shortest paths on unweighted graphs by induction on distance layer k. For directed cycle detection and dependency scheduling, Kahn's invariant maintains vertices of in-degree zero: a finite directed graph admits a topological order if and only if it is a DAG. Recommended beginner videos: NeetCode Course Schedule (https://www.youtube.com/watch?v=EgI5nU9etnU) and Number of Islands (https://www.youtube.com/watch?v=pV2kpPD66nE).",
    sourceUrl: "https://www.youtube.com/watch?v=EgI5nU9etnU",
    metadata: {
      creator: "NeetCode",
      difficulty: "beginner",
      keywords: [
        "graph",
        "bfs",
        "dfs",
        "topological sort",
        "dag",
        "course schedule",
        "islands",
        "neetcode",
        "youtube",
      ],
    },
  },
  {
    domain: "cp_math",
    title: "Monotonic Stack/Queue, Greedy Exchange & CP Starter Mindset",
    topic: "Monotonic Structures & Greedy Proofs",
    content:
      "A monotonic deque/stack enforces dominance elimination: if element x is newer and strictly stronger than an older element y, y can never win any future window maximum or next-greater query, so popping y is mathematically lossless and yields O(n) total operations. For greedy proofs, use an exchange argument: show swapping two adjacent out-of-order elements in any optimal schedule never worsens the objective. Great beginner orientation: William Lin's Starting Competitive Programming (https://www.youtube.com/watch?v=mUQZ1qmKlLY) & NeetCode Sliding Window Maximum (https://www.youtube.com/watch?v=DfljaUwZsOk), plus TLE Eliminators CP-31 sheet (https://www.tle-eliminators.com/cp-sheet/).",
    sourceUrl: "https://www.youtube.com/watch?v=mUQZ1qmKlLY",
    metadata: {
      creator: "William Lin / NeetCode / TLE Eliminators",
      difficulty: "beginner",
      keywords: [
        "monotonic stack",
        "monotonic queue",
        "greedy",
        "exchange argument",
        "william lin",
        "tle eliminators",
        "cp-31",
        "youtube",
        "beginner",
      ],
    },
  },

  // =========================================================================
  // OLIVIA RODRIGO — you seem pretty sad for a girl so in love (June 12, 2026)
  // (Analytical tracklist, two-half concept, Dan Nigro & Robert Smith notes)
  // =========================================================================
  {
    domain: "olivia_lyric",
    title: "you seem pretty sad for a girl so in love (2026) — Album Arc & Tracklist",
    topic: "OR3 Overview, Two-Half Arc & Dan Nigro Production",
    content:
      "Released June 12, 2026 via Geffen Records and co-written and produced primarily with Dan Nigro, Olivia Rodrigo's third studio album 'you seem pretty sad for a girl so in love' is a chronological 13-track concept arc split into two emotional halves: 'Girl So in Love' (the dizzying, reckless, paranoid rush of falling head over heels) and 'You Seem Pretty Sad' (relationship aftermath, grief, self-interrogation, and breakup processing). Across the record she reclaims the 'crazy girl' label while unpacking codependency and attachment anxiety. Full 13-track tracklist: 1. Drop Dead, 2. Stupid Song, 3. Honeybee, 4. Maggots for Brains, 5. U + Me = <3, 6. My Way, 7. Purple, 8. The Cure, 9. Begged, 10. What's Wrong With Me? (ft. Robert Smith), 11. Less, 12. Expectations, 13. Cigarette Smoke.",
    sourceUrl: null,
    metadata: {
      era: "you seem pretty sad for a girl so in love (2026)",
      producer: "Dan Nigro",
      keywords: [
        "you seem pretty sad for a girl so in love",
        "or3",
        "june 12 2026",
        "2026",
        "geffen",
        "dan nigro",
        "tracklist",
        "girl so in love",
        "you seem pretty sad",
        "crazy girl",
        "codependency",
        "olivia rodrigo",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "Drop Dead (OR3, Track 1) — Whitewater-Rush Opener & Paranoid Infatuation",
    topic: "Drop Dead — Opener & Lead Single",
    content:
      "Lead single and track 1 opener of 'you seem pretty sad for a girl so in love' (June 12, 2026), 'Drop Dead' launches the 'Girl So in Love' half with high-octane, whitewater-rush intensity. Instead of easing gently into romance, Olivia Rodrigo frames intoxicating physical attraction alongside paranoid infatuation—capturing the thrill and instability of feeling completely swept away from bar one.",
    sourceUrl: null,
    metadata: {
      era: "you seem pretty sad for a girl so in love (2026)",
      trackNumber: 1,
      producer: "Dan Nigro",
      keywords: [
        "drop dead",
        "track 1",
        "opener",
        "lead single",
        "whitewater",
        "infatuation",
        "paranoid",
        "girl so in love",
        "you seem pretty sad for a girl so in love",
        "or3",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "Stupid Song & Maggots for Brains (OR3, Tracks 2 & 4) — Hyper-Fixation & 'Crazy Girl' Trope",
    topic: "Stupid Song & Maggots for Brains — Self-Aware Infatuation",
    content:
      "Tracks 2 and 4 deepen the 'Girl So in Love' spiral with sharp self-awareness. Single 'Stupid Song' (Track 2) catches the narrator noticing her own emotional over-investment mid-infatuation and leaning into it anyway. 'Maggots for Brains' (Track 4) goes even darker and funnier—dissecting obsessive hyper-fixation while reclaiming the messy 'crazy girl' stereotype with biting comedic clarity.",
    sourceUrl: null,
    metadata: {
      era: "you seem pretty sad for a girl so in love (2026)",
      producer: "Dan Nigro",
      keywords: [
        "stupid song",
        "maggots for brains",
        "track 2",
        "track 4",
        "crazy girl",
        "hyper-fixation",
        "over-investment",
        "dark comedy",
        "you seem pretty sad for a girl so in love",
        "or3",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "Honeybee (OR3, Track 3) — All-on-Red Lullaby & honeybeeAI Namesake",
    topic: "Honeybee — Devotion & Studio Namesake",
    content:
      "Track 3 on 'you seem pretty sad for a girl so in love' (June 12, 2026), 'Honeybee' is an awestruck, all-on-red lullaby that slows the whitewater rush of 'Drop Dead' into vulnerable, all-in romantic devotion. Rather than armor or irony, its arrangement leans into tender surrender even while sensing the stakes of betting everything on love—serving as the direct musical namesake of honeybeeAI.",
    sourceUrl: null,
    metadata: {
      era: "you seem pretty sad for a girl so in love (2026)",
      trackNumber: 3,
      producer: "Dan Nigro",
      keywords: [
        "honeybee",
        "track 3",
        "all-on-red lullaby",
        "lullaby",
        "devotion",
        "honeybeeai",
        "namesake",
        "girl so in love",
        "you seem pretty sad for a girl so in love",
        "or3",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "U + Me = <3, My Way & Purple (OR3, Tracks 5–7) — Equations, Agency & Mid-Album Pivot",
    topic: "U + Me = <3, My Way & Purple — Turning Point",
    content:
      "Tracks 5 through 7 chart the structural pivot inside 'you seem pretty sad for a girl so in love'. 'U + Me = <3' (stylized 'u + me = <3', Track 5) distills early-stage romantic devotion into a deceptively sweet equation on the 'Girl So in Love' side. 'My Way' (Track 6) introduces mid-album tension between personal agency and total devotion, before 'Purple' (Track 7) washes the sequence in vivid, color-coded emotional intensity as euphoria tilts toward ache.",
    sourceUrl: null,
    metadata: {
      era: "you seem pretty sad for a girl so in love (2026)",
      producer: "Dan Nigro",
      keywords: [
        "u + me = <3",
        "u me",
        "my way",
        "purple",
        "track 5",
        "track 6",
        "track 7",
        "agency",
        "codependency",
        "pivot",
        "you seem pretty sad for a girl so in love",
        "or3",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "The Cure (OR3, Track 8) — Alt-Pop Rock Meets Gothic Post-Punk Longing",
    topic: "The Cure — Post-Punk Single",
    content:
      "Track 8 'The Cure'—one of the flagship singles from 'you seem pretty sad for a girl so in love'—bridges Olivia Rodrigo's visceral alt-pop rock edge with moody, gothic post-punk longing. Its title and shadowy guitar atmosphere directly set the stage for her collaboration with The Cure frontman Robert Smith two tracks later.",
    sourceUrl: null,
    metadata: {
      era: "you seem pretty sad for a girl so in love (2026)",
      trackNumber: 8,
      producer: "Dan Nigro",
      keywords: [
        "the cure",
        "track 8",
        "single",
        "gothic",
        "post-punk",
        "alt-pop",
        "longing",
        "you seem pretty sad for a girl so in love",
        "or3",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "Begged (OR3, Track 9) — Asymmetrical Longing & Second-Half Descent",
    topic: "Begged — Pleading & Aftermath",
    content:
      "Deep inside the 'You Seem Pretty Sad' half of 'you seem pretty sad for a girl so in love', Track 9 'Begged' strips away early romantic certainty into raw pleading and asymmetrical longing. Where the first half celebrated reckless devotion, 'Begged' confronts the bruising imbalance of wanting connection after the dynamic has fractured.",
    sourceUrl: null,
    metadata: {
      era: "you seem pretty sad for a girl so in love (2026)",
      trackNumber: 9,
      producer: "Dan Nigro",
      keywords: [
        "begged",
        "track 9",
        "pleading",
        "asymmetrical longing",
        "you seem pretty sad",
        "aftermath",
        "you seem pretty sad for a girl so in love",
        "or3",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "What's Wrong With Me? ft. Robert Smith (OR3, Track 10) — Goth-Pop Centerpiece",
    topic: "What's Wrong With Me? — Robert Smith Collaboration",
    content:
      "Track 10 'What's Wrong With Me?' features Robert Smith of The Cure, who co-sings, co-produces, and engineers alongside Olivia Rodrigo and Dan Nigro. Serving as the cross-generational indie-rock and goth-pop centerpiece of 'you seem pretty sad for a girl so in love', it pairs Smith's signature post-punk melancholy with Rodrigo's spiraling self-doubt and existential ache in the album's second half.",
    sourceUrl: null,
    metadata: {
      era: "you seem pretty sad for a girl so in love (2026)",
      trackNumber: 10,
      producer: "Dan Nigro & Robert Smith",
      keywords: [
        "what's wrong with me",
        "whats wrong with me",
        "robert smith",
        "the cure",
        "track 10",
        "goth-pop",
        "indie rock",
        "co-produces",
        "engineers",
        "self-doubt",
        "you seem pretty sad for a girl so in love",
        "or3",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "Less & Expectations (OR3, Tracks 11–12) — Quiet Heartbreak & Idealization Reckoning",
    topic: "Less & Expectations — Late Album Reckoning",
    content:
      "Tracks 11 and 12 capture the exhausted emotional comedown of 'You Seem Pretty Sad'. 'Less' (Track 11) trades explosive anger for quiet heartbreak and diminishing returns—feeling yourself shrink to preserve closeness. Late single 'Expectations' (Track 12) faces the stark gap between idealized romantic fantasy and messy reality just before the album closes.",
    sourceUrl: null,
    metadata: {
      era: "you seem pretty sad for a girl so in love (2026)",
      producer: "Dan Nigro",
      keywords: [
        "less",
        "expectations",
        "track 11",
        "track 12",
        "single",
        "quiet heartbreak",
        "diminishing returns",
        "idealization",
        "you seem pretty sad for a girl so in love",
        "or3",
      ],
    },
  },
  {
    domain: "olivia_lyric",
    title: "Cigarette Smoke (OR3, Track 13) — Atmospheric Closer & Smoky Afterimage",
    topic: "Cigarette Smoke — Album Closer",
    content:
      "Closing 'you seem pretty sad for a girl so in love' at Track 13, 'Cigarette Smoke' swaps tidy resolution for a lingering, atmospheric afterimage—like smoke hanging in a room long after someone leaves. It brings the 'Girl So in Love' / 'You Seem Pretty Sad' two-half concept full circle into quiet, haunting stillness.",
    sourceUrl: null,
    metadata: {
      era: "you seem pretty sad for a girl so in love (2026)",
      trackNumber: 13,
      producer: "Dan Nigro",
      keywords: [
        "cigarette smoke",
        "track 13",
        "closer",
        "album closer",
        "afterimage",
        "atmospheric",
        "you seem pretty sad for a girl so in love",
        "or3",
      ],
    },
  },

  // =========================================================================
  // PURE MATHEMATICS & PROOF STRUCTURES (Zero unrelated CP YouTube spam)
  // =========================================================================
  {
    domain: "cp_math",
    title: "Mathematical Induction & Sum of Consecutive Odd Numbers",
    topic: "Induction, Telescoping & Odd Sums",
    content:
      "The sum of the first $k$ consecutive odd positive integers starting from $1$ satisfies $\\sum_{i=1}^{k} (2i - 1) = k^2$. Proof by induction: for base case $k = 1$, $2(1) - 1 = 1 = 1^2$. Assuming $\\sum_{i=1}^{k} (2i - 1) = k^2$, adding the $(k+1)$-th odd term yields $k^2 + (2(k + 1) - 1) = k^2 + 2k + 1 = (k + 1)^2$. Equivalently, by telescoping differences $i^2 - (i - 1)^2 = 2i - 1$, or geometrically by wrapping an $L$-shaped border of $2k + 1$ unit squares around a $k \\times k$ grid to form a $(k + 1) \\times (k + 1)$ square.",
    sourceUrl: "https://en.wikipedia.org/wiki/Mathematical_induction",
    metadata: {
      difficulty: "foundational",
      keywords: [
        "mathematical induction",
        "induction",
        "odd numbers",
        "consecutive odd",
        "odd sum",
        "natural numbers",
        "telescoping",
        "square numbers",
        "base case",
        "inductive step",
      ],
    },
  },
  {
    domain: "cp_math",
    title: "Pigeonhole Principle & Extremal Arguments",
    topic: "Pigeonhole Principle & Existence Proofs",
    content:
      "If $n$ objects (pigeons) are placed into $m$ containers (pigeonholes) with $n > m$, at least one container holds at least $\\lceil n / m \\rceil$ objects. Key proof constructions map elements to residue classes modulo $m$, dyadic intervals, or prefix sums ($n + 1$ prefixes into $n$ remainders modulo $n$ force a zero-sum subarray). Combined with the extremal principle—inspecting a minimal or maximal counterexample—non-constructive existence becomes sharp and direct.",
    sourceUrl: "https://en.wikipedia.org/wiki/Pigeonhole_principle",
    metadata: {
      difficulty: "foundational",
      keywords: [
        "pigeonhole principle",
        "pigeonhole",
        "extremal principle",
        "contradiction",
        "existence proof",
        "remainders",
      ],
    },
  },
  {
    domain: "cp_math",
    title: "Modular Arithmetic & Parity Invariants",
    topic: "Modular Arithmetic & Invariants",
    content:
      "Congruence $a \\equiv b \\pmod{m}$ partitions integers into $m$ residue classes preserved under addition, subtraction, and multiplication. A parity invariant tracks a state quantity modulo $2$ (or $m$) across legal moves: if every transition leaves $I \\pmod{m}$ invariant, any target with a different residue is unreachable. For prime $p \\nmid a$, Fermat's Little Theorem gives $a^{p-1} \\equiv 1 \\pmod{p}$, yielding modular inverses $a^{-1} \\equiv a^{p-2} \\pmod{p}$ in $O(\\log p)$ steps.",
    sourceUrl: "https://en.wikipedia.org/wiki/Modular_arithmetic",
    metadata: {
      difficulty: "foundational",
      keywords: [
        "modular arithmetic",
        "modulo",
        "congruence",
        "parity",
        "invariant",
        "fermat little theorem",
        "modular inverse",
        "gcd",
        "euclid",
      ],
    },
  },
  {
    domain: "cp_math",
    title: "Combinatorial Bijections & Double Counting",
    topic: "Bijections & Double Counting",
    content:
      "Two finite sets $A$ and $B$ have equal size $|A| = |B|$ whenever an explicit bijection $f: A \\to B$ pairs their elements one-to-one—for example, binary strings of length $n$ with weight $k$ biject to $k$-element subsets $\\binom{n}{k}$, and Pascal's identity $\\binom{n}{k} = \\binom{n-1}{k-1} + \\binom{n-1}{k}$ follows by splitting subsets on element $n$. Double counting evaluates an incidence set $S \\subseteq A \\times B$ by rows and by columns, proving identities such as the Handshaking Lemma $\\sum_{v \\in V} \\deg(v) = 2|E|$.",
    sourceUrl: "https://en.wikipedia.org/wiki/Double_counting_(proof_technique)",
    metadata: {
      difficulty: "foundational",
      keywords: [
        "combinatorial bijection",
        "bijection",
        "double counting",
        "pascal identity",
        "binomial coefficient",
        "handshaking lemma",
        "combinatorics",
        "subsets",
      ],
    },
  },
];