# Devlog

Loyiha bo'yicha kunlik qisqa yozuvlar: backend va frontend tomonda nima
o'rganilgani, qanday qaror qabul qilingani va nima ochiq qolgani.

Maqsad ikkita:

1. BMI hisobotini yozish payti "bu qarorni nega shunday qildim?" degan savolga
   javob qidirib yurmaslik. Qaror qabul qilingan kuni yozib qo'yilgan bo'ladi.
2. Loyiha ustida uzluksiz ishlash odatini saqlash.

## Tartib

- Har bir kun uchun bitta fayl: `devlog/YYYY-MM-DD.md`.
- Yozuv qisqa bo'ladi -- 10-30 satr yetadi. Uzun tahlil `docs/` ga boradi.
- Har bir yozuv aniq faylga yoki funksiyaga havola qiladi, umumiy gap bo'lmaydi.
- Kattaroq qaror chiqsa, u `docs/decisions.md` ga ko'chiriladi; devlog
  faqat qachon va nega paydo bo'lganini saqlaydi.

## Yozuv shabloni

```markdown
# YYYY-MM-DD

## Backend
...

## Frontend
...

## Ochiq savol
...
```

## Avtomatik o'lchovlar

Devlog qo'lda yoziladi. Loyihaning sonli ko'rsatkichlari (fayl soni, endpoint
soni, test soni) esa `docs/snapshot.md` da, uni `scripts/project_snapshot.py`
har kuni avtomatik yangilaydi.
