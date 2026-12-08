# Subiza Marketing Site — UI/UX & Engineering Design Plan (`apps/marketing`)

**Target Workspace:** `apps/marketing` (`@subiza/marketing`)  
**Public Domain:** `https://subiza.xyz` (Marketing Site — Static Prerendered / SSG)  
**Cloud App Domain:** `https://app.subiza.xyz` (`apps/platform` + `apps/server` — Subiza Cloud)  
**Admin Domain:** `https://admin.subiza.xyz` (`apps/admin` — managed-cloud operations dashboard)  
**Docs Domain:** `https://docs.subiza.xyz` (Future `apps/docs`)  
**Design Aesthetic:** _Obsidian & Gold Precision_ — dark-first technical craftsmanship inspired by Linear, Raycast, and Resend, anchored in Subiza's canonical warm-gold (`#D6A829`) and zinc/obsidian (`#0B0C0E` / `#FAFAFA`) design system.

---

## 1. Confirmed Architecture & Product Decisions

Every foundational decision below has been aligned and locked in before implementation:

| Decision Area                   | Confirmed Direction                                                                                                                                                                                                   | Rationale                                                                                                                                                                         |
| :------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Framework & Rendering**       | **Vite 8 + TanStack Start (Static Prerendering / SSG) + TanStack Router + React 19**                                                                                                                                  | Mirrors `apps/platform` identically inside the Bun workspaces monorepo while emitting crawlable static HTML for SEO, `< 20 ms` global CDN TTFB, and zero runtime server overhead. |
| **Styling & UI Kit**            | **Tailwind CSS v4 + Shadcn UI (Radix primitives) + Lucide Icons + `motion/react`**                                                                                                                                    | Reuses Subiza's exact styling primitives, semantic utilities, and accessible Radix components.                                                                                    |
| **Design Tokens & Typography**  | **Shared canonical tokens (`packages/shared/src/design-tokens.ts`) + `Inter Variable` & `JetBrains Mono Variable`**                                                                                                   | Guarantees 100% visual continuity when a user transitions from `subiza.xyz` to `app.subiza.xyz`.                                                                                  |
| **Theme Strategy**              | **Dark-first obsidian (`#0B0C0E`) with warm gold (`#D6A829`) accents + Light Mode toggle (`#FAFAFA`)**                                                                                                                | Delivers an unmistakable premium developer-tool aesthetic on first load while giving light-mode readers a crisp, WCAG AA–verified experience.                                     |
| **Positioning & CTA Hierarchy** | **Cloud-primary CTA (`Start Free on Cloud` → `app.subiza.xyz`) + Self-Host secondary CTA (`Self-Host in 3 min` / Docker snippet)**                                                                                    | Drives immediate SaaS signups while celebrating Subiza's Apache-2.0 self-hostable core (`< 350 MB` RAM, 2 containers).                                                            |
| **Product Showcase Strategy**   | **Interactive React product simulations + live embedded `@subiza/widget`**                                                                                                                                            | Lets visitors experience `0 ms` inbox triage, MCP approval cards, `< 15 KB` widget weight, and BYOK savings firsthand—and dogfoods the real Subiza widget on the site itself.     |
| **Feature Scope**               | **Full `M0`–`M7` platform vision presented seamlessly as the product surface**                                                                                                                                        | Presents Subiza as a cohesive, complete AI-native support platform without fragmented "Coming Soon" badges.                                                                       |
| **Pricing Architecture**        | **Flat workspace pricing (zero per-seat tax) + `$0` BYOK AI markup**: Self-Hosted Free (Apache-2.0) + Cloud Starter (`$0`), Growth (`$39/mo`), Scale (`$129/mo`), Enterprise (`Custom` `/ee`) + Monthly/Annual toggle | Directly undercuts legacy per-seat + per-resolution pricing (Intercom/Zendesk) with radical transparency.                                                                         |
| **Supporting Routes & Flows**   | **Env-driven cross-domain URLs + Enterprise Contact/Demo modal (Zod validated) + `/privacy`, `/terms`, and branded `404`**                                                                                            | Zero dead links or hardcoded domains; production subdomains remain swappable through environment variables.                                                                       |

---

## 2. Domain Topology & Environment Configuration

All cross-origin links, SEO canonicals, and the live widget embed are configured through a single typed env module (`apps/marketing/src/lib/site-config.ts`) validated at build/runtime with Zod:

| Environment Variable       | Production Default                      | Purpose                                                                                                           |
| :------------------------- | :-------------------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| `VITE_SITE_URL`            | `https://subiza.xyz`                    | Canonical URLs, `sitemap.xml`, Open Graph `og:url`, and JSON-LD metadata                                          |
| `VITE_PLATFORM_URL`        | `https://app.subiza.xyz`                | Primary Cloud CTAs (`/signup`, `/login`, workspace launch links)                                                  |
| `VITE_DOCS_URL`            | `https://docs.subiza.xyz`               | Header, footer, and developer documentation links                                                                 |
| `VITE_GITHUB_URL`          | `https://github.com/jeandedieuH/subiza` | Open-source repo links, Apache-2.0 license badges, self-host CTAs                                                 |
| `VITE_WIDGET_WORKSPACE_ID` | _(optional)_                            | When set, mounts the live `@subiza/widget` `loader.js` on the marketing site                                      |
| `VITE_WIDGET_HOST`         | `https://app.subiza.xyz`                | Origin serving `/widget/loader.js` and WebSocket chat for the embedded widget                                     |
| `VITE_CONTACT_WEBHOOK_URL` | _(optional)_                            | Optional webhook/API target for the Enterprise / Book Demo modal; falls back to mailto/confirmation UX when unset |

---

## 3. Visual Direction & Shared Design System

### 3.1 Aesthetic Philosophy: _Obsidian & Gold Precision_

Subiza's brand stands apart from generic indigo/purple SaaS templates by pairing **obsidian graphite engineering precision** with **warm metallic gold** accents:

- **Obsidian Depth & Hairline Structure (Dark Default):**
  - Canvas: `#0B0C0E` (`--background`), elevated cards: `#111317` (`--card`), subtle inset panels: `#181B21` (`--muted`), crisp `1px` structural borders: `#232730` (`--border`).
  - Subtle atmospheric gold glow (`radial-gradient` using `color-mix(in oklab, var(--primary) 12%, transparent)`) behind the hero headline and the highlighted Growth pricing card—restrained, never muddy or neon.
  - Fine `1px` architectural grid/dot accents masked softly at section edges so pages feel engineered rather than decorative.
- **Crisp Editorial Paper (Light Toggle):**
  - Canvas: `#FAFAFA`, pure `#FFFFFF` cards with `#E4E4E7` borders and soft `--sbz-shadow-md` elevation.
  - Gold text shifts automatically to `--primary-text` (`#926E1C` in light mode vs `#DAB753` in dark mode) to maintain WCAG 2.1 AA contrast everywhere.
- **Accessible Gold CTAs:**
  - Primary buttons use `bg-primary` (`#D6A829`) with `text-primary-foreground` (`#181207` deep espresso-black—never white text on gold), `hover:bg-primary-hover`, and subtle top inner-highlight (`inset 0 1px 0 rgb(255 255 255 / 0.25)`) for tactile polish.

### 3.2 Canonical Token Synchronization (`packages/shared`)

