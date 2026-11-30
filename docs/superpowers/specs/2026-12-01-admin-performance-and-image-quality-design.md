# Admin Performance + Image Quality — Design

**วันที่:** 2026-12-01
**สถานะ:** รออนุมัติ (ยังไม่มีการแก้โค้ด)
**ที่มา:** คำถาม "ฝั่ง admin มีอะไรช้าบ้าง เพราะอะไร แก้ยังไง"

---

## 1. บริบท

หลังบ้านคือหน้าเดียว `/admin` (Server Component) ที่ส่งข้อมูลให้ `AdminDashboardClient`
แล้วสลับแท็บด้วย client state — ไม่มี route ย่อย, ไม่มี `middleware.ts`
API ทั้งหมดอยู่ใต้ `src/app/api/admin/**` และทุกตัวผ่าน `requireAdmin()`

ผู้ใช้จริง: owner 2 + staff 1 (3 คน)
ข้อมูลจริง ณ วันออกแบบ: ผลงาน 1,245 รูป / 10 หมวดหมู่ / ไอดี 26 รายการ
Deploy: Vercel · รูปเก็บ Cloudflare R2 (bucket เดียว, เสิร์ฟผ่าน `pub-*.r2.dev`)
เป้าหมายค่าใช้จ่าย: **อยู่ใน free tier** (ยังไม่ซื้อโดเมน — เลื่อนไปปีหน้า, ใช้หักต้นทุน)

## 2. Baseline ที่วัดได้จริง (DevTools Network จากผู้ใช้)

| Request | ขนาดตอบกลับ | เวลา | ตีความ |
|---|---|---|---|
| `admin?_rsc=...` | 3.5 KB | **2.27 s** | payload ไม่ใช่ปัญหา — server คิดช้า |
| `banners?meta=next_code` | 0.2 KB | **3.09 s** | `count: exact` ทั้งตาราง + auth |
| `banners?categoryId=...` | 2.0 KB | **2.44 s** | 1 + 2N count + auth |
| รูปใน modal หมวดหมู่ | 300–740 KB/ไฟล์ | 150–710 ms/ไฟล์ | ไม่มี thumbnail, ไม่มี CDN cache |
| รูปในหน้าไอดี | ~9 KB/ไฟล์ | 700–1,600 ms/ไฟล์ | latency R2 host ไม่ใช่ขนาด |

## 3. สาเหตุที่พบ (ยืนยันจากโค้ดทุกข้อ)

### 3.1 Latency ต่อ request
- `src/lib/auth/guard.ts:35-51` — `requireAdmin()` เรียก `auth.getUser()` (network ไป GoTrue)
  แล้วค่อย query `admin_roles` = **2 round-trip ก่อนเริ่มงานจริง** จ่ายทุก API request
- `src/app/api/admin/banner-categories/route.ts:31-51` — enrich count แบบ **1 + 2N**
  (10 หมวด = 21 query) ทุกครั้งที่เรียก
- `src/components/admin/BannerCategoryManager.tsx:110-127` — fetch หมวดซ้ำตอน mount
  ทั้งที่ `src/app/admin/page.tsx:43-49` โหลดมาแล้ว
- `BannerCategoryManager.tsx:299-302, 349, 380, 408-411, 450` — ทุก mutation
  เรียก `loadCategories()` + `refreshSelectedCategoryBanners()` ใหม่ทั้งชุด
- `src/app/api/admin/banners/route.ts:46-56` — `?meta=next_code` ใช้ `count: exact` ไม่มี where
- `src/app/api/admin/banners/route.ts:197` — ลบ `deliveries` ที่หมดอายุทั้งตาราง แบบ await
  อยู่ในเส้นทางบันทึกผลงาน

### 3.2 การเขียนข้อมูลทีละแถว
- `banners/route.ts:239-260` reorder pinned = N update
- `banners/route.ts:281-336` bulk categories = 1 select + N update
- `banner-categories/route.ts:108-121` reorder หมวด = N update
- `lib/r2.ts:149-162` สร้าง `S3Client` ใหม่ทุก object ที่ลบ (TLS handshake ต่อไฟล์)
- `accounts/[id]/route.ts:75-131, 152-181` select → update/delete → ลบ R2 ทีละ key

### 3.3 อัปโหลด
- `components/admin/BannerBulkUploader.tsx:110-171` — 1 ไฟล์ = 5 network op **เรียงกัน**
  (แปลง WebP → presign → PUT → presign → PUT ต้นฉบับ → POST แถว) และ presign
  จ่าย auth 2 RT ทุกครั้ง → 10 ไฟล์ ≈ 50 round-trip
