# รายงาน: หลังบ้านช้า — สาเหตุที่พบ, สิ่งที่แก้แล้ว, และสิ่งที่ยังค้าง

**วันที่:** 2026-12-01
**ขอบเขต:** `/admin` ทั้งหมด + เส้นทางรูปภาพ (อัปโหลด → แสดง → ส่งงาน)
**ผลลัพธ์:** commit `b82b692` (branch `main`)

---

## 1. สรุปสั้น

หลังบ้านช้าเพราะ **"เวลา server คิด" ไม่ใช่ขนาดข้อมูลที่ส่งกลับ** หลักฐานจากการวัดจริง:

| Request | ขนาดตอบกลับ | เวลาก่อนแก้ | สาเหตุ |
|---|---|---|---|
| `admin?_rsc` | 3.5 KB | **2.27 s** | auth 2 round-trip + 3 query |
| `banners?meta=next_code` | 0.2 KB | **3.09 s** | `count: exact` ทั้งตาราง + auth |
| `banners?categoryId=` | 2.0 KB | **2.44 s** | นับหมวดแบบ 1 + 2N query |
| รูปในหน้า admin | 300–740 KB/ไฟล์ | 150–710 ms | ไม่มี thumbnail, host ไม่มี CDN cache |

ข้อมูลจริง: ผลงาน 1,245 รูป / 10 หมวด / ไอดี 26 → **ปัญหาไม่ใช่จำนวนแถว** จึงไม่ทำ pagination ในรอบนี้

---

## 2. สิ่งที่แก้แล้ว (พร้อมเหตุผล)

### 2.1 Auth ต่อ request — 2 round-trip → เกือบ 0
`src/lib/auth/guard.ts`

- เดิม: `auth.getUser()` = ยิง network ไป Supabase Auth ทุก request แล้วต่อด้วย query `admin_roles`
- ใหม่: `getClaims()` ตรวจลายเซ็น JWT ในเครื่อง (JWKS cache) + fallback `getUser()` อัตโนมัติถ้าโปรเจกต์ยังใช้ symmetric key + แคช role 60 วินาที
- **เหตุผล:** เป็นค่าคงที่ที่จ่ายทุก API call — ลดแล้วได้ผลกับทุกหน้าพร้อมกัน
- **ราคาที่ต้องจ่าย:** ถอดสิทธิ์ staff จะมีผลช้าสุด 60 วินาที (ผู้ใช้จริง 3 คน)

### 2.2 นับหมวดหมู่ — 1 + 2N query → 1 query
`src/lib/banner-counts.ts` (ใหม่), `api/admin/banner-categories/route.ts`, `app/admin/page.tsx`

- เดิม: ต่อ 1 หมวด ยิง `count: exact` 2 ครั้ง (ทั้งหมด / ปักหมุด) = 10 หมวด → 21 query
- ใหม่: ดึง `category_ids, pinned_category_ids` แบบแบ่งหน้า (1,000/หน้า) แล้วนับใน JS
- **เหตุผล:** 1,245 แถว × array สั้น = เร็วระดับสิบ ms และไม่ต้องทำ RPC/migration
- **ทดสอบแล้ว:** `tests/lib/banner-counts.test.ts` (140 แถว = 1 ครั้ง, 1,450 แถว = 2 ครั้ง, ไม่ขอหมวด = ไม่ยิง DB)

### 2.3 เลิกดึงซ้ำ/ดึงทั้งก้อนหลังกดอะไรสักอย่าง
`BannerCategoryManager.tsx`, `AdminDashboardClient.tsx`, `api/admin/banners/route.ts`

- เดิม: เปิดแท็บ = fetch หมวดซ้ำ (ทั้งที่ server ส่งมาแล้ว), ปักหมุด 1 รูป = ดึงรายการทั้งหมวด + นับใหม่ 21 query
- ใหม่: ใช้ `initialCategories` จาก server, หลังปักหมุดอัปเดตแถว+เรียงในหน่วยความจำ, `next_code` ใช้ `count: 'estimated'`, หลังบันทึกไอดีใช้ข้อมูลที่ API คืนมาแทน `router.refresh()`

