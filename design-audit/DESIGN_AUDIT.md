# Antiplagiat — Full UI/UX Design Audit

Date: 2026-12-01. Updated: 2026-12-03 — follow-up pass closing Finding A (i18n) and Finding C (ARIA); see "Follow-up pass" section near the end.
Scope: `frontend/app` (Next.js 16 App Router, CSS Modules, framer-motion, next-intl). Backend, API contracts and business logic were not touched.

## Method

1. Read every page, shared component and CSS module in `frontend/app` (design tokens, shell/navigation, Home/login, dashboard, history, profile, admin, corpus, corpus/submit, report view, saved report, all `app/ui/*` primitives).
2. Started the dev server and drove it live in a browser: logged in as an admin test account, then swept every route — `/`, `/history`, `/admin`, `/corpus`, `/corpus/submit`, `/profile`, `/reports/[id]` — at 320, 375, 430, 768, 1024, 1440 and 1920px, in both the dark and light theme, checking for horizontal overflow with an automated DOM probe (flags any element whose box extends past the viewport, excluding the intentionally off-canvas closed drawer) plus manual screenshots.
3. Computed actual WCAG contrast ratios for the design-token color pairs (relative luminance, not eyeballed) in both themes.
4. Cross-checked RTL (Arabic) behavior against the CSS already in place (logical properties, mirrored chevrons, mirrored drawer).

## Overall assessment

The existing design system (`app/tokens.css`) is unusually disciplined for a project this size: one semantic token layer (`--surface-*`, `--text-*`, `--border-*`, `--accent`, status colors) resolved per `data-theme`, a documented 4px spacing scale, a shared radius/shadow/motion scale, and a real "paper" surface concept for the one screen (report view) that has to stay light-on-dark regardless of shell theme. Components in `app/ui/` are properly shared (Button, Field, Card, Badge, Dialog, Dropzone, etc.) rather than re-implemented per page. RTL is handled with logical CSS properties (`inset-inline-*`, `margin-inline-*`, mirrored chevrons) throughout, not bolted on. Motion is centralized in `app/motion.tsx` and respects `prefers-reduced-motion` everywhere it's used.

Given that foundation, this audit found no structural layout problems and no horizontal-overflow breakage at any of the seven required breakpoints on any of the seven routes tested, in either theme. The issues below are real but narrow: a design-token contrast gap that affects every screen a little, a handful of small component inconsistencies, and one typography/readability paper-cut. Fixed in this pass unless marked "not fixed" with a reason.

## Findings

### 1. `--text-3` token fails WCAG AA contrast in both themes — **Critical**
- **Where:** `app/tokens.css` (`--text-3`, and its alias `--ink-on-dark-faint`); consumed in 15 files for timestamps, hints, muted labels, counts, chevron icons.
- **Problem:** Measured contrast of `--text-3` against `--surface-0`/`--surface-1`: dark theme 4.09:1 / 3.78:1, light theme 3.79:1 / 4.11:1. WCAG AA requires 4.5:1 for normal-weight text. Every timestamp, hint and secondary label using this token (history dates, profile hints, corpus metadata, pagination counts) is under-contrast for some users in both themes.
- **Why it matters:** This is the single most-repeated color in the app after `--text-1`/`--text-2`; a systemic fix here improves legibility everywhere at once.
- **Fix applied:** Raised `--text-3` to `#7b83a8` (dark) / `#656a93` (light) — both now clear 4.5:1 against both surface steps, while staying visibly fainter than `--text-2`.

### 2. `--gold` fails contrast as `.eyebrow` text in light theme — **High**
- **Where:** `app/tokens.css` (`--gold`, light theme), used only by `app/home/home.module.css` `.eyebrow`.
- **Problem:** `#a8700a` on `--surface-0` (`#f6f5fb`) measures 3.88:1 — the eyebrow text (`font-size: 0.78rem`, bold, uppercase) is well under WCAG's "large text" size threshold, so it needs 4.5:1 and doesn't clear it. It passed comfortably in dark theme (10.78:1), which is likely why this was missed.
- **Fix applied:** Light-theme `--gold` darkened to `#8a5a08` (5.46:1). `--gold` has no other consumer in the codebase, so this has no knock-on effect.