`packages/shared/src/design-tokens.ts` remains the **single source of truth**:

1. Extend `packages/shared/scripts/generate-design-tokens.ts` to emit identical `tokens.generated.css` files to both:
   - `apps/platform/src/styles/tokens.generated.css`
   - `apps/marketing/src/styles/tokens.generated.css`
2. `bun run check:tokens` validates **both** targets in CI so the marketing site and platform UI can never visually drift.
3. `apps/marketing/src/styles/globals.css` imports `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`, `tailwindcss`, and `./tokens.generated.css`, adding marketing-only typography scale utilities and subtle surface effects (`.surface-grid`, `.gold-aura`, `.glass-nav`) composed purely from semantic CSS variables.

### 3.3 Typography System

Strictly unified with `apps/platform` (`Inter Variable` + `JetBrains Mono Variable` with `"cv02", "cv03", "cv04", "cv11"` OpenType features):

| Role                            | Font                            | Size (Mobile → Desktop)                     | Weight / Tracking / Leading | Usage                                                                                  |
| :------------------------------ | :------------------------------ | :------------------------------------------ | :-------------------------- | :------------------------------------------------------------------------------------- |
| **Display Hero (`h1`)**         | Inter Variable                  | `36px → 64px` (`clamp(2.25rem, 5vw, 4rem)`) | `600`, `-0.04em`, `1.06`    | Landing hero headline (short, punchy, 2 lines max)                                     |
| **Page Title (`h1` subpages)**  | Inter Variable                  | `32px → 48px`                               | `600`, `-0.035em`, `1.1`    | `/features` and `/pricing` headers                                                     |
| **Section Heading (`h2`)**      | Inter Variable                  | `26px → 38px`                               | `600`, `-0.03em`, `1.15`    | Major section headers                                                                  |
| **Card / Feature Title (`h3`)** | Inter Variable                  | `18px → 20px`                               | `600`, `-0.02em`, `1.3`     | Bento cards, tier headers, deep-dive blocks                                            |
| **Body Lead**                   | Inter Variable                  | `16px → 18px`                               | `400`, `-0.01em`, `1.6`     | Hero & section subtitles (`text-muted-foreground`, max-width `60ch`)                   |
| **Body Copy**                   | Inter Variable                  | `14px → 15px`                               | `400`, `0`, `1.6`           | Card descriptions, FAQ answers, legal prose                                            |
| **Mono Eyebrow / Spec / Kbd**   | JetBrains Mono                  | `11px → 12px`                               | `500`, `0.06em`, `1.4`      | Category labels, latency badges (`< 15 KB`, `< 20 ms`), shortcuts (`⌘K`), CLI commands |
| **Tabular Metric / Price**      | Inter Variable (`tabular-nums`) | `28px → 44px`                               | `600`, `-0.03em`, `1.0`     | Benchmark strip, pricing figures, calculator savings                                   |

### 3.4 Brand Assets & Theme Switching

- Share the existing trimmed lockups from `apps/platform/public/images/` into `apps/marketing/public/images/`:
  - `logo-white-trimmed.png` (dark mode header/footer)
  - `logo-trimmed.png` (light mode header/footer)
  - `icon-trimmed.png` (favicon, mobile mark, compact widgets)
- **Zero-FOUC Theme Initialization:**
  - Inline tiny `<script>` in the document `<head>` before hydration that reads `localStorage.getItem('subiza-marketing-theme')`, defaulting to `'dark'` when unset, and applies `.dark` to `<html>` immediately before first paint.
  - Zustand store (`src/stores/theme-store.ts`) syncs theme toggles smoothly across header toggle, `BrandLogo`, and interactive product demos.

### 3.5 Motion Language

- Powered by `motion/react` (`LazyMotion` + `domAnimation` to keep bundle weight minimal) + pure CSS transitions using `--sbz-motion-ease-out` (`cubic-bezier(0.16, 1, 0.3, 1)`).
- **Choreography Rules:**
  - Hero copy and interactive inbox frame enter with a subtle `12px` vertical rise + opacity fade (`240ms`, staggered `60ms`), never delaying LCP paint.
  - Scroll reveals use `viewport={{ once: true, amount: 0.15 }}` with crisp `180–260ms` easing—no bouncy springs or distracting parallax.
  - Tab/pill indicators (billing toggle, code switcher, inbox threads) use `layoutId` sliding highlights.
  - Global `<MotionConfig reducedMotion="user">` + CSS `@media (prefers-reduced-motion: reduce)` disable all spatial movement for sensitive users.

---

## 4. Technical Architecture & Monorepo Structure

### 4.1 Package & Directory Blueprint

