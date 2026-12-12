# DB.md — สถานะจริงของฐานข้อมูล production

> อัปเดตล่าสุด: 13 ธ.ค. 2026 (เพิ่ม `011_deliveries_policy.sql`, ยืนยัน index 010)
> วิธีเก็บข้อมูล: query production ด้วย service role (PostgREST OpenAPI) + ตรวจผลลัพธ์จาก migration 006–011
> **ไฟล์นี้เป็นบันทึกผลลัพธ์ ไม่ใช่ migration — ห้ามเอาไป execute**

## 1. ตารางและ view ที่มีจริง (7 ตาราง + 1 view)

| วัตถุ | ชนิด | จำนวนแถว ณ 30 พ.ย. 2026 |
|---|---|---|
| `accounts` | TABLE | 26 (Available 18 / SoldOut 8) |
| `accounts_public` | **VIEW** (อ่านจาก `accounts`) | 26 |
| `admin_roles` | TABLE | 1 |
| `banner_categories` | TABLE | 10 |
| `banners` | TABLE | 1,243 |
| `deliveries` | TABLE | 8 |
| `installment_settings` | TABLE | 1 |
| `visitor_logs` | TABLE | 82 (ล้างแถวที่มี token แล้ว) |

**ตารางที่ถูกลบไปแล้ว (migration 007) — ห้ามสร้างซ้ำ:** `admin_security`, `accounts_secret`, `pin_attempts`
**คอลัมน์ที่ถูกลบไปแล้ว:** `cost`, `game_uid_enc`, `login_provider_enc`, `username_enc`, `password_enc`, `authenticator_enc`, `gmail_enc`, `gmail_password_enc`, `gmail_authenticator_enc`, `gmail_recovery_enc`, `private_notes_enc`, `security_status`

## 2. คอลัมน์จริงของแต่ละตาราง

### `accounts`

| column | type | default | nullable |
|---|---|---|---|
| id | uuid | `gen_random_uuid()` | NO |
| code | text | — | NO |
| status | text | `'Available'` (แก้ใน 008) | NO |
| price | numeric | 0 | NO |
| min_down_weekly | numeric | 0 | NO |
| min_down_monthly | numeric | 0 | NO |
| interest_free_weeks | integer | 2 | NO |
| interest_free_months | integer | 1 | NO |
| tags | text[] | `'{}'` | NO |
| description | text | null | YES |
| main_image_url | text | null | YES |
| gallery_urls | text[] | `'{}'` | NO |
| created_at | timestamptz | `now()` | NO |
| updated_at | timestamptz | `now()` | NO |

**สถานะที่ใช้จริงมี 2 ค่า: `Available` | `SoldOut`** (PascalCase เท่านั้น)
migration 008 เพิ่ม constraint `accounts_status_check` และรวม `Installment` → `SoldOut`

### `accounts_public` (VIEW)

`select id, code, status, price, min_down_weekly, min_down_monthly, interest_free_weeks, interest_free_months, tags, description, main_image_url, gallery_urls, created_at, updated_at from accounts where status in ('Available','SoldOut')`

- ห้ามใส่ `with (security_invoker = true)` — anon จะอ่านไม่ได้และหน้า `/store` ว่าง
- ห้ามสร้าง policy บน view (เป็น view ไม่ใช่ตาราง)
- grant: `select` ให้ `anon, authenticated`

### `banners`

| column | type | default |
|---|---|---|
| id | uuid | `gen_random_uuid()` |
| category_id | uuid | null |
| code | text | null |
| watermarked_url | text | — |
| is_public | boolean | true |
| created_at | timestamptz | `now()` |
| is_pinned | boolean | false |
| pin_order | integer | 0 |
| category_ids | uuid[] | `'{}'` |
| pinned_category_ids | uuid[] | `'{}'` (migration 005) |
| pin_orders | jsonb | `'{}'` (migration 005) |

### `banner_categories`

| column | type | default |
|---|---|---|
| id | uuid | `gen_random_uuid()` |
| name | text | — |
| slug | text | — |
| sort_order | integer | 0 |
| created_at | timestamptz | `now()` |
| description | text | null |
| logo_url | text | null |
| icon_url | text | null (ไม่มีโค้ดใช้) |
| hide_preview | boolean | false |

### `deliveries`

| column | type | default |
|---|---|---|
| id | uuid | `gen_random_uuid()` |
| token | text | — (128 บิตจาก `randomBytes(16)`) |
| banner_id | uuid | null |
| original_r2_key | text | — (ต้องขึ้นต้นด้วย `temp-deliveries/`) |
| original_filename | text | — |
| expires_at | timestamptz | — (+7 วัน) |
| created_at | timestamptz | `now()` |

### `installment_settings`

`id=1`, `weekly_interest_rate`, `monthly_interest_rate`, `default_min_down_weekly`, `default_min_down_monthly`, `default_free_weeks`, `default_free_months`, `updated_at`

### `visitor_logs` (migration 009)

| column | type | default |
|---|---|---|
| id | uuid | `gen_random_uuid()` |
| visited_at | timestamptz | `now()` |
| ip_address | text | — |
| location | text | null |
| device_type | text | — |
| device_model | text | — |
| os_name | text | — |
| browser_name | text | — |
| path | text | — (ห้ามมี `/deliver/*`) |
| referrer | text | null |

