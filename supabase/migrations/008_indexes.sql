-- 008_indexes.sql
-- เพิ่ม index ที่รองรับ query ที่หน้า /admin เรียกบ่อย
-- หลักการ: ไม่แตะข้อมูล ไม่แตะ policy ไม่ drop อะไร และรันซ้ำได้ (idempotent)
-- ต้องรันบน staging/local ก่อน production ตาม AGENTS.md §2

do $$
begin
  -- banners: หน้า admin กรองด้วย contains(category_ids, [..]) และ contains(pinned_category_ids, [..])
  if to_regclass('public.banners') is not null then
    execute 'create index if not exists idx_banners_category_ids_gin
             on public.banners using gin (category_ids)';

    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'banners'
        and column_name = 'pinned_category_ids'
    ) then
      execute 'create index if not exists idx_banners_pinned_category_ids_gin
               on public.banners using gin (pinned_category_ids)';
    end if;

    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'banners'
        and column_name = 'is_public'
    ) then
      execute 'create index if not exists idx_banners_public_created
               on public.banners (is_public, created_at desc)';
    end if;
  end if;

  -- deliveries: ดาวน์โหลดตาม token (มี unique อยู่แล้ว) และค้นตาม banner / เวลา
  if to_regclass('public.deliveries') is not null then
    execute 'create index if not exists idx_deliveries_banner_id
             on public.deliveries (banner_id)';
    execute 'create index if not exists idx_deliveries_expires_at
             on public.deliveries (expires_at)';
  end if;

  -- accounts: รายการหน้า admin เรียงตาม created_at และกรองด้วย status
  if to_regclass('public.accounts') is not null then
    execute 'create index if not exists idx_accounts_status_created
             on public.accounts (status, created_at desc)';
  end if;

  -- visitor_logs: หน้ารายการเรียงตาม visited_at และคิดสถิติตามช่วงเวลา
  if to_regclass('public.visitor_logs') is not null then
    execute 'create index if not exists idx_visitor_logs_visited_at
             on public.visitor_logs (visited_at desc)';
  end if;

  -- banner_categories: เรียงตาม sort_order
  if to_regclass('public.banner_categories') is not null then
    execute 'create index if not exists idx_banner_categories_sort_order
             on public.banner_categories (sort_order)';
  end if;
end $$;

-- หมายเหตุ: ไม่สร้าง index บน accounts_public เพราะเป็น VIEW (ทำไม่ได้ใน Postgres)
-- index ที่ช่วย view นี้คือ idx_accounts_status_created บนตารางฐาน accounts
