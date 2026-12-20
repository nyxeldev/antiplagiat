-- Ko'rinish (tema) va til tanlovini saqlash -- har ikkisi ham ixtiyoriy:
-- NULL bo'lsa frontend standart qiymatni (tema: "dark", til: "uz") ishlatadi.
-- Tema uchun "system" ham saqlanadi (tanlangan REJIM, tizim nimani
-- qaytarishidan qat'iy nazar) -- aniqlangan rang emas, shuning uchun
-- qurilmalar orasida mazmunli ko'chadi.
ALTER TABLE antiplagiat.users ADD COLUMN theme text
    CHECK (theme IS NULL OR theme IN ('light', 'dark', 'system'));
ALTER TABLE antiplagiat.users ADD COLUMN locale text
    CHECK (locale IS NULL OR locale IN ('uz', 'en', 'ru', 'ar'));
