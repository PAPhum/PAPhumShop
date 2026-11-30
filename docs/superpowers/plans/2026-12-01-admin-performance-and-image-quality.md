# Admin Performance + Image Quality — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (ดำเนินการเองในเซสชันเดียว) — ทุก task มี gate ตรวจด้วย `npx tsc --noEmit`, `npm run build`, `npx vitest run`

**Goal:** ลดเวลาโหลด/ตอบสนองของหลังบ้าน `/admin` และทำให้รูปส่งงานมีไฟล์พร้อมโพสต์ Facebook ที่คมขึ้น โดยยังอยู่ใน free tier

**Architecture:** ลด round-trip ต่อ request (auth ในเครื่อง + นับหมวดหมู่ด้วย query เดียว + ไม่ refetch ทั้งก้อนหลัง mutation), เพิ่ม thumbnail 480px ตอนอัปโหลด, อัปโหลดแบบมี concurrency, และเพิ่ม route สร้างไฟล์ JPEG 2048px ด้วย sharp

**Tech Stack:** Next.js 16.4.6 (Turbopack, cacheComponents), React 19, Supabase, Cloudflare R2, sharp, Vitest 5

**Spec:** `docs/superpowers/specs/2026-12-01-admin-performance-and-image-quality-design.md`

## Global Constraints

- ค่า `status` เป็น PascalCase (`Available | Installment | SoldOut | Unavailable`)
- ห้าม drop/create ตารางหรือ view ที่มีอยู่; migration ใหม่เริ่ม `010_` และใช้ `if not exists`
- admin route ต้องผ่าน `requireAdmin()` (session + role) และตอบด้วย `Cache-Control: no-store`
- ไม่มี emoji ใน UI, ไอคอนจาก `lucide-react` เท่านั้น
- รูปทุกไฟล์ต้องเป็น WebP ฝั่ง client ก่อนอัปโหลด (ยกเว้นไฟล์ต้นฉบับส่งงาน)
- ห้ามเปิดเผย secret ใด ๆ ใน client bundle / response / log

---

### Task 1: ลดค่า auth ต่อ request

**Files:** `src/lib/auth/guard.ts`

- [x] ใช้ `supabase.auth.getClaims()` ก่อน (ตรวจ JWT ในเครื่อง) แล้ว fallback `getUser()`
- [x] แคช role 60 วินาทีในหน่วยความจำ (ผู้ใช้จริง 3 คน)
- [x] เปลี่ยน `AdminContext.user` เป็น `{ id, email? }` ลดการพึ่ง type ของ Supabase
- [x] `src/app/admin/page.tsx` เรียก `requireAdmin()` แทนการเขียน auth ซ้ำเอง
- Verify: `npx tsc --noEmit` ผ่าน

### Task 2: นับหมวดหมู่ด้วย query เดียว

**Files:** Create `src/lib/banner-counts.ts` · Modify `src/app/api/admin/banner-categories/route.ts`, `src/app/admin/page.tsx` · Test `tests/lib/banner-counts.test.ts`

- [x] เขียน helper ดึง `category_ids, pinned_category_ids` แบบแบ่งหน้า (1000/หน้า) แล้วนับใน JS
- [x] ทดสอบ: 140 แถว → 1 ครั้ง, 1450 แถว → 2 ครั้ง, ไม่ขอหมวด → ไม่ยิง DB
- Verify: `npx vitest run` ผ่าน 27 tests

### Task 3: เลิกดึงหมวดหมู่ซ้ำตอน mount / ลด refetch หลัง pin

**Files:** `src/components/admin/BannerCategoryManager.tsx`, `src/components/admin/AdminDashboardClient.tsx`

- [x] รับ `initialCategories` จาก server (มี count ติดมาด้วย) แทนการ fetch เอง
- [x] หลังปักหมุด อัปเดตแถวในหน่วยความจำ + เรียงใหม่ ไม่ดึงรายการทั้งหมวด
- [x] `next_code` เปลี่ยนเป็น `count: 'estimated'`
- [x] ลบการกวาด `deliveries` ที่หมดอายุออกจากเส้นทางบันทึกผลงาน

### Task 4: รูป — thumbnail + ลายน้ำจาง + lazy

**Files:** `src/lib/image-processor.ts`, `src/lib/image-url.ts`, `BannerCategoryManager.tsx`, `AdminDashboardClient.tsx`, `AccountFormModal.tsx`, `BannerBulkUploader.tsx` · Test `tests/lib/image-url.test.ts`

