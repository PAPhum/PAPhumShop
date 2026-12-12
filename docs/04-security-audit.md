# 04 — Security Audit (สถานะปัจจุบัน)

> อัปเดต: 30 พ.ย. 2026 · ตรวจจากโค้ดจริง + query production แบบอ่านอย่างเดียว
> PIN / TOTP / AES / Sheets sync ถูกยกเลิกแล้ว (migration 007) — เอกสารนี้ไม่กล่าวถึงของที่ไม่มีในระบบ

## 1. ชั้นป้องกันที่มีจริง

| ชั้น | กลไก | ไฟล์ |
|---|---|---|
| Session | Supabase cookie + `getUser()` (ไม่ใช้ `getSession`) | `src/lib/supabase/server.ts`, `src/lib/auth/guard.ts` |
| Token refresh | `proxy.ts` ต่ออายุ + cookie 30 วัน | `src/proxy.ts` |
| Role | ตาราง `admin_roles` (`owner` / `staff`) | `src/lib/auth/guard.ts` |
| RLS | `is_admin()` / `is_owner()` + policy รายตาราง | migration 004, 006, 007, 008, 009 |
| Response cache | `no-store` ทุก response ของ admin/deliver | `guard.ts: jsonNoStore()`, `next.config.ts` |
| Security headers | nosniff, DENY frame, HSTS, Referrer-Policy, Permissions-Policy, COOP | `next.config.ts` |
| Upload | presigned PUT + ตรวจชนิด/ขนาด/นามสกุล | `api/admin/upload/presign/route.ts` |
| Rate limit | in-memory ต่อ process + eviction | `src/lib/rate-limit.ts` |
| Log redaction | ตัด key ที่มีคำว่า password/secret/token/key | `src/lib/logger.ts` |

**ไม่มี (ตั้งใจ):** PIN 6 หลัก, ข้อมูลลับไอดี, ต้นทุน, Google Sheets sync

## 2. กฎที่บังคับใช้ในโค้ด

### 2.1 API หลังบ้าน

```ts
const auth = await requireAdmin({ ownerOnly: true }); // ownerOnly เฉพาะงานที่ต้องเป็นเจ้าของ
if (!auth.ok) return auth.response;
```

- `ownerOnly` ใช้กับ: accounts ทุก verb, settings, visitor-logs, presign โฟลเดอร์ `accounts/`, DELETE ผลงาน/หมวดหมู่
- staff ใช้ได้: อัปโหลด `portfolio/` + `temp-deliveries/`, สร้าง/แก้ผลงาน, จัดการหมวดหมู่, ปักหมุด/เรียงลำดับ

### 2.2 ข้อมูลลับ

- `SUPABASE_SERVICE_ROLE_KEY` ถูกอ่านเฉพาะ `src/lib/supabase/admin.ts` (server)
- ไม่มี secret ฝั่ง client นอกจาก `NEXT_PUBLIC_*` 3 ตัว
- response ที่ error ใช้ข้อความกลางจาก `src/lib/api-error.ts` (ไม่ echo internals)

### 2.3 รูปภาพและ R2

- รับเฉพาะ `https` บน host ของ `R2_PUBLIC_URL` (`isR2PublicUrl`)
- แปลง URL → key ด้วย `r2KeyFromPublicUrl()` เท่านั้น → กันการลบผิด object
- presign: `image/webp|png|jpeg`, นามสกุลตรงชนิด, ไม่เกิน 10 MB (ต้นฉบับส่งงาน 20 MB)
- ไฟล์ต้นฉบับส่งงานต้องอยู่ใต้ `temp-deliveries/` — ตรวจทั้งตอนสร้าง (`banners` POST) และตอนดาวน์โหลด

### 2.4 ลิงก์ส่งงาน

- token = `crypto.randomBytes(16)` (128 บิต) เก็บใน `deliveries.token`
- ตรวจ `expires_at > now()` ก่อนออก presigned URL (อายุ 1 ชม.)
- `/deliver/*` ใส่ `X-Robots-Tag: noindex` + `Cache-Control: no-store`
- path `/deliver/*` ถูกตัดออกจาก `visitor_logs`
- rate limit: 10 ครั้ง/10 นาทีต่อ token, 40 ครั้ง/10 นาทีต่อ IP

### 2.5 Visitor logs

- ตรวจ IP ด้วย `node:net.isIP` และจำกัดความยาว 45 ตัวอักษร
- 60 ครั้ง/นาที/IP, path ถูกตัดที่ 120 ตัวอักษร และไม่รับ path ที่ไม่ขึ้นต้นด้วย `/`
- เขียนด้วย service role, อ่าน/ลบได้เฉพาะ owner (RLS)

## 3. RLS ที่ตรวจแล้วบน production (30 พ.ย. 2026)