### 2.4 รูป — thumbnail + ลายน้ำจาง + lazy
`image-processor.ts`, `image-url.ts`, 3 component admin

- เพิ่ม thumbnail 480px q0.75 (`xxx_thumb.webp`) ข้างไฟล์หลัก → หน้า admin โหลด ~40 KB แทน 300–740 KB
- ลายน้ำ: alpha 0.24 → 0.12, ระยะห่าง ×1.5 (เดิม `fillText` ~192 ครั้งบนภาพ 1600px ทำให้ภาพดูฝ้า)
- ใช้ `createImageBitmap` แทน `<img>` decode, เพิ่ม `loading="lazy"`
- **เหตุผล:** ตัวเลขจาก Network ของผู้ใช้ชี้ชัดว่าไฟล์ 9 KB ยังใช้ 700–1,600 ms เพราะ host `r2.dev` ไม่มี CDN cache — ลดขนาดไฟล์คือสิ่งที่ทำได้ฟรีที่สุดในตอนนี้

### 2.5 อัปโหลด — 5 network op ต่อรูปแบบเรียงคิว → ขนาน 3
`api/admin/upload/presign/route.ts`, `BannerBulkUploader.tsx`, `AccountFormModal.tsx`

- presign รับ `files: []` (สูงสุด 10) จ่ายค่า auth ครั้งเดียว, ไฟล์ในชุดใช้ base key เดียวกัน (thumb อยู่ข้าง main), client อัปโหลดพร้อมกัน 3 ไฟล์
- เตือนถ้ารูปเล็กกว่า 2048px (โพสต์ FB จะไม่คม)
- โหมด presign เดิม (ไฟล์เดียว) ยังใช้ได้ — ไม่ breaking

### 2.6 ลบไฟล์ R2 เป็นชุด
`src/lib/r2.ts`

- `DeleteObjects` (1,000 key/ครั้ง) + S3 client ใช้ซ้ำระดับโปรเซส (เดิมสร้างใหม่ทุกไฟล์ = TLS handshake ต่อไฟล์)

### 2.7 ไฟล์พร้อมโพสต์ Facebook (ใหม่)
`api/admin/banners/[id]/fb-export/route.ts` + ปุ่มในหลังบ้าน

- อ่าน **ต้นฉบับ** จาก R2 (private) → 2048px ด้านยาว (ไม่ขยายถ้าเล็กกว่า) → sharpen → sRGB → JPEG q92
- **เหตุผล:** ผู้ใช้ยืนยันว่าโพสต์รูปจากไฟล์ส่งงาน (ต้นฉบับ) ไม่ใช่รูปโชว์ ต้นฉบับจึงไม่เสียความคม — ที่เสียคือ Facebook บีบอัดซ้ำ ไฟล์ที่เตรียมมาถูกสเปกจึงผ่านการบีบได้ดีกว่า
- หน้าลูกค้า `/deliver/[token]` ยังมีปุ่มเดียวชื่อ "ดาวน์โหลด" ตามที่กำหนด

### 2.8 Bundle + logs
- `next/dynamic` ให้ panel หมวดหมู่ / visitor logs / ตารางผ่อน (เดิม import static ทั้งหมด → JS ต่อแรก 845 KB)
- visitor logs: สถิติ 3 ตัวแคช 60 วินาที + `count: 'estimated'`

### 2.9 เอกสาร/เครื่องมือ
- `AGENTS.md`: แก้ให้ตรงความจริง — **ไม่มี PIN แล้ว** (`007_remove_pin_and_secrets.sql`), ไม่มี Google Sheets sync, ไม่มี `middleware.ts`
- `supabase/migrations/010_indexes.sql`: เพิ่มเฉพาะ index ที่ขาด (`deliveries(banner_id)`, `banners(code)`) — ที่เหลือมีอยู่แล้วบน production
- `scripts/backfill-thumbs.mjs`: สร้าง thumbnail ให้รูปเก่าโดยอ่าน/เขียนผ่าน S3 API (ไม่ผ่าน `r2.dev` ที่มี rate limit)

