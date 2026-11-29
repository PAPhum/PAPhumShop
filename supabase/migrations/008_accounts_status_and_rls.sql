-- 008: ลดสถานะไอดีเหลือ 2 แบบ (Available / SoldOut) + ปิดช่อง anon อ่านตาราง accounts
-- วิธีรัน: Supabase Dashboard > SQL Editor > วางทั้งไฟล์ > Run
-- ปลอดภัยกับการรันซ้ำ (idempotent)

-- 1. รวมสถานะ "ติดผ่อน" เข้า "ขายแล้ว" และเลิกใช้ "Unavailable"
update public.accounts set status = 'SoldOut' where status = 'Installment';
update public.accounts set status = 'Available' where status = 'Unavailable';

-- 2. ลบ check constraint เดิมของคอลัมน์ status (ชื่อเดิมไม่ทราบแน่นอน จึงค้นหาจากนิยาม)
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.accounts'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.accounts drop constraint %I', c.conname);
  end loop;
end $$;

-- 3. ค่าเริ่มต้นต้องเป็น Available ไม่ใช่ Unavailable (ไม่เช่นนั้นไอดีใหม่จะไม่แสดงบนหน้าเว็บ)
alter table public.accounts alter column status set default 'Available';

-- 4. ล็อกโดเมนสถานะเหลือ 2 ค่า (PascalCase เท่านั้น)
alter table public.accounts
  add constraint accounts_status_check
  check (status in ('Available', 'SoldOut'));

-- 5. สร้าง view ใหม่ให้กรองเฉพาะ 2 สถานะ
create or replace view public.accounts_public as
select
  id,
  code,
  status,
  price,
  min_down_weekly,
  min_down_monthly,
  interest_free_weeks,
  interest_free_months,
  tags,
  description,
  main_image_url,
  gallery_urls,
  created_at,
  updated_at
from public.accounts
where status in ('Available', 'SoldOut');

grant select on public.accounts_public to anon, authenticated;

-- 6. ปิดการอ่านตาราง accounts ตรง ๆ จาก anon (ให้อ่านผ่าน view เท่านั้น)
drop policy if exists "Public can view store accounts" on public.accounts;

-- 7. คอลัมน์ที่ไม่มีโค้ดใช้งานแล้ว (ฟีเจอร์ข้อมูลลับถูกลบใน migration 007)
alter table public.accounts drop column if exists security_status;

-- 8. ตรวจผล
select status, count(*) from public.accounts group by status order by status;
