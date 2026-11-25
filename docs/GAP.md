# GAP — dizayn ↔ mavjud frontend ↔ backend

Bu fayl `antiplagiat-design/` paketi, mavjud `frontend/`, va mavjud `backend/` orasidagi farqlarni qayd etadi. Har bir band kod bilan tasdiqlangan fakt, taxmin emas. `DESIGN_SPEC.md` §10dagi 10 ochiq savolga javoblar — birinchi bo'lim.

## 1. Ochiq savollarga javoblar (backend kodidan tasdiqlangan)

1. **Fayl formatlari/hajm chegarasi.** Dizayn taxmini — "DOCX, PDF · 20 MB" — noto'g'ri.
   - Tekshiruv (`POST /compare`): faqat `.txt/.pdf/.docx` (`backend/comparison/uploads.py:63-64`). Fayl boshiga ≤10 MiB (`MAX_FILE_BYTES`, `comparison/policy.py:2`), jami ≤30 MiB (`MAX_TOTAL_BYTES`, `policy.py:3`), 1 hujjat + ≤5 manba.
   - Korpusga taklif: xuddi shu 3 format, fayl boshiga ≤10 MiB (`corpus_api.py:88-89,21`).
   - **Qaror:** UI nusxa matnini "TXT, PDF, DOCX · 10 MB" ga almashtiramiz (dizayndagi "20 MB, DOCX/PDF" emas).

2. **O'xshashlik darajasi chegaralari (low/mid/high).** Backendda bunday bucket yo'q — `coverage_percent` xom foiz (`comparison/matching.py:151,155`). Dizayn taxmini (15%/40%) tasdiqlanmagan.
   - **Qaror:** chegaralarni frontendda **UI-konstanta** sifatida saqlaymiz (dizayndagi 15%/40% qiymatlarini ishlatamiz — ular faqat vizual bucketlash, backend ma'lumotini o'zgartirmaydi), va buni shu faylda ochiq qarordan `DECISIONS.md`ga ko'chiramiz.

3. **Status granulyarligi.** Bosqichli holat mashinasi (navbatda/ishlamoqda/tayyor) yo'q. `/compare` **sinxron** — bitta so'rovda natija qaytadi, faqat ikki literal qiymat: `"completed"`/`"extracted"` (`comparison/matching.py:155`, `comparison/worker.py:36`). "Matn ajratilmoqda" / "manbalar bilan solishtirilmoqda" kabi bosqichlar backendda yo'q.
   - **Qaror:** Yangi tekshiruv oqimida ko'p bosqichli progress UI **feature-flag ortida** (`TODO(open-question 3)`) — faqat yagona "Tekshirilmoqda…" spinner + yakuniy natija ko'rsatiladi, soxta progress-bosqichlar qo'shilmaydi.

4. **Bildirishnomalar (bell).** Backendda umuman yo'q (`grep -i notif` — 0 natija). PDF spec'da ham yo'q.
   - **Qaror:** Bell ikonkasi **butunlay olib tashlanadi** (feature-flag emas — chunki hech qanday backend ma'lumoti yo'q va PDF-spec talab qilmaydi).

5. **Parol o'zgartirish endpoint.** Mavjud: `POST /auth/change-password` (`accounts_api.py:70-79`, `auth.py:296-329`). Muvaffaqiyatli o'zgarishdan keyin **barcha sessiyalar o'chadi** (joriy ham). Dizayn bu ikkalasini taxmin qilgan edi — ikkisi ham to'g'ri chiqdi, UI o'zgarishsiz qoladi.

6. **Korpusga taklif maydonlari.** `POST /corpus/submissions`: `file` (majburiy) + matn maydonlari `title, author_display, doc_type, year, language_hint, source_note, permission_basis, visibility` (`corpus_api.py:29-30`) — hech biri multipart qatlamida majburiy emas (bo'sh bo'lsa `""`/`None`). Rad etish sababi (`rejection_reason`) **ustozga qaytarib ko'rsatiladi** (`GET /corpus/submissions`, `corpus_api.py:212-219`, `corpus.py:265,333`).
   - **Qaror:** forma maydonlarini backend nomlari bilan ayni o'zi qoldiramiz, hech birini "majburiy *" qilib belgilamaymiz (backend ham talab qilmaydi), rad sababini profil/tarix sahifasida ko'rsatamiz.

7. **Kafedra mudiri qamrovi.** Ha, haqiqiy DB darajasidagi cheklov: `corpus.manager_scope()` — `kafedra_mudiri` faqat o'z `kafedra_id`si (+ kafedrasiz "umumiy" hujjatlar) bilan cheklanadi, boshqasiga 404 (`corpus.py:226-236,268,304,335,363,391`). UI buni qo'shimcha frontend-filtr bilan takrorlamaydi — backend allaqachon filtrlab beradi.