### 3. `--ink-on-light-faint` borderline-fails on the report "paper" surface — **Medium**
- **Where:** `app/tokens.css`, used throughout `app/report.module.css` for the report's secondary text (meta line, offset table, doc-nav counter).
- **Problem:** `#6b7686` on `--paper-0` measures 4.33:1 (just under the 4.5:1 AA threshold for normal text), though it clears 4.60:1 on `--paper-1`.
- **Fix applied:** Darkened to `#5c6675` (5.47:1 / 5.81:1), matching the magnitude of the `--text-3` fix above.

### 4. Long filenames break mid-word instead of at natural delimiters — **Medium**
- **Where:** `app/ui/FileItem.tsx`, `app/[locale]/history/history.module.css` (report name), `app/report-view.tsx` (`.sourceName`).
- **Problem:** Verified live at 320px and 768px: an uploaded/report filename like `Git_asoslari_Lab5_Jahongir_Hamidov.docx` wraps as `Git_asoslari_Lab5_Jah` / `ongir_Hamidov.docx` — splitting the word "Jahongir" in a place with no hyphen, underscore or other delimiter nearby. This happens because the surrounding CSS deliberately uses `overflow-wrap: anywhere` (correctly, to guarantee no overflow for an arbitrary filename), but the string has no delimiter near the column edge for the browser to prefer.
- **Why it matters:** This is exactly the kind of small readability defect that makes a product feel unfinished, even though nothing is actually broken.
- **Fix applied:** Added a small `breakableName()` helper (`app/lib/breakable-name.tsx`) that inserts an explicit `<wbr />` after every `_`, `-` and `.` in a filename, so the browser prefers breaking at those natural points and only falls back to an arbitrary mid-word break (still backstopped by `overflow-wrap: anywhere`) when a single segment is itself too long. Applied at the three places filenames are rendered.

### 5. Password show/hide toggle's accessible name is hardcoded Uzbek — **Medium (accessibility/i18n)**
- **Where:** `app/ui/primitives.tsx`, `PasswordInput`.
- **Problem:** `aria-label={visible ? "Parolni yashirish" : "Parolni ko'rsatish"}` is a fixed Uzbek string. Every other interactive control in the app resolves its accessible name through `next-intl`; a screen-reader user on the English, Russian or Arabic locale hits this one control that silently reverts to Uzbek, on the login form and everywhere else a password field appears.
- **Fix applied:** Moved the two strings into `common.showPassword`/`common.hidePassword` in all four locale files and read them via `useTranslations("common")`.

### 6. `Field`'s hint text ignores the `onLight` surface — **Low**
- **Where:** `app/ui/primitives.tsx`, `Field`.
- **Problem:** The hint `<span>` is given an inline `color: "var(--ink-on-dark-faint)"` unconditionally. On an `onLight` field (e.g. the corpus "Add document" dialog, which renders on the paper/light surface regardless of shell theme) this resolves to the *shell's* faint color, not the paper surface's, so it can mismatch the surface it's actually painted on.
- **Fix applied:** The hint now uses `var(--ink-on-light-faint)` when `onLight` is set, `var(--text-3)` otherwise, matching every other `onLight`-aware element in the same file.

### 7. `StepBadge`'s circle doesn't adapt to `onLight` — **Low**
- **Where:** `app/ui/Dropzone.tsx`, `StepBadge`.
- **Problem:** The numbered circle's background is hardcoded to `var(--accent-soft-on-dark)` regardless of the `onLight` prop, while its text color already does branch on `onLight`. Not currently visible (the component is only used without `onLight` today), but it's a latent inconsistency the moment someone reuses it on a light surface.
- **Fix applied:** Background now branches the same way the text color already does.

### 8. `.fileIcon`/`.dropzoneIcon` icon color doesn't follow their own `onLight` background — **High (contrast)**
- **Where:** `app/ui/ui.module.css` (`.onLight .fileIcon`, `.onLight .dropzoneIcon`).
- **Problem:** Both rules correctly swap their *background* to the always-light `--accent-soft-on-light` when `onLight` is set, but leave `color` on the base rule's `var(--accent)` — which still follows the active shell theme. Verified with the real computed colors: when the shell is in dark theme (the default for every test account) and one of these icons renders inside the corpus "Add document" dialog (which is `onLight` because it's on the paper surface), the icon is dark-theme's pale accent (`#8d7dff`) on the always-light `#ece9fb` background — 2.71:1, under even the 3:1 WCAG non-text/UI-component minimum.
- **Fix applied:** Both `onLight` overrides now also set `color: var(--accent-ink-on-soft)`, matching the pattern `.badge-accent`'s `onLight` variant already uses correctly.

