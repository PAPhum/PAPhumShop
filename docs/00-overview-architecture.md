# 00 — Overview & Architecture

> อัปเดต: 30 พ.ย. 2026 · แหล่งความจริงของ schema: `supabase/migrations/DB.md`

## 1. ภาพรวม

PAPhum Shop & Studio — เว็บร้านขายไอดีเกม RoV + รับงานออกแบบตัดป้าย ผู้ใช้จริง 3 คน (owner, admin, staff)

| หน้า | ไฟล์ | ใครเข้าได้ |
|---|---|---|
| `/store` | `src/app/store/page.tsx` | ทุกคน |
| `/id/[code]` | `src/app/id/[code]/page.tsx` | ทุกคน |
| `/banners` | `src/app/banners/page.tsx` | ทุกคน |
| `/banners/[slug]` | `src/app/banners/[slug]/page.tsx` | ทุกคน |
| `/deliver/[token]` | `src/app/deliver/[token]/page.tsx` | ผู้ถือลิงก์ |
| `/admin` | `src/app/admin/page.tsx` | owner (ไอดี/ตั้งค่า/สถิติ) + staff (ผลงาน) |
| `/` | `next.config.ts` → `redirects()` | 308 ไป `/store` |

## 2. Routing & Rendering

- App Router + `cacheComponents: true` + `partialPrefetching: true` (Next 16) → หน้าส่วนใหญ่เป็น Partial Prerender (`◐`)
- `params`/`searchParams` เป็น `Promise` ต้อง `await` ทุกครั้ง
- หน้าที่ต้องอ่าน cookie/session ใช้ `await connection()` ก่อน query (`/admin`, `/deliver/[token]`)
- ข้อมูลสาธารณะอ่านผ่าน `src/lib/public-data.ts` ซึ่งใช้ `unstable_cache` + `revalidateTag('accounts' | 'banners' | 'categories' | 'settings')`
- `notFound()` ที่เรียกหลังเริ่ม stream จะตอบ 200 พร้อม `<meta name="robots" content="noindex">` (พฤติกรรมปกติของ PPR) — มี `error.tsx` / `not-found.tsx` / `global-error.tsx` เป็น UI ภาษาไทยแล้ว

## 3. Auth flow

1. `/admin` → `createSupabaseServerClient()` → `auth.getUser()`
2. ไม่มี user → แสดง `AdminLoginForm` (Supabase password sign-in ด้วย username `@paphum.local`)
3. มี user แต่ไม่มีแถวใน `admin_roles` → แจ้ง "ไม่มีสิทธิ์"
4. มี role → โหลดข้อมูลตามสิทธิ์ (staff ไม่โหลดไอดี/ตั้งค่า)
5. `src/proxy.ts` ต่ออายุ token ทุก request ที่ `/admin`, `/api/admin/*` และตั้งอายุ cookie 30 วัน
6. API ทุกตัวเรียก `requireAdmin()` จาก `src/lib/auth/guard.ts` (session + role, `ownerOnly` เมื่อจำเป็น)

## 4. สถานะไอดี

```ts
export type AccountStatus = 'Available' | 'SoldOut'; // PascalCase เท่านั้น
```

- `Available` = พร้อมขาย, `SoldOut` = ขายแล้ว
- "ติดผ่อน" ถูกยกเลิก (migration 008 รวมเข้า `SoldOut`)
- view `accounts_public` กรองเฉพาะ 2 สถานะนี้

## 5. Storage (R2)

| โฟลเดอร์ | ใช้ทำอะไร | ใครอัปโหลด |
|---|---|---|
| `accounts/` | รูปป้ายไอดี | owner |
| `portfolio/` | รูปผลงาน (มีลายน้ำ) | owner, staff |
| `temp-deliveries/` | ไฟล์ต้นฉบับส่งงาน (เก็บ 7 วัน) | owner, staff |

- อัปโหลด: client แปลง WebP → ขอ presigned PUT จาก `/api/admin/upload/presign` → PUT ตรงไป R2
- `R2_PUBLIC_URL` = โดเมนอ่านรูปสาธารณะ, `NEXT_PUBLIC_R2_PUBLIC_URL` = ค่าเดียวกันสำหรับฝั่ง client
- `next.config.ts` สร้าง `images.remotePatterns` จาก host ของ `R2_PUBLIC_URL`

## 6. Environment variables

| Key | ใช้ที่ | หมายเหตุ |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | client + server | |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | client + server | RLS ทำงาน |
| `SUPABASE_SERVICE_ROLE_KEY` | server เท่านั้น | ใช้ใน `src/lib/supabase/admin.ts` |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` | server เท่านั้น | |
| `R2_PUBLIC_URL` | server | ใช้ validate URL รูป |
| `NEXT_PUBLIC_R2_PUBLIC_URL` | client | host ของ R2 ที่ `R2Image`/`toThumbnailUrl` ยอมรับ |
| `NEXT_PUBLIC_SITE_URL` | server | ไม่บังคับ — ใช้ทำ `metadataBase` (fallback `https://paphumshop.vercel.app`) |

**ไม่มีแล้ว:** `ENCRYPTION_SECRET_KEY`, `PIN_TOKEN_SECRET`, `GOOGLE_SHEETS_WEBHOOK_URL`, `GOOGLE_SHEETS_WEBHOOK_SECRET`

## 7. สิ่งที่ถูกยกเลิกแล้ว

| ฟีเจอร์ | สถานะ |
|---|---|
| PIN 6 หลัก + `pin_attempts` | ลบใน 007 |
| ข้อมูลลับไอดี (`username_enc`, `password_enc`, …) + `accounts_secret` | ลบใน 007 |
| ต้นทุน (`cost`) | ลบใน 007 |
| Google Sheets sync | ไม่มีโค้ดในแอป |

ถ้าจะทำฟีเจอร์ข้อมูลลับในอนาคต ต้องออกแบบใหม่ทั้งชุด (เข้ารหัส + สิทธิ์ owner + audit) ไม่ใช่กู้ของเดิม
