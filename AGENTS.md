# AGENTS.md — paphumshop

คู่มือสำหรับ AI Coding Agent ทุกตัวที่เข้ามาแก้โปรเจกต์นี้ อ่านจบแล้วลงมือได้เลย
อัปเดตล่าสุด: 30 พ.ย. 2026 (หลัง migration 007–009 และการลดสถานะไอดีเหลือ 2 แบบ)

---

## 1. Project Overview & Stack

**paphumshop** คือเว็บร้านขายไอดีเกม + หน้ารับงานออกแบบ (PAPhum Shop & Studio)
ผู้ใช้จริงมี 3 คน: owner 1, admin 1, staff 1 (staff ใช้ส่งงานลูกค้าและลงผลงาน)

- หน้าร้านสาธารณะ: `/store` (แคตตาล็อกไอดี), `/id/[code]` (รายละเอียด + เครื่องคำนวณผ่อน), `/banners` (ผลงาน), `/banners/[slug]`, `/deliver/[token]` (ลิงก์ส่งงานส่วนตัว)
- `/` เป็น redirect ถาวร (308) ไป `/store` ผ่าน `next.config.ts` — ไม่มี `src/app/page.tsx`
- หลังบ้าน: `/admin` (owner/staff) — จัดการไอดี (owner), หมวดผลงาน/แบนเนอร์, ตั้งค่าดอกเบี้ย (owner), สถิติผู้เข้าชม (owner)
- Route Handlers: `src/app/api/admin/**` (รวม `banners/[id]/fb-export`), `src/app/api/track`, `src/app/api/deliver/[token]/download`

**Stack**

| ชั้น | เทคโนโลยี |
|---|---|
| Framework | Next.js **16.4.6** App Router (React 19.3.0) — อ่าน `node_modules/next/dist/docs/` ก่อนใช้ API ใด ๆ |
| ภาษา | TypeScript strict (`npx tsc --noEmit` ต้องผ่าน) |
| Styling | Tailwind CSS 4.3.3 (`@tailwindcss/turbopack`) |
| Icons | `lucide-react` เท่านั้น |
| Database/Auth | Supabase (Postgres + RLS + Auth) ผ่าน `@supabase/ssr` |
| Session | `src/proxy.ts` ต่ออายุ token และจำ session 30 วัน |
| Storage | Cloudflare R2 (`@aws-sdk/client-s3` + presigned URL) |
| Test | Vitest 5 (`tests/lib/*.test.ts`, config ที่ `vitest.config.mts`) |

**ไม่มีในระบบแล้ว — ห้ามเขียนโค้ดอ้างถึง:** PIN 6 หลัก / `admin_security` / `accounts_secret` / `src/lib/crypto.ts` / `src/lib/totp.ts` / Google Sheets sync / `sheets-sync.ts` / ฟิลด์ `cost` และ `*_enc`
ทั้งหมดถูกลบโดย `supabase/migrations/007_remove_pin_and_secrets.sql`

**โครงสร้างสำคัญ**

```
src/app/            # routes + API
src/components/     # UI (admin/, store/, banners/)
src/lib/            # r2, installment, public-data, image-processor, auth/guard, supabase/
src/types/          # database.ts (AccountStatus = 'Available' | 'SoldOut')
src/proxy.ts        # ต่ออายุ session Supabase (matcher: /admin, /api/admin)
supabase/migrations/DB.md              # สถานะจริงของ production (อัปเดต 30 พ.ย. 2026)
supabase/migrations/001..009_*.sql     # ประวัติ schema — 001 เป็นเอกสารเก่า ห้ามรันซ้ำ
docs/               # เอกสาร 00–06
```

---

## 2. Database Reality Check

> **สรุป: production มี 7 ตาราง + 1 view สถานะไอดีเหลือ 2 ค่า และ PIN/ตารางข้อมูลลับถูกลบแล้ว**

