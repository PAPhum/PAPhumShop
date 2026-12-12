-- 011_deliveries_policy.sql
-- จำกัดสิทธิ์ตาราง deliveries ให้ตรงกับนโยบายจริง:
--   * staff (admin) สร้างลิงก์ส่งงานได้ (insert) แต่ต้องเป็นไฟล์ใน temp-deliveries
--     และหมดอายุไม่เกิน 7 วัน
--   * เฉพาะ owner อ่าน / แก้ / ลบ (token และ original_r2_key ของลูกค้าเป็นข้อมูลอ่อนไหว)
-- ไฟล์นี้รันซ้ำได้ปลอดภัย (drop policy if exists ก่อนสร้างใหม่)

-- ลบชื่อ policy เดิมทั้งหมดก่อน (ชื่อจาก 006 และชื่อที่อาจหลงเหลือ)
drop policy if exists "Admin manage deliveries" on public.deliveries;
drop policy if exists "Admin insert deliveries" on public.deliveries;
drop policy if exists "Owner read deliveries" on public.deliveries;
drop policy if exists "Owner update deliveries" on public.deliveries;
drop policy if exists "Owner delete deliveries" on public.deliveries;
drop policy if exists "Public read active deliveries" on public.deliveries;
drop policy if exists "Public can read active deliveries" on public.deliveries;
drop policy if exists "Authenticated manage deliveries" on public.deliveries;
drop policy if exists "owner manage deliveries" on public.deliveries;

revoke all on public.deliveries from anon;

-- staff สร้างลิงก์ส่งงานได้ แต่จำกัดโฟลเดอร์ต้นฉบับและอายุ 7 วัน
create policy "Admin insert deliveries"
  on public.deliveries for insert to authenticated
  with check (
    public.is_admin()
    and original_r2_key like 'temp-deliveries/%'
    and expires_at <= now() + interval '7 days'
  );

create policy "Owner read deliveries"
  on public.deliveries for select to authenticated
  using (public.is_owner());

create policy "Owner update deliveries"
  on public.deliveries for update to authenticated
  using (public.is_owner())
  with check (
    public.is_owner()
    and expires_at <= now() + interval '7 days'
  );

create policy "Owner delete deliveries"
  on public.deliveries for delete to authenticated
  using (public.is_owner());
