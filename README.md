# paphumshop

เว็บร้านขายไอดีเกม RoV + รับงานออกแบบตัดป้าย (PAPhum Shop & Studio)

- หน้าร้าน: `/store`, `/id/[code]`
- ผลงาน: `/banners`, `/banners/[slug]`
- ลิงก์ส่งงานลูกค้า: `/deliver/[token]` (อายุ 7 วัน)
- หลังบ้าน: `/admin` (owner / staff)

## Stack

Next.js 16.4.6 (App Router, Turbopack, cacheComponents) · React 19.3 · TypeScript strict · Tailwind CSS 4 · Supabase (Postgres + RLS + Auth) · Cloudflare R2 · Vitest 5

## เริ่มใช้งาน

```bash
npm ci
npm run dev        # http://localhost:3000
```

ต้องมี `.env.local` (ดูรายชื่อ key ใน `docs/00-overview-architecture.md` §6) — ห้าม commit ไฟล์นี้

## คำสั่งที่ใช้ตรวจงาน

```bash
npx tsc --noEmit   # type gate
npm run build      # build gate
npm run lint
npx vitest run     # tests/lib
```

## เอกสาร

| ไฟล์ | เนื้อหา |
|---|---|
| `AGENTS.md` | กฎการทำงานสำหรับ agent/คนใหม่ |
| `supabase/migrations/DB.md` | สถานะจริงของฐานข้อมูล |
| `docs/00`–`docs/06` | สถาปัตยกรรม, ฟีเจอร์, ความปลอดภัย, ฐานข้อมูล, roadmap |

## หมายเหตุ

- สถานะไอดีมี 2 ค่า: `Available` / `SoldOut`
- PIN, ข้อมูลลับไอดี, ต้นทุน และ Google Sheets sync ถูกยกเลิกแล้ว (migration 007)