---

## 3. บั๊ก/ปัญหาที่เจอระหว่างทำ (และจัดการแล้ว)

| # | ปัญหา | ผลกระทบ | การจัดการ |
|---|---|---|---|
| 1 | `node_modules/next` ติดตั้งไม่ครบ (ขาดไฟล์ `dist/shared/lib/router/utils/*`) | `npm run build` **พังอยู่ก่อนแล้ว** บนเครื่องนี้, `tsc` ฟ้องเรื่อง `next/font` | `npm ci` ใหม่ทั้งชุด — build ผ่าน |
| 2 | `toThumbnailUrl()` เวอร์ชันแรกยอมรับ URL จาก host ใดก็ได้ที่มีคำว่า `/portfolio/` | รูปจากโดเมนอื่นจะถูกแปลงเป็น thumb ผิด | เขียน test ก่อน → test แดง → แก้ให้ตรวจ host ผูกกับ allowlist |
| 3 | `scripts/migrate-banners.ts` มี type error จากการเรียก `client.send` | `npx tsc --noEmit` ไม่ผ่าน | แก้ด้วยการ cast จุดเดียว |
| 4 | `AGENTS.md` สั่งให้ทุก admin route ตรวจ PIN | agent รอบหน้าอาจสร้าง PIN กลับมา | แก้เอกสาร + ระบุชัดว่า PIN ถูกถอดแล้ว |
| 5 | ไฟล์ต้นฉบับส่งงานค้างใน R2 ตลอดกาล (ลบแค่แถวใน DB) | 10,000 รูป × ~5 MB = **50 GB** เกิน free tier | ลบการกวาดออกจาก request path + ต้องตั้ง Lifecycle Rule (ดูข้อ 5.1) |

---

## 4. สิ่งที่ยังไม่ได้แก้ (ตั้งใจเลื่อน) — พร้อมเหตุผล

| เรื่อง | ทำไมยังไม่ทำ | เสนอเมื่อ |
|---|---|---|
| Pagination / virtual list | 26 ไอดี, ~125 รูป/หมวด — ไม่ใช่คอขวด | รูปเกิน ~300/หมวด |
| Custom domain ของ R2 + CDN cache | ต้องมีค่าใช้จ่าย (ผู้ใช้ขอเลื่อนไปปีหน้า/หักต้นทุน) | ปีหน้า — แก้ที่ `image-url.ts` + env 2 ตัว |
| RPC สำหรับ counts | 1,245 แถวเร็วพอด้วย query เดียว | เกิน ~10,000 แถว |
| `DELETE /api/admin/visitor-logs` ลบทั้งตารางด้วย `neq(tautology)` | ทำงานถูก แต่เป็น full scan + WAL ก้อนใหญ่ | เปลี่ยนเป็น `truncate` ผ่าน RPC |
| `GET /api/admin/accounts` ไม่มี pagination และไม่มีใครเรียก | เป็น endpoint ตาย (client ใช้ข้อมูลจาก server page) | ลบทิ้งหรือใส่ `.range()` |
| `PATCH /api/admin/accounts/[id]` คืนแค่ `{ ok: true }` | client ต้อง merge เองจากฟอร์ม | คืนแถวที่อัปเดตเพื่อความแม่นยำ |
| แถว `deliveries` ที่หมดอายุค้างใน DB | ผมเอาตัวกวาดออกจาก request path แล้ว (มันทำให้บันทึกผลงานช้า) และ query กรอง `expires_at` อยู่แล้ว | ใส่ cron รายเดือนลบแถวที่หมดอายุ |
| รูปเก่ายังไม่มี thumbnail | กำลัง backfill อยู่ (script) | จบเมื่อ script รันครบ 2,121 ไฟล์ |
| ตรวจความคมของไฟล์ FB export ด้วยตา | ต้องเปิดดูไฟล์จริงเทียบก่อน/หลัง | ผู้ใช้ตรวจ 1-2 รูป |

