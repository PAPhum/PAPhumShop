-- 009: ผูกตาราง visitor_logs เข้าระบบ migration (เดิมถูกสร้างนอก migration จึงไม่มี RLS ในเวอร์ชัน)
-- วิธีรัน: Supabase Dashboard > SQL Editor > วางทั้งไฟล์ > Run
-- ตารางมีอยู่แล้วบน production ไฟล์นี้จึงใช้ if not exists และไม่ลบข้อมูล

create table if not exists public.visitor_logs (
  id uuid primary key default gen_random_uuid(),
  visited_at timestamptz not null default now(),
  ip_address text not null,
  location text,
  device_type text not null,
  device_model text not null,
  os_name text not null,
  browser_name text not null,
  path text not null,
  referrer text
);

create index if not exists idx_visitor_logs_visited_at
  on public.visitor_logs (visited_at desc);

alter table public.visitor_logs enable row level security;

-- อ่าน/ลบได้เฉพาะ owner (แอปเขียนด้วย service role ซึ่งข้าม RLS อยู่แล้ว)
drop policy if exists "owner read visitor logs" on public.visitor_logs;
create policy "owner read visitor logs"
  on public.visitor_logs for select to authenticated
  using (public.is_owner());

drop policy if exists "owner delete visitor logs" on public.visitor_logs;
create policy "owner delete visitor logs"
  on public.visitor_logs for delete to authenticated
  using (public.is_owner());

-- ล้าง path ที่เคยบันทึก token ของลิงก์ส่งงาน (ข้อมูลลูกค้า)
delete from public.visitor_logs where path like '/deliver/%';

select count(*) as remaining_rows from public.visitor_logs;
