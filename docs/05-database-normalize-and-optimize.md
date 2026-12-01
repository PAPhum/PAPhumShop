# 05 — Database: schema, RLS, index

> อัปเดต: 30 พ.ย. 2026 · รายละเอียดคอลัมน์ทั้งหมดดู `supabase/migrations/DB.md`

## 1. สรุปวัตถุใน production

7 ตาราง + 1 view: `accounts`, `accounts_public` (view), `admin_roles`, `banner_categories`, `banners`, `deliveries`, `installment_settings`, `visitor_logs`

ถูกลบแล้วใน migration 007: `admin_security`, `accounts_secret`, `pin_attempts`, คอลัมน์ `cost` และ `*_enc` ทั้งหมด
เพิ่มใน 008: constraint `accounts_status_check` (`Available` | `SoldOut`), default `'Available'`, view ใหม่, ถอด policy anon ของ `accounts`
เพิ่มใน 009: ตาราง `visitor_logs` + RLS owner-only + index `visited_at`

## 2. ประวัติ migration

| ไฟล์ | เนื้อหา | สถานะ |
|---|---|---|
| `001_initial_schema.sql` | schema เริ่มต้น | เอกสารประวัติ — **ห้ามรันซ้ำ** |
| `003_indexes_concurrently.sql` | index สำหรับหน้าเว็บ | ใช้แล้ว |
| `003_pin_attempts.sql` | ตาราง PIN (เลขซ้ำกับไฟล์บน) | ของเก่า — ตารางถูกลบใน 007 |
| `004_tighten_rls.sql` | ฟังก์ชัน `is_owner()`, ล็อก deliveries | ใช้แล้ว |
| `005_per_category_pins.sql` | `pinned_category_ids`, `pin_orders` | ใช้แล้ว |
| `006_fix_rls_and_staff_permissions.sql` | `is_admin()`, แยกสิทธิ์ owner/staff | ใช้แล้ว |
| `007_remove_pin_and_secrets.sql` | ลบ PIN/ข้อมูลลับ/ต้นทุน, สร้าง view ใหม่ | ใช้แล้ว |
| `008_accounts_status_and_rls.sql` | สถานะ 2 ค่า + ถอด anon อ่าน `accounts` | รันแล้ว 30 พ.ย. 2026 |
| `009_visitor_logs.sql` | ตาราง `visitor_logs` + RLS + ล้าง path ที่มี token | รันแล้ว 30 พ.ย. 2026 |

> เลข `002` ไม่มี และ `003` มีสองไฟล์ — อย่าแก้ไฟล์เก่า ให้เริ่มที่ `010_` เป็นต้นไป

## 3. Index ที่มี

```sql
idx_accounts_status_created   on accounts (status, created_at desc)
idx_banners_public_pin        on banners (is_public, is_pinned desc, pin_order, created_at desc)
idx_banners_category_ids      on banners using gin (category_ids)
idx_deliveries_expires        on deliveries (expires_at)
idx_visitor_logs_visited_at   on visitor_logs (visited_at desc)   -- 009
```

หน้า `/store` เรียงตาม `created_at desc` และกรองด้วย `status` → ใช้ `idx_accounts_status_created`
หน้า `/banners/[slug]` กรองด้วย `category_ids` (array) → ต้องใช้ GIN
`/id/[code]` ค้นด้วย `code` แบบ `ilike` → ควรมี unique index บน `code` (มีอยู่จาก constraint เดิม)

## 4. RLS

ฟังก์ชันช่วย (security definer, `set search_path = public`):

```sql
public.is_admin()  -- มีแถวใน admin_roles (owner หรือ staff)
public.is_owner()  -- มีแถวใน admin_roles และ role = 'owner'
```

| ตาราง | policy ที่ควรมี |
|---|---|
| `accounts` | ALL: `is_owner()` (authenticated) — ไม่มี policy ของ anon |
| `banners` | SELECT: `is_public = true or is_admin()`; INSERT/UPDATE: `is_admin()`; DELETE: `is_owner()` |
| `banner_categories` | SELECT: ทุกคน; INSERT/UPDATE: `is_admin()`; DELETE: `is_owner()` |
| `deliveries` | ALL: `is_owner()`; `revoke all ... from anon` |
| `installment_settings` | SELECT: ทุกคน; ALL: `is_owner()` |
| `visitor_logs` | SELECT/DELETE: `is_owner()` |
| `admin_roles` | SELECT: `auth.uid() = user_id` |

**ห้าม:** สร้าง policy บน `accounts_public` · ใส่ `security_invoker = true` ใน view · ให้ anon อ่าน `accounts` · ให้ staff เขียนตารางที่ owner-only

## 5. กฎการเขียน migration ใหม่

1. ใช้ `if not exists` / `create or replace` / `drop policy if exists` เท่านั้น
2. ห้าม `drop table` ของจริง เว้นแต่ระบุชัดว่าเป็นของที่ไม่มีโค้ดใช้แล้วและ owner อนุมัติ
3. เพิ่ม `select` ตรวจผลท้ายไฟล์ (เช่น นับแถวตามสถานะ)
4. รันบน staging/local ก่อน production เสมอ
5. อัปเดต `DB.md` ในงานเดียวกัน

## 6. Checklist ก่อน merge งานที่แตะ DB

- [ ] ไม่มี `drop`/`create` ทับของเดิม
- [ ] policy ครอบทั้ง `using` และ `with check` เมื่อเป็น INSERT/UPDATE
- [ ] ค่า `status` เป็น `'Available' | 'SoldOut'`
- [ ] มี index รองรับ query ใหม่
- [ ] `DB.md` ตรงกับของจริง


---

## อัปเดต 2026-12-01 — index เพิ่มเติม (migration 010)

- ตรวจ `pg_indexes` ของ production แล้ว: index ส่วนใหญ่มีอยู่แล้ว (GIN `banners(category_ids)`, GIN `banners(pinned_category_ids)`, `accounts(status, created_at desc)`, `deliveries(expires_at)`, `visitor_logs(visited_at desc)`, `banner_categories(sort_order, created_at)`)
- `010_indexes.sql` จึงเพิ่มเฉพาะที่ขาดจริง 2 ตัว: `deliveries(banner_id)` และ `banners(code)` — ที่เหลือเป็น no-op
- รายการ index ทั้งหมดบันทึกไว้ใน `DB.md` แล้ว