**แหล่งความจริง:** `supabase/migrations/DB.md`

| วัตถุ | ชนิด |
|---|---|
| `accounts` | TABLE (ข้อมูลสาธารณะเท่านั้น ไม่มีข้อมูลลับ) |
| `accounts_public` | **VIEW** — `where status in ('Available','SoldOut')` |
| `banners` | TABLE (+ `category_ids`, `pinned_category_ids`, `pin_orders` จาก 005) |
| `banner_categories` | TABLE |
| `deliveries` | TABLE (token 128 บิต, key ต้องอยู่ใต้ `temp-deliveries/`) |
| `installment_settings` | TABLE (แถวเดียว id=1) |
| `admin_roles` | TABLE (`owner` / `staff`) |
| `visitor_logs` | TABLE (migration 009, RLS owner-only) |

**กฎเหล็กของงานฐานข้อมูล**

1. **ห้าม `drop`/`create` ตารางหรือ view ที่มีอยู่แล้ว** — ใช้ `if not exists` / `create or replace`
2. **ห้าม drop view `accounts_public`** — `/store` และหน้า `/id/[code]` ใช้ view นี้
3. **ห้ามใส่ `with (security_invoker = true)`** ใน view — anon จะอ่านไม่ได้และหน้า `/store` ว่างทันที
4. **ห้ามสร้าง policy บน `accounts_public`** — บังคับสิทธิ์ที่ตารางฐาน `accounts`
5. **ห้ามให้ `anon` อ่านตาราง `accounts`** — ให้อ่านผ่าน view เท่านั้น (policy ถูกถอดใน 008)
6. **ห้ามให้ `staff` เขียนข้อมูลไอดีหรือตั้งค่าดอกเบี้ย** — เฉพาะ `owner` (`requireAdmin({ ownerOnly: true })`)
7. **`status` เป็น PascalCase และมี 2 ค่าเท่านั้น**: `'Available' | 'SoldOut'` (`DB.md`, `src/types/database.ts`)
8. ก่อนวาง policy ใหม่ ต้อง `drop policy if exists` ให้ครบทุกชื่อเดิม
9. งาน schema ใหม่ใช้เลข `010_*.sql` ขึ้นไป และต้องรันบน staging/local ก่อน — ห้ามรันกับ production ตรง ๆ
10. `DB.md` เป็น **ไฟล์บันทึกผลลัพธ์** ไม่ใช่ migration — ห้ามเอาไป execute

---

## 3. Mandatory Reading Before Coding

1. `docs/00-overview-architecture.md` — สถาปัตยกรรม, routing, auth flow
2. เอกสารฟีเจอร์ที่เกี่ยวข้อง:

| จะแก้อะไร | ต้องอ่าน |
|---|---|
| `/store`, `/id/[code]`, เครื่องคำนวณผ่อน, `accounts` | `docs/01-feature-store-and-installment.md` |
| `/banners`, banner categories, `/deliver`, R2 upload/download | `docs/02-feature-banners-and-delivery.md` |
| `/admin`, role, สถิติผู้เข้าชม | `docs/03-feature-admin.md` |
| Auth guard, RLS, อัปโหลด, ความปลอดภัย | `docs/04-security-audit.md` |
| SQL, migration, RLS, index | `docs/05-database-normalize-and-optimize.md` |
| ฟีเจอร์ใหม่, backlog | `docs/06-roadmap-and-new-features.md` |

3. ก่อนใช้ API ของ Next.js 16 ให้เปิด `node_modules/next/dist/docs/` (เช่น `proxy.ts` แทน `middleware.ts`, `params` เป็น Promise)
4. ถ้าเอกสารขัดกับโค้ด ให้ยึด **production + `DB.md` + โค้ดที่รันอยู่** และแก้เอกสารให้ตรงในงานเดียวกัน

---

## 4. UI & Design System Rules

