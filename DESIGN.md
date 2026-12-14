---
name: NHA Monitor Web
description: The NHA Monitor portfolio, project tabs and edit forms on a wide screen, in a dark command-center palette.
colors:
  primary: "#2563EB"
  on-primary: "#FFFFFF"
  link: "#60A5FA"
  primary-container: "rgb(59 130 246 / 0.16)"
  on-primary-container: "#93C5FD"
  accent: "#3B82F6"
  billed: "#C4B5FD"
  billed-edge: "#6D28D9"
  canvas: "#0B0F17"
  dots: "rgb(148 163 184 / 0.13)"
  surface: "rgb(17 24 39 / 0.9)"
  surface-solid: "#111827"
  surface-variant: "#1F2937"
  field: "#0F1623"
  text: "#F1F5F9"
  text-2: "#94A3B8"
  border: "rgb(255 255 255 / 0.08)"
  outline: "rgb(255 255 255 / 0.18)"
  track: "rgb(255 255 255 / 0.16)"
  ok: "#34D399"
  ok-container: "rgb(16 185 129 / 0.14)"
  watch: "#FBBF24"
  watch-container: "rgb(245 158 11 / 0.14)"
  behind: "#FB7185"
  behind-container: "rgb(244 63 94 / 0.14)"
  neutral: "#94A3B8"
  neutral-container: "rgb(148 163 184 / 0.14)"
  hero-start: "#1E3A8A"
  hero-end: "#0B0F17"
  bar-bg: "#0B0F17"
  bar-text: "#F1F5F9"
  bar-text-2: "#94A3B8"
  bar-chip: "#1F2937"
  bar-link: "#93C5FD"
typography:
  display:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.6px"
  headline:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    letterSpacing: "-0.3px"
  title-lg:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "36px"
    fontWeight: 600
    letterSpacing: "-0.025em"
  title:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.3
  title-sm:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
  body:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  body-sm:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
  label:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
  label-sm:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
  numeric:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontWeight: 600
rounded:
  bar: "5px"
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  full: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  xxl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.sm}"
    padding: "10px 18px"
    height: "40px"
  button-text:
    backgroundColor: "{colors.field}"
    textColor: "{colors.primary}"
    rounded: "{rounded.sm}"
    padding: "8px 12px"
  button-text-hover:
    backgroundColor: "{colors.primary-container}"
    textColor: "{colors.primary}"
  filter-pill:
    backgroundColor: "{colors.field}"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
    padding: "6px 14px"
    height: "40px"
  filter-pill-selected:
    backgroundColor: "{colors.primary-container}"
    textColor: "{colors.on-primary-container}"
    rounded: "{rounded.full}"
  input:
    backgroundColor: "{colors.field}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "11px 12px"
    height: "44px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
  badge-ok:
    backgroundColor: "{colors.ok-container}"
    textColor: "{colors.ok}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.full}"
    padding: "3px 9px"
  badge-watch:
    backgroundColor: "{colors.watch-container}"
    textColor: "{colors.watch}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.full}"
    padding: "3px 9px"
  badge-behind:
    backgroundColor: "{colors.behind-container}"
    textColor: "{colors.behind}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.full}"
    padding: "3px 9px"
  badge-view:
    backgroundColor: "{colors.surface-variant}"
    textColor: "{colors.text-2}"
    rounded: "{rounded.xs}"
    padding: "2px 6px"
  progress-bar:
    backgroundColor: "{colors.track}"
    rounded: "{rounded.bar}"
    height: "10px"
---

# Design System: NHA Monitor Web

## Overview

**Creative North Star: "The Phone, Opened Wide"**

The web viewer is the NHA Monitor Android app shown on a laptop or a meeting-room projector. It is not a separate identity. Its layouts, type, shapes and components follow the app (`app/src/main/java/com/example/ui/`). Its colours do not: on 2026-11-08 the user asked for an executive "Architectural Command Center" look, a #0B0F17 canvas with a blueprint dot grid and #111827 panels, always dark. Someone who uses the app on a phone should find the same header, the same chips, and the same bars in the same places.

The look is a quiet control room: a near-black canvas with a faint dot grid, dark panels with white 8% hairlines and 12px corners, blue for action and on-plan progress, violet for money, and four status colours that only ever describe a project's state. Density is moderate. Screens have to read on a projector, so the hierarchy comes from weight (600 titles over 400 body) and grey secondary text, not from big type. Everything is quiet: edit actions sit with what they change, mostly as text buttons (outlined buttons on the lot card, whose one filled action is Update progress, with the rarer tools under "More lot tools"), and a filled button is kept for a view's one main action (New project, Log issue, New abstract). A delete sits with the one thing it deletes, never beside a create action: "Delete this abstract" is at the foot of the abstract, under a hairline, not on the New abstract row. Colour appears where it carries meaning (progress, slippage, attention) and almost nowhere else.