```text
apps/marketing/
├── package.json                          # @subiza/marketing (TanStack Start + Vite 8 + React 19 + Tailwind v4)
├── tsconfig.json                         # Extends ../../tsconfig.base.json (strict TS 7)
├── vite.config.ts                        # Vite 8 + @tanstack/react-start (prerender enabled) + @tailwindcss/vite
├── public/
│   ├── images/
│   │   ├── icon-trimmed.png
│   │   ├── logo-trimmed.png
│   │   ├── logo-white-trimmed.png
│   │   └── og-default.png                # 1200x630 obsidian & gold Open Graph card
│   ├── robots.txt
│   └── llms.txt                          # AI-crawler friendly overview of Subiza & marketing pages
└── src/
    ├── router.tsx                        # TanStack Router setup + scroll restoration + defaultNotFoundComponent
    ├── routes/
    │   ├── __root.tsx                    # Document shell, FOUC dark script, fonts, meta, Navbar, Footer, Modals, WidgetLoader
    │   ├── index.tsx                     # / — Landing page
    │   ├── features.tsx                  # /features — Deep-dive capabilities & interactive playgrounds
    │   ├── pricing.tsx                   # /pricing — Flat pricing, savings calculator, comparison matrix, FAQ
    │   ├── privacy.tsx                   # /privacy — Privacy Policy
    │   └── terms.tsx                     # /terms — Terms of Service
    ├── components/
    │   ├── ui/                           # Shadcn UI primitives (button, badge, card, dialog, tabs, accordion, slider, switch, tooltip, input)
    │   ├── brand/
    │   │   └── brand-logo.tsx            # Theme-aware BrandLogo & BrandIcon
    │   ├── layout/
    │   │   ├── site-header.tsx           # Sticky glass navbar + mobile drawer + theme toggle
    │   │   ├── site-footer.tsx           # Structured 4-column footer + Apache-2.0 badge + status pill
    │   │   ├── section-shell.tsx         # Consistent max-w-7xl spacing, eyebrows, optional subtle grid
    │   │   └── not-found-page.tsx        # Branded 404 recovery experience
    │   ├── demos/
    │   │   ├── interactive-inbox-hero.tsx        # Clickable 3-pane mini-inbox (RAG trace, MCP approval, Slack/Linear)
    │   │   ├── command-palette-preview.tsx       # Interactive Cmd+K overlay inside the hero demo
    │   │   ├── widget-playground.tsx             # < 15 KB byte comparison + live color/radius/RTL widget preview
    │   │   ├── ai-mcp-playground.tsx             # Autonomous / Copilot / MCP Guardrail + PII scrubber simulator
    │   │   ├── developer-code-tabs.tsx           # Docker Compose, YAML Workflow, React SDK, Live Card JSON switcher
    │   │   └── savings-calculator.tsx            # Interactive seats + AI resolutions BYOK vs Intercom/Zendesk calculator
    │   ├── landing/
    │   │   ├── hero-section.tsx
    │   │   ├── metrics-strip.tsx
    │   │   ├── pillars-bento.tsx
    │   │   ├── ai-economics-spotlight.tsx
    │   │   ├── developer-spotlight.tsx
    │   │   ├── security-architecture-band.tsx
    │   │   └── final-cta-band.tsx
    │   ├── features/
    │   │   ├── features-hero.tsx
    │   │   ├── features-subnav.tsx               # Sticky anchor navigation with active scroll-spy pill
    │   │   ├── inbox-feature-section.tsx
    │   │   ├── widget-feature-section.tsx
    │   │   ├── ai-mcp-feature-section.tsx
    │   │   ├── channels-feature-section.tsx
    │   │   ├── help-center-feature-section.tsx
    │   │   ├── workflows-api-feature-section.tsx
    │   │   └── security-selfhost-section.tsx
    │   ├── pricing/
    │   │   ├── pricing-hero.tsx                  # Headline + Monthly/Annual toggle
    │   │   ├── pricing-cards.tsx                 # Cloud Starter/Growth/Scale/Enterprise + Self-Hosted Apache-2.0 card
    │   │   ├── comparison-matrix.tsx             # Full grouped feature matrix across Self-Hosted & Cloud tiers
    │   │   ├── cloud-vs-selfhost-strip.tsx       # Clear decision helper
    │   │   └── pricing-faq.tsx                   # Accessible Radix Accordion FAQ
    │   ├── modals/
    │   │   └── enterprise-contact-modal.tsx      # Zod + React Hook Form "Talk to Sales / Book Demo" dialog
    │   └── widget/
    │       └── subiza-widget-loader.tsx          # Safe client-only mount of @subiza/widget loader.js
    ├── content/                                  # Static typed data modules (zero hardcoded copy blobs in JSX)
    │   ├── navigation.ts
    │   ├── landing.ts
    │   ├── features.ts
    │   ├── demos.ts
    │   ├── pricing.ts
    │   └── legal.ts
    ├── stores/
    │   ├── theme-store.ts                        # Dark/Light theme state persisted to localStorage
    │   └── modal-store.ts                        # Enterprise contact modal open state + optional source context
    ├── lib/
    │   ├── site-config.ts                        # Zod-validated env URLs & helpers (platformUrl, docsUrl, etc.)
    │   ├── seo.ts                                # Reusable route head/OG/Twitter/JSON-LD builder (RORO)
    │   └── utils.ts                              # cn() helper (clsx + tailwind-merge)
    └── styles/
        ├── globals.css
        └── tokens.generated.css                  # Auto-generated from packages/shared/src/design-tokens.ts
```

### 4.2 Static Prerendering (SSG), SEO & Performance Budgets

- **TanStack Start Static Prerendering:** Configure `prerender: { enabled: true, crawlLinks: true }` in `vite.config.ts` so `/`, `/features`, `/pricing`, `/privacy`, `/terms`, and `/404` emit complete static HTML + hydrated client bundles into `dist/client/`.
- **Automated `sitemap.xml`:** Generated at build time using `VITE_SITE_URL` listing `/`, `/features`, `/pricing`, `/privacy`, and `/terms`.
- **Structured Data (JSON-LD):**
  - `/` embeds `Organization` + `SoftwareApplication` schema (open-source Apache-2.0 + Cloud SaaS).
  - `/pricing` embeds `FAQPage` + `Offer` schema for rich search snippets.
- **Live Widget Dogfooding (`SubizaWidgetLoader`):**
  - Mounts inside `__root.tsx` only on the client when `VITE_WIDGET_WORKSPACE_ID` is configured.
  - Injects `<script async type="module" src="${VITE_WIDGET_HOST}/widget/loader.js">` passing `workspaceId` and syncing the active dark/light theme—proving `< 15 KB` Shadow DOM isolation directly on `subiza.xyz`.
- **Strict Marketing Performance Budgets:**
  - Lighthouse Performance, Accessibility, Best Practices, and SEO: **`>= 98`** on desktop and **`>= 95`** on mobile.
  - Largest Contentful Paint (LCP): **`< 1.2 s`**; Cumulative Layout Shift (CLS): **`0.00`**.
  - Interactive demo components below the fold lazy-loaded via `React.lazy` + `<Suspense>` with height-matched skeletons to eliminate layout shift.

### 4.3 Root Monorepo Scripts & Deployment Topology

Update root `package.json`:

- `dev:marketing`: `"turbo run dev --filter=@subiza/marketing"` (the `dev` task depends on cacheable design-token generation)
- `build:marketing`: `"turbo run build --filter=@subiza/marketing"` (the `build` task also depends on design-token generation)
- `preview:marketing`: `"bun --filter @subiza/marketing preview"`
- Ensure `bun run lint` and `bun run typecheck` cover `apps/marketing` automatically through the root Turborepo tasks.

**Deployment Options for `subiza.xyz` + `app.subiza.xyz`:**

1. **Edge Static Hosting (Recommended for `subiza.xyz`):** Deploy `apps/marketing/dist/client` directly to Cloudflare Pages or Vercel with immutable asset caching (`Cache-Control: public, max-age=31536000, immutable` on `/assets/*`), while `app.subiza.xyz` points to `deploy/Caddyfile` → `subiza-app:3000`.
2. **Unified Caddy Hosting (Single VPS / Self-Managed):** Add a `subiza.xyz` static `file_server` block to `deploy/Caddyfile` serving `apps/marketing/dist/client` alongside `APP_DOMAIN=app.subiza.xyz` proxying to `subiza-app:3000`.

---

## 5. Global Chrome, Modals & Supporting Routes

### 5.1 Sticky Navigation Bar (`SiteHeader`)

- **Dimensions:** `64px` height, `sticky top-0 z-50`, translucent backdrop (`bg-background/80 backdrop-blur-md border-b border-border/70`).
- **Left:** `<BrandLogo className="h-6" />` linking to `/`.
- **Center (Desktop):** Clean 4-item nav with crisp active indicator:
  - `Features` (`/features`)
  - `Pricing` (`/pricing`)
  - `Docs` (`VITE_DOCS_URL`, external icon subtly on hover)
  - `GitHub` (`VITE_GITHUB_URL`, small GitHub mark + optional Apache-2.0 tooltip)
- **Right Cluster:**
  - Theme toggle icon button (Sun / Moon, `aria-label="Toggle color theme"`)
  - `Sign in` ghost button → `${VITE_PLATFORM_URL}/login`
  - `Start Free` gold primary CTA → `${VITE_PLATFORM_URL}/signup`
- **Mobile (`< md`):** Logo + Theme toggle + hamburger drawer (Radix Dialog/Sheet) listing all links, `Sign in`, `Start Free on Cloud`, and `Self-Host (Docker)`.

### 5.2 Structured Footer (`SiteFooter`)