**Dark theme เท่านั้น** — พื้นหลัง `#08090D` / `#0A0A0D`, การ์ด `#111216` / `#12141C`, สีเน้น `#93C5FD`, ตัวอักษร `#F1F5F9` (ลดความเข้มด้วย opacity ไม่ใช่สีเทาใหม่)

**ไอคอน**

- ใช้ `lucide-react` เท่านั้น — ห้าม import ชุดอื่น, ห้าม inline SVG ที่ไม่จำเป็น
- **ห้ามใส่ Emoji ในโค้ดหรือข้อความ UI เด็ดขาด** (รวมเครื่องหมายถูก ดาวเตือน ไฟ)
- ไอคอนที่ใช้กับข้อความให้มี `aria-hidden` และขนาดสม่ำเสมอ (14/16/18/20px)

**ข้อความบนหน้าเว็บ**

- สั้น กระชับ เป็นธรรมชาติแบบร้านขายไอดีเกมจริง เช่น "พร้อมขาย", "ขายแล้ว", "ดาวน์เริ่ม 1,000"
- ศัพท์คงที่: `ไอดี`, `ราคา`, `ดาวน์`, `ผ่อนรายสัปดาห์`, `ผ่อนรายเดือน`, `รับประกัน`, `ส่งงาน`
- ภาษาไทยเป็นหลัก ไม่ผสมอังกฤษโดยไม่จำเป็น (ศัพท์เทคนิค เช่น WebP ใช้ได้)

**รูปแบบ**

- Mobile-first — `/store`, `/id/[code]`, `/admin` ต้องใช้งานได้ที่ 375px
- ปุ่มที่กำลังทำงานต้อง disabled + สื่อสถานะด้วยข้อความ ไม่ใช่แค่สี
- รูปที่เรนเดอร์ใช้ `next/image` หรือ `<img loading="lazy">` + `alt` ที่อธิบายจริง

---

## 5. Security & Critical Rules

**ข้อมูลลับ — อยู่ฝั่ง server เท่านั้น**

