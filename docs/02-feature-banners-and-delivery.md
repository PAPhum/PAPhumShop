# 02 — Banners & Delivery

> อัปเดต: 30 พ.ย. 2026

## 1. หน้า `/banners` และ `/banners/[slug]`

- `getCachedBannerPortfolio()` / `getCachedBannerCategoryPage()` ใน `src/lib/public-data.ts`
- ดึงเฉพาะ `is_public = true` เรียงตาม pinned ก่อน (`pinned_category_ids` + `pin_orders`) แล้วจึงตาม `created_at`
- แบ่งหน้า 12 รายการ/หน้า; `?page=` ถูก clamp ให้อยู่ในช่วง `1..totalPages`
- `params` ถูก decode โดย Next แล้ว — ห้าม `decodeURIComponent` ซ้ำ
- ไม่พบ slug → `notFound()`

## 2. อัปโหลดผลงาน (owner + staff)

`src/components/admin/BannerBulkUploader.tsx`

1. เลือกไฟล์ → ตรวจทันที: `jpg/png/webp` เท่านั้น, ≤ 20 MB, **กว้าง ≥ 1200px**
2. แสดงพรีวิว + ขนาด + สถานะผ่าน/ไม่ผ่าน, ติ๊กเลือก/ลบทีละรูปได้
3. กด **"ยืนยันสร้างงาน N รายการ"** → จึงอัปโหลด + บันทึก + ออกลิงก์
4. ไฟล์ที่ไม่ผ่านถูกข้ามโดยไม่ทำให้รายการอื่นล้ม (แสดงสรุปข้อผิดพลาดแยกรายไฟล์)

สิ่งที่เกิดขึ้นตอนยืนยัน (ต่อ 1 ไฟล์):

```
processImageToWebP(file, { watermarkText, quality: 0.88, maxWidth: 1600 })
  → PUT portfolio/….webp
  → (ถ้าเลือก) PUT temp-deliveries/<ไฟล์ต้นฉบับ>
  → POST /api/admin/banners { categoryIds, code, watermarkedUrl, isPublic, originalR2Key, originalFilename }
```

## 3. API `/api/admin/banners`

| Verbo | สิทธิ์ | หมายเหตุ |
|---|---|---|
| GET | owner + staff | `?meta=next_code` สำหรับเลขงานถัดไป, `?categoryId=` สำหรับรายการในหมวด |
| POST | owner + staff | ตรวจ `watermarkedUrl` ต้องเป็น URL บน R2, `originalR2Key` ต้องขึ้นต้น `temp-deliveries/` |
| PATCH | owner + staff | `reorder_pinned`, bulk update หมวด, ปักหมุด/ถอดหมุด |
| DELETE | owner | ลบแถว + ไฟล์ R2 (ลายน้ำ และต้นฉบับใต้ `temp-deliveries/`) |

ข้อจำกัด: ปักหมุดได้สูงสุด 10 รายการต่อหมวด

## 4. ลิงก์ส่งงาน

- สร้างใน `POST /api/admin/banners` เมื่อมี `originalR2Key` → `deliveries` (token 128 บิต, อายุ 7 วัน)
- หน้า `/deliver/[token]`: แสดงชื่อไฟล์ + เวลาหมดอายุ (Asia/Bangkok) + พรีวิวลายน้ำ + ปุ่มดาวน์โหลด
- `GET /api/deliver/[token]/download`: ตรวจ token + expiry + prefix key → 302 ไป presigned URL (Content-Disposition: attachment, อายุ 1 ชม.)
- หน้าและ API ใส่ `Cache-Control: no-store` + `X-Robots-Tag: noindex`
- token ห้ามหลุดลง log: `/api/track` ข้าม path `/deliver/*` (migration 009 ล้างของเก่า)

## 5. หมวดหมู่

`src/components/admin/BannerCategoryManager.tsx` + `/api/admin/banner-categories`

- สร้าง/แก้/เรียงลำดับ (`sort_order`): owner + staff
- ลบ: owner เท่านั้น — ก่อนลบจะตัด id ออกจาก `banners.category_ids`, `pinned_category_ids`, `pin_orders` ให้ด้วย
- โลโก้หมวดหมู่ต้องเป็น URL บน R2 (`isR2PublicUrl`)

## 6. กฎที่ห้ามพลาด

1. `original_r2_key` ต้องอยู่ใต้ `temp-deliveries/` (ทั้งตอนสร้างและตอนดาวน์โหลด)
2. `watermarked_url`, `logo_url` ต้องเป็น https บน host ของ `R2_PUBLIC_URL`
3. ไฟล์ที่ลบต้อง derive key ด้วย `r2KeyFromPublicUrl()` เท่านั้น
4. `deliveries.token` ใช้ `crypto.randomBytes` — ห้าม `Math.random()`


---

## อัปเดต 2026-12-01 — thumbnail และไฟล์พร้อมโพสต์ Facebook

- ทุกภาพที่อัปโหลดใหม่มี thumbnail 480px ที่ `<key>_thumb.webp` (สร้างฝั่ง client, อัปโหลดพร้อมไฟล์หลักใน presign ชุดเดียว) — หน้า admin โหลด thumb แทนไฟล์เต็ม และถอยไปใช้ไฟล์เต็มถ้า thumb ไม่มี
- `scripts/backfill-thumbs.mjs` สร้าง thumb ให้รูปเก่า โดยอ่าน/เขียนผ่าน S3 API (ไม่ผ่าน `r2.dev` ที่มี rate limit) — รันแล้ว 2,116 ไฟล์
- อัปโหลดผลงานทำพร้อมกัน 3 รูป (เดิมรอทีละรูป) และ presign รับหลายไฟล์ต่อครั้ง (`{ files: [...] }` สูงสุด 10)
- `GET /api/admin/banners/[id]/fb-export` — สร้าง JPEG 2048px ด้านยาว + sharpen + sRGB จากไฟล์ต้นฉบับส่งงาน ใช้ได้เฉพาะผลงานที่ต้นฉบับยังไม่หมดอายุ (7 วัน)