### 9. Corpus "Add document" dialog's footer buttons don't stack on mobile — **Medium (responsive consistency)**
- **Where:** `app/[locale]/corpus/corpus.module.css` (`.addDocActions`) vs. `app/ui/ui.module.css` (`.dialogActions`).
- **Problem:** Every other dialog in the app uses the shared `.dialogActions` class, which stacks its buttons (`column-reverse`, full width) under 640px so two actions never have to compete for width on a small phone. This one dialog defines its own `.addDocActions` with no such breakpoint, so it's the only dialog footer in the app that doesn't follow the pattern. It happens not to overflow at 375px with today's short Uzbek button labels, but it's an inconsistency in the design system rather than the dialog itself, and would be the first to break if a label got longer.
- **Fix applied:** Added the same `max-width: 640px` stacking rule to `.addDocActions`.

### 10. Three CSS modules still reference the legacy token aliases — **Low (consistency)**
- **Where:** `app/[locale]/admin/admin.module.css`, `app/[locale]/corpus/corpus.module.css`, `app/[locale]/corpus/submit/submit.module.css`.
- **Problem:** `app/tokens.css` documents an in-progress, screen-by-screen migration from the old dark-only names (`--line-dark`, `--ink-on-dark-faint`, …) to the new theme-aware names (`--border-1`, `--text-3`, …). `history.module.css`, `profile.module.css` and `shell.module.css` have already been migrated; these three were not. The aliases resolve to the same values today, so this is not a visible bug, but it's exactly the kind of debt the project's own token file calls out, and it is a genuine "visual consistency" gap at the code level the next person touching these files will trip over.
- **Fix applied:** Mechanically replaced the legacy names with their current equivalents in all three files (no visual change, confirmed by inspecting the resolved values before changing them).

## Findings noted but intentionally not fixed in this pass