- Clean top hairline border (`border-border`), 5-column responsive grid (`2fr 1fr 1fr 1fr 1fr`):
  - **Brand Column:** `<BrandLogo />`, concise tagline (_"Subiza — Kinyarwanda for 'answer'. Ultra-lightweight, AI-native, self-hostable customer support."_), Apache-2.0 badge, subtle system status indicator (`All Cloud systems operational`), and GitHub/X links.
  - **Product:** Features (`/features`), Pricing (`/pricing`), Live Widget (`/features#widget`), AI & MCP (`/features#ai-mcp`), Help Center (`/features#help-center`).
  - **Developers:** Documentation (`VITE_DOCS_URL`), Self-Host Guide (`/features#self-host`), GitHub (`VITE_GITHUB_URL`), OpenAPI 3.1 Spec (`/features#workflows-api`), CLI & GitOps (`/features#workflows-api`).
  - **Cloud & Enterprise:** Start Free (`VITE_PLATFORM_URL/signup`), Sign In (`VITE_PLATFORM_URL/login`), Pricing Calculator (`/pricing#calculator`), Talk to Sales (opens `EnterpriseContactModal`).
  - **Legal:** Privacy Policy (`/privacy`), Terms of Service (`/terms`), Security (`/features#self-host`).
- Bottom bar: copyright + `Apache-2.0 Open Core · Built with Bun, ElysiaJS & PostgreSQL`.

### 5.3 Enterprise Contact / Book Demo Modal (`EnterpriseContactModal`)

- Triggered from the Enterprise pricing card, Enterprise `/ee` callout, and footer "Talk to Sales".
- Uses Shadcn `Dialog` + `react-hook-form` + `zod` schema:
  - Fields: Full Name, Work Email, Company, Team Size (`1–10`, `11–50`, `51–200`, `200+`), Deployment Interest (`Subiza Cloud Enterprise`, `Self-Hosted /ee License`, `Migration from Intercom/Zendesk`), Notes.
  - Guard clauses & validation errors rendered inline with accessible `aria-describedby`.
  - On submit: `POST`s JSON to `VITE_CONTACT_WEBHOOK_URL` if configured; otherwise displays an instant polished confirmation state with a pre-filled `mailto:` fallback button so there are **zero dead interactions** even before a CRM webhook is wired up.

### 5.4 Supporting Routes (`/privacy`, `/terms`, `404`)

- `/privacy` and `/terms`: Clean `max-w-3xl` single-column editorial typography with sticky last-updated badge, anchor-linked table of contents, and crisp readable contrast in both dark and light modes.
- **Custom `404` (`NotFoundPage`):** Centered obsidian card with monospace `404 // ROUTE_NOT_FOUND` badge, concise copy, and dual action buttons (`Back to Home`, `Explore Features`).

---

## 6. Page-by-Page UI/UX Blueprints

### 6.1 Landing Page (`/`) — Narrative & Conversion Funnel

Designed as a tight, high-conviction 8-band narrative moving from **immediate clarity → interactive proof → quantitative credibility → capability breadth → economic differentiation → developer trust → conversion**.

#### Band 1: Hero Section (`HeroSection`)

- **Layout:** Centered single-column header (`max-w-4xl`) over a subtle masked grid and soft radial gold aura, immediately flowing into the flagship interactive inbox showcase below (so both the value proposition and product proof are visible right at the fold).
- **Eyebrow Pill:** Monospace gold-accented badge: `APACHE-2.0 OPEN CORE · MANAGED CLOUD & SELF-HOSTED`.
- **Headline (`h1`):**
  > **Customer support engineered for speed, AI transparency, and zero lock-in.**
- **Subheadline:**
  > Linear-grade inbox speed, a `< 15 KB` Shadow DOM widget, zero-markup BYOK + MCP agentic AI, and a two-container Postgres stack. Start in seconds on Subiza Cloud or self-host in under 3 minutes.
- **CTA Cluster:**
  - **Primary (Gold):** `Start Free on Cloud` + right arrow → `${VITE_PLATFORM_URL}/signup`
  - **Secondary (Obsidian Surface + Border):** `Self-Host in 3 min` → smooth-scrolls to `#developer-spotlight` (or opens quick Docker copy pill)
  - **Inline Copyable Terminal Pill (underneath CTAs):** `$ docker compose up -d` with one-click copy icon + toast feedback (`Copied!`) and `View on GitHub` link.
- **Micro-Trust Strip:** Four crisp mono-badged guarantees separated by subtle dots: `No per-seat tax` · `$0 AI token markup` · `< 350 MB idle RAM` · `Postgres 17 + pgvector`.

#### Band 2: Flagship Interactive Product Showcase (`InteractiveInboxHero`)

- **Visual Frame:** Sleek obsidian window chrome (`rounded-2xl border border-border bg-card shadow-overlay`) with subtle top hairline highlight, replicating Subiza's real 3-pane Agent Inbox (`apps/platform`):
  - **Left Rail (`180px`, collapsible on mobile):** Workspace switcher (`Acme Cloud`), views (`My Inbox`, `Pending AI`, `Unassigned`, `Resolved`) with live badge counts, plus a clickable `⌘K` Command Palette button.
  - **Thread List (`240px`, horizontal tabs on mobile):** 3 clickable realistic support conversations:
    1. **MCP Approval Request (`Pending AI · Urgent`):** Customer asks to refund invoice `#INV-4092 ($48.00)` after accidental duplicate charge. Shows an **inline MCP Tool Approval Card** (`stripe.create_refund`, Zod guardrail check `amount <= $100 ✓`, buttons: **`Approve & Execute`** / `Edit Args` / `Reject`). Clicking **Approve** runs a crisp `180ms` optimistic transition, marks the refund executed, streams the grounded reply, and logs the `ai_trace`!
    2. **Autonomous Hybrid RAG Reply (`AI Resolved · 96% conf`):** Customer asks about `ERR_RLS_401` and custom domains. Shows a grounded answer with clickable inline citation chips (`[1] Custom Domains & Caddy TLS`) and an expandable **`ai_trace` drawer** displaying: `Hybrid RRF: 14ms · Model: claude-sonnet (BYOK) · 1,420 tokens · Est. cost: $0.0041 ($0 markup)`.
    3. **Engineering Escalation (`Slack Connect + Linear`):** Customer reports webhook retry timing in shared Slack Connect channel. Shows live presence pill (`Maya is viewing`), linked Linear badge (`ENG-418 · In Progress`), internal amber note (`@alex`), and a working Tiptap-style quick reply bar.
  - **Right Context Inspector (`240px`, desktop):** Declarative **Live Customer Card** (`Plan: Scale`, `MRR: $129`, `Region: eu-central`, `Last deploy: 12m ago`) pulled via signed JSON webhook + HMAC verified badge.
- **Interactive `⌘K` Overlay:** Pressing `⌘K` (or clicking the palette button inside the demo) opens a real working mini command palette (`Resolve thread [E]`, `Switch to MCP Demo`, `Toggle Dark/Light`, `Jump to Pricing`).

#### Band 3: Quantitative Engineering Proof Strip (`MetricsStrip`)

- Clean 4-column horizontal border-divided bar (`border-y border-border bg-card/40`) with large tabular numerals and concise mono labels:
  1. **`< 15 KB`** — Gzipped Shadow DOM web widget (`loader.js < 3 KB` + lazy `chat.js`)
  2. **`< 50 ms`** — p95 API & WebSocket ingestion (`0 ms` perceived optimistic inbox triage)
  3. **`< 20 ms`** — Hybrid RAG retrieval (`pgvector halfvec` HNSW + `tsvector` RRF)
  4. **`< 350 MB`** — Full self-hosted idle RAM across just 2 Docker containers