| ตาราง | anon | authenticated |
|---|---|---|
| `accounts` | อ่านไม่ได้ (ไม่มี policy) | owner อ่าน/เขียนได้ |
| `accounts_public` (view) | อ่านได้ (grant) | อ่านได้ |
| `banners` | อ่านได้เฉพาะ `is_public = true` | admin เขียน, owner ลบ |
| `banner_categories` | อ่านได้ | admin เขียน, owner ลบ |
| `deliveries` | อ่านไม่ได้ (revoke แล้ว) | owner อ่าน/แก้/ลบ; staff insert ได้ผ่าน policy ที่จำกัด `temp-deliveries/` และ ≤7 วัน |
| `installment_settings` | อ่านได้ | owner เขียน |
| `visitor_logs` | อ่านไม่ได้ | owner อ่าน/ลบ |
| `admin_roles` | อ่านไม่ได้ | อ่านเฉพาะแถวตัวเอง |

ตรวจซ้ำ:

```sql
select tablename, policyname, roles, cmd, qual from pg_policies where schemaname='public' order by tablename;
select relname, relrowsecurity from pg_class where relname in
  ('accounts','admin_roles','banners','banner_categories','deliveries','installment_settings','visitor_logs');
```

## 4. ช่องโหว่ที่แก้แล้วในรอบ 30 พ.ย. 2026

| # | ช่องโหว่ | การแก้ |
|---|---|---|
| 1 | delivery token หลุดเข้า `visitor_logs` ผ่าน path `/deliver/<token>` | ตัด `/deliver` ออกจาก tracker + SQL ล้างแถวเก่า (009) |
| 2 | staff สร้างลิงก์ส่งงานชี้ key ใดก็ได้ (เช่น `accounts/…`) | บังคับ prefix `temp-deliveries/` ทั้งตอนสร้างและตอนดาวน์โหลด |
| 3 | `extractR2KeyFromUrl` รับ URL ภายนอก → ลบ object ผิด | ใช้ `r2KeyFromPublicUrl()` (host ของ R2 เท่านั้น) |
| 4 | URL รูปไม่ได้ตรวจ scheme/host | `isR2PublicUrl()` + `normalizeR2ImageUrls()` ในทุก route ที่บันทึก URL |
| 5 | anon อ่านตาราง `accounts` ตรง ๆ (policy จาก 007) | ถอด policy ใน 008 |
| 6 | rate-limit map โตไม่จำกัด / `x-forwarded-for` ปลอมได้ | เพิ่ม eviction + ตรวจ IP ด้วย `isIP` |
| 7 | `/api/track` เขียน DB ได้ไม่จำกัด | เพิ่ม rate limit 60/นาที/IP + จำกัดความยาว IP |
| 8 | admin route `banners` / `banner-categories` ไม่มี `try/catch` → 500 HTML | ครอบทุก verb + `req.json().catch()` |
| 9 | ลบหมวดหมู่แล้ว `category_ids` ของผลงานค้าง id ที่ไม่มีอยู่ | ตัด id ออกจาก `banners` ก่อนลบหมวดหมู่ |

## 5. ความเสี่ยงที่ยังเหลือ (ยอมรับได้ / ต้องตัดสินใจ)

| เรื่อง | สถานะ |
|---|---|
| Rate limit เป็น memory ต่อ instance | ถ้าย้ายไป multi-instance/serverless ต้องใช้ Redis/Upstash |
| ไม่มี CSRF token | พึ่ง `SameSite=Lax` ของ cookie Supabase — ควรเพิ่ม Origin check ถ้าเปิดใช้งานข้ามโดเมน |
| รูปจาก R2 ไม่ผ่าน Vercel Image Optimization อีกแล้ว | ใช้ `<R2Image>` (`src/components/R2Image.tsx`) เสิร์ฟ `_thumb.webp` 480px + ไฟล์เต็ม 1600px ด้วย `srcset` ตรงจาก Cloudflare CDN — ไม่มี transformation/quota ของ Vercel; อย่ากลับไปใช้ `next/image` กับรูป R2 |
| ไม่มี 2FA | ผู้ใช้มี 3 คน ใช้ password + session 30 วัน |


---

## อัปเดต 2026-12-01 — auth guard

- `requireAdmin()` ใช้ `supabase.auth.getClaims()` (ตรวจ JWT ในเครื่อง) และ fallback ไป `getUser()` ถ้าโปรเจกต์ใช้ symmetric key
- role แคช 60 วินาทีในหน่วยความจำ (คีย์ = user id) — ถอดสิทธิ์มีผลช้าสุด 1 นาที
- route ที่ส่ง `ownerOnly: true` ยังเรียก `getUser()` เสมอ เพื่อให้ตรวจการถูกลบ/แบนได้ทันที
- ค่า `suffix` ของ presign ถูกจำกัดด้วย `/^_[a-z0-9]{1,16}$/` และ key ถูกสร้างจาก base id ฝั่ง server (ไม่มี path traversal)
