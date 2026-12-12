# 06 — Roadmap & Backlog

> อัปเดต: 13 ธ.ค. 2026 · งานที่ปิดแล้วและงานที่ยังเปิดอยู่

## 0. ปิดแล้ว (13 ธ.ค. 2026) — เหตุการณ์รูปไม่ขึ้นทั้งเว็บ

| งาน | รายละเอียด |
|---|---|
| ต้นเหตุ 402 | Vercel Hobby ใช้ Image Optimization เกิน 5K transformations/เดือน เพราะเอา WebP ที่ optimize แล้วไปแปลงซ้ำ (avif+webp × หลายความกว้าง × 234+ ผลงาน) |
| ทางแก้ | เลิกใช้ `next/image` กับรูป R2 — `src/components/R2Image.tsx` เสิร์ฟ `_thumb.webp` 480 + ไฟล์เต็ม 1600 ด้วย `srcset` ตรงจาก Cloudflare CDN (0 transformation) |
| รหัสผลงานเพี้ยน | `next_code` เดิมอ่านเฉพาะ 200 แถวเรียงตามข้อความ ทำให้ได้รหัสยาวจาก GUID/ชื่อเก่า — แก้ให้กรองเฉพาะรหัสตัวเลข 1–6 หลักทั้งตาราง |
| สิทธิ์ deliveries | `011_deliveries_policy.sql`: owner อ่าน/แก้/ลบ, staff insert ได้เฉพาะ `temp-deliveries/%` และ ≤7 วัน |
| ลิงก์ตายหลังลบผลงาน | ลบ banner = set `expires_at = now()` ของ deliveries ก่อนลบ |
| อื่น ๆ | PATCH account ไม่เดาสถานะ/ไม่ล้าง tags, reorder ตรวจ error+เพดาน 10 รูป, installment กันค่าติดลบ/NaN, logger redact, IP จาก proxy |

**ต้องรันก่อน deploy:** `011_deliveries_policy.sql` (staging → production)

## 1. ปิดแล้ว (30 พ.ย. 2026)

| งาน | รายละเอียด |
|---|---|
| ซ่อม environment | ย้ายโปรเจกต์ออกจาก path ที่ผูก OneDrive → `C:\dev\paphumshop`, `npm ci` ใหม่ |
| ความปลอดภัยลิงก์ส่งงาน | ตัด `/deliver/*` ออกจาก visitor log, บังคับ prefix `temp-deliveries/`, ตรวจ expiry |
| ตรวจ URL รูป | `isR2PublicUrl()` + `normalizeR2ImageUrls()` ทุก route, กันลบไฟล์ผิด object |
| Rate limit | เพิ่ม eviction, ตรวจ IP ด้วย `net.isIP`, จำกัด `/api/track` 60/นาที |
| error boundary | เพิ่ม `error.tsx`, `not-found.tsx`, `global-error.tsx` (ภาษาไทย) |
| session 30 วัน | เพิ่ม `src/proxy.ts` ต่ออายุ token + cookie maxAge 30 วัน |
| สถานะไอดี 2 ค่า | รวม `Installment` → `SoldOut`, ลบ `Unavailable`, default `'Available'` |
| flow ส่งงาน | พรีวิว → ตรวจความชัด (≥1200px, ≤20MB) → ปุ่มยืนยัน → จึงออกลิงก์ |
| ลบ dead code | `DeliveryDownloadClient`, `InstallmentCalculator`, SVG ของ create-next-app, `dotenv`, `tsx`, `GET /api/admin/accounts` |
| เอกสาร | เขียน `AGENTS.md`, `docs/00–06`, `DB.md` ให้ตรงกับโค้ดจริง |

## 2. งานที่ต้องรัน SQL

- [x] `supabase/migrations/008_accounts_status_and_rls.sql` — รันแล้ว 30 พ.ย. 2026 (ผล: Available 18 / SoldOut 8, default `Available`, anon อ่าน `accounts` ไม่ได้แล้ว)
- [x] `supabase/migrations/009_visitor_logs.sql` — รันแล้ว 30 พ.ย. 2026 (ผล: ลบ 9 แถวที่มี `/deliver/*`, anon อ่านไม่ได้, insert ด้วย service role ยังทำงาน)

