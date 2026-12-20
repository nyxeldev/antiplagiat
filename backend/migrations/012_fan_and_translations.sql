-- Ko'p tillilik -- kafedra/fan nomlari endi faqat o'zbekcha emas, saytning
-- barcha 4 tiliga (uz/ru/en/ar) tarjima qilinishi kerak (docs/decisions.md
-- bu talabni hali qamramagan -- admin panel orqali DeepL API yordamida
-- to'ldiriladi, bu migratsiya faqat ustunlarni ochadi).
--
-- `nomi` ustuni O'ZGARTIRILMAYDI -- u hali ham o'zbekcha qiymat (manba til),
-- shu sababli uni o'qigan har bir joy (manage.py, corpus.py, auth.py,
-- admin_api.py, frontend) buzilmaydi. Mavjud kafedra qatorlari uchun
-- nomi_ru/en/ar hozircha NULL -- admin "Avtomatik tarjima" tugmasini
-- bosmaguncha, frontend shunchaki o'zbekcha nomga qaytadi (fallback).
ALTER TABLE antiplagiat.kafedra ADD COLUMN nomi_ru text CHECK (nomi_ru IS NULL OR char_length(nomi_ru) <= 300);
ALTER TABLE antiplagiat.kafedra ADD COLUMN nomi_en text CHECK (nomi_en IS NULL OR char_length(nomi_en) <= 300);
ALTER TABLE antiplagiat.kafedra ADD COLUMN nomi_ar text CHECK (nomi_ar IS NULL OR char_length(nomi_ar) <= 300);

-- Yangi "fan" (o'quv predmeti) -- kafedraga bog'liq emas, butun sayt
-- bo'yicha umumiy ro'yxat (kafedra.id'ga bog'lanmagan), korpus hujjatiga
-- ixtiyoriy ravishda biriktiriladi. Shakli antiplagiat.kafedra bilan bir xil.
CREATE TABLE antiplagiat.fan (
    id uuid PRIMARY KEY,
    nomi text NOT NULL CHECK (btrim(nomi) <> '' AND char_length(nomi) <= 300),
    nomi_ru text CHECK (nomi_ru IS NULL OR char_length(nomi_ru) <= 300),
    nomi_en text CHECK (nomi_en IS NULL OR char_length(nomi_en) <= 300),
    nomi_ar text CHECK (nomi_ar IS NULL OR char_length(nomi_ar) <= 300),
    qisqa_kodi text UNIQUE NOT NULL CHECK (btrim(qisqa_kodi) <> '' AND char_length(qisqa_kodi) <= 32),
    created_at timestamptz NOT NULL DEFAULT now()
);

-- kafedra_id'ning 009_kafedra_scoping.sql'dagi aynan o'zi -- lekin fan_id
-- uchun hech qanday skoplash/ko'rinish cheklovi yo'q: istalgan yuklovchi
-- istalgan fan_id'ni tanlashi mumkin (bu xavfsizlik chegarasi emas, shunchaki
-- hujjatning mavzu belgisi).
ALTER TABLE antiplagiat.corpus_documents ADD COLUMN fan_id uuid REFERENCES antiplagiat.fan(id);
CREATE INDEX corpus_documents_fan ON antiplagiat.corpus_documents(fan_id);
