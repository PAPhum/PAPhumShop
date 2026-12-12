# 03 — Admin & Visitor Logs

> อัปเดต: 30 พ.ย. 2026 · PIN และ Google Sheets sync ถูกยกเลิกแล้ว (migration 007)

## 1. โครงหน้า `/admin`

`src/app/admin/page.tsx` (Server Component)

1. `await connection()` → อ่าน cookie/session สดทุกครั้ง
2. `auth.getClaims()` (ตรวจ JWT ในเครื่อง + fallback `getUser()`) - ไม่มี user → `<AdminLoginForm />`
3. query `admin_roles` ตาม `user_id` — ไม่มีแถว → ข้อความ "ไม่มีสิทธิ์"
4. owner โหลดเพิ่ม: `accounts_public`, `installment_settings`
5. ส่งต่อให้ `AdminDashboardClient` (client) พร้อม `username`, `role`

แท็บในหลังบ้าน

| แท็บ | ใครเห็น | component |
|---|---|---|
| ไอดี (`accounts`) | owner | `AdminDashboardClient` + `AccountFormModal` |
| ผลงาน (`banners`) | owner + staff | `BannerBulkUploader`, `BannerCategoryManager` |
| ตั้งค่า (`settings`) | owner | ฟอร์มดอกเบี้ยรายสัปดาห์/รายเดือน |
| สถิติ (`logs`) | owner | `VisitorLogsPanel` |

## 2. Login

- `src/components/admin/AdminLoginForm.tsx` ใช้ `createBrowserClient` + `signInWithPassword`
- username ที่ไม่มี `@` จะถูกแปลงเป็น `<username>@paphum.local`
- ผิดพลาดต้องขึ้นข้อความกลาง ๆ "Username หรือรหัสผ่านไม่ถูกต้อง" (ไม่บอกว่าอันไหนผิด)
- หลัง login สำเร็จ `window.location.reload()` เพื่อให้ server อ่าน cookie ใหม่
- `src/proxy.ts` ต่ออายุ token และตั้ง `maxAge` ของ cookie 30 วัน → login ครั้งเดียวอยู่ได้ 1 เดือน
- logout: `POST /api/admin/logout` → `supabase.auth.signOut()` + `no-store`

## 3. สิทธิ์ (owner vs staff)

| งาน | owner | staff |
|---|---|---|
| เพิ่ม/แก้/ลบไอดี, เปลี่ยนสถานะ | ได้ | ไม่ได้ (403) |
| ตั้งค่าดอกเบี้ย | ได้ | ไม่ได้ |
| อ่านสถิติผู้เข้าชม / ล้าง log | ได้ | ไม่ได้ |
| อัปโหลดผลงาน, สร้างลิงก์ส่งงาน | ได้ | ได้ |
| สร้าง/แก้หมวดหมู่, ปักหมุด, เรียงลำดับ | ได้ | ได้ |
| ลบผลงาน / ลบหมวดหมู่ | ได้ | ไม่ได้ |

บังคับที่ API ด้วย `requireAdmin()` (`src/lib/auth/guard.ts`) — ห้ามเช็ก role เองใน component
ฝั่ง RLS ใช้ `public.is_admin()` / `public.is_owner()` (migration 006)

## 4. การส่งงาน (flow ที่ถูกต้อง)

1. staff เลือกไฟล์ → ระบบตรวจชนิด/ขนาด/ความกว้าง (**≥ 1200px**) และแสดงพรีวิว
2. ยังไม่อัปโหลด ยังไม่สร้างลิงก์ — แก้/ลบรูปที่ผิดได้
3. กด **"ยืนยันสร้างงาน"** → อัปโหลดลายน้ำขึ้น `portfolio/`, อัปโหลดต้นฉบับขึ้น `temp-deliveries/`, บันทึกแถว `banners`, สร้าง `deliveries` token
4. ได้ลิงก์ `/deliver/<token>` อายุ 7 วัน
5. ลบผลงาน → ลบทั้งไฟล์ลายน้ำและไฟล์ต้นฉบับใน R2 (เฉพาะ key ใต้ `temp-deliveries/`)

## 5. Visitor logs

- `POST /api/track` (public): ข้าม `/admin`, `/api`, `/deliver` (กัน token หลุดลง log), จำกัด 60 ครั้ง/นาที/IP, ตรวจ IP ด้วย `node:net.isIP`
- `GET /api/admin/visitor-logs` (owner): แบ่งหน้า 25 แถว, ค้นด้วย `q`
- `DELETE /api/admin/visitor-logs` (owner): ล้างทั้งหมด
- เขียนด้วย service role, อ่านด้วย session + RLS `is_owner()` (migration 009)
- ล้างข้อมูลเกิน 30 วันแบบสุ่ม 10% ของ request ใน `track`