- [x] `processImageToThumbnail()` (480px, q0.75) + ใช้ `createImageBitmap`
- [x] thumbnail อยู่ข้างไฟล์หลัก (`xxx_thumb.webp`) — presign รองรับ `suffix`
- [x] `toThumbnailUrl()` + fallback ไปรูปเต็มเมื่อ thumb ไม่มี (รูปเก่า)
- [x] ลายน้ำ alpha 0.24→0.12, ระยะห่าง ×1.5
- [x] ทดสอบ `toThumbnailUrl` — เจอบั๊กจริง (รับ host แปลกปลอม) แล้วแก้ให้ผ่าน

### Task 5: อัปโหลดเร็วขึ้น

**Files:** `src/app/api/admin/upload/presign/route.ts`, `BannerBulkUploader.tsx`, `AccountFormModal.tsx`

- [x] presign รับ `files: []` (สูงสุด 10) ครั้งเดียว จ่ายค่า auth ครั้งเดียว — โหมดเดิมยังใช้ได้
- [x] ไฟล์ในชุดใช้ base key เดียวกัน เพื่อให้ thumb อยู่ข้าง main
- [x] client อัปโหลดพร้อมกัน 3 ไฟล์ (เดิมรอทีละไฟล์)
- [x] เตือนถ้ารูปเล็กกว่า 2048px

### Task 6: โหลด/ลบไฟล์ R2 เป็นชุด

**Files:** `src/lib/r2.ts`, `src/app/api/admin/banners/route.ts`, `src/app/api/admin/accounts/[id]/route.ts`

- [x] `deleteR2Objects()` ใช้ `DeleteObjects` (1,000 key/ครั้ง)
- [x] S3 client ใช้ซ้ำในระดับโปรเซส (เดิมสร้างใหม่ทุกไฟล์)

### Task 7: ไฟล์พร้อมโพสต์ Facebook

**Files:** Create `src/app/api/admin/banners/[id]/fb-export/route.ts` · Modify `package.json` (ย้าย `sharp` เป็น dependency), `BannerCategoryManager.tsx`

- [x] route: อ่านต้นฉบับจาก R2 → 2048px, sharpen, sRGB, JPEG q92
- [x] ปุ่มในหลังบ้าน (ไม่เพิ่มปุ่มบนหน้าลูกค้า — หน้าลูกค้ายังมีปุ่มเดียว "ดาวน์โหลด")
- [x] `sharp` ย้ายจาก devDependencies → dependencies (ใช้ตอน runtime)

### Task 8: ลด JS ต่อแรก

**Files:** `src/components/admin/AdminDashboardClient.tsx`

- [x] `next/dynamic` ให้ panel หมวดหมู่ / visitor logs / ตารางผ่อน
- [x] หลังบันทึกไอดี ใช้ข้อมูลที่ API คืนมา patch state แทน `router.refresh()`

### Task 9: visitor logs เบาลง

**Files:** `src/app/api/admin/visitor-logs/route.ts`

- [x] สถิติ 3 ตัวแคช 60 วินาที
- [x] ใช้ `count: 'estimated'` แทน `exact`

### Task 10: ฐานข้อมูล + เอกสาร

**Files:** Create `supabase/migrations/010_indexes.sql`, `scripts/backfill-thumbs.mjs` · Modify `AGENTS.md`

- [x] migration 008 (idempotent, guard ด้วย `to_regclass`/`information_schema`)
- [x] script backfill thumbnail (อ่าน/เขียนผ่าน S3 API ไม่ผ่าน r2.dev)
- [x] แก้ `AGENTS.md` ให้ตรงความจริง: ไม่มี PIN, ไม่มี Google Sheets sync, ไม่มี middleware

---

## Verification

```
npx tsc --noEmit   → ผ่าน (0 error)
npm run build      → ผ่าน (Compiled successfully)
npx vitest run     → 27 passed
npm run lint       → errors เดิมเท่านั้น (react-hooks/set-state-in-effect ใน effect ที่ไม่ได้แก้)
```

## Rulings

- **ไม่แตะ pagination** — ข้อมูลต่อหน้าเล็ก (26 ไอดี, ~125 รูป/หมวด) ต้นเหตุคือ latency ไม่ใช่ขนาด
- **ไม่ทำ custom domain R2** — ผู้ใช้เลื่อนไปปีหน้า (ค่าใช้จ่าย/หักต้นทุน); โค้ดพร้อมเปลี่ยนที่ `image-url.ts` จุดเดียว
- **ไม่ทำ RPC counts** — 1,245 แถวเร็วพอด้วย query เดียว; ถ้าเกิน ~10,000 ค่อยย้าย
- **portfolio คง 1600px** (ไม่ขึ้น 2048) เพราะรูปที่โพสต์ FB คือไฟล์ส่งงาน ไม่ใช่รูปโชว์
