# PROGRESS — dizayn migratsiyasi

Format: `[x]` tugadi, `[~]` boshlangan/qisman, `[ ]` boshlanmagan. Sessiya uzilsa, shu fayldan davom ettirish kerak.

## Faza 0 — Tadqiqot va reja
- [x] `antiplagiat-design/CLAUDE.md` o'qildi
- [x] `docs/DESIGN_SPEC.md` o'qildi (195 qator)
- [x] `design/antiplagiat.css` o'qildi (399 qator)
- [x] Backend chuqur tekshiruvi — 10 ochiq savolga javob (`GAP.md` §1)
- [x] `GAP.md`, `PLAN.md`, `PROGRESS.md` yozildi
- [x] `design/antiplagiat-v1-migration` branch yaratildi
- [ ] `design/tokens.json` o'qilmadi (CSS bilan bir xil ekanligi taxmin qilinadi — JSON format shart bo'lgandagina o'qiladi)
- [ ] `screens/Comp-*.html` namunalari hali ko'rilmadi (Faza 2da kerak bo'ladi)
- [ ] `source/*.dc.html` interaktiv logika hali ko'rilmadi (Faza 3 upload/filter/modal uchun kerak)
- [ ] `screenshots/` hali ko'rilmadi

## Faza 1 — Token va font qatlami (✅ tugadi)
- [x] `tokens.css` → `antiplagiat.css` token almashtirish (to'liq, token/klass nomlari saqlangan)
- [x] Font yuklash (Inter/Newsreader/JetBrains Mono — Google Fonts `@import`)
- [x] `frontend/public/assets/` — icons (69 dona)/logo/favicon/girih ko'chirildi
- [x] Global reset/utility klasslar (`.t-*`, `.c-*`, girih-fon utility'lari) — `antiplagiat.css`dan to'liq ko'chirildi
- [x] `globals.css`dagi eskirgan `var(--accent)` havolasi olib tashlandi; `layout.tsx`ga favicon qo'shildi
- [x] Build/lint tekshiruv: `npm run lint` va `npm run typecheck` ikkisi ham toza o'tdi
- [x] Brauzerda tekshiruv: dev server xatosiz ishga tushdi, yangi oq fon (`--bg-canvas`) qo'llanganini, font/asset so'rovlarida xatolik yo'qligini tasdiqladim (backend ishga tushirilmagani sababli `/auth/me` 502 qaytardi — bu kutilgan, Faza 1ga aloqasi yo'q)
- **Eslatma:** bu bosqichdan keyin mavjud sahifalar vizual jihatdan "buzilgan" ko'rinadi (eski `*.module.css`lar hali eski token nomlarini — `--bg-0`, `--accent`, `--sp-*` va h.k. — ishlatadi, ular endi mavjud emas). Bu kutilgan oraliq holat, Faza 2/3da har bir komponent/sahifa yangi klasslarga o'tkazilganda tuzatiladi.

## Faza 2 — Umumiy komponentlar
- [ ] Button/Input/Select/Badge/Alert/Toast/Modal/Tabs/Pagination/Table/Dropzone/FileItem/Steps/EmptyState/Skeleton/Avatar
- [ ] `/dev/components` route
- [ ] Comp-*.png bilan solishtirish

## Faza 3 — Sahifalar
- [ ] Login
- [ ] App shell
- [ ] Yangi tekshiruv
- [ ] Tarix
- [ ] Hisobot
- [ ] Profil
- [ ] Korpusga taklif
- [ ] Korpus boshqaruvi
- [ ] Admin panel
- [ ] 403/404
- [ ] Landing

## Faza 4 — Yakuniy tekshiruv va hujjatlashtirish
- [ ] 1920/1280/768px R-* solishtirish
- [ ] README.md "Dizayn tizimi" bo'limi
- [ ] Yakuniy hisobot foydalanuvchiga

## Hozirgi holat (2026-11-26)
Faza 0 tugadi. Keyingi qadam — Faza 1: token portlash. `GAP.md` §1dagi barcha qarorlar backend koddan tasdiqlangan, qo'shimcha tasdiqlash kerak emas.