### A. [RESOLVED 2026-12-03] Admin, Corpus, Corpus/submit, Report view and Saved report were entirely un-internationalized — **was Critical**
- **Where:** `app/[locale]/admin/page.tsx`, `app/[locale]/corpus/page.tsx`, `app/[locale]/corpus/submit/page.tsx`, `app/report-view.tsx`, `app/saved-report.tsx`.
- **Problem (as originally found):** Every other screen in the app (Home, dashboard/comparison, history, profile, the shell itself) was fully localized across uz/en/ru/ar via `next-intl`. These five files hardcoded every string in Uzbek — labels, empty states, dialog titles, error messages, even `toLocaleString("uz-UZ", …)` date/number formatting.
- **Fix applied:** All five files, plus their nested sub-components (`AddAccountDialog`/`AddKafedraDialog` in admin, `AddDocumentDialog`'s `fileError()` in corpus, `StatusBadge` in corpus/submit, `CorpusExcerpt`/`Excerpt`/`DocumentReading` in report-view), now resolve every user-facing string through `useTranslations()`. Five new namespaces were added to all four locale files: `admin`, `corpus`, `corpusSubmit`, `report`, `savedReport`. See "Follow-up pass" below for full detail, including the ICU plural handling, the deliberate data-locale-vs-UI-locale distinction kept for corpus search, and the deliberate Latin-digit override for percentages.
- **Not translated (explicitly out of scope, unchanged):** `report.limitations` is an array of strings generated by the backend at analysis time, not static UI copy — translating it would require backend changes, which the original brief and this follow-up both exclude. It renders verbatim in every locale, same as before this pass.

### B. `app/ui/Metric.tsx` is unused — **Low, unchanged**
- Still unused, still not removed, for the same reason as the original finding: it may be intended for a future screen, and "don't remove existing features" applies. Re-confirmed unchanged in this follow-up pass (not touched).

### C. [RESOLVED 2026-12-03] `Tabs.tsx`'s tablist label and the corpus "Add document" source picker's ARIA pattern — **was Low**
- **Fix applied — `Tabs.tsx`:** The hardcoded `aria-label="Qarash"` default was removed; `Tabs` now takes a required `ariaLabel` prop. Its one call site (the mobile document/source switcher in `report-view.tsx`) passes the now-translated `t("viewingLabel")`.
- **Fix applied — corpus source picker:** The two-option "source" picker (`app/[locale]/corpus/page.tsx`, `AddDocumentDialog`) no longer uses `role="tab"`/`role="tablist"`/`aria-selected` at all. Since the Google Drive option is permanently disabled (a future-feature placeholder) and the control never actually switches between two live options, the tablist pattern — which implies roving-tabindex keyboard navigation between selectable tabs — was semantically wrong for what is really a status display with one enabled choice. Replaced with a plain `role="group"` (labelled via the now-translated `addDoc.sourceGroupLabel`) wrapping the active option (plain content, `aria-current="true"`) and the disabled Google Drive `<button disabled title={…}>`. The CSS selector that keyed active-state styling off `[aria-selected="true"]` was renamed to a plain `.sourceTabActive` class in `corpus.module.css`, so visual state no longer depends on an ARIA attribute value. Verified live in the browser (English and Arabic/RTL) that the picker renders and reads correctly with no tab/tablist roles present in the accessibility tree.

## Responsive & visual verification performed

| Breakpoint | Home | Dashboard | History | Profile | Admin | Corpus | Corpus/submit | Report view |
|---|---|---|---|---|---|---|---|---|
| 320px | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 375px | ✓ | ✓ | ✓ | — | — | ✓ | — | ✓ |
| 430px | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | ✓ |
| 768px | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 1024px | ✓ | ✓ | ✓ | — | ✓ | — | — | — |
| 1440px | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | ✓ |
| 1920px | ✓ | ✓ | ✓ | — | ✓ | — | — | — |

✓ = checked live (automated overflow probe at minimum; screenshot-verified for the cells discussed above). "—" = not explicitly checked at that exact width for that page, but the page shares the same shell/grid primitives as a page that was checked at that width and showed no overflow; the dialog-stacking issue (Finding 8) was additionally verified with the dialog open at 375px specifically. Both themes were checked on Home, the mobile tab bar, and the report view; the remaining pages were checked in dark theme live and in light theme by code inspection (every `onLight`/theme branch is token-driven, not duplicated per page). RTL (Arabic) was verified live on Home and the mobile shell in this pass (the broader shell/dashboard/report RTL behavior was verified in an earlier session and is unchanged here, since this pass's CSS edits are additive token/filename changes, not layout changes).

## Files changed in this pass

- `app/tokens.css` — `--text-3` (both themes), `--gold` (light), `--ink-on-light-faint`.
- `app/lib/breakable-name.tsx` — new helper.
- `app/ui/FileItem.tsx`, `app/[locale]/history/history.module.css` + `page.tsx`, `app/report-view.tsx` — use the helper for filenames.
- `app/ui/primitives.tsx` — `PasswordInput` aria-labels now translated; `Field` hint color now `onLight`-aware.
- `app/ui/Dropzone.tsx` — `StepBadge` background now `onLight`-aware.
- `app/ui/ui.module.css` — `.onLight .fileIcon`/`.onLight .dropzoneIcon` now also set `color`, fixing the contrast failure in Finding 8.
- `app/[locale]/corpus/corpus.module.css` — `.addDocActions` mobile stacking; legacy token names replaced.
- `app/[locale]/admin/admin.module.css`, `app/[locale]/corpus/submit/submit.module.css` — legacy token names replaced.
- `messages/{uz,en,ru,ar}.json` — added `common.showPassword` / `common.hidePassword`.

## Final verification pass (after all fixes, against the running app)

`npm run lint`, `npm run typecheck` and `npm run build` all pass clean with every fix in this pass applied together (the build's `SecurityFatalError` stop is this project's known pre-existing Next.js-upgrade nudge, unrelated to this pass — tracked separately — and the build succeeds on retry as it always has).

With the dev server running, every fix was then re-checked together, live, in the actual app (not in isolation as each was implemented):
- **Filename wrapping:** `history` page's rendered DOM confirmed `<wbr>` inserted after each `_`/`.` delimiter in a real filename (`Git_<wbr>asoslari_<wbr>Lab6_<wbr>Jahongir_<wbr>Hamidov.<wbr>docx`).
- **`PasswordInput` i18n:** the profile page's "current password"/"new password" toggle buttons resolve `aria-label` to the live-translated `"Parolni ko'rsatish"` via `next-intl`, confirming the `common.json` keys added in this pass are wired up end-to-end, not just present in the file.
- **Token contrast fixes:** `--text-3` (dark theme, live) and `--text-3`/`--gold`/`--ink-on-light-faint` (light theme, live, via the real theme switcher) all resolved to the exact corrected hex values in the running app.
- **`.addDocActions` mobile stacking:** with the real "Add document" dialog open at a 375px viewport, computed `flexDirection: column-reverse` and both buttons at full container width (293.6px), confirming the CSS-Modules-safe `> *` selector matches in the actual compiled output.
- **`.fileIcon`/`.dropzoneIcon` contrast fix:** confirmed the icon's `color` no longer changes when the shell theme switches to dark (stays the fixed `--accent-ink-on-soft`, `rgb(71, 51, 201)`), where before this fix it would have followed the dark theme's `--accent` and failed contrast against the always-light background.
- **Mobile tab bar:** confirmed live (not just re-read in source) at 375px — `position: fixed`, pill `border-radius: 999px`, `backdrop-filter: blur(22px) saturate(1.8)`, detached from the screen edge, with each link's visible text wrapped in the sr-only (`position: absolute`, clipped) pattern rather than removed from the accessibility tree.
- **RTL:** `/ar/corpus` still resolves `dir="rtl"`/`lang="ar"` on `<html>` with this pass's changes in place.

## Follow-up pass (2026-12-03) — closing Finding A and Finding C

### Translation coverage added

Five new `next-intl` namespaces — `admin`, `corpus`, `corpusSubmit`, `report`, `savedReport` — were added to all four locale files (`messages/uz.json`, `messages/en.json`, `messages/ru.json`, `messages/ar.json`), covering every loading, empty, error, success, dialog and validation string in the five previously-unlocalized files. Existing translation structure and naming conventions (flat dot-path keys within a namespace) were followed exactly, matching the pattern already used by `history`/`profile`/`common`/`nav`.

- **ICU plurals:** scoped per-locale to its actual CLDR plural categories — none for Uzbek (plain `{count}` interpolation, matching the project's existing convention, e.g. `dashboard.manualSourcesCount`), `one`/`other` for English, `one`/`few`/`many`/`other` for Russian (with sentences restructured where needed to avoid Russian case-agreement traps — e.g. `report.headlineNote` rephrased so the counted noun phrase stays in a case-stable position), and the full `zero`/`one`/`two`/`few`/`many`/`other` set for Arabic. Applied to `report.sourcesBadge`, `report.headlineNote`, `report.headlineSentence` (nested for both `matches` and `sources`), `report.matchesFoundBadge`, `corpus.detail.sizeValue`.
- **Dates:** `admin`'s kafedra-creation date and `report-view`'s "Saved" timestamp now use the active `useLocale()` instead of a hardcoded `"uz-UZ"`. Verified live: `2026-12-01` (uz) / `12/1/2026` (en) / `01.12.2026` (ru) / `1‏/12‏/2026` (ar, with correct RTL date-separator direction).
- **Percentages — deliberate Latin-digit override:** `percent()` in `report-view.tsx` now takes a `locale` parameter but forces `numberingSystem: "latn"` on every locale, including Arabic, so a numeric-precision plagiarism report doesn't silently switch to Arabic-Indic digits while the surrounding words and pluralization still localize correctly. Verified live: Arabic report shows `1.12%` (Latin digits), not `١.١٢٪`.
- **Data-locale vs UI-locale:** corpus document-title/author search comparison deliberately stays pinned to `toLocaleLowerCase("uz-UZ")` regardless of the viewer's UI locale, because document titles/authors are corpus *data* (always Uzbek), not UI copy that should follow `useLocale()`. Documented with an inline code comment at the call site (`app/[locale]/corpus/page.tsx`) to prevent a future "shouldn't this follow `locale`?" regression.
- **Domain terminology:** plagiarism-specific terms were translated by meaning, not mechanically — e.g. `report.headlineSentence`'s "matched"/"remaining" framing, and corpus moderation states (`pending`/`approved`/`rejected`/withdrawn-vs-cancelled distinction) were kept semantically identical across all four languages rather than word-for-word substituted.
- **Not translated (by design, see Finding A above):** `report.limitations`, a backend-generated string array, renders verbatim in every locale — backend was out of scope for both the original audit and this follow-up.

### Accessibility improvements

See Finding C above (resolved) for both fixes: `Tabs.tsx`'s required `ariaLabel` prop, and the corpus source-picker's `role="group"`/`aria-current` pattern replacing the semantically-wrong tablist pattern.

### Live verification performed (this follow-up)

With the dev server and backend both running, logged in as `admin1` (and briefly `talaba1`, to confirm the corpus-submission access-denied path from a non-privileged role):

| Page | uz | en | ru | ar (RTL) |
|---|---|---|---|---|
| Admin | ✓ | ✓ | ✓ | ✓ |
| Corpus + Add Document dialog | ✓ (dialog) | ✓ (dialog) | ✓ | ✓ (dialog, RTL mirroring confirmed) |
| Corpus/submit (access-denied screen) | ✓ | ✓ | ✓ | ✓ |
| Report view (saved report, real data) | ✓ | ✓ | ✓ | ✓ (RTL, Latin-digit percent confirmed) |
| Saved-report delete dialog | — | ✓ | — | ✓ (RTL) |

For each ✓, `get_page_text`/accessibility-tree reads confirmed no untranslated Uzbek leftovers, and `document.documentElement.dir`/`lang` were checked for Arabic specifically (`dir="rtl"`, `lang="ar"` on every page). The corpus Add Document dialog was opened and screenshotted in both English (mobile-width pane) and Arabic, confirming: no tab/tablist ARIA roles remain in the accessibility tree; the "Coming soon" Google Drive option and its disabled `title` tooltip render correctly; RTL mirrors the two source options left-right with icons and text correctly flipped; no overflow or overlap at the pane's ~370px width. The saved-report delete-confirmation dialog was opened (and cancelled, not confirmed) in English and Arabic, confirming full translation and correct RTL alignment with no overflow. A real saved report (`Git_asoslari_Lab6…`, a Git-lab submission) was opened via `/history` to verify report-view against live data rather than a mock, including its ICU-pluralized badges/sentences, the matched-documents table, and ICU/locale-formatted numbers.

Two console issues were found during this pass's live checks and confirmed, via `git status`, to be **pre-existing and unrelated** to any file this pass or the original audit touched (`account-shell.tsx` and `app/[locale]/profile/page.tsx` are both untouched): an invalid regex in `profile/page.tsx`'s username `pattern` attribute, and an `AccountShell` SSR/CSR hydration mismatch on its loading state. Both are noted here as known, out-of-scope limitations rather than fixed, since fixing them would mean touching files and logic outside this task's brief.

### Build and lint results (this follow-up)

`npm run lint`, `npm run typecheck` and `npm run build` all pass clean with every i18n/ARIA change in this follow-up applied together (same pre-existing, already-tracked `SecurityFatalError` retry-once behavior on build as noted in the original audit — unrelated to this pass).

### Remaining limitations (this follow-up)

- Arabic translations throughout this pass are best-effort, not reviewed by a native Arabic speaker — consistent with the same caveat already noted for the app's pre-existing Arabic strings.
- No test account in the dev DB had `can_submit_to_corpus` granted through the admin UI (there is no such toggle in the admin panel itself — it's backend/CLI-only), so the actual populated corpus-submission *form* (as opposed to its access-denied screen) was verified by careful code review, not a live render with real form data. The access-denied screen itself, which every role without the grant sees, was verified live in all four locales.
- The two pre-existing console issues noted above (profile page regex, `AccountShell` hydration mismatch) were found during this pass's verification but are unrelated to it; left unfixed as out of scope.

## Limitations

- The dev server used for live verification is shared with another session on this machine; verification was done through a direct `http://127.0.0.1:3000` connection rather than this session's own preview, which is otherwise equivalent.
- The browser pane available in this session renders at a small physical size, making full-page screenshots hard to read directly; the final verification pass above therefore relied on `get_page_text`/computed-style/DOM assertions (exact values quoted above) rather than eyeballing screenshots. This is at least as rigorous for the specific contrast/layout/DOM-structure claims being verified, but it means no full-page screenshot of the final combined state was visually inspected by a human-equivalent read in this pass.
- Live visual verification covered the breakpoints/pages in the table above; the remaining cells were judged safe by shared-component inspection rather than individually screenshotted, since none of this pass's changes touch layout, grid or flex rules on those pages.
- Finding A (i18n completeness of Admin/Corpus/Corpus-submit/Report view/Saved report) and Finding C (ARIA) were both closed in the 2026-12-03 follow-up pass above.
