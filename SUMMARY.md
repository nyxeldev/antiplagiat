# SUMMARY — `feature/penpot-restyle`

To'liq topilmalar va qarorlar uchun: [AUDIT.md](AUDIT.md). Bu hujjat yakuniy hisobotdir.

## Nima topildi

`antiplagiat-restyle/` topshirig'i eskirgan kod bazasiga (25.11.2026, "to'q grafit + emerald") qarab
yozilgan edi. Shu orada, alohida manba (`antiplagiat-design/`) asosida butun frontend allaqachon
hozirgi och/lapis/girih dizayn tizimiga ko'chirilgan edi (`design/antiplagiat-v1-migration`, 14 commit).
Ikkala manba — bir xil Penpot dizayn tizimining ikki xil handoff nusxasi bo'lishi ehtimoli yuqori:
token nomlari va hex qiymatlari deyarli bit-ma-bit mos edi.

## Qaysi ekranlar dizaynga to'liq mos

Barcha asosiy ekranlar (Login, App Shell, Yangi tekshiruv, Tarix, Hisobot, Profil, Korpusga taklif,
Korpus boshqaruvi, Admin panel, 403/404, Landing) `design/antiplagiat-v1-migration`da avvalroq
qurilgan va 1920/1280/768px'da screenshot bilan tasdiqlangan edi (Faza 1–14, `26ae6ce`gacha).
Shu sessiyada qo'shimcha ravishda:

- **Shrift**: `--font-serif` Newsreader'dan Lora'ga almashtirildi (brief talabiga ko'ra).
- **Toast primitive**: yangi qurildi, brauzerda vizual tasdiqlandi (success/error/dark, desktop va
  mobil kengliklarda), mobil tabbar bilan qoplanish bug'i aniqlanib tuzatildi.

## Qayerda va nega farq qilindi (foydalanuvchi bilan kelishilgan)

- **Landing sahifa**: brief "qurma" deydi, lekin allaqachon qurilgan va tasdiqlangan edi —
  **saqlab qolindi** (foydalanuvchi tasdiqladi).
- **Dark theme toggle**: hech bir manbada (statik fayllar ham, Penpot ham — tab suspend bo'lgani
  sababli erishib bo'lmadi) qorong'i rejim rang qiymatlari yo'q — **qurilmadi**, bo'shliq sifatida
  hujjatlashtirildi (foydalanuvchi "hozircha o'tkazib yuborish"ni tanladi).
- **Mark-highlighting uslubi, 1023/1024px breakpoint, RoleBadge ekstraktsiyasi**: brief talabidan
  ozgina farq qiladi, lekin joriy holat allaqachon ishlaydi va/yoki avval tasdiqlangan — o'zgartirilmadi,
  past-ustuvorlik sifatida hujjatlashtirildi.

## Backend'da nima yo'qligi topildi

Hech narsa — vazifa doirasi (`lib/`, `app/api/`, `backend/`) umuman tegilmadi, chunki brief shuni
talab qilgan va dizayn ishi faqat frontend ko'rinishiga tegishli.

## `config.ts` haqida

Brief §8'dagi "10 ta tasdiqlanmagan Penpot qiymati" (bildirishnomalar, PDF eksport va h.k.) bu
loyihaning haqiqiy funksiyalariga mos kelmadi — ekvivalent noaniq-qiymat savollari bu yerda allaqachon
boshqa joyda (`app/format.ts`, `docs/decisions.md` §28) to'g'ri hal qilingan edi. Soxta/chalkash
`config.ts` yaratish o'rniga, bu holat AUDIT.md'da hujjatlashtirildi — `config.ts` qurilmadi.

## Ochiq qoldirilgan

Next.js 16.4.3 xavfsizlik ogohlantirishi (`next upgrade --agent=security`) — foydalanuvchi
"bugun kechqurun emas" dedi, alohida vazifa sifatida qoldi.

## Tekshiruv

Har bir commit'dan keyin: `npm run lint` (0 ogohlantirish), `npx tsc --noEmit` (xatosiz),
`npm run build` (muvaffaqiyatli, xavfsizlik-gate retry bilan). Toast primitive brauzerda
qo'lda tekshirildi (desktop + mobil 375px).

`git push` qilinmadi — barcha commitlar lokal, `feature/penpot-restyle` branchida.