- `AccountFormModal.tsx:333-337` อัปโหลดแกลเลอรีเป็น loop ซีเรียล
- `lib/image-processor.ts:24-53` ย่อรูปความละเอียดเต็มบน main thread (`drawImage` bilinear,
  ไม่มี sharpen)

### 3.4 รูปและ storage
- ไม่มี thumbnail เลย — หน้า admin ใช้ `<img>` ชี้ไฟล์เต็ม (300–740 KB)
  และไม่มี `loading="lazy"` ในบางจุด (`BannerCategoryManager.tsx:1005-1009`)
- `banners/route.ts:197` ลบแค่แถว `deliveries` **ไม่ลบ object ใน R2** →
  ไฟล์ต้นฉบับ (เฉลี่ย 5 MB/รูป) ค้างถาวร = free tier 10 GB แตกแน่นอน
- ลายน้ำทับทั้งภาพที่ alpha 0.24 (ขาว) + 0.28 (เงา) ทุก 459×306 px
  (`image-processor.ts:98-118`) ทำให้ภาพดูฝ้า

### 3.5 Bundle
- `AdminDashboardClient.tsx:28-32` import 5 panel แบบ static →
  first-load JS `/admin` = **845 KB** (เทียบ `/` = 481 KB)

### 3.6 ฐานข้อมูล
- `supabase/migrations/DB.md` **ไม่มี dump ของ index** (มีแต่ columns/views/policies)
  → สถานะ index บน production ยืนยันไม่ได้
- `001_initial_schema.sql:103` สร้าง index บน `accounts_public` ซึ่งเป็น **view** — ทำไม่ได้จริง
- ไม่มี index สำหรับ `deliveries.banner_id` · `visitor_logs` ไม่ปรากฏใน `DB.md` เลย
- `visitor-logs/route.ts:33-63` — 4 `count: exact` + `ilike` 5 คอลัมน์ ต่อการเปิดหน้า 1 ครั้ง

## 4. ทางเลือกที่พิจารณา และที่เลือก

### 4.1 ลดค่า auth (เลือก: local verify + cache)
| ทาง | ข้อดี | ข้อเสีย |
|---|---|---|
| คง `getUser()` | ปลอดภัยสุด, ไม่ต้องตั้งอะไร | 1 network RT ทุก request |
| **`getClaims()` + fallback** | ตัด RT ได้, JWKS cache ในโปรเซส | ต้องมี asymmetric signing key; ถ้าไม่มีจะ fallback |
| cache role 60 วิ (in-memory) | ลดอีก 1 query | role เปลี่ยนแล้วช้าสุด 60 วิ (ยอมรับได้ 3 คน) |

**เลือก:** `getClaims()` → ถ้าไม่ได้ผลให้ fallback `getUser()` อัตโนมัติ + cache role 60 วิ
keyed ด้วย `user.id`

### 4.2 นับจำนวนผลงานต่อหมวด (เลือก: 1 query + aggregate ใน JS)
| ทาง | จำนวน query | ต้อง migration |
|---|---|---|
| คงเดิม (2N count) | 1 + 2N | ไม่ |
| **select ครั้งเดียว + นับใน JS** | 1 | ไม่ |
| RPC/view สรุปยอด | 1 (เร็วสุด) | ต้องใช้ |

**เลือก:** select `id, category_ids, pinned_category_ids` จาก `banners` ครั้งเดียว
แล้วนับใน JS (1,245 แถว × array สั้น ≈ 200 KB, เร็วระดับสิบ ms)
ถ้าโตเกิน ~10,000 แถวค่อยย้ายเป็น RPC — บันทึกไว้ใน roadmap
**ต้องรักษาความหมายเดิม:** นับทุกแถวในหมวด ไม่กรอง `is_public`

### 4.3 mutation ไม่ต้อง refetch ทั้งก้อน (เลือก: คืนแถวที่เปลี่ยน + patch state)
PATCH ที่แก้ผลงานคืนแถวที่อัปเดตแล้ว (หรือ list สั้น ๆ ที่เปลี่ยน) → client
`setRows(...)` แทน `loadCategories()` + `refreshSelectedCategoryBanners()`