## 3. Backlog — ควรทำต่อ (เรียงตามความคุ้มค่า)

| # | งาน | เหตุผล | ขนาด |
|---|---|---|---|
| 1 | แยก `BannerCategoryManager` (1,167 บรรทัด) เป็น 3 component | แก้ไขยาก เสี่ยงบั๊กเวลามีฟีเจอร์ใหม่ | กลาง |
| 2 | รวม helper ที่ซ้ำ: upload pipeline ×3, `HIDDEN_PLAN_TAGS`, tag→mode, payload accounts | ลดจุดที่ต้องแก้ซ้ำ | กลาง |
| 3 | ย้าย `formatNumber`/`formatTHB` เป็น `src/lib/format.ts` (มี `toLocaleString` กระจาย 20+ จุด) | ความสอดคล้องของตัวเลข | เล็ก |
| 4 | เก็บสถิติผู้เข้าชมแบบ aggregate รายวัน (ตาราง `visitor_daily`) | log ดิบโตเร็วและ query ช้าเมื่อเกินแสนแถว | กลาง |
| 5 | เพิ่ม `sitemap.ts` + `robots.ts` | SEO ของหน้า `/store` และ `/banners` | เล็ก |
| 6 | CSRF/Origin check สำหรับ mutation | ตอนนี้พึ่ง `SameSite=Lax` | เล็ก |
| 7 | Rate limit แบบใช้ร่วมกัน (Redis/Upstash) | ถ้าย้ายไป multi-instance | กลาง |
| 8 | ล้าง/เติม `banners.code` ที่เป็น GUID 542–675 แถวและชื่อ/เบอร์ 331 แถว (ดู `docs/banner-code-audit.md`) | รหัสที่ลูกค้าเห็นอ่านไม่รู้เรื่อง และทำให้ยอด "ทั้งหมด" ไม่ตรงกับเลขรัน | กลาง |
| 9 | ตรวจกฎ "ดาวน์เต็มราคาแล้วคิดดอกหรือไม่" กับเจ้าของร้าน | ตัวเลขที่ลูกค้าเห็น | เล็ก |
| 10 | ลบ `public/me.jpg` (327 KB) ถ้าไม่มีที่อื่นใช้ (ตอนนี้ UI ใช้ `me.webp` 7.5 KB) | ลดน้ำหนัก repo | เล็ก |
| 11 | หน้า `/banners/[slug]` ใช้ `count + range()` แทนดึง 2,000 แถวมา slice (ต้องคงตรรกะปักหมุดก่อน) | query ใหญ่ขึ้นเรื่อย ๆ และ `generateMetadata` ยิงซ้ำ | กลาง |
| 12 | สลับ `public-data.ts` ไปใช้ anon client (ต้องยืนยัน anon key บน production ก่อน — key ใน `.env.local` ตอบ 401) | ลดการพึ่ง service role กับข้อมูลสาธารณะ | เล็ก |
| 13 | Retention `visitor_logs` ด้วย cron รายวัน แทนการสุ่มลบ 10% ใน request | log โตไม่จำกัดถ้ามีคนยิงถี่ | เล็ก |
| 14 | สร้าง thumbnail 960px ตอนอัปโหลด + `srcset` 3 ระดับ | จอ retina ยังโหลดไฟล์เต็ม 1600px | เล็ก |
| 15 | เพิ่ม CSP และพิจารณา `server-only` package | ยังไม่มี CSP | กลาง |

## 4. ข้อควรระวังระยะยาว

- `cacheComponents` + PPR ทำให้ `notFound()` ที่เกิดหลัง stream ตอบ 200 (มี `noindex` ให้) — อย่าตกใจถ้าเห็น status 200 บนหน้า 404
- `unstable_cache` ใน Next 16 ยังใช้ได้ แต่ถ้าอัปเกรด major ควรย้ายไป `use cache`
- `visitor_logs` เขียนด้วย service role — RLS ไม่ช่วยกันการเขียนผิดพลาด ต้องตรวจที่ `api/track`
- ห้ามนำ PIN / ข้อมูลลับไอดี / Sheets sync กลับมาโดยไม่ออกแบบใหม่ทั้งชุด
