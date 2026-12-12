# 01 — Store & Installment

> อัปเดต: 30 พ.ย. 2026

## 1. หน้า `/store`

`src/app/store/page.tsx` → `getCachedStoreAccounts()` → `AccountCatalogClient`

- ข้อมูลมาจาก view `accounts_public` (เฉพาะ `Available` / `SoldOut`)
- cache: `unstable_cache` tag `accounts`, `revalidate: 60`; แอดมินแก้ข้อมูลแล้วเรียก `revalidateTag('accounts', { expire: 0 })`
- เรียงตาม `created_at desc` แล้ว client เรียงรหัสจากมากไปน้อยอีกชั้น
- แท็บสถานะ: **พร้อมขาย / ขายแล้ว** (2 แท็บ, ค่าเริ่มต้น = พร้อมขาย) — ตัวเลขบนแท็บนับจากไอดีทั้งคลัง ไม่ขึ้นกับคำค้น/งบ
- สถานะที่แสดง: `Available` = "พร้อมขาย", `SoldOut` = "ขายแล้ว" (ไม่มี "ติดผ่อน" แล้ว)

## 2. หน้า `/id/[code]`

`src/app/id/[code]/page.tsx` → `getCachedAccountByCode(code)`

- ค้นด้วย `ilike` บน `code` (escape `%`/`_`/`\`)
- ไม่พบ → `notFound()` (ได้ 200 + `noindex` เพราะ PPR stream ไปแล้ว — พฤติกรรมปกติของ Next 16)
- `generateMetadata` ใส่ title/description/openGraph จากข้อมูลไอดี
- `params` ถูก decode โดย Next แล้ว — **ห้าม `decodeURIComponent` ซ้ำ**
- หน้าแสดง: รูปหลัก + แกลเลอรี (lightbox), ราคา, ป้ายสถานะ, เครื่องคำนวณผ่อน, ปุ่มคัดลอกข้อความสอบถาม

## 3. เครื่องคำนวณผ่อน (`src/lib/installment.ts`)

```
principal        = price - downPayment
chargeablePeriods = max(0, periods - interestFreePeriods)
totalInterest    = chargeablePeriods × rate(รายสัปดาห์ 140 / รายเดือน 600)
remainingTotal   = principal + totalInterest
amountPerPeriod  = ceil(remainingTotal / periods)
```

- งวดสุดท้ายปรับยอดให้รวมแล้วไม่เกิน `remainingTotal`
- `mode` เริ่มต้น: ราคา ≥ 6,000 → รายเดือน, ต่ำกว่า → รายสัปดาห์
- ดอกเบี้ยอ่านจาก `installment_settings` ผ่าน `resolveInstallmentRates(settings)` (fallback ค่าคงที่ใน lib)
- ตรวจ input: `price > 0`, `periods` เป็นจำนวนเต็ม ≥ 1, `minDown ≤ down ≤ price`
  และ `down`, `minDown`, `rates`, `interestFreePeriods` ต้องเป็นจำนวนจริงไม่ติดลบ (กัน `NaN` หลุดไปใบเสนอราคา)
- วันที่: รายสัปดาห์ +7 วัน, รายเดือนคงเลขวันเดิมและ clamp วันสิ้นเดือน, คำนวณด้วย UTC ล้วนเพื่อกัน timezone เพี้ยน
- **วันที่เริ่มสัญญาต้องเป็นเวลาไทย** — `ScheduleGeneratorModal` ใช้ `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' })`

## 4. ข้อความที่ให้ลูกค้า

- `formatCustomerQuoteText()` — ข้อความสำรอง/ใช้ในเทสต์ (หน้าลูกค้าประกอบข้อความเองใน `AccountDetailClient`)
- `formatAdminScheduleText()` — ตารางนัดชำระจริงพร้อมวันที่ (ใช้ในหลังบ้าน, คัดลอกส่งแชท)

## 5. เทสต์

`tests/lib/installment.test.ts` ครอบ: สูตรดอกเบี้ย, งวดฟรีดอก, การปัดเศษ, วันสิ้นเดือน, ข้อความ quote/ตารางนัด, rate override และ input ที่ผิด (ติดลบ/NaN/ดอกเบี้ยติดลบ)
รันด้วย `npx vitest run`

## 6. สิ่งที่ยังเปิดอยู่ (backlog)

| เรื่อง | บันทึก |
|---|---|
| ดาวน์เต็มราคาแล้วยังคิดดอก | `principal = 0` แต่ `totalInterest > 0` — ต้องยืนยันว่าเป็นกฎร้านจริง |
| ตัวเลขงวดแสดงเป็นค่าปัดขึ้น | ยอดจริงงวดสุดท้ายน้อยกว่าเล็กน้อย (≤ periods−1 บาท) |