#### Band 4: Core Capabilities Bento Grid (`PillarsBento`)

- Asymmetric 12-column Bento grid (6 crafted cards with hairline borders, subtle hover border brightening, and crisp mini visual schematics inside each card):
  1. **Span 7 — Keyboard-First 3-Pane Inbox:** Highlights `J/K/E/H/A/R/N` shortcut badges, live viewing/typing presence, Tiptap slash commands, and optimistic TanStack Query sync.
  2. **Span 5 — Safe Agentic MCP Tool Runner:** Shows `auto_allow` / `require_approval` / `disabled` policy badges + Zod argument guardrails (`amount <= 100`).
  3. **Span 5 — Zero-Markup BYOK AI Engine:** Provider pill strip (`OpenAI`, `Anthropic`, `Gemini`, `OpenRouter`, `Ollama / vLLM`) + 3-tier routing diagram (`Router → Support Agent → Copilot`) + optional PII scrubber.
  4. **Span 7 — Featherweight Widget & Mobile SDKs:** Visual payload bar showing Subiza (`14.2 KB`) vs legacy widgets (`380 KB+`), Constructable Stylesheets CSP safety, RTL/i18n, `@subiza/react`, and `@subiza/react-native` (Expo).
  5. **Span 6 — Omnichannel & Engineering Sync:** Unified timeline icons for Bi-Directional Email (Webhook + SMTP/IMAP), Slack Connect, Discord, WhatsApp Cloud API, GitHub Issues, and Linear.
  6. **Span 6 — Bun-Native SSR Help Center + `/llms.txt`:** Highlights `< 15 ms` cached SSR TTFB, custom domains (`help.acme.com`), GitHub docs sync, and native `/llms.txt` + `.md` routes for coding agents.
- Footer link below grid: `Explore all 24+ platform capabilities →` (`/features`).

#### Band 5: AI & Pricing Economics Spotlight (`AiEconomicsSpotlight`)

- **2-Column Split Layout:**
  - **Left (Narrative):** Eyebrow `TRANSPARENT ECONOMICS`, heading _"Stop paying $0.99 per AI resolution and $89 per seat."_ Explains how legacy helpdesks tax teams twice—once for every engineer who opens the inbox, and again with steep AI token markups. Subiza charges a flat workspace fee on Cloud (or `$0` self-hosted) and lets you bring your own API keys at raw provider rates (or opt into near-cost Managed AI Credits).
  - **Right (Compact Interactive Savings Preview Card):** Pre-wired mini comparison card (`15 seats · 2,500 AI replies/mo`):
    - Legacy Helpdesk + AI Add-on: `~$3,810 / mo` (muted/crossed)
    - Subiza Growth + BYOK AI: **`$54 / mo`** (`$39` flat workspace + `~$15` raw LLM tokens)
    - Gold highlight pill: **`Save $45,072 / year`** + button `Customize in Savings Calculator →` (`/pricing#calculator`).

#### Band 6: Built for Developers & Self-Hosters (`DeveloperSpotlight`, `#developer-spotlight`)

- **2-Column Split Layout:**
  - **Left:** Eyebrow `DEVELOPER-FIRST ARCHITECTURE`, heading _"GitOps workflows, OpenAPI 3.1, and 2-container self-hosting."_ Bullets highlighting zero Redis/Elasticsearch requirement on single node, `subiza sync` CLI, Standard Webhooks with DLQ replay, and seamless scale-out (`PUBSUB_DRIVER=valkey`, `STORAGE_DRIVER=s3`).
  - **Right (`DeveloperCodeTabs`):** High-craft obsidian code window with 4 interactive tabs + one-click Copy button:
    1. `docker-compose.yml` (2 containers: `subiza-app` + `pgvector:pg17`, `AUTO_MIGRATE=true`, `< 350 MB` RAM)
    2. `workflow.yaml` (GitOps "Enterprise Urgent Escalation" rule from `main-development-plan.md`)
    3. `embed.tsx` (`<SubizaProvider workspaceId="..." userHash={hmac} />`)
    4. `live-card.json` (Declarative HMAC-signed Customer Card JSON blocks)

#### Band 7: Security, Privacy & Multi-Tenant Architecture (`SecurityArchitectureBand`)

- Clean 3×2 dense spec grid (no fluff, pure engineering trust):
  - **PostgreSQL 17 Row-Level Security (`FORCE RLS`)** — Non-superuser `subiza_app` role + transaction-scoped `SET LOCAL app.workspace_id`.
  - **AES-256-GCM Envelope Encryption** — BYOK keys, IMAP/SMTP creds, and webhook secrets bound to tenant AAD with zero-downtime key rotation.
  - **Outbound SSRF Protection** — DNS pre-resolution, private/metadata CIDR blocking, and pinned IP connections on every MCP/webhook/crawler call.
  - **Pre-LLM PII Redaction** — Optional reversible scrubbing of credit cards, SSNs, bearer tokens, emails, and phones before external AI calls.
  - **One-Click GDPR Export & Erasure** — Cryptographic PII removal preserving anonymized analytics rollups + automated retention crons.
  - **Enterprise `/ee` Governance** — SAML 2.0 / OIDC SSO, SCIM provisioning, custom granular RBAC, and immutable SIEM audit exports.

#### Band 8: Dual-Track Final CTA Band (`FinalCtaBand`)

- Framed elevated obsidian card with subtle gold top border gradient (`via-primary/60`) and centered typography:
  - Headline: **"Ready to replace your bloated helpdesk?"**
  - Subtitle: _"Launch on Subiza Cloud in 60 seconds with unlimited seats, or spin up the Apache-2.0 stack on your own server."_
  - CTAs: `Start Free on Cloud` (gold primary → `app.subiza.xyz/signup`) · `Self-Host via Docker` (secondary → `VITE_GITHUB_URL`) · `Talk to Sales` (ghost → opens `EnterpriseContactModal`).

---

### 6.2 Features Page (`/features`) — Deep-Dive Capabilities & Playgrounds

Structured for evaluators, CTOs, and heads of support who want deep technical proof without drowning in walls of text.

#### 1. Compact Header + Sticky Anchor Sub-Nav (`FeaturesHero` + `FeaturesSubnav`)

- **Header:** Eyebrow `PLATFORM CAPABILITIES`, title _"Every layer engineered for speed, autonomy, and control."_, concise subheadline + quick CTA (`Try Subiza Cloud Free` / `View Pricing`).
- **Sticky Sub-Nav (`top-16`):** Horizontal scrollable pill strip with scroll-spy active gold indicator:
  `Inbox` · `Widget & SDKs` · `AI & MCP` · `Channels` · `Help Center` · `Workflows & API` · `Security & Self-Host`

#### 2. Section `#inbox` — Precision Agent Inbox (`InboxFeatureSection`)

- 2-column feature breakdown + interactive **Keyboard Shortcut Explorer** (hover/click any keycap `⌘K`, `J/K`, `E`, `H`, `A`, `R`, `N`, `⌘.` to highlight its exact action and response time).
- Key cards:
  - 3-Pane Split Architecture (`240px` rail · `340px` virtualized list · flex timeline + `320px` inspector)
  - `0 ms` Optimistic State Sync (TanStack Query + Zustand + Elysia `uWebSockets` with monotonic `seq_num` gap catch-up)
  - Real-Time Collision Prevention (`Alice is viewing` / `Alice is typing...`)
  - Tiptap Rich-Markdown Composer (`/` macros & KB insertion, `@mentions` in amber internal notes, drag/paste attachments, one-click Copilot Draft)

