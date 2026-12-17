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
];