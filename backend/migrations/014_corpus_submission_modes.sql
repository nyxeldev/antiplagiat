-- Ikki xil taklif rejimi (docs/decisions.md-ga qo'shiladigan bo'lim): bugun
-- bir "ustoz" akkaunti korpusga faqat moderatsiya navbati orqali (review_status
-- "pending") taklif qiladi, agar can_submit_to_corpus yoqilgan bo'lsa. Endi
-- korpus boshqaruvchisi (kafedra_mudiri/admin/super_admin) har bir ustoz
-- uchun alohida, "to'g'ridan-to'g'ri qo'shiladigan" rejimni ham yoqishi
-- mumkin -- ishonchli o'qituvchining taklifi darhol tasdiqlanadi, boshqasiniki
-- hamon ko'rib chiqishni kutadi. can_submit_to_corpus=false bo'lsa bu ustun
-- e'tiborga olinmaydi (backend/auth.py'da shunga majbur qilinadi).
ALTER TABLE antiplagiat.users ADD COLUMN auto_approve_submissions boolean NOT NULL DEFAULT false;