It rejects the generic admin template (KPI cards, blue-on-white data tables; the website's sidebar, added at the user's request on 2026-11-24, holds navigation only: see Navigation) and it does not imitate official NHA or government branding beyond the app's own logo (`web/logo.svg`, drawn from the app's `ic_nha_logo`), which sits beside the title in the app bar and above the sign-in heading (user's request, 2026-11-08).

**Key Characteristics:**
- Dark by default. A light theme (user's request, 2026-12-03) is picked with Light theme / Dark theme at the right of the app bar (its icon alone on a narrow screen, as Profile and Sign out), kept in the browser (`localStorage` `theme`), else it follows the device's setting (`prefers-color-scheme`). `web/theme.js` sets `data-theme` on `<html>` before the page paints; `:root[data-theme="light"]` in `web/style.css` overrides the tokens. The sign-in screen has no app bar, so it follows the device's setting or the choice made before.
- Near-black dot-grid canvas, dark hairline panels, 12px card radius, no shadows; cards lift 2px on hover.
- Blue for interaction and on-plan work, violet for Billed. Status colours are for status only.
- IBM Plex Sans for text and IBM Plex Mono for measured figures (user's choice, 2026-11-14, replacing Inter), two weights only (400 and 600), nothing under 12px, all text at least 4.5:1 contrast (2026-11-10). The Blue Book prints keep their own form styling.
- Material Symbols Outlined icons at 20px (16px small), always next to a text label.
- Little motion: the bars fill in when data arrives, cards lift on hover, a few colours fade and critical alerts pulse; the movement stops under reduced motion.

## Colors

A near-black canvas with a faint dot grid, dark translucent panels with white 8% hairlines, blue for action and on-plan progress, violet for money, and a four-step status scale with tinted containers and 30% outlines. The light theme keeps the same tokens on a slate-100 canvas with white panels, the status and link colours deepened to 4.5:1 or more on white.

### Primary
- **Action Blue** (`primary`): the Sign in button. **Link Blue** (`link`): text buttons, links, focus rings, the caret and section-head icons. Selected filters and the "missing data" note use **Blue Haze** (`primary-container`) with `on-primary-container` text.
- **Progress Blue** (`accent`): the Work done bar while a project is on or ahead of plan or slipping by less than 10%.
- **Billed Violet** (`billed`, #C4B5FD): every Billed bar, so money never reads as a work colour. It is lighter than Progress Blue so the two bars read apart on a projector. Billed is violet everywhere on the website: a billed lot on the plan has a dashed edge in **Billed Edge** (`billed-edge`, #6D28D9, the same violet deep enough for a line: 3.8:1 or more on every lot band's fill; the phone still draws it blue), the legend's Billed swatch is the same dashed outline in Billed Violet (the legend sits on the dark panel), and the lot card says "M1 billed · 80%" on a Billed Violet badge ("Not billed" outlined). Violet is money only: the lot map's progress scale runs pale slate (not started, an empty lot; rose on the phone and red on paper), pink (1–25%), orange, yellow, blue, green (finished). A lot picked on the plan keeps its band's colour and is ringed white over a dark halo, never filled with another band's colour (the phone still fills it amber). Billing % and balances on the phone and website screens are all on the current contract cost, so the rows add up to the total (the printed reports keep each billing's % as filed); once approved variation orders moved the cost, a note under the billings says from what.
- **Brand Gradient** (`hero-start` navy to `hero-end` canvas, 135deg): used only on the sign-in hero panel, see-through (82% to 55%) so the background photo shows. Text on it is white.

### Top bar
- **Canvas** (`bar-bg`) with a bottom hairline, `bar-text` title, `bar-text-2` secondary text, a `bar-chip` fill for the view-only badge and **Sky** (`bar-link`) for Sign out.

### Status (semantic, from the app's onTrack / watch / behind / neutral)
- **Emerald** (`ok`) on `ok-container`: completed projects, the finished Work done bar, "on schedule" and "ahead" notes, success notes.
- **Amber** (`watch`) on `watch-container`: 10% to 15% behind, warning-level flags, orders waiting approval, the priority callout.
- **Rose** (`behind`) on `behind-container`: 15% or more behind, overdue (an unfinished project past its completion date, whatever its work done says), critical flags, form errors.
- **Neutral Slate** (`neutral`) on `neutral-container`: no status yet (not started, suspended).

### Neutral
- **Canvas** (`canvas`) with the **Dot Grid** (`dots`, 1px dots every 22px, fixed): the page background.
- **Panel** (`surface`, 90% opaque): cards. **Solid Panel** (`surface-solid`): dialogs. **Field** (`field`): inputs, the segmented control and the banner filters.
- **Soft Panel** (`surface-variant`): photo placeholders, scope blocks, the selected segment, the view-only badge.
- **Ink** (`text`) and **Secondary Slate** (`text-2`): primary and secondary text. Every label, unit, and metadata line uses `text-2`.
- **Hairline** (`border`): card borders, row dividers. **Track** (`track`, white 16%): the empty part of a progress bar, visible on a projector.
- **Outline** (`outline`): input and filter strokes.

### Named Rules
**The Meaning-Only Colour Rule.** Emerald, amber, rose, and neutral slate describe a project's state and nothing else. They are never decoration, section tints, or brand accents.

**The No-Portfolio-Average Rule.** Work done and billed are tracked per project only. The dashboard banner never shows an average work done, a portfolio billed percentage or a total contract cost (user's rules, 2026-11-08).

**The One-Meaning-Per-Word Rule.** "Overdue" means past the completion date and unfinished; it shows rose on the card badge, the header badge, the Work done bar and its note ("past completion date"), and counts as an Overdue filter. "Behind" means 10% or more behind plan. A smaller slip says "slipping" in quiet grey and keeps the bar blue, matching the app's `varianceColor`. This overdue rule is web only for now: the app's `PortfolioRow` does not look at the date yet.

**The Palette-Is-Fixed Rule.** Every colour comes from the tokens above, set in `web/style.css` `:root` (and their light-theme values in `:root[data-theme="light"]`). Don't add a colour outside them.

## Typography

**Display Font:** IBM Plex Sans (bundled at `web/fonts/IBMPlexSans.ttf`, OFL, variable weight 100 to 700), falling back to system-ui, sans-serif
**Body Font:** IBM Plex Sans (same file)
**Figure Font:** IBM Plex Mono (`web/fonts/IBMPlexMono-Regular.ttf` and `-SemiBold.ttf`, OFL), falling back to the system monospace

**Character:** An engineered grotesque with squared terminals, from IBM's drafting and typewriter heritage, beside its monospace for figures, so a number reads as an instrument readout. Titles get slight negative tracking. The hierarchy is built mostly from weight and grey, which matches the app's Type.kt and keeps a projector screen calm.

### Hierarchy
- **Display** (600, 34px, 1.15, -0.6px; 26px under 900px): the sign-in hero headline only, with a measure of about 14ch.
- **Headline** (600, 24px, -0.3px): the sign-in form title.
- **Banner Count** (600, 30px, -0.03em, uppercase, tabular; 26px under 600px): the project count in the dashboard banner.
- **Project Name** (600, 36px, -0.025em; 30px under 640px): the project name in the project header. Its Work done and Billed figures are 26px (see Progress Line).
- **Card Figure** (600, 17px to 20px, `clamp(17px, 1.25vw, 20px)`, IBM Plex Mono): the Work done and Billed values on project cards, sized to read from the back of a meeting room.
- **Title** (600, 16px, 1.3): project card names, clamped to two lines.
- **Title Small** (600, 14px): section-card headings and dialog terms.
- **Body** (400, 15px, 1.45): default text and input values.
- **Body Small** (13px): key-value rows, tables, logs, field labels, the app-bar user line.
- **Label** (400, 13px): card metadata, town, flag lines and progress-line notes, in `text-2`.
- **Label Small** (600, 12px): status badges (13px in the project header).
- **Office line** (600, 12px, uppercase, 0.6px or 1px tracking): the office name under the brand title in the app bar and at the foot of the sign-in hero. It always sits under its title and is never a section label.

### Named Rules
**The Figures-In-Mono Rule.** A value that is only a measured figure (an amount, a percentage or a number: `L.isFigure` on the site, `isFigure` in Type.kt) is set in IBM Plex Mono: table number cells, the Work done and Billed values, filter counts, key-value amounts, the Contract cost amounts and the timeline dates. Words, and figures mixed with words ("36.27% behind", "540 days", status badges, table headings), stay in IBM Plex Sans, whose figures are tabular as drawn. Monospace is never used for names or labels.

## Layout

The content column is centred at 1320px max width in the room beside the sidebar (the whole window under 768px), with 24px side padding (16px under 600px) and 20px top / 48px bottom padding inside `main`. On a projector or big monitor the whole page zooms in proportion (CSS `zoom`: 1.25 from 1800px wide, 1.5 from 2300px, 2 from 2800px, 2.5 from 3400px), so the same layout fills about 85% of the screen and 13px text reads at 16px and up; never on paper, and only in browsers that report the zoom (`Element.currentCSSZoom`), which the plan editor needs to place a click. Spacing follows a 4px base (4, 8, 12, 16, 20, 24px). Gaps between cards are 12px, and gaps between paired bars are 16px to 24px.

- **App bar:** sticky, canvas-coloured, with a bottom hairline. Brand block (40px logo, then the title and office line) on the left, user and Sign out pushed to the right. From 768px it spans the window as one 60px row (the email shortens with an ellipsis before anything wraps), so the sidebar can sit right under it.
- **Sidebar:** from 768px, a canvas-coloured column under the app bar with a right hairline, which stays in view while the page scrolls (it scrolls by itself in a short window). From 768px to 1439px it is an 80px rail: each item is a 20px icon over a 12px name ("Projects", "Actual"). From 1440px it is 208px, icon beside the full name at 13px ("All projects", "Actual Accomplishment"). The widths are chosen so the page keeps its layouts: three columns of project cards at 1440px, and the Summary's columns as listed below. Under 768px there is no sidebar; the project's tab row does its job. Never on the sign-in screen or a print view.
- **Sign-in:** a full-bleed two-column grid (hero 5fr, form 6fr) with no app bar, over a blurred photo of houses under construction (`web/signin-bg.webp`, supplied by the user, darkened 45%). Under 900px it stacks, hero first. The form is at most 400px wide, centred, on a 90% canvas card with a hairline and 12px corners.
- **Dashboard:** the command banner (count and on-going/completed line on the left; the filter pills on the right; the priority callout across the bottom; stacked under 980px), then one control row (search with a Cmd/Ctrl+K hint over name, town, contractor and assigned staff, the My / All projects segmented control, a Sort select (Needs attention first, the default; Name; Work done, least first; Days left, fewest first; Contract cost, largest first), New project, "Download list", then "What these mean" and "Showing N of M" on the right), then a project grid of `auto-fill, minmax(min(380px, 100%), 1fr)`, which gives two or three columns on desktop. The filter pill, search, scope and sort are kept in the address (`#/?flag=overdue&q=road&mine=1&sort=name`, replaced as they change, never a new history entry), so a narrowed view can be linked and survives a reload; an unknown value is the default, and the back link (`#/`) keeps the view as it was. Coming back from a project, the dashboard returns to where it was scrolled with focus on that project's card. "Download list" saves the projects shown, in the order shown, as a CSV for Excel ("NHA projects 2026-11-21.csv", UTF-8 with a BOM so ₱ shows): project, location, contractor, assigned staff, status, work done %, billed ₱ and %, contract cost ₱, completion date and last field update (yyyy-mm-dd), and the flags; numbers are plain numbers, and billed and cost are empty when the billings or orders did not load.
- **Project card:** a header row (48px photo, name and town, status badge on the right), Work done over Billed, an optional flag line, and a footer under a hairline with the completion date and the waiting-approval badge. Under 600px the badges drop under the name.
- **Slim project header:** every project tab but Summary has a slim header instead of the full one: the 22px name with the status badge beside it, then Work done and Billed at card size, unboxed, side by side while each has 300px. No town and no target note: those are the Summary's. On a phone the tabs start about 390px down instead of about 660px (the full header gives each label its own line).
- **Targets name their source:** the header says "bar chart plan today" (or "target" without a chart); the header's plan is the page's one plan figure. Every other plan figure is a labelled, dated value, not a sentence: the Summary's weekly report card has no target at all, only "Actual for Nov 6, 2026" (the week's last day), so the header's plan is the Summary's only plan (on the phone too); each report's own target is on the Weekly reports tab as "Filed against", the plan as the chart stood when it was filed; the abstract standing heads its plan column with the day it is for, "Plan on Nov 6, 2026" (the abstract's "As of" date; "Target" for a project without a bar chart, and on the phone, where it sits under the "As of" date). Why they can differ from the header's plan is in the help, not on the card. The Summary header and the abstract standing carry "What these figures mean", which opens the dashboard's help dialog with each figure and the day it is for.
- **Needs attention:** the three most urgent alerts (critical, then warnings, then a stale report, each group in its own order) and a "N more" fold for the rest, which stays open through a live redraw.
- **Project Summary:** a header card that answers plan, money and time (36px name, 30px under 640px; town and, beside it, the completion date with days left, rose once overdue; status badge top right with a hairline in its own colour; Work done and Billed side by side while each has 300px, stacked below that), then the Summary cards in the phone's order, read down three columns: column 1 Latest weekly report and Status of construction (Contract cost on projects without saleable lots), column 2 Project profile, column 3 Approved bar chart and Key dates. Needs attention runs across the top and the money across the foot, as the phone's header and footer: Contract cost under column 1 beside Status of payment, or the payment table alone across all three when there is no construction card. Columns side by side end level: the last card of a shorter column grows to the tallest, and Contract cost grows to the payment table, so no bare canvas shows under a card. While the page has 1140px or less (a window of 1220px beside the sidebar's rail) it is two columns (report and construction or cost beside the profile, then bar chart and Key dates beside the foot); under 900px of page (a 980px window), one, in the phone's order except that Contract cost comes up under the report on projects without saleable lots.
- **Phone widths:** under 600px the filter pills are one row that scrolls sideways, to the banner card's edge with a 16px inset (a label never wraps; a pressed pill is kept in view), and the app bar scrolls away with the page, its Users, Profile and Sign out showing only their icons (the names stay for screen readers). The payments table moves the date under the billing name when its card is narrow (see Status of payment).

## Elevation & Depth

Flat, with tonal layering. Depth comes from dark translucent panels over the dot grid plus a 1px white 8% hairline. There are no shadows. Project cards rise 2px on hover and their border turns 40% blue (150ms, none under reduced motion). Dialogs sit on a 60% black backdrop. Every question the site asks is its own small dialog, never the browser's: the question as its title, what it means under it, then Cancel (focused, so Enter and Esc keep things as they are) and the action named on its button ("Delete billing", "Delete SDP v2"), a rose filled button when it destroys. Unsaved edits ask "Discard your changes to …?" with Keep editing and Discard; a notice has OK alone. A role change on the Users screen asks first ("Change Maria Santos to Viewer?", with the role they have now under it, and Change role), since one click on the wrong segment would change what a person can open.

### Shadow Vocabulary
- None. Panels separate from the canvas by colour and hairline.

### Named Rules
**The Hairline-First Rule.** A panel is defined by its 1px border and its colour step from the canvas. Nothing casts a shadow.

## Shapes

4px (view badge, focus ring, key hint), 6px (buttons, inner blocks, segments), 8px (inputs, photos, the segmented control, panels inside a card: the header's Work done and Billed, the money boxes, the lot detail), 12px (cards, the callout, dialogs, the lot card's top corners on a wide screen; on a phone it is an 8px panel like the others), 5px for the 10px-tall progress bars, and full pills for status badges and filter pills. Photos are clipped to their radius with `object-fit: cover`. A site photo is a 64px placeholder until it loads, then 16:9.

## Components

### Buttons
- **Shape:** gently rounded (6px). Every button (filled, text, icon, chip, pill, fold toggle, file link, segment, zoom) is one thin height, `--btn-h`: 32px with a mouse, 40px on a touch screen (`pointer: coarse`), so a row of them lines up (user, 2026-12-14); padding sets only the sides. Fields stay 44px on touch, and field text is 16px there so iPhone Safari does not zoom in on focus.
- **Primary:** Action Blue fill, `on-primary` text, 600 14px, 18px side padding. Used once per view at most (Sign in).
- **Hover / Focus:** hover brightens the fill (`filter: brightness(1.1)`). Focus is a 2px Link Blue outline with a 2px offset; inside a row that scrolls sideways (the project tabs, the segmented control) and inside the sidebar, which scrolls in a short window, the offset is -2px (-3px on the tabs, whose last pixel sits on the row's border), so the ring is never clipped. Disabled is 0.6 opacity.
- **Text button:** outlined, so it reads as a button and never as a label (user, 2026-12-12: some buttons were hard to see): blue 600 14px on a light blue tint (`--btn-fill`, Link Blue 18% over Field), a 1px Link Blue stroke at 55% (`--btn-line`), 12px side padding; on hover the tint deepens to 30% with a full Link Blue stroke. A destructive one (`.danger`) has rose text, a 10% rose tint and a rose stroke at 55%. Solid Action Blue stays for a view's one main action, so the main action still stands out (user, 2026-12-12). The fold toggles ("3 more", "S-curve", "Scope of works") and the icon buttons (Close, Remove row) are outlined the same way, the icon buttons with the neutral `outline` stroke. In the phone app every TextButton is `ui/components/TextButton` (an OutlinedButton with a 12% primary tint and the theme's outline stroke) in place of Material's. Every Edit (project, chart, report, issue, billing, order, letter) is this button with the edit icon, never tonal; money labels say ₱, as the amounts do, never "PHP". Used for Sign out, Back, Forgot password, and "What these mean" (always labelled; it opens the help that explains every status word and its threshold). An icon leads the label.

### Filter Pills and Priority Callout
- **Filter pills** (banner, the dashboard's only counter row): one toggle button per flag that has projects: Overdue, Behind schedule, Billing ahead of work, Waiting approval (projects with an order waiting), Due in 30 days, and two the phone has no pill for: Late critical issue (a critical issue Pending past its target date) and No recent field update (no weekly report in 14 days). Field fill, 1px `outline` stroke, pill radius, 400 14px, at least 40px tall, a 16px icon and a 600 16px mono count before the label. Overdue, Behind and Late critical issue (the critical flags) are tinted rose; the rest stay neutral with an amber icon. Pressed (`aria-pressed="true"`) is Blue Haze with a Link Blue border; pressing again clears it, and focus stays on the pill when the banner redraws.
- **Priority callout:** the dashboard's one finding, "First to look at: <project>, <worst flag> · N more flagged", in an amber box (container fill, 30% outline, 12px radius) with a warning icon. With nothing flagged it turns emerald.

### Segmented Control
My projects | All projects, for accounts that see every project (not Super Viewers). A Field-coloured track with a hairline; the selected segment is Soft Panel with Ink text.

### Cards / Containers
- **Corner Style:** 12px.
- **Background:** Panel over the dot-grid canvas.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Border:** 1px hairline. On project cards, hover turns it 40% blue and lifts the card 2px (150ms).
- **Internal Padding:** 16px to 20px. Section cards use a 48px-tall head row with a blue 20px icon and a 14px/600 title.

### Inputs / Fields
- **Style:** Field fill, 1px `outline` stroke, 8px radius, 11px 12px padding, at least 44px tall. The label sits above (13px/400, `text-2`). The search field has a 38px left inset for the icon and a Cmd/Ctrl+K hint on the right that hides on focus, when typed in, and on touch screens.
- **Focus:** the border turns Progress Blue and gains a 1px ring (`box-shadow: 0 0 0 1px`).
- **Error:** a 13px/400 Rose line under the fields, with `role="alert"`. When a check finds several problems they are listed one to a line (the bar chart's list), each in its own words.
- **Optional:** a field the save does not need says "(optional)" in its label; a required one says nothing.
- **Form footer:** in an edit window the error line and the buttons sit in a footer on the panel colour, under a hairline, that sticks to the bottom of the window's scroll, so Save is always in view, on a phone too. Scrolled to the end it sits under the last field and covers none. A long list of errors scrolls inside it after a quarter of the screen.
- **Saved:** once a save has gone through, one 13px Emerald line at the foot of the window, centred, on a solid panel with an `outline` hairline and 8px corners: "Saved. Phones get it on their next sync." ("Profile saved." for the profile). It stays until the next key or click or until another page opens (New project, which opens the project it made, carries it there), never takes a click, never prints, and is said through the hidden status line too. A form saved with nothing to write shows none. A save that fails shows its error in the form and no line. A delete shows none (the record leaving the list is the answer), and the Users screen and the abstracts keep their own lines, which name what changed.

### Navigation
- **Arrival and live updates:** on a new page focus moves to its heading (a section of the same project: to the section's link just chosen, in the sidebar or, under 768px, the tab row; a print view or an error page: to its back link), unless the user already moved focus while it loaded, so keyboard and screen-reader users start there. The page itself is not a live region, since every live update redraws it. What must be heard is said through one hidden status line outside the page (loading, saved, the count after a search, filter or scope change) or is an alert (a load error, a page not found). A live redraw keeps the project header and the portfolio banner when they would draw the same, and keeps focus on the heading, a sidebar link, a tab, a chip or the back link.
- **App bar:** a canvas-coloured bar with a bottom hairline, sticky from 600px up. The 40px app logo leads, then the brand title (16px/600) with the office line under it. The logo is also the favicon. On the right: the user line (13px `bar-text-2`; the email hides under 600px), a view-only badge, then Profile and Sign out as text buttons. Users (Super Admin only) is in the sidebar from 768px and a text button here under that.
- **Sidebar** (from 768px; sizes under Layout): the app's places, in keyboard order after the app bar and before the page. All projects (the dashboard) leads. With a project open, a hairline and the project's name (13px `text-2`, at most three lines; the full sidebar only) head its five sections, Summary, Progress, Actual Accomplishment, Payments and Documents, each with the tab's icon, then Audit log (a clock-arrow icon; only for those who may read it), which opens the audit log and takes the place of Documents' Audit log chip from 768px (the chip stays on a phone). In the full sidebar (from 1440px) the open section's views (Progress: Weekly, Monthly, Lots for a housing project, Photos, Weather, Issues; Documents: Suspension / Resumption, Time Extensions, Variation Orders, Letters to Contractor, Developer Requests, Related Files; Actual Accomplishment: Weekly, Monthly, once the project has an abstract) are links under it: no icon, indented so their names start under the section's, 36px tall, 500 `text-2`, the open one (`aria-current="true"`) 600 in Link Blue. Only the open section's views show, so the sidebar fits a laptop's window without scrolling. There they take the place of the chip row on that page (Actual Accomplishment: its Weekly | Monthly switch), which is hidden from 1440px; a link with something waiting carries the chip's count at its right edge as an amber number alone (its words, "2 waiting", "1 not packaged", "2 open", are in its tooltip and read aloud), so a name keeps to one line; in the rail and on a phone the chip row stays, as the only way to the views. Users (Super Admin only) sits at the foot, so it does not move when a project opens. An item is 600 `text-2`, 44px tall (56px in the rail), and `text` on hover; the current one (`aria-current="page"`) is `text` on a Soft Panel fill with its icon in Link Blue, the vertical form of the tab's underline. It holds navigation only: no project list, no account controls, no collapse button. A project that cannot be opened shows no sections.
- **Project tabs** (under 768px): the same five sections as one row under the project header, the current one underlined in the accent. "Actual" drops "Accomplishment", and under 420px the row tightens so Documents never hides off the edge. The "All projects" back link above the header returns to the dashboard at every width.

### Status Badge
A small pill in 600 12px, with status colour text on its container. An overdue project's badge reads "Overdue by N days" in rose on both its card and its header. The **view-only** variant is quieter: 4px radius, 400 weight, Soft Panel with `text-2` and an eye icon.

### Project Summary cards
- **Chip counts:** a Progress or Documents chip with something waiting carries an amber pill after its name, in words: "2 waiting" (orders not approved), "1 not packaged" (developer requests), "3 open" (issues). The chip and its view are in the URL (`#/p/<id>/documents/variation-orders`), so a reload or a shared link opens the same view.
- **Order status:** a Pending, Approved or other status is a badge after the order's name (green once Approved, amber otherwise), not a "Status:" line; remarks go under it.
- **Issue cards** lead with the issue itself as the card's title, its badges beside it and a line "Logged Nov 3, 2026 · Target Nov 10, 2026" under it, on the phone and the website alike.
- **Issue status:** an issue is Pending (amber) until Resolved (green), the only two the form offers, on the phone and the website alike. Closed, Approved and No Action, saved before that, show and count as Resolved, so an issue can always be taken out of the open count and the dashboard flags.
- **Phone rows:** under 600px the dashboard's filter pills and the section chips are each one row that scrolls sideways.
- **Chip row:** a section's views (Weekly · Monthly · Lots…, the abstracts' Weekly / Monthly, the weather's range) are one segmented control with the My / All projects look, never the outlined filter chips used inside a view (Issues, Audit log). It wraps on a wide screen; under 600px it is one row that scrolls sideways, with the chosen view kept in view. Its focus ring is drawn inside the segment. Documents opens on the first chip with something waiting until one is picked.
- **No dead space (user, 2026-11-25):** a page does not leave half its width empty or give a small control a row of its own. A record under Documents (an order, a request, a related file) has its action as an outlined button at its right, beside the title, from 768px (under the record on a phone). Issues: the search, the filters and Log issue are one row from 900px, and a card's "Logged by" and Edit share its last line. Payments: from 900px the Billing summary is a one-row boxed table across the card (Current contract cost, Total billed, Billed share, Balance; amounts 15px 600), with Add billing at the right of the heading; under 900px it is label-and-amount rows, since four amounts do not fit a phone. Actual Accomplishment: the standing table and "In lots and units" sit side by side where both fit, the standing table headed "In percent" so the two start on the same line and their rows are level; each takes half the card, so the second ends at the card's right edge. The card closes with one row: the file and who uploaded or made it (12px `text-2`, the values 600 `text`), then Print abstract, Print billing abstract and Delete this abstract (rose stroke) as outlined buttons at the right. Its Monthly view has the same card: the one standing table across it, and the closing row with the two abstracts it was made from and Print abstract. The card's heading row holds what used to be a toolbar above it: the icon, "As of" (the heading, and the label of the control), the control that picks the date (Weekly: a select of the filed abstracts; Monthly: a date box; 15px 600, 44px tall), and at the right Upload abstract (Excel) and Undo last save as outlined buttons and New abstract as the filled one (under the date, at the left, on a phone). The date is said once: the heading no longer repeats it. The line a save or an upload writes is under that row and takes no room while it is empty. Monthly: Print is an outlined button beside the month.
- **Lots tools:** the plan comes first: the site switch (the segmented control, as My / All projects, never section chips), the plan title with Plan PDF, Print and Add lot beside it, the scale and Plan setup after the title on the same row where there is room (wrapping under it where there is not). Every action in this toolbar is an outlined button (the text button with a Field fill and a 1px `outline` stroke; Blue Haze with a Link Blue border on hover and while Plan setup is open), so they read as buttons. Plan setup opens its tools (Find lots, Upload plan and the rarer ones) as one full-width row of the same buttons under the toolbar, 8px apart, Delete plan last with a rose stroke; opening it never moves it. No row holds a single small control and nothing is pushed to a far edge: the website leaves no dead space (user, 2026-11-25). Then search and Filters on one row, then the plan. Under the plan, one row: the legend with the zoom bar at its right end; then the totals sentence. On a phone (600px wide or less) the plan comes right after its title, about 640px down under a site switch: its frame takes the plan's own shape (240px tall at least, 70% of the screen at most) with the zoom bar docked under it, the picked lot's card sits under the zoom bar and never over the plan, and the scale, Plan PDF, Print, Add lot, the search and Filters follow. Picking a lot on the plan brings its card into view, and typing in the search keeps the search box where it is while the found lot's card opens above it. The page keeps the wide screen's order, so on a phone-width window Tab visits the scale, the links and the search before the plan, and the card before the zoom bar, though each is shown after (a known limit of moving them with CSS order; on a wide screen Tab follows what is shown). On a wider screen the card lies over the foot of the frame, and Ctrl + wheel zooms the plan over the card too. Search stays out; Progress, Billing and Status open from a "Filters (n)" pill that counts the narrowed ones. The zoom bar is docked under the plan, never over it. The mouse wheel scrolls the page past the plan; it zooms only with Ctrl (⌘ on a Mac) held, or by a trackpad pinch outside Safari, and a plain wheel over the plan shows "Hold Ctrl and scroll to zoom" for about a second. Each lot on the plan carries its lot number, 12px at any zoom and only where it fits, and the plan is one keyboard stop: the arrow keys move to the nearest lot, Enter or Space picks it, Escape clears it, and each lot is named with its progress and billing. A zoom kept through a redraw at another viewer size (the window or phone turned, or the page opened again) keeps its level and the plan point at its centre.
- **Needs attention:** one alert box per flag (12px radius, 1px outline), each a link to the tab and chip where it is dealt with, named at its right with a chevron ("Variation Orders ›"). Orders waiting approval under more than one chip get one alert per chip ("2 suspension or resumption orders waiting approval", "1 time extension waiting approval"), so each lands on a chip showing the same count; the dashboard keeps the one total, as the phone does. A critical issue past its target date is flagged too, as on the phone, and its alert opens Issues on the Overdue filter. Critical flags (overdue, 15%+ behind, a critical issue past its target date) are rose with a pulsing dot (under reduced motion the dot stops, with a faint rose halo); warnings are amber with a warning icon.
- **Project profile:** a 64px blueprint strip (16px blue grid on deep navy, compass icon and "No site photo yet" on one line) until a photo loads, then 16:9. Attribute values are IBM Plex Sans (a figure on its own is mono); the contractor is Link Blue; empty values show a faded dash.
- **Summary folds:** reference detail folds under its card, closed by default and kept open or shut through a live redraw: Scope of works (N) under Project profile, Time extensions & suspensions (N) under Key dates. Status of billing is its own full-width card above Contract cost and the payments, so no column runs long: a tile per billing type in the Contract cost style ("5 of 400 units billed"), one with nothing billed reading "Not billed yet" in grey. On a phone the header note wraps, balanced, instead of being cut.
- **Key dates:** a vertical timeline. Filled blue dot = date passed (the line after it turns blue), hollow = ahead, rose dot with a halo = a completion date passed on an unfinished project, dashed = not set. Days left is a badge: rose when overdue, without a glow. "No time extension or suspension orders" carries a faded amber warning icon.
- **Contract cost:** Original cost and Current cost as Field modules, each with a 16px icon label and the amount in bold monospace (22px to 28px).
- **Latest weekly report:** week, "Actual for Nov 6, 2026" (the week's last day; no target, so the header's plan is the Summary's only plan) and submitter, with the open-issues count as a badge (quiet green at 0, amber above). Empty: a faded grid tile, "No weekly reports yet", and the badge.
- **Status of payment:** the billing table (in a card under 494px wide inside, from its own width rather than the screen's, the date moves under the billing name); with no billings, a ledger box (receipt icon, centred "No billings yet", faint placeholder rows on the right, hidden on phones).

### Progress Line (signature)
The label (14px `text-2`) on the left; the value (Card Figure) and a 13px note on the right; a 10px bar on the 16% track with 5px corners beneath. **Work done** is emerald when finished, rose when overdue or 15%+ behind, amber from 10% behind, and Progress Blue otherwise; its note is "past completion date", "12.00% behind" (with a warning icon, in the matching colour), "3.75% slipping" (grey), "ahead" or "on schedule". **Billed** is always Billed Violet, with the peso amount as its note. The two always appear as a pair on every project card and header, never as portfolio averages. In the project header the value is 26px/600 and each line sits in its own Field module: the label takes its own line, so both figures start at the left edge of their boxes, with the note right after the figure (under it when it does not fit, and always on a phone, where it wraps rather than being cut); the 10px track shows a faint tick every 10%. When fresh data arrives, the bars fill from the left (700ms, `cubic-bezier(0.16, 1, 0.3, 1)`, scaleX). This is turned off under `prefers-reduced-motion`.

## Do's and Don'ts

### Do:
- **Do** take type values from the app's theme files, and colours only from the command-center tokens above.
- **Do** keep a label within reach of its figure: the Payments Billing summary rows are at most 560px wide, and a word in place of a figure ("No billings yet", "Not loaded") is a grey 400 label at its row's own size, never set as loud as a figure.
- **Do** pair Work done (schedule colour) with Billed (violet) wherever a project's progress appears, once per screen: the project header carries them, so a section under it (Payments' Billing summary) gives the billed share as a figure row, not a second pair of bars.
- **Do** name the source of a count that can differ from another: Summary's Status of construction totals the saleable lots drawn on the plan ("20 saleable lots"); its Status of billing counts the billings (every site) against the profile's No. of units when it has one, as the Billing abstract does ("5 of 400 units"), else against the lots drawn ("5 of 20 lots"), a count with no % under "Units billed" or "Lots billed", so it is not read as Billed; when it counts units it says so under the table ("Counted against the profile's 400 units, not the 20 saleable lots drawn"), and with more than one site the total says "Grand total, all 2 sites". On the Lots tab the count over the plan says "17 lots drawn on this plan, 16 saleable", and the line under the plan names its site ("Main site: 16 saleable lots", or "This plan" with one site), the billed marks as marked on those lots, and "Average progress per lot …, which is not Work done", with "What these figures mean". Billed in the header is pesos over the contract cost; the help says the lot counts can differ from it.
- **Do** put a text label next to every Material Symbols icon, and keep icons at 20px or 16px.
- **Do** set a value in the mono only when it is a figure on its own (the Figures-In-Mono Rule): a count in words ("20 saleable lots", "5 of 400 units") stays in the sans, right-aligned with tabular digits.
- **Do** define panels with a 1px hairline over the dot-grid canvas, without shadows.
- **Do** keep every screen readable in both themes: take colours from the tokens, so the light theme's overrides reach them. The lot plan's stage is white paper in both, so its lot numbers and halo stay near-black.
- **Do** set an abstract's titles (parts, groups) on Blue Haze and its subtotals and GRAND TOTAL on Soft Panel, apart from the pay items, on the Actual Accomplishment tab and the New abstract form, as the phone does (`abstractRowColor`). Never on a printed or downloaded sheet.

### Don't:
- **Don't** use the status colours for anything other than project state.
- **Don't** introduce KPI tiles or put anything but navigation in the sidebar, and don't put average work done or portfolio billed back on the dashboard.
- **Don't** imitate official NHA or government branding; the app's own logo is the one exception.
- **Do** keep the unofficial notice on the sign-in panel ("Unofficial app. Not issued or endorsed by the National Housing Authority."), in 13px white at 80%, under the office line. The app says the same on its login hero and in About NHA Monitor (user's wording, 2026-11-08).
- **Don't** use the brand gradient outside the sign-in hero.
- **Don't** use tracked uppercase lines as section labels or eyebrows. The office line, the banner count and table column headings are the only uppercase text.
- **Don't** add motion beyond the bar fill, the card hover lift, the back link's and filter pills' colour fades and the critical-alert pulse, and never animate when reduced motion is requested.
