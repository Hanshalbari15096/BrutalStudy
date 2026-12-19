import { z } from "zod";

export const CARD_COLORS = [
  "blue",
  "green",
  "purple",
  "orange",
  "pink",
  "teal",
] as const;

export type CardColor = (typeof CARD_COLORS)[number];

export const SUBJECT_TABS = ["Phy", "Chem", "Math", "Other"] as const;
export type FlashcardSubject = (typeof SUBJECT_TABS)[number] | "Bio" | "CS";

export const DIAGRAM_KINDS = [
  "none",
  "charge_interaction",
  "induction",
  "field_lines",
  "flux_area",
  "conductor_sphere",
  "triangle_relation",
  "vector_arrows",
  "axis_graph",
  "flow_steps",
  "compare_pair",
] as const;

export type DiagramKind = (typeof DIAGRAM_KINDS)[number];

export const VisualDiagramSchema = z.object({
  kind: z.enum(DIAGRAM_KINDS).default("none"),
  caption: z.string().optional(),
  labels: z.array(z.string()).max(6).optional(),
});

export type VisualDiagram = z.infer<typeof VisualDiagramSchema>;

export const VisualExamplesBoxSchema = z.object({
  title: z.string().default("Examples"),
  items: z.array(z.string()).min(1).max(6),
});

export type VisualExamplesBox = z.infer<typeof VisualExamplesBoxSchema>;

export const VisualCardSectionSchema = z.object({
  number: z.number().int().min(1).max(8),
  title: z.string().min(1).max(80),
  color: z.enum(CARD_COLORS).default("blue"),
  bullets: z.array(z.string()).max(6).default([]),
  formula: z.string().optional(),
  formulaNote: z.string().optional(),
  callout: z.string().optional(),
  examples: VisualExamplesBoxSchema.optional(),
  diagram: VisualDiagramSchema.optional(),
});

export type VisualCardSection = z.infer<typeof VisualCardSectionSchema>;

export const VisualFlashcardSchema = z.object({
  id: z.string(),
  subject: z.string().default("Phy"),
  chapter: z.string().min(1).max(80),
  topicGroup: z.string().min(1).max(80).default("General"),
  title: z.string().min(1).max(80),
  subtitle: z.string().optional(),
  accentColor: z.enum(CARD_COLORS).default("blue"),
  sections: z.array(VisualCardSectionSchema).min(1).max(5),
  rememberBox: z
    .object({
      title: z.string().default("Remember"),
      points: z.array(z.string()).min(1).max(5),
    })
    .optional(),
  status: z.enum(["unseen", "revise", "memorized"]).default("unseen"),
  bookmarked: z.boolean().default(false),
  isSample: z.boolean().optional(),
  sourceNoteTitle: z.string().optional(),
  createdAt: z.string(),
});

export type VisualFlashcard = z.infer<typeof VisualFlashcardSchema>;

export const GeneratedFlashcardPayloadSchema = z.object({
  subject: z.string().default("Other"),
  chapter: z.string().min(1).max(80),
  cards: z
    .array(
      z.object({
        topicGroup: z.string().min(1).max(80).default("Key Concepts"),
        title: z.string().min(1).max(80),
        subtitle: z.string().optional(),
        accentColor: z.enum(CARD_COLORS).default("blue"),
        sections: z.array(VisualCardSectionSchema).min(1).max(5),
        rememberBox: z
          .object({
            title: z.string().default("Remember"),
            points: z.array(z.string()).min(1).max(5),
          })
          .optional(),
      })
    )
    .min(1)
    .max(8),
});

export interface ColorThemeTokens {
  border: string;
  deckShadow1: string;
  deckShadow2: string;
  pillBg: string;
  pillText: string;
  stickyBg: string;
  stickyBorder: string;
  tapeBg: string;
  accentText: string;
  waveStroke: string;
  watermark: string;
}

