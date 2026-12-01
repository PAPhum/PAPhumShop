-- 010_indexes.sql
-- ตรวจกับ pg_indexes ของ production เมื่อ 2026-12-01 แล้ว: index ส่วนใหญ่มีอยู่แล้ว
-- ไฟล์นี้จึงเพิ่มเฉพาะ "ที่ยังขาดจริง" และรันซ้ำได้ (idempotent)

do $$
begin
  -- ยังไม่มี index ให้คอลัมน์นี้ ทั้งที่ใช้บ่อย:
  --   - ลบผลงาน: select original_r2_key from deliveries where banner_id = ?
  --   - ปุ่มโหลดไฟล์พร้อมโพสต์ FB: หา delivery ล่าสุดของ banner
  if to_regclass('public.deliveries') is not null then
    execute 'create index if not exists idx_deliveries_banner_id
             on public.deliveries (banner_id)';
  end if;

  -- ช่อง "รหัสงาน" ในหน้าอัปโหลดอ่านรหัสสูงสุดจาก banners.code
  if to_regclass('public.banners') is not null then
    execute 'create index if not exists idx_banners_code
             on public.banners (code)';
  end if;
end $$;

-- สิ่งที่มีอยู่แล้วบน production (ไม่ต้องสร้างซ้ำ — เก็บไว้เป็นบันทึก)
--   accounts(status, created_at desc)            idx_accounts_status_created
--   banners gin(category_ids)                    idx_banners_category_ids
--   banners gin(pinned_category_ids)             idx_banners_pinned_category_ids
--   banners(category_id, is_pinned, pin_order, created_at)  idx_banners_category_pinned
--   banners(category_id, is_public, created_at)  idx_banners_category_public_created
--   banners(is_public, is_pinned, pin_order, created_at)     idx_banners_public_pin
--   deliveries(expires_at)                       idx_deliveries_expires
--   deliveries(token) unique                     deliveries_token_key
--   visitor_logs(visited_at desc)                idx_visitor_logs_visited_at
--   banner_categories(sort_order, created_at)    idx_banner_categories_sort
--
-- หมายเหตุ: ไม่สร้าง index บน accounts_public เพราะเป็น VIEW (Postgres ทำไม่ได้)
-- และ idx_deliveries_token ซ้ำกับ deliveries_token_key — ลบได้ถ้าต้องการประหยัด (ยังไม่ทำ)
