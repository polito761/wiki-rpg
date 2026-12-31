# Design System: WikiQuest — Midnight Atlas (Editorial Lexicon RPG)

## 0. Dials
VARIANCE: 7 | MOTION: 5 | DENSITY: 5

## 1. Atmosphere
A quiet, tactile **night-library encyclopedia** meets a sharp tabletop roguelite: warm archival parchment ink over deep slate-charcoal, crisp hairline rules, optical serif headlines for Wikipedia articles and quoted facts, and tabular monospace for combat stats. Zero neon, zero SaaS-card fluff.

## 1b. Signature element (exactly one, sustained)
**The Brass Ledger Rule (Das Lesezeichen-Register)** — a crisp 3px vertical brass-ochre bookmark bar (`#c98a2c`) anchored to the active focal element (selected hero class, quoted Wikipedia fact, active battle card, and sticky action bar). It comes directly from bound encyclopedias and cloth reading ribbons, and recurs consistently across Lobby, Arena, Question Card, and Run Recap.

## 2. Palette and roles
- **Archive Ink** (`#0f1110`) — primary background (warm charcoal-slate, never pure `#000`)
- **Bound Linen** (`#171a18`) — primary container surface
- **Index Card** (`#1f2421`) — secondary interactive surface
- **Hover Folio** (`#282f2b`) — hover/active surface
- **Fine Rule** (`#2e3631`) / **Section Hairline** (`#435048`) — structural borders
- **Archival Parchment** (`#ecebe4`) — primary readable ink
- **Faded Ink** (`#9da49b`) — muted secondary metadata
- **Brass Ochre** (`#c98a2c`, hover `#dea040`) — single brand accent (sat < 70%)
- **Sage Emerald** (`#3fa36d`) — player HP & correct state
- **Bookmark Crimson** (`#c84b4b`) — boss HP, damage & wrong state
- **Ink Cerulean** (`#4f94b8`) — Focus MP & skills

## 3. Typography
- **Display / Article Titles / Quiz Quotes:** `Newsreader` (serif, fallback `Georgia, serif`)
- **UI & Body:** `Plus Jakarta Sans` (humanist sans, fallback `system-ui, sans-serif`)
- **Stats / HP / Scores / Keys:** `IBM Plex Mono` (`font-variant-numeric: tabular-nums`)
- **Banned:** `Inter`, AI purple/indigo gradients, text gradients on headlines, pure `#000000`.

## 4. Components & Radius Hierarchy
- Containers/Panels: `10px` radius, hairline border (`1px solid var(--border)`), restrained shadow
- Interactive cards & options: `6px` radius, tactile `:active` scale (`0.99`)
- Buttons & inputs: `6px` radius, min-height `42–44px` on mobile
- Badges & key caps: `4px` radius, tabular mono numerals

## 5. Layout & Responsive
- Desktop max-width `880px`, grid-first, hairline-separated ledger rows for classes instead of generic identical rounded cards
- Mobile `< 640px`: single-column compact arena, full-width primary CTA, sticky bottom feedback/next bar with `env(safe-area-inset-bottom)`, zero horizontal overflow, `min-h-[100dvh]`

## 6. Motion
- CSS-first, `transform` and `opacity` only, wrapped with `@media (prefers-reduced-motion: reduce)`

## 7. Anti-patterns (BANNED)
- Neon purple/blue glows or gradient washes
- Gradient headline text
- Cookie-cutter `rounded-2xl` shadows on every card
- Generic `Inter` or unstyled `system-ui` display headers
- Decorative filler copy