export const COLOR_THEMES: Record<CardColor, ColorThemeTokens> = {
  blue: {
    border: "#5B9BD5",
    deckShadow1: "#B7D5F0",
    deckShadow2: "#DCEBFA",
    pillBg: "#DCEBFA",
    pillText: "#1E4E79",
    stickyBg: "#F0F7FD",
    stickyBorder: "#B7D5F0",
    tapeBg: "#9CC5E9",
    accentText: "#2563EB",
    waveStroke: "#7BAFD4",
    watermark: "#DCEBFA",
  },
  green: {
    border: "#5AA869",
    deckShadow1: "#B9DFC0",
    deckShadow2: "#E1F3E4",
    pillBg: "#D8F0DC",
    pillText: "#225B2E",
    stickyBg: "#F0FAF2",
    stickyBorder: "#AED9B6",
    tapeBg: "#9CD1A6",
    accentText: "#2E7D32",
    waveStroke: "#7EC28B",
    watermark: "#DDF3E1",
  },
  purple: {
    border: "#9B6BB5",
    deckShadow1: "#D9C2E6",
    deckShadow2: "#EFE3F5",
    pillBg: "#EBDEF2",
    pillText: "#552D6D",
    stickyBg: "#F8F2FB",
    stickyBorder: "#D4BCE2",
    tapeBg: "#C7A4DB",
    accentText: "#7C3AED",
    waveStroke: "#B893CC",
    watermark: "#EDE0F4",
  },
  orange: {
    border: "#DC8B49",
    deckShadow1: "#F2CCA8",
    deckShadow2: "#FBE9D7",
    pillBg: "#FBE2CA",
    pillText: "#8C4310",
    stickyBg: "#FEF7F0",
    stickyBorder: "#EBC5A1",
    tapeBg: "#E9B382",
    accentText: "#C25E12",
    waveStroke: "#E4A876",
    watermark: "#FCE9D7",
  },
  pink: {
    border: "#DF789A",
    deckShadow1: "#F3C5D5",
    deckShadow2: "#FBE5EC",
    pillBg: "#FCE0EA",
    pillText: "#8E284C",
    stickyBg: "#FFF5F8",
    stickyBorder: "#F0B9CC",
    tapeBg: "#E9A5BD",
    accentText: "#BE185D",
    waveStroke: "#E49AB2",
    watermark: "#FCE4EC",
  },
  teal: {
    border: "#44A3A8",
    deckShadow1: "#B4DFE1",
    deckShadow2: "#DDF2F3",
    pillBg: "#D4EFEF",
    pillText: "#16575B",
    stickyBg: "#EFFAFA",
    stickyBorder: "#A9D9DC",
    tapeBg: "#8ECBD0",
    accentText: "#0F766E",
    waveStroke: "#6CBEC2",
    watermark: "#DCF2F3",
  },
};

export function normalizeSubjectTab(subject: string): "Phy" | "Chem" | "Math" | "Other" {
  const lower = subject.trim().toLowerCase();
  if (lower.startsWith("phy")) return "Phy";
  if (lower.startsWith("chem")) return "Chem";
  if (lower.startsWith("math")) return "Math";
  return "Other";
}

export const STORAGE_KEY = "brutalstudy:visual-flashcards:v1";