### 4.4 อัปโหลด (เลือก: presign หลายไฟล์ + concurrency 3)
- `POST /api/admin/upload/presign` รับได้ทั้ง object เดี่ยว (เดิม) และ `files: [...]` (ใหม่, สูงสุด 10)
- client อัปโหลดพร้อมกันไม่เกิน 3 ไฟล์ ผ่าน worker queue ง่าย ๆ
- แปลงรูปใช้ `createImageBitmap(file, { resizeWidth, resizeQuality: 'high' })`

### 4.5 รูปหน้าเว็บ (แก้จากที่คุยไว้เดิม)
เดิมตกลงว่าจะอัปเป็น 2048px แต่เมื่อยืนยันได้ว่า **รูปที่โพสต์ FB คือไฟล์ส่งงาน (ต้นฉบับ)**
ไม่ใช่รูป portfolio → ไม่จำเป็นต้องเพิ่มขนาด portfolio (กิน storage ฟรี)
**เลือก:** portfolio คง 1600px q0.88 · เพิ่ม **thumb 480px q0.75** · ลายน้ำจางลง
(alpha 0.12, ระยะห่าง ×1.5)

### 4.6 ไฟล์ "พร้อมโพสต์ FB" (เลือก: สร้างฝั่ง server ด้วย sharp)
| ทาง | ข้อดี | ข้อเสีย |
|---|---|---|
| client canvas | ไม่ต้องพึ่ง server | sharpen ไม่ได้จริง, ค้าง main thread, ต้องโหลดต้นฉบับเข้าเบราว์เซอร์ |
| **server + sharp** | Lanczos + sharpen แม่นยำ, ทำงานเบื้องหลัง | เพิ่ม dependency `sharp` (มีอยู่แล้วใน devDeps) |

**เลือก:** route ใหม่ `GET /api/deliver/[token]/fb` → อ่านต้นฉบับจาก R2 (private),
`sharp` ย่อด้านยาว 2048 (ไม่ขยายถ้าเล็กกว่า), sharpen เบา, แปลง sRGB, JPEG q92,
ส่งกลับเป็นไฟล์ดาวน์โหลด
**ที่วางปุ่ม:** หน้า `/deliver/[token]` มีปุ่มเดียวชื่อ **"ดาวน์โหลด"** (ต้นฉบับ) ตามที่ผู้ใช้ยืนยัน
ส่วนปุ่ม "เตรียมไฟล์โพสต์ FB" อยู่ในหลังบ้าน (การ์ดผลงาน) เพื่อไม่ให้หน้าลูกค้าซับซ้อน

### 4.7 Storage (เลือก: R2 Lifecycle Rule)
`temp-deliveries/` ลบที่อายุ 8 วัน (ลิงก์ลูกค้า 7 วัน + 1 วันเผื่อ)
ทำผ่าน Lifecycle Rule ของ bucket — ฟรี ไม่ต้องมี cron ไม่ต้องแก้โค้ด
และเพิ่มการลบแถว `deliveries` ที่หมดอายุออกจากเส้นทางบันทึกผลงาน (ย้ายไปทำตอนอ่าน/หรือปล่อยให้ query กรอง `expires_at` อยู่แล้ว)

### 4.8 Bundle (เลือก: dynamic import ต่อ panel)
`next/dynamic` ให้ 4 panel ที่ไม่ใช่ค่าเริ่มต้น โหลดเมื่อเปิดแท็บ

## 5. สิ่งที่จะทำ (scope)

**A — Latency**
1. `requireAdmin` ใช้ `getClaims()` + fallback + cache role 60 วิ
2. counts เป็น 1 query + aggregate
3. ส่ง `initialCategories` จาก server เข้า `BannerCategoryManager` (ไม่ fetch ตอน mount)
4. mutation คืนแถว → patch state (ไม่ refetch)
5. `next_code` เลิกใช้ `count: exact` (ใช้ `max(code)` หรือ counter)
6. ย้ายการลบ `deliveries` หมดอายุออกจากเส้นทางบันทึก
7. `visitor-logs`: แยกสถิติ + cache 60 วิ, ลบ log เป็น batch

**B — รูป**
8. thumbnail 480px ตอนอัปโหลด (portfolio + accounts), เก็บเป็นไฟล์แยก `<key>_thumb.webp`
9. admin ใช้ thumb + `loading="lazy"` + `width/height`
10. ลายน้ำจางลง (alpha 0.12, spacing ×1.5)
11. `GET /api/deliver/[token]/fb` + ปุ่มในหลังบ้าน
12. เตือนตอนอัปโหลดถ้าด้านยาว < 2048px (ไม่บล็อก)