#### 3. Section `#widget` — `< 15 KB` Shadow DOM Widget & Mobile SDKs (`WidgetFeatureSection`)

- **Interactive Widget Playground (`WidgetPlayground`):**
  - **Left:** Interactive customizer allowing visitors to pick a brand color swatch (Subiza Gold `#D6A829`, Emerald, Cobalt, Coral, Slate), toggle Border Radius (`Sharp` / `Rounded` / `Pill`), and flip **`LTR ↔ RTL`** (with Arabic/French/English greeting presets). Live WCAG contrast badge shows how Subiza automatically selects readable foreground ink (`#181207` vs `#FFFFFF`).
  - **Right:** Live miniature interactive widget preview reflecting those overrides + **Payload Budget Visualizer** showing `loader.js` (`2.6 KB`) + lazy `chat.js` (`11.4 KB`) = **`14.0 KB` gzip** vs typical `350–550 KB` helpdesk scripts.
- Companion cards below:
  - **Strict Host Isolation:** Open/Closed Shadow DOM + Constructable Stylesheets (`adoptedStyleSheets`, zero `unsafe-inline` CSP violations).
  - **HMAC-SHA256 Identity Merge:** Transactional anonymous-to-authenticated contact merging without duplicate profiles.
  - **`@subiza/react` & `@subiza/react-native` (Expo):** Native mobile chat sheet, attachment picker, and Expo Push Notification hooks + Proactive Widget Triggers.

#### 4. Section `#ai-mcp` — BYOK AI Engine, Hybrid RAG & MCP Tool Runner (`AiMcpFeatureSection`)

- **Interactive AI & MCP Guardrail Playground (`AiMcpPlayground`):**
  - Mode segmented control: **`Autonomous RAG`** | **`Copilot Draft`** | **`MCP Tool Approval`** + toggle **`PII Redaction: ON/OFF`**.
  - Shows a live simulated customer prompt containing a masked email/card (when PII Redaction is ON, visually highlights `[EMAIL_1]` / `[CARD_1]` scrubbing before hitting the LLM).
  - Displays the **Hybrid RRF Pipeline** visual step bar (`halfvec HNSW Top-30` + `tsvector Lexical Top-30` → `RRF Merge (k=60)` → `14 ms`), retrieved chunk citations, Zod structured output confidence meter (`0.94`), and interactive MCP tool execution card with editable argument guardrail validation (e.g., entering `$150` triggers the server-side Zod guardrail `Blocked: exceeds $100 max_refund policy`!).
- Supporting spec cards:
  - **Zero-Lock-In Dimension-Agnostic Vectors:** Switch between OpenAI (`1536d`), Gemini (`768d`), or `3072d` models with zero-downtime `pg-boss` dual-write atomic swaps.
  - **3-Tier Cost Routing:** Route simple triage to ultra-cheap classifier models, RAG replies to fast frontier models, and escalations to high-reasoning models across OpenAI, Anthropic, Gemini, OpenRouter, or self-hosted Ollama/vLLM.
  - **Automatic Confidence & Sentiment Escalation:** Pins a 3-bullet internal summary for human agents whenever confidence drops below threshold or sentiment spikes negative.

#### 5. Section `#channels` — Omnichannel & Engineering Integrations (`ChannelsFeatureSection`)

- Crisp 6-card grid showing how every channel converges into the same append-only conversation timeline:
  1. **Bi-Directional Email (Dual Mode):** Webhook/API adapters (Resend, Postmark, Mailgun, SES, Emailit, Cloudflare Email Workers) _plus_ built-in SMTP + IMAP IDLE/polling for zero-third-party self-hosting, RFC 5322 multi-heuristic threading, and HTML sanitization.
  2. **Slack Connect:** Bidirectional shared customer channels syncing threads, files, and emoji reactions while keeping internal notes private.
  3. **Discord Support Bridge:** Maps forum posts/threads into Subiza conversations with synced resolution state.
  4. **GitHub Issues & Linear:** Two-way issue linking right from `⌘K` with live status badges and automatic re-open/notes on engineering close.
  5. **WhatsApp Cloud API:** Native Meta webhook ingestion, media storage, 24-hour customer service window tracking, and approved template triggers.
  6. **Scoped REST & Webhook API:** Ingest custom channels or product feedback flows directly into the timeline.

#### 6. Section `#help-center` — Bun-Native SSR Help Center & Knowledge Base (`HelpCenterFeatureSection`)

- 2-column showcase:
  - **Left:** Multi-source KB ingestion diagram (`Native KB Editor`, `GitHub Docs Sync`, `PDF / Markdown Uploads`, `SSRF-Safe URL & Sitemap Crawler`) feeding both the Help Center and Hybrid RAG index.
  - **Right:** Stylized terminal/browser dual preview showing a `< 15 ms` cached SSR article (`ETag` + Shiki compiled cache) side-by-side with its auto-generated **`/llms.txt`** and **`/articles/custom-domains.md`** endpoints for AI coding agents.
- Highlights: Custom domains (`help.acme.com`) with automatic Caddy/Cloudflare TLS, Public SEO (`sitemap.xml`, OG tags) & JWT-gated Private B2B portals, full i18n/RTL.

#### 7. Section `#workflows-api` — Workflows, Live Cards, Analytics & Developer Platform (`WorkflowsApiFeatureSection`)

- 2×3 structured capability grid:
  1. **Structured Workflows & YAML GitOps:** Deterministic `trigger → conditions → actions` pipelines (no fragile node-spaghetti canvas), 1-to-1 YAML sync via `@subiza/cli` (`subiza workflows sync`).
  2. **Priority-Aware SLA Policies:** Business hours & holiday calendars with automatic `80%` `sla_warning` and `sla_breach` timeline events.
  3. **Live Customer Context Cards:** Cached HMAC-signed `POST` webhooks rendering declarative JSON blocks (`header`, `key_value`, `badge`, `link_button`, `action_button`) in the inbox sidebar—no data duplication.
  4. **OpenAPI 3.1 + Standard Webhooks:** Interactive Scalar docs (`/docs`), signed outbound webhooks with `pg-boss` retries, circuit-breaking, and manual DLQ replay.
  5. **Incremental Postgres Analytics & Built-In CSAT:** `< 30 ms` rollup dashboards (Volume, Median/p95 FRT, Resolution Time, SLA %, AI Deflection %, BYOK Token Spend, 1–5 CSAT in widget & email) without ClickHouse.
  6. **`@subiza/cli` & Migration Importers:** `subiza dev`, `doctor`, `db backup/restore`, `docs push`, plus idempotent batch importers for **Intercom** and **Chatwoot**.

#### 8. Section `#self-host` — Architecture, Security & Scale-Out (`SecuritySelfHostSection`)