### `admin_roles`

`user_id uuid`, `username text`, `role text` (`owner` | `staff`), `created_at timestamptz`

## 3. RLS ที่ควรเป็น (ตาม migration 004, 006, 007, 008, 009)

| ตาราง | policy |
|---|---|
| `accounts` | `public.is_owner()` สำหรับ ALL (authenticated) — **ไม่มี policy ให้ anon** (ลบใน 008) |
| `accounts_public` | ไม่มี policy (view) — สิทธิ์มาจาก grant + policy ของตารางฐาน |
| `admin_roles` | SELECT เฉพาะแถวของตัวเอง (`auth.uid() = user_id`) |
| `banners` | SELECT: `is_public = true or public.is_admin()`; INSERT/UPDATE: `public.is_admin()`; DELETE: `public.is_owner()` |
| `banner_categories` | SELECT: ทุกคน; เขียน: `public.is_admin()`; ลบ: `public.is_owner()` |
| `deliveries` | อ่าน: `public.is_owner()`; insert: `public.is_admin()` (จำกัด `temp-deliveries/%` + ≤7 วัน); update/delete: `public.is_owner()` — **revoke จาก anon แล้ว** |
| `installment_settings` | SELECT: ทุกคน; เขียน: `public.is_owner()` |
| `visitor_logs` | SELECT/DELETE: `public.is_owner()` (แอปเขียนด้วย service role) |

ฟังก์ชันช่วย: `public.is_admin()`, `public.is_owner()` (security definer, `set search_path = public`)

**ตรวจซ้ำด้วย SQL นี้เมื่อสงสัย:**

```sql
select schemaname, tablename, policyname, roles, cmd, qual
from pg_policies where schemaname = 'public' order by tablename, policyname;

select relname, relrowsecurity from pg_class
where relname in ('accounts','admin_roles','banners','banner_categories','deliveries','installment_settings','visitor_logs');
```

## 4. กฎที่ห้ามละเมิด

1. `status` เป็น PascalCase: `'Available' | 'SoldOut'` — ห้ามแปลงเป็นตัวพิมพ์เล็ก
2. ห้ามให้ `anon` อ่านตาราง `accounts` (อ่านผ่าน view เท่านั้น)
3. ห้าม `drop`/`create` ตารางหรือ view ที่มีอยู่แล้วในไฟล์ migration ใหม่ ให้ใช้ `if not exists` / `create or replace`
4. งาน schema ใหม่ใช้เลข `010_*.sql` เป็นต้นไป และรันบน staging ก่อน production
5. `original_r2_key` ของ `deliveries` ต้องอยู่ใน `temp-deliveries/` เสมอ (แอปบังคับที่ API แล้ว)

---

## Indexes บน production (pg_indexes, 2026-12-01)

ผลจาก `select tablename, indexname, indexdef from pg_indexes where schemaname = 'public'`

| ตาราง | index | นิยาม |
|---|---|---|
| `accounts` | `accounts_code_key` | UNIQUE btree (code) |
| `accounts` | `accounts_pkey` | UNIQUE btree (id) |
| `accounts` | `idx_accounts_status_created` | btree (status, created_at DESC) |
| `admin_roles` | `admin_roles_pkey` | UNIQUE btree (user_id) |
| `admin_roles` | `admin_roles_username_key` | UNIQUE btree (username) |
| `banner_categories` | `banner_categories_pkey` | UNIQUE btree (id) |
| `banner_categories` | `banner_categories_slug_key` | UNIQUE btree (slug) |
| `banner_categories` | `idx_banner_categories_sort` | btree (sort_order, created_at) |
| `banners` | `banners_pkey` | UNIQUE btree (id) |
| `banners` | `idx_banners_category_ids` | gin (category_ids) |
| `banners` | `idx_banners_category_pinned` | btree (category_id, is_pinned DESC, pin_order, created_at DESC) |
| `banners` | `idx_banners_category_public_created` | btree (category_id, is_public, created_at DESC) |
| `banners` | `idx_banners_pinned_category_ids` | gin (pinned_category_ids) |
| `banners` | `idx_banners_public_pin` | btree (is_public, is_pinned DESC, pin_order, created_at DESC) |
| `deliveries` | `deliveries_pkey` | UNIQUE btree (id) |
| `deliveries` | `deliveries_token_key` | UNIQUE btree (token) |
| `deliveries` | `idx_deliveries_expires` | btree (expires_at) |
| `deliveries` | `idx_deliveries_token` | btree (token) — ซ้ำกับ deliveries_token_key |
| `installment_settings` | `installment_settings_pkey` | UNIQUE btree (id) |
| `visitor_logs` | `idx_visitor_logs_visited_at` | btree (visited_at DESC) |
| `visitor_logs` | `visitor_logs_pkey` | UNIQUE btree (id) |

**หมายเหตุ:** `deliveries(banner_id)` และ `banners(code)` ถูกเพิ่มโดย `010_indexes.sql` แล้ว — ยังต้องรัน query ด้านบนซ้ำบน production เพื่อยืนยันว่า index ปรากฏจริง