**C — อัปโหลด**
13. presign หลายไฟล์ (backward compatible)
14. concurrency 3 + `createImageBitmap`
15. ลบ R2 ด้วย `DeleteObjects` (batch) + client เดียว

**D — ฐานข้อมูล**
16. รัน read-only `pg_indexes` เก็บผลลง `DB.md`
17. migration `010_indexes.sql` (`if not exists` เท่านั้น) ตามผลจริงที่วัดได้

**E — เอกสาร**
18. แก้ `AGENTS.md` ให้ตรงความจริง (PIN ถูกลบใน `007_remove_pin_and_secrets.sql`,
    ไม่มี Google Sheets sync, ไม่มี middleware) และเพิ่มกฎ perf สั้น ๆ

## 6. Non-goals (รอบนี้ไม่ทำ)

- ซื้อ/ผูก custom domain กับ R2 (เลื่อนไปปีหน้า — ช่วยได้มากแต่ต้องมีค่าใช้จ่าย)
- Pagination / virtual list (ข้อมูลต่อหน้ายังเล็ก: 26 ไอดี, ~125 รูป/หมวด)
- RPC สำหรับ counts (ทำเมื่อเกิน ~10,000 แถว)
- Backfill รูปเก่า 1,245 ไฟล์ (ทำเป็น script แยกหลัง A–C ผ่าน)
- เปลี่ยน R2 เป็น Supabase Storage หรือกลับกัน

## 7. ข้อจำกัดที่ต้องยึด

- อยู่ใน free tier: R2 ≤ 10 GB, ไม่มีบริการเสียเงินใหม่
- ห้าม drop/สร้างตารางหรือ view ที่มีอยู่; migration ใหม่เริ่ม `010_`
- ค่า `status` เป็น PascalCase; ห้ามแตะ policy ของ `accounts`
- admin route ต้องมี session + role ครบ (และ PIN ตามเอกสารเก่า — ซึ่งถูกถอดออกแล้ว)
- ไม่มี emoji ใน UI, ไอคอนจาก `lucide-react`
- ทุกงานต้องผ่าน `npx tsc --noEmit` และ `npm run build`

## 8. ผลลัพธ์ที่วัดได้ (acceptance)

| ตัวชี้วัด | ก่อน | เป้าหมาย |
|---|---|---|
| `/admin` server render | 2.27 s | < 0.8 s |
| เปิด modal หมวดหมู่ | 2.44 s | < 0.6 s |
| `next_code` | 3.09 s | < 0.4 s |
| รูปใน grid (ต่อไฟล์) | 300–740 KB | < 80 KB |
| อัปโหลด 10 รูป | ~50 round-trip | < 8 s |
| first-load JS `/admin` | 845 KB | < 600 KB |
| object ใน `temp-deliveries/` อายุ > 8 วัน | ค้างถาวร | 0 |

## 9. ความเสี่ยง

- `getClaims()` ไม่ทำงานถ้าโปรเจกต์ยังใช้ symmetric key → ต้องมี fallback ที่ทดสอบแล้ว
- cache role 60 วิ: ถ้าถอดสิทธิ์ staff จะมีช่วงค้างได้ถึง 1 นาที
- thumb เป็นไฟล์เพิ่ม → ต้องอัปเดตทุกจุดที่ derive URL (มี helper เดียวคือ `image-url.ts`)
- Lifecycle Rule ลบไฟล์ที่ลิงก์ยังไม่หมดอายุถ้าตั้งผิดวัน → ตั้ง 8 วัน และห้ามลบ `portfolio/`, `accounts/`
- `sharp` ใน production (Vercel) ต้องตรวจว่า runtime รองรับ (Node runtime เท่านั้น)

## 10. ตัดสินใจโดยผู้เขียน (รอผู้ใช้อนุมัติ)

- portfolio คง 1600px ไม่ขึ้นเป็น 2048 (แทนที่ข้อ F1 เดิม) — เพราะ FB ใช้ไฟล์ส่งงาน
- ปุ่ม FB อยู่ในหลังบ้าน ไม่ใช่หน้าลูกค้า — หน้าลูกค้าเหลือปุ่มเดียว "ดาวน์โหลด"
- counts ทำใน JS ไม่ทำ RPC — หลีกเลี่ยง migration ที่ยังไม่จำเป็น
