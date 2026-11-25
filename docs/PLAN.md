# PLAN — dizayn migratsiyasi (antiplagiat-design/ → frontend/)

Manba: `antiplagiat-design/CLAUDE.md` + `docs/DESIGN_SPEC.md`. Har bir faza alohida branchda tugaydi (`design/antiplagiat-v1-migration` — hozirgi asosiy branch; har bir faza tugagach shu branchga commit, keyingi faza boshlanishidan oldin agar kerak bo'lsa yangi sub-branch). To'liq holat — `PROGRESS.md`.

## Faza 0 — Tadqiqot va reja (✅ tugadi)
- CLAUDE.md, DESIGN_SPEC.md, antiplagiat.css o'qildi.
- Backend'dan 10 ochiq savolga javob olindi (`GAP.md`).
- `GAP.md`, `PLAN.md`, `PROGRESS.md` yozildi, branch yaratildi.

## Faza 1 — Token va font qatlami
- `frontend/app/tokens.css`ni `antiplagiat-design/design/antiplagiat.css`dagi `:root` token blokiga almashtirish (nom va qiymatlarni o'zgartirmasdan ko'chirish).
- Inter/Newsreader/JetBrains Mono — Google Fonts `@import` orqali yuklash (loyiha hali self-host qilmaydi, mavjud Manrope/Inter ham shunday yuklangan edi).
- `frontend/public/assets/` ga: `icons/*.svg` (45 dona), logo belgilar, favicon, girih SVG'lari ko'chiriladi.
- Global reset/utility klasslar (`.t-*`, `.c-*`, `.tnum`, girih-fon utility'lari) `globals.css`ga qo'shiladi.
- Tekshirish: frontend build buzilmasligi (`next build` yoki hech bo'lmasa `tsc --noEmit` + lint), chunki bu bosqichda hali componentlar eski classNames'ni ishlatadi — token nomlari almashgani uchun vizual ko'rinish vaqtincha "buziladi", bu kutilgan (keyingi fazada tuzatiladi).

## Faza 2 — Umumiy komponentlar (`ui/primitives.tsx`, `ui/ui.module.css`, `Dialog.tsx`, `Dropzone.tsx`)
- Har bir primitive komponent `antiplagiat.css` klasslariga o'tkaziladi: Button→`.btn`, Input/Field→`.field/.input`, Select→`.select`, Badge/RoleBadge→`.badge/.role`, Alert→`.alert`, Toast→`.toast`, Modal/ConfirmDialog→`.modal`, Tabs→`.tabs`, Pagination→`.pager`, Table→`.tbl`, Dropzone→`.drop`, FileItem→`.file`, Steps→`.steps`, EmptyState→`.empty`, Skeleton→`.skel`, Avatar→`.avatar`.
- Har biri uchun barcha holat (default/hover/active/focus/disabled/loading/error/success) `Comp-*.html`/`Comp-*.png` bilan solishtiriladi.
- Dev-only `/dev/components` route qo'shiladi (production build'da ko'rinmaydi — `process.env.NODE_ENV !== "production"` bilan 404).

## Faza 3 — Sahifalar (qat'iy tartibda)
1. **Login** (`app/login/Login.tsx`)
2. **App shell** (`account-shell.tsx`, `shell/AppShell.tsx` — sidebar/topbar/mobile tabbar/drawer)
3. **Yangi tekshiruv** (`app/page.tsx`) — yuklash state-machine, `GAP.md` §1/§3 cheklovlari bilan
4. **Tarix** (`app/history/page.tsx`)
5. **Hisobot** (`app/reports/[id]/page.tsx`) — highlighting/manba tanlash, faqat egasi ko'radi (mavjud)
6. **Profil** (`app/profile/page.tsx`) — qayta skinlash, mantiq saqlanadi
7. **Korpusga taklif** (`app/corpus/submit/page.tsx`)
8. **Korpus boshqaruvi** (`app/corpus/page.tsx`) — kafedra_mudiri qamrovi backend tomonidan
9. **Admin panel** (`app/admin/page.tsx`) — super_admin yashirilgan (mavjud)
10. **403/404**
11. **Landing** (agar mavjud bo'lmasa — yangi marshrut)

Har bir sahifa: backend real ma'lumoti bilan ishlatiladi (mock yo'q), ruxsat matritsasi (menu-hide + page-level 403 re-check) tekshiriladi, 1440×900 va 390×844'da screenshot olinib `antiplagiat-design/screenshots/`ga solishtiriladi, backend test suite + frontend lint har sahifadan keyin ishga tushiriladi.

## Faza 4 — Yakuniy keng-ekran tekshiruv va hujjatlashtirish
- 1920/1280/768px'da `R-*` responsive boardlarga solishtirish.
- `README.md`ga "Dizayn tizimi" bo'limi qo'shish.
- Yakuniy hisobot: nima tugadi, 10 ochiq savolga javoblar, dizayn↔amalga oshirish farqlari va sabablari.

## Eslatma — Playwright o'rniga
Bu sessiyada Playwright MCP tool yo'q — vizual tekshiruv uchun o'rnatilgan `mcp__Claude_Browser__*` browser-pane tool'lari ishlatiladi (preview_start + computer screenshot + resize_window). Funksional jihatdan bir xil (real brauzer, screenshot, resize) — bu PLAN/PROGRESS ichida har safar alohida eslatilmaydi, faqat shu yerda bir marta qayd etiladi.