- Visual 2-panel topology comparison:
  - **Single-Node Default (`< 350 MB` RAM):** `subiza-app` (Bun/Elysia + SPA + SSR + `pg-boss`) + `subiza-db` (`pgvector:pg17`) — runs smoothly on a `$5–$10` VPS, supporting `10,000` idle WebSockets + `200 msg/s` on 2 vCPU / 2 GB RAM, with 1-click templates for Coolify, Dokploy, Railway, and Fly.io.
  - **Horizontal Scale-Out (Zero Code Changes):** Flip `SUBIZA_ROLE=api,ws` / `worker`, `PUBSUB_DRIVER=valkey`, `STORAGE_DRIVER=s3` for multi-node Managed Cloud or enterprise clusters.
- Bottom CTA strip linking to `/pricing` and `VITE_GITHUB_URL`.

---

### 6.3 Pricing Page (`/pricing`) — Flat, Transparent & Conversion-Focused

#### 1. Pricing Hero & Billing Cadence Toggle (`PricingHero`)

- **Eyebrow:** `TRANSPARENT PRICING`
- **Title (`h1`):** _"Flat workspace pricing. Unlimited seats. $0 AI markup."_
- **Subtitle:** _"Self-host the Apache-2.0 core free forever, or let us run Subiza Cloud with zero per-seat penalties."_
- **Interactive Billing Toggle:** Smooth sliding pill (`Monthly` | `Annual · Save 20%`). Switching updates prices with crisp animated tabular-numeral transitions and shows annual billing callouts.

#### 2. Cloud Pricing Tiers + Self-Hosted Apache-2.0 Card (`PricingCards`)

- **Primary 4-Column Cloud Grid** (`grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5`):

| Tier                                                    | Monthly          | Annual (`-20%`)  | Positioning & Limits                                                                                                                                                                                                                   | Primary CTA                                                                    |
| :------------------------------------------------------ | :--------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------- |
| **Starter**                                             | **`$0`** `/mo`   | **`$0`** `/mo`   | Indie hackers & early launches. Up to **3 agents**, **500 conversations/mo**, `< 15 KB` Widget, Email, SSR Help Center, BYOK AI + MCP, 30-day history.                                                                                 | `Start Free` → `app.subiza.xyz/signup?plan=starter`                            |
| **Growth** _(Most Popular — Gold border & subtle aura)_ | **`$39`** `/mo`  | **`$31`** `/mo`  | Growing B2B SaaS teams. **Unlimited agents**, **5,000 conversations/mo**, Custom Help Center domain, Slack Connect, Discord, GitHub/Linear, Workflows & SLAs, Live Cards, BYOK AI (`$0` markup) or optional Managed AI Credits.        | `Start 14-Day Free Trial` (Gold Primary) → `app.subiza.xyz/signup?plan=growth` |
| **Scale**                                               | **`$129`** `/mo` | **`$103`** `/mo` | High-volume product teams. **Unlimited agents**, **25,000 conversations/mo**, WhatsApp Cloud API pack, Expo Mobile SDK, White-label (remove "Powered by Subiza"), Private B2B Help Center portals, Priority support, 2-year retention. | `Start 14-Day Free Trial` → `app.subiza.xyz/signup?plan=scale`                 |
| **Enterprise**                                          | **Custom**       | **Custom**       | Security & compliance at scale. Custom volume & SLA, **SAML 2.0 / OIDC SSO**, **SCIM provisioning**, Custom granular RBAC, Immutable **SIEM audit exports**, Dedicated region / VPC, Intercom & Chatwoot white-glove migration.        | `Talk to Sales` → Opens `EnterpriseContactModal`                               |

- **Self-Hosted Banner Card (Directly beneath Cloud Grid — Full Width, 2-column split):**
  - Left: Badge `APACHE-2.0 OPEN CORE` · Headline: **"Self-Host Subiza Free Forever"** — Unlimited seats, unlimited conversations, `< 15 KB` Widget, Email (Webhook + SMTP/IMAP), Slack, Discord, WhatsApp, Expo SDK, SSR Help Center + Custom Domains, Unlimited BYOK AI + Hybrid RAG + MCP, Workflows, SLAs, and GDPR tools—on your own `$5–$10/mo` VPS (`< 350 MB` RAM).
  - Right: Copyable `docker compose -f deploy/docker-compose.yml up -d` snippet + `Deploy on GitHub` button + subtle link: _"Need Self-Hosted Enterprise (`/ee` SAML/SCIM, custom RBAC, SIEM, white-label)? Contact us →"_ (opens `EnterpriseContactModal` pre-selected to `Self-Hosted /ee License`).

#### 3. Interactive BYOK & Flat-Pricing Savings Calculator (`SavingsCalculator`, `#calculator`)

- **Inputs (Accessible Radix Sliders + numeric badges):**
  1. **Team Seats:** `1` to `100` (default `12`)
  2. **Monthly AI Resolutions:** `0` to `25,000` (default `2,000`)
  3. **AI Provider Model Tier (Select):** `Fast Frontier (~$0.004/res, e.g. GPT-4o-mini / Claude Haiku / Gemini Flash)` vs `High Reasoning (~$0.015/res)`
- **Live Output Cards (Side-by-Side):**
  - **Legacy Per-Seat + Per-Resolution Helpdesk** (transparent assumption footnote: e.g. `$74/seat + $0.99/AI resolution`): displays monthly & annual total in muted ink.
  - **Subiza Cloud (Auto-Recommended Tier) + BYOK:** displays flat workspace tier (`$39` or `$129`) + estimated raw BYOK LLM cost (`$0` Subiza markup) + bold gold **`Estimated Annual Savings`** readout + direct CTA (`Lock in this pricing on Cloud →`).

#### 4. Full Feature Comparison Matrix (`ComparisonMatrix`)

- Clean sticky-header table (`Self-Hosted Free`, `Cloud Starter`, `Cloud Growth`, `Cloud Scale`, `Enterprise /ee`) grouped into 6 scannable categories:
  1. **Workspace & Scale** (Agents/Seats, Monthly Conversations, History Retention, White-Label)
  2. **Inbox & Channels** (3-Pane Keyboard Inbox, `< 15 KB` Widget, Bi-Directional Email, Slack Connect & Discord, GitHub & Linear, WhatsApp Cloud API, Expo Mobile SDK)
  3. **AI, Hybrid RAG & MCP** (BYOK Multi-Provider AI, `$0` Token Markup, Managed AI Credits Option, Hybrid `halfvec` + `tsvector` RAG, MCP Tool Runner + Inline Approvals, Zod Arg Guardrails, Pre-LLM PII Redaction)
  4. **Help Center & Knowledge** (Bun SSR Help Center `< 15 ms`, Custom Domain + Auto TLS, GitHub Docs Sync & URL Crawler, Public & Private Portals, `/llms.txt` & `.md` Routes)
  5. **Automation & Developer Platform** (YAML GitOps Workflows, Business-Hours SLAs, Live Customer Cards, OpenAPI 3.1 & Standard Webhooks, Incremental Analytics & CSAT, `@subiza/cli` & Importers)
  6. **Security & Enterprise Governance** (Postgres RLS + AES-256-GCM + SSRF Guard, MFA / Magic Links / OAuth, GDPR One-Click Export & Erasure, SAML 2.0 / OIDC SSO, SCIM Provisioning, Custom Granular RBAC, SIEM Audit Exports)
- Mobile layout: clean tier-selector tab switcher so users never fight awkward horizontal-scroll tables on phones.