---

## 5. สิ่งที่ผู้ใช้ต้องทำ (ครั้งเดียว)

### 5.1 ตั้ง R2 Lifecycle Rule — สำคัญที่สุด (ฟรี)
Cloudflare Dashboard → R2 → bucket → **Settings → Object lifecycle rules → Add rule**

- Prefix: `temp-deliveries/`
- Action: Delete objects after **8 days**

เหตุผล: ลิงก์ลูกค้าอายุ 7 วัน + เผื่อ 1 วัน; ถ้าไม่ตั้ง ไฟล์ต้นฉบับเฉลี่ย 5 MB/รูปจะสะสมจนเกิน 10 GB ฟรี

### 5.2 index (ตรวจแล้วเมื่อ 2026-12-01)

1. รัน `pg_indexes` บน production แล้ว — index ส่วนใหญ่มีอยู่ครบ (GIN `banners(category_ids)`, GIN `banners(pinned_category_ids)`, `accounts(status, created_at desc)`, `deliveries(expires_at)`, `visitor_logs(visited_at desc)`, `banner_categories(sort_order, created_at)`)
2. ที่ยังขาดจริงมี 2 ตัว: `deliveries(banner_id)` และ `banners(code)` — อยู่ใน `supabase/migrations/010_indexes.sql` (ตัวอื่นในไฟล์เป็น no-op) ให้รันบน **staging ก่อน** แล้วจึงรัน production
3. รายการ index ทั้งหมดบันทึกไว้ใน `supabase/migrations/DB.md` แล้ว

### 5.3 ตรวจหลัง deploy
- เปิด `/admin` → แท็บ "ตัดรูป / ส่งงาน" → กดปุ่มดาวน์โหลดข้างรูป (ไอคอนลูกศรลง) → ต้องได้ไฟล์ `FB-PMxxxx.jpg` ~300–600 KB
- เปิด DevTools Network ดูว่า `/admin?_rsc` และ `/api/admin/banner-categories` ต่ำกว่า 1 วินาที
- รูปใน grid ควรโหลดจาก `..._thumb.webp` (~40 KB) — รูปเก่าที่ backfill ยังไม่ถึงจะถอยไปใช้รูปเต็มเอง (ไม่พัง)

---

## 6. ข้อควรระวังที่รู้อยู่

1. **`count: 'estimated'`** ใช้กับช่อง "รหัสงาน" ที่เติมให้อัตโนมัติ — ค่าอาจคลาดเคลื่อนเล็กน้อย (PostgREST ประมาณจากสถิติ) ผู้ใช้แก้เลขเองได้ก่อนบันทึก ถ้ารับไม่ได้ให้เปลี่ยนกลับเป็น `exact` (ช้าลง ~2-3 วินาที)
2. **แคช role 60 วินาที** — ถอดสิทธิ์ staff แล้วยังใช้งานได้ไม่เกิน 1 นาที
3. **`getClaims()`** ถ้าโปรเจกต์ยังใช้ symmetric JWT secret จะ fallback ไป `getUser()` อัตโนมัติ (ช้าเท่าเดิมแต่ไม่พัง) — ตรวจได้ที่ Supabase → Settings → API → JWT signing keys
4. **thumbnail ของรูปเก่า** — ถ้า backfill ไม่ครบ รูปนั้นจะยิง 404 หนึ่งครั้งแล้วถอยไปรูปเต็ม (มี fallback ใน component)
5. **FB export** ใช้ได้เฉพาะผลงานที่ยังมีไฟล์ต้นฉบับ (ลิงก์ 7 วัน / lifecycle 8 วัน) หลังจากนั้นปุ่มจะตอบ "ไฟล์ต้นฉบับของรูปนี้หมดอายุแล้ว"

---

## 7. วิธีวัดผลซ้ำ (หลัง deploy)