8. **Super admin yaratish.** Admin panel API orqali **mumkin emas** — `POST /admin/users` va rol-o'zgartirish endpointi `super_admin`ni aniq rad etadi (`admin_api.py:50-51`, `auth.py:222-226`). Faqat CLI: `manage.py create-user --role super_admin` / `assign-role`.
   - **Qaror:** admin panelning rol tanlash select'ida `super_admin` variant **ko'rsatilmaydi** (dizaynning o'z taxmini bilan bir xil).

9. **Hisobot PDF eksporti.** Backendda yo'q (route inventarida `/export`/`/download` yo'q). PDF spec'da ham yo'q.
   - **Qaror:** "Eksport"/"Yuklab olish" tugmalari **olib tashlanadi** (dizaynda bo'lsa).

10. **Foydalanuvchi modeli maydonlari.** Dizayn taxmini `{id, firstName, lastName, login, role, kafedraId, canProposeCorpus}` — haqiqiy shakl boshqacha:
    `{id, username, role, kafedra_id, kafedra_nomi, full_name, can_submit_to_corpus, created_at, has_avatar}` (`auth.py:363-367`). Alohida `firstName`/`lastName` yo'q — bitta `full_name`.
    - **Qaror:** barcha komponent/sahifa kodida backend nomlarini ishlatamiz (`username`, `full_name`, `kafedra_id`, `can_submit_to_corpus`), dizayn mock-nomlarini hech qayerda ishlatmaymiz.

## 2. Dizayn ↔ mavjud frontend (vizual asos)

- **Rang rejimi tubdan boshqacha.** Mavjud frontend to'liq **qora fon (dark) tema** (`tokens.css`: `--bg-0:#0c1117`, `color-scheme: dark`). Dizayn paketi to'liq **oq fon (light) tema** (`--bg-canvas` va h.k. — ink/lapis ramplari). Bu portlash emas, **almashtirish**: `tokens.css`dagi eski token-nomlar (`--bg-0`, `--ink-on-dark`, `--accent`, ...) butunlay `antiplagiat.css`dagi yangi semantik tokenlarga (`--bg-canvas`, `--text-primary`, `--sim-*`, ...) almashtiriladi. Eski nomlarni ishlatuvchi CSS-modullar birinchi navbatda shu yangi tokenlarga ko'chiriladi.
- **Shrift tizimi almashadi.** Eski: Manrope (display) + Inter (body). Yangi: Newsreader (display/raqamlar/hisobot matni) + Inter (UI) + JetBrains Mono (ID/sana/foiz) — uchinchi shrift oilasi yangi qo'shiladi.
- **Komponent kutubxonasi qayta yoziladi, lekin API saqlanadi.** `ui/primitives.tsx`dagi `Button/Input/Select/Alert/Card/Badge/EmptyState/Skeleton/Avatar/Pagination` komponentlarining React **propslari** (va ularni chaqiruvchi sahifa kodi) asosan saqlanadi — faqat ichki JSX/classNames `antiplagiat.css` klasslariga (`.btn`, `.field`, `.card`, `.badge`, ...) almashtiriladi. Bu "faqat UI qatlami o'zgaradi, mantiq saqlanadi" qoidasiga mos.
- **`frontend/public/` papkasi mavjud emas** — Next.js loyihasida hali statik asset papkasi yaratilmagan. Ikonka/logo/favicon/girih SVGlari shu safar birinchi marta qo'shiladi.
- **Next.js versiyasi 16, Tailwind YO'Q** — loyiha CSS Modules + oddiy CSS custom properties ishlatadi (tasdiqlangan). Shuning uchun `antiplagiat.css` **Tailwind temasiga emas**, to'g'ridan-to'g'ri global CSS custom-property qatlamiga ko'chiriladi (CLAUDE.md'ning "yoki CSS o'zgaruvchilari" variantiga mos).
- **`framer-motion` allaqachon dependency** — dizayndagi `--dur-*`/`--ease-*` motion tokenlarini CSS orqali ishlatish mumkin, framer-motion faqat murakkab o'tishlar (modal/toast) uchun qoladi.

## 3. Mavjud sahifalar ↔ yangi dizayn

- `/profile` sahifasi (§24-25da yaratilgan, 1-kartaga konsolidatsiya qilingan) dizaynning "Profil" board'iga mos ravishda **qayta skinlanadi** — backend maydonlari (full_name, has_avatar, sessions) allaqachon mavjud, faqat vizual qatlam almashadi.
- `/admin` sahifasida rol tanlash select'ida `super_admin` yo'qligi tasdiqlangan — dizayn bilan mos, o'zgarish kerak emas.
- Boshqa barcha sahifalar (`/`, `/history`, `/reports/[id]`, `/corpus`, `/corpus/submit`) mavjud va ishlaydi — faqat vizual qatlam almashtiriladi, API chaqiruvlari o'zgarmaydi.

## 4. `antiplagiat-design/` papkasining git holati

**Qaror:** `antiplagiat-design/` repo ichida **untracked qoladi** (root `.gitignore`ga qo'shilmaydi — chunki u hali local ishchi fayl, kelajakda kerak bo'lishi mumkin, lekin shipped loyiha qismi emas). `.gitignore`ga `/antiplagiat-design/` qatori qo'shiladi, mavjud "AI agent tooling" bo'limiga emas, balki alohida "Design handoff (reference-only, not shipped)" izohi bilan — chunki bu workflow-instruction emas, vizual-ma'lumot papkasi.