#### 5. Cloud vs Self-Hosted Decision Helper (`CloudVsSelfHostStrip`)

- Two concise side-by-side comparison cards helping buyers choose in 10 seconds:
  - **Choose Subiza Cloud (`app.subiza.xyz`)** if you want zero ops, multi-region Help Center CDN / Cloudflare for SaaS TLS, managed Postgres backups, optional near-cost Managed AI Credits, and 60-second onboarding.
  - **Choose Self-Hosted (Apache-2.0)** if you require strict data residency in your own VPC, zero monthly SaaS bills, custom internal MCP/SSRF allowlists, or full source-level control.

#### 6. Pricing FAQ (`PricingFaq`)

- Accessible Radix `Accordion` answering the top 7 real buyer questions:
  1. _How does zero-markup BYOK AI work?_
  2. _What if I don't want to manage my own LLM API keys on Subiza Cloud?_ (Explains optional near-cost Managed AI Credits.)
  3. _Are seats really unlimited on Growth, Scale, and Self-Hosted?_
  4. _Can I migrate between Self-Hosted and Subiza Cloud later?_ (Yes—same PostgreSQL schema and `@subiza/cli` export/backup tooling.)
  5. _What is included in Apache-2.0 Core vs the commercial `/ee` module?_
  6. _How do I migrate from Intercom or Chatwoot?_ (Built-in idempotent `pg-boss` importers for contacts, threads, tags, and KB articles.)
  7. _What happens if my workspace exceeds its monthly conversation allowance on Cloud?_ (Graceful burst buffer + transparent notification—never drops customer messages.)

---

## 7. Interactive Component & Code Quality Standards

All code inside `apps/marketing` adheres strictly to Subiza's monorepo conventions (`main-development-plan.md` §9.1) and workspace rules:

1. **Declarative Functional Components:** Use `function` declarations with named exports (`export function PricingCards(...)`); avoid classes and default-export sprawl (except where TanStack Router route files export `Route`).
2. **TypeScript Hygiene:** Strict TS 7 (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`); prefer `interface` over `type` aliases; use `as const` maps instead of enums; omit unnecessary semicolons per `biome.json`.
3. **Separation of Concerns:** Keep static copy, tier definitions, demo conversation fixtures, and FAQ entries in `src/content/*.ts`—never bloat JSX components with giant inline arrays.
4. **Minimal `useEffect`:** Derive state declaratively; keep `useEffect` strictly for external side effects (DOM `.dark` class sync, `⌘K` keyboard listener inside the interactive hero, and mounting `@subiza/widget`).
5. **Accessible Interactive Demos:** Every interactive demo (`InteractiveInboxHero`, `WidgetPlayground`, `AiMcpPlayground`, `SavingsCalculator`) supports full keyboard navigation (`Tab`, `Enter`, `Space`, arrow keys on sliders/tabs), visible gold focus rings (`focus-visible:ring-2 focus-visible:ring-ring`), and `aria-live="polite"` status announcements when states change (e.g., MCP refund approved, command copied).
6. **Purposeful Comments:** Add concise comments explaining _why_ non-obvious invariants exist (e.g., FOUC theme script ordering, SSG-safe window guards for `@subiza/widget`, calculator cost formula assumptions).

---

## 8. Phased Implementation Roadmap & Verification Plan

### Phase 1 — Scaffold, Shared Tokens & SSG Pipeline

- Create `apps/marketing` workspace package (`Vite 8`, `@tanstack/react-start`, `@tanstack/react-router`, `React 19`, `Tailwind v4`, Shadcn/Radix primitives, `motion`, `lucide-react`, `zustand`, `zod`, `react-hook-form`).
- Update `packages/shared/scripts/generate-design-tokens.ts` to generate and check `apps/marketing/src/styles/tokens.generated.css`.
- Copy trimmed brand assets into `apps/marketing/public/images/` and wire `site-config.ts` + `seo.ts`.
- Add root `package.json` scripts (`dev:marketing`, `build:marketing`, `preview:marketing`).
- **Exit Criteria:** `bun run check:tokens`, `bun run typecheck`, `bun run lint`, and `bun run build:marketing` pass cleanly, emitting prerendered HTML.

### Phase 2 — Global Chrome, Theme System, Modals & Supporting Routes

- Implement `__root.tsx` (FOUC-free dark-first script, Inter + JetBrains Mono imports, `MotionConfig`), `SiteHeader`, `SiteFooter`, `BrandLogo`, `EnterpriseContactModal`, `SubizaWidgetLoader`, `/privacy`, `/terms`, and `NotFoundPage`.
- **Exit Criteria:** Smooth dark/light toggle with zero flash on hard refresh; Enterprise modal validates via Zod and submits/falls back cleanly; mobile drawer and focus traps pass keyboard testing.

### Phase 3 — Landing Page (`/`) & Interactive Hero Inbox

- Build `src/content/landing.ts` & `src/content/demos.ts`.
- Implement all 8 landing bands including the full `InteractiveInboxHero` (3 clickable threads, working MCP Approve/Edit/Reject state, collapsible `ai_trace`, `⌘K` palette) and `DeveloperCodeTabs`.
- **Exit Criteria:** All hero interactions work on desktop and mobile; copy-to-clipboard works; zero horizontal overflow at `375px`, `768px`, and `1440px`.

### Phase 4 — Features Page (`/features`) & Interactive Playgrounds

- Build `src/content/features.ts` and all 7 feature sections with sticky scroll-spy `FeaturesSubnav`.
- Implement `WidgetPlayground` (color/radius/RTL customizer + `< 15 KB` byte comparison) and `AiMcpPlayground` (`Autonomous` / `Copilot` / `MCP Approval` + PII redaction + live Zod guardrail validation).
- **Exit Criteria:** Every anchor section scrolls smoothly with `scroll-margin-top` accounting for the sticky header + subnav; playgrounds work cleanly in both dark and light themes.

### Phase 5 — Pricing Page (`/pricing`), Savings Calculator & Comparison Matrix

- Build `src/content/pricing.ts`.
- Implement `PricingHero` (Monthly/Annual toggle), `PricingCards` (4 Cloud tiers + Self-Hosted Apache-2.0 banner), `SavingsCalculator`, `ComparisonMatrix` (desktop table + mobile tier tabs), `CloudVsSelfHostStrip`, and `PricingFaq`.
- **Exit Criteria:** Calculator math updates accurately with zero NaN/edge-case bugs; annual toggle updates all Cloud cards consistently; Enterprise CTAs open `EnterpriseContactModal` with the right context pre-selected.

### Phase 6 — SEO, Prerender Verification, Accessibility & Visual QA

- Generate `sitemap.xml`, `robots.txt`, `llms.txt`, and `og-default.png`.
- Run automated checks:
  - `bun run check:tokens`
  - `bun run lint` (`biome check .`)
  - `bun run typecheck`
  - `bun run build:marketing` (verify all 5 routes + 404 emit static HTML with populated `<title>`, `<meta description>`, and JSON-LD)
- Run Playwright smoke & responsive E2E tests across `375px` and `1440px` in both dark and light modes (verifying navigation, theme persistence, MCP approval demo, billing toggle, savings calculator, Enterprise modal, and zero console errors).
- Audit Lighthouse scores (`>= 98` desktop / `>= 95` mobile) and WCAG 2.1 AA contrast across every surface.