```bash
# 1. type + build + test
npx tsc --noEmit
npm run build
npx vitest run

# 2. วัดจริงบนเบราว์เซอร์
#    DevTools → Network → เปิด /admin → ดู Waterfall ของ admin?_rsc
#    เป้าหมาย: < 0.8 s (เดิม 2.27 s)
```


---

## 8. ผลการ review รอบสอง (reviewer แยก context)

ตรวจ diff ทั้งก้อนแบบไม่มีอคติจากผู้เขียน — **ไม่พบ Critical** (ยืนยันว่าแคช role ไม่เปิดช่องข้ามสิทธิ์: เขียนแคชหลังเจอแถว `admin_roles` เท่านั้น, คีย์เป็น user id จาก claim ที่ตรวจลายเซ็นแล้ว)

### 8.1 แก้แล้วในรอบนี้ (Important 6 ข้อ)

| # | ปัญหาที่ reviewer เจอ | อาการที่จะเกิดจริง | ที่แก้ |
|---|---|---|---|
| 1 | `next_code` ใช้ `count: estimated` ซึ่งค้างหลัง insert | รหัสงานซ้ำกัน (แนะนำ 1201 ทั้งที่ของจริงถึง 1245) | เปลี่ยนเป็นหารหัสตัวเลขสูงสุดจาก 200 แถวล่าสุด → `max+1` |
| 2 | FB export ไม่กรอง `expires_at` และพังเป็น 500 เมื่อไฟล์ถูกลบ | กดปุ่มกับผลงานเก่า → 500 แทนข้อความ "หมดอายุแล้ว" | เพิ่ม `.gt('expires_at', now)` และแปลง error ของ R2 เป็น 404 พร้อมข้อความไทย |
| 3 | อัปโหลดขนาน 3 ไฟล์: ไฟล์หนึ่งพังทำให้ลิงก์ส่งงานของไฟล์อื่นหาย | สร้างแถว+token แล้ว แต่ไม่แสดงลิงก์ให้ลูกค้า | เปลี่ยนเป็นเก็บ error ต่อไฟล์ (`try/catch` ใน worker) + commit ผลลัพธ์ใน `finally` + แสดง error รวมทีเดียว |
| 4 | ไฟล์ `_thumb.webp` ไม่ถูกลบตอนลบผลงาน/เปลี่ยนรูปไอดี | ขยะใน R2 สะสม (โควตาฟรี 10 GB) | เพิ่ม `thumbnailKeyFor()` ใช้ในทุกเส้นทางลบ (banners DELETE, accounts PATCH/DELETE) |
| 5 | แคชสถิติ visitor logs ไม่ถูกล้างหลังกด "ล้างทั้งหมด" | การ์ดโชว์เลขเก่า 60 วินาที ปุ่มค้าง | reset แคชใน `DELETE` |
| 6 | `getClaims()` ไม่รู้ว่าผู้ใช้ถูกลบ/แบน (ตรวจแค่ลายเซ็น+exp) | staff ที่ลาออกยังใช้งานได้จน token หมดอายุ (1 ชม.) | route ที่ `ownerOnly` กลับไปใช้ `getUser()` (ตรวจ revocation) — route อ่านยังเร็วเหมือนเดิม |

### 8.2 แก้เพิ่มจากรายการ Minor ที่มีผลจริง