export const SAMPLE_VISUAL_FLASHCARDS: VisualFlashcard[] = [
  {
    id: "sample-electrostatics-charge",
    subject: "Phy",
    chapter: "Electrostatics",
    topicGroup: "Electric Charge and Coulomb's law",
    title: "Charge",
    accentColor: "blue",
    isSample: true,
    status: "unseen",
    bookmarked: false,
    createdAt: "2026-12-19T00:00:00.000Z",
    sections: [
      {
        number: 1,
        title: "Charge",
        color: "blue",
        bullets: [
          "Charge is a property of a body because of which it exerts *electrostatic force* on other bodies.",
          "Two types of charge: **Positive charge (+)** and **Negative charge (-)**.",
        ],
        callout: "Like charges *repel*, unlike charges *attract*.",
        diagram: {
          kind: "charge_interaction",
          labels: ["+", "-", "+"],
        },
      },
      {
        number: 2,
        title: "Conductors",
        color: "green",
        bullets: [
          "Materials that *allow electric charge* to flow easily from one point to another.",
        ],
        examples: {
          title: "Examples",
          items: ["Silver", "Copper", "Aluminium", "etc."],
        },
      },
      {
        number: 3,
        title: "Insulators",
        color: "purple",
        bullets: [
          "Materials that *do NOT allow* electric charge to pass through.",
        ],
        examples: {
          title: "Examples",
          items: ["Glass", "Rubber", "Plastic", "etc."],
        },
      },
      {
        number: 4,
        title: "Charging by Induction",
        color: "orange",
        bullets: [
          "A neutral body becomes charged when a charged body is brought near it, *without touching*.",
        ],
        diagram: {
          kind: "induction",
          labels: ["Charged rod", "Neutral sphere"],
        },
      },
    ],
    rememberBox: {
      title: "Remember",
      points: [
        "Like charges *repel*.",
        "Unlike charges *attract*.",
        "Induction = Charge without contact.",
      ],
    },
  },
  {
    id: "sample-electrostatics-field",
    subject: "Phy",
    chapter: "Electrostatics",
    topicGroup: "Electric Field and Electric Field Lines",
    title: "Electric Field",
    accentColor: "blue",
    isSample: true,
    status: "unseen",
    bookmarked: false,
    createdAt: "2026-12-19T00:00:01.000Z",
    sections: [
      {
        number: 1,
        title: "Electric Field",
        color: "blue",
        bullets: [
          "The *region around a charge* where its influence can be felt by other charges is called electric field.",
        ],
        diagram: {
          kind: "field_lines",
          labels: ["+q", "Field lines"],
        },
      },
      {
        number: 2,
        title: "Electric Field Intensity (E)",
        color: "green",
        bullets: [
          "The electrostatic force experienced per unit *positive charge* at a point in the electric field.",
        ],
        formula: "E = \\lim_{q_0 \\to 0} \\frac{F}{q_0}",
        callout: "Imagine a tiny positive test charge $q_0$ at the point — force per unit charge gives **E**.",
      },
      {
        number: 3,
        title: "Terms",
        color: "purple",
        bullets: [
          "**F** = force experienced by the test charge $q_0$",
          "**q₀** = positive test charge (taken to be infinitesimally small)",
        ],
      },
    ],
    rememberBox: {
      title: "Remember",
      points: [
        "Lines point *outward* for + charge, *inward* for - charge.",
        "SI Unit: *N/C* or *V/m*.",
      ],
    },
  },
  {
    id: "sample-electrostatics-flux",
    subject: "Phy",
    chapter: "Electrostatics",
    topicGroup: "Electric Flux and Gauss Law",
    title: "Electric Flux (ΦE)",
    accentColor: "teal",
    isSample: true,
    status: "unseen",
    bookmarked: false,
    createdAt: "2026-12-19T00:00:02.000Z",
    sections: [
      {
        number: 1,
        title: "Definition",
        color: "blue",
        bullets: [
          "Electric flux over an area is equal to the total number of *electric field lines* crossing that area.",
        ],
        diagram: {
          kind: "flux_area",
          labels: ["E", "Area (A)"],
        },
      },
      {
        number: 2,
        title: "Formula",
        color: "green",
        bullets: [
          "Electric flux through a small area element $dS$ is given by:",
        ],
        formula: "\\Phi_E = \\vec{E} \\cdot d\\vec{S} = E\\,dS\\cos\\theta",
        formulaNote: "where E = electric field intensity, dS = area vector (normal to surface)",
      },
    ],
    rememberBox: {
      title: "Remember",
      points: [
        "Electric flux is a *scalar* quantity.",
        "Max flux when $\\vec{E}$ is perpendicular to surface ($\\theta = 0^\\circ$).",
      ],
    },
  },
];

export function loadVisualFlashcards(): VisualFlashcard[] {
  if (typeof window === "undefined") return SAMPLE_VISUAL_FLASHCARDS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return SAMPLE_VISUAL_FLASHCARDS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return SAMPLE_VISUAL_FLASHCARDS;
    return parsed as VisualFlashcard[];
  } catch {
    return SAMPLE_VISUAL_FLASHCARDS;
  }
}

export function saveVisualFlashcards(cards: VisualFlashcard[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cards));
  } catch {
    // ignore quota errors
  }
}