- ห้ามให้ `SUPABASE_SERVICE_ROLE_KEY`, `R2_SECRET_ACCESS_KEY`, `R2_ACCESS_KEY_ID` ปรากฏใน client bundle, response, log หรือ error message
- env ที่ขึ้นต้น `NEXT_PUBLIC_` เท่านั้นที่ส่งไป client ได้ (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_R2_PUBLIC_URL`)
- ห้าม `console.log` ค่า secret หรือ token — โปรเจกต์นี้มี logger กลางที่ `src/lib/logger.ts` (redact key ที่มีคำว่า password/secret/token/key)

**API หลังบ้าน `src/app/api/admin/**` ต้องตรวจ 2 ชั้น**

1. **Session** — `supabase.auth.getClaims()` ตรวจ JWT ในเครื่อง (JWKS cache) และ fallback ไป `getUser()` อัตโนมัติถ้าโปรเจกต์ใช้ symmetric key; route ที่ `ownerOnly` จะเรียก `getUser()` เพื่อตรวจการถูกลบ/แบน (401)
2. **Role** — query `admin_roles` ตาม `user_id` (แคช 60 วินาที); งานที่แตะต้นทุน/ลบข้อมูล/ตั้งค่าดอกเบี้ย/อ่านสถิติ ต้องเป็น `role = 'owner'` (403)

```ts
// ลำดับที่ถูกต้อง — ห้ามสลับ ห้ามข้าม
const auth = await requireAdmin({ ownerOnly: true }); // ใช้ helper กลางเท่านั้น
if (!auth.ok) return auth.response;
```

- ห้ามเขียน role/PIN check ซ้ำใน route — ใช้ `requireAdmin()` จาก `src/lib/auth/guard.ts`
- response ของ admin ทุกตัวต้องมี `Cache-Control: no-store` (ใช้ `jsonNoStore()`)
- ห้ามคืนข้อมูลภายใน (ต้นทุน, หมายเหตุส่วนตัว) ให้ client — ปัจจุบันไม่มีคอลัมน์เหล่านี้แล้ว

**รูปภาพ**

- แปลงเป็น **WebP ฝั่ง client** ด้วย `processImageToWebP` (`src/lib/image-processor.ts`) quality 0.88, maxWidth 1600
- อัปโหลดผ่าน **Presigned URL ของ R2** (`src/app/api/admin/upload/presign/route.ts` → PUT ตรงไป R2) — ห้ามส่งไฟล์ binary ผ่าน Next route handler
- presign ตรวจ: session + role, `contentType` ∈ `image/webp|png|jpeg`, นามสกุลตรงกับชนิดไฟล์, ขนาด ≤ 10 MB (temp-deliveries ≤ 20 MB)
- ไฟล์ต้นฉบับที่ส่งงานต้องเป็น `temp-deliveries/` เท่านั้น — API ปฏิเสธ key อื่น (กัน staff อ้างไฟล์โฟลเดอร์ `accounts/`)
- URL รูปที่บันทึกลง DB ต้องผ่าน `isR2PublicUrl()` (https + host ของ `R2_PUBLIC_URL`)
- `deleteR2Object` รับ key จาก `r2KeyFromPublicUrl()` เท่านั้น — ห้าม derive key จาก URL ภายนอก

**ลิงก์ส่งงาน**

- `deliveries.token` สุ่มด้วย `crypto.randomBytes(16)` (128 บิต) — ห้ามใช้ `Math.random()`
- `/deliver/[token]` ต้องไม่ถูกบันทึกลง `visitor_logs` (path มี token) — `SKIPPED_PREFIXES` ใน `api/track` ดูแลอยู่
- ลิงก์หมดอายุ 7 วัน และ route ตอบ `Cache-Control: no-store`

---

## 6. Verification Commands

รันตามลำดับนี้หลังแก้โค้ด **ทุกครั้ง** ก่อนรายงานว่างานเสร็จ

```bash
npx tsc --noEmit      # gate — ต้องไม่มี error (strict)
npm run build         # gate — ต้อง build ผ่าน
npm run lint          # ต้องไม่เพิ่ม error ใหม่
npx vitest run        # ถ้าแก้ src/lib/installment|r2 หรือ tests/
```

**หมายเหตุ**

- `package.json` มี script แค่ `dev` / `build` / `start` / `lint` — ห้าม invent คำสั่งใหม่
- `npm run lint` ยังมี error เดิมจาก `react-hooks/set-state-in-effect` และ `react-hooks/purity` ในบาง component — เกณฑ์คือจำนวน error ในไฟล์ที่แก้ต้องไม่เพิ่ม
- `.opencode/**` และ `.superpowers/**` ถูก ignore ใน `eslint.config.mjs` แล้ว — ห้ามแก้ไฟล์ในนั้น
- ถ้า `npm run build` ล้มเหลวจาก env ที่ขาด ให้ระบุชื่อ key ที่ขาดในรายงาน ห้ามใส่ค่าจริงลงไฟล์

**Definition of Done**

- [ ] `npx tsc --noEmit` ผ่าน
- [ ] `npm run build` ผ่าน
- [ ] ไม่มี lint error ใหม่ในไฟล์ที่แก้
- [ ] ไม่มี secret หลุดไป client / log / response
- [ ] admin route ที่แก้ใช้ `requireAdmin()` และมี `ownerOnly` เมื่อแตะข้อมูลสำคัญ
- [ ] ไม่มี Emoji ในโค้ดหรือข้อความ UI, ไอคอนมาจาก `lucide-react`
- [ ] สถานะไอดีเป็น `'Available' | 'SoldOut'` และไม่แตะ/สร้างตารางหรือ view ซ้ำ
- [ ] เอกสารใน `docs/` ที่เกี่ยวข้องถูกอัปเดตให้ตรงกับสิ่งที่แก้

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