- pagination ของ counts ไม่ตัดข้อมูลถ้า PostgREST ตั้ง `db-max-rows` ต่ำกว่า 1,000 (เดิมหยุดเมื่อได้น้อยกว่า 1,000)
- นับแถวซ้ำเมื่อ `category_ids` มีค่าเดียวกันสองครั้ง (legacy data) → dedupe ด้วย Set
- `deleteR2Objects` ล้มเหลวไม่ทำให้ response เป็น 500 หลังแถวถูกลบไปแล้ว
- presign ของ `accounts` โดย staff ตอบ 403 (เดิม 400 ปนกับ input error)
- รูป gallery กลับมาเรียงตามลำดับที่เลือก (เดิมเรียงตามลำดับที่อัปโหลดเสร็จ)
- ลากสลับรูปปักหมุดแล้วไม่เด้งกลับหลังกดปักหมุดครั้งถัดไป (เขียน `pin_order` ใหม่ในหน่วยความจำ)
- ตัวเลข "ปักหมุด N/10" และ "N รูป" อัปเดตทันทีหลังปักหมุด/อัปโหลด
- ปุ่มดาวน์โหลด FB แนบ anchor กับ document และหน่วง `revokeObjectURL` (Safari/Firefox เดิมอาจไม่ดาวน์โหลด)
- thumbnail เฉพาะรูปหลักของไอดี (gallery ไม่ได้ใช้ thumb — ไม่ต้องเสียพื้นที่)
- หน้า `/admin` ไม่พังทั้งหน้าเมื่อ query counts ล้มเหลว + แยกข้อความ 500 ออกจาก 403
- `toThumbnailUrl` ไม่แปลง path ภายในโปรเจกต์ (`/images/...`)
- ซ่อม `.gitignore` ที่ comment ถูกเข้ารหัสเพี้ยนจนไฟล์ progress ถูก track

### 8.3 Minor ที่ยังไม่แก้ (ตั้งใจ)

| เรื่อง | เหตุผล |
|---|---|
| `statsCache` เป็น module-level ไม่ผูก user | วันนี้ `visitor_logs` เห็นได้เฉพาะ owner คนเดียว — ถ้าวันหน้าเพิ่ม RLS ต่อผู้ใช้ต้องผูกคีย์ |
| `DELETE /api/admin/visitor-logs` ยังลบทั้งตารางด้วย predicate | ทำงานถูก แต่ full scan — เปลี่ยนเป็น `truncate` ผ่าน RPC เมื่อมีเวลา |
| `next/dynamic` ไม่ช่วย staff (แท็บเริ่มต้นคือ banners) | ตั้งใจ: staff เข้าหน้าผลงานเป็นหลัก |
| sharp กับรูปใหญ่มาก (>8,000px) | ยังไม่ได้วัด memory บน Vercel — ปกติรูป ~5 MB ทำงานได้ |
| EXIF rotation บนเบราว์เซอร์เก่า | `createImageBitmap` จัดการใน Chrome/Firefox; ต้องทดสอบ Safari จริง |
| `createPresignedUploadUrl` ไม่มีใครเรียกแล้ว | ยังถูกใช้ใน unit test — เก็บไว้เป็น API กลาง |


---

## 9. หมายเหตุการ merge (หลัง push)

ระหว่างทำงาน มี commit ใหม่บน `origin/main` 5 ก้อน (ลดสถานะไอดีเหลือ `Available | SoldOut`, ถอด PIN/crypto, เพิ่ม `src/proxy.ts`, migration 008/009 ขึ้น production, เขียน docs ใหม่ทั้งชุด)

- merge เข้า work นี้แล้ว และ **เก็บของ upstream ไว้ทั้งหมด**: การตรวจ key ต้นฉบับต้องอยู่ใต้ `temp-deliveries/`, `isR2PublicUrl()`, หน้า staging ก่อนอัปโหลด, logger, proxy
- migration ของผมถูกเปลี่ยนเลขเป็น **`010_indexes.sql`** (เพราะ 008 ถูกใช้ไปแล้ว)
- เอกสารที่ upstream เขียนใหม่ (`AGENTS.md`, `docs/02,04,05`) ใช้ฉบับ upstream แล้วเติมเฉพาะส่วนที่งานนี้เปลี่ยน (thumbnail, fb-export, auth cache, index 010)

### สถานะ gate หลัง merge

| คำสั่ง | ผล |
|---|---|
| `npx tsc --noEmit` | ผ่าน |
| `npm run build` | ผ่าน (Compiled successfully) |
| `npx vitest run` | 30 passed |
| `npm run lint` | 7 errors — ทั้งหมดเป็น error เดิม (`set-state-in-effect`/`purity`) ใน effect ที่ไม่ได้แก้ |
