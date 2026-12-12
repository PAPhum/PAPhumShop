// ตรวจสุขภาพ "รหัสผลงาน" (banners.code) — อ่านอย่างเดียว ไม่แก้ข้อมูล
// ใช้:  node --env-file=.env.local scripts/audit-banner-codes.mjs
// ผลลัพธ์: พิมพ์สรุปออกจอ + เขียนรายงานที่ docs/banner-code-audit.md
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

const PAGE = 1000;
const CANONICAL = /^\d{1,6}$/;
const GUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const rows = [];
for (let from = 0; ; from += PAGE) {
  const { data, error } = await supabase
    .from('banners')
    .select('id, code, is_public, category_ids, watermarked_url, created_at')
    .order('id', { ascending: true })
    .range(from, from + PAGE - 1);
  if (error) throw error;
  if (!data || data.length === 0) break;
  rows.push(...data);
  if (data.length < PAGE) break;
}

const buckets = { canonical: [], guid: [], other: [], empty: [] };
for (const row of rows) {
  const code = String(row.code ?? '').trim();
  if (!code) buckets.empty.push(row);
  else if (CANONICAL.test(code)) buckets.canonical.push(row);
  else if (GUID_LIKE.test(code)) buckets.guid.push(row);
  else buckets.other.push(row);
}

const numeric = buckets.canonical.map((r) => Number(r.code));
const maxCode = numeric.length ? Math.max(...numeric) : 0;

const byCode = new Map();
for (const row of buckets.canonical) {
  const code = String(row.code).trim();
  byCode.set(code, [...(byCode.get(code) ?? []), row]);
}
const duplicates = [...byCode.entries()].filter(([, list]) => list.length > 1);

const publicCount = rows.filter((r) => r.is_public).length;

const summary = {
  generatedAt: new Date().toISOString(),
  totalRows: rows.length,
  publicRows: publicCount,
  canonicalNumeric: buckets.canonical.length,
  guidLike: buckets.guid.length,
  otherText: buckets.other.length,
  emptyCode: buckets.empty.length,
  maxCanonicalCode: maxCode,
  nextCode: maxCode + 1,
  duplicateCanonicalCodes: duplicates.length,
};

console.log(JSON.stringify(summary, null, 2));

const samples = (list, limit = 15) =>
  list.slice(0, limit).map((r) => ({
    code: r.code,
    id: r.id,
    is_public: r.is_public,
    created_at: r.created_at,
  }));

const md = `# รายงานตรวจรหัสผลงาน (banners.code)

> สร้างอัตโนมัติโดย \`scripts/audit-banner-codes.mjs\` เมื่อ ${summary.generatedAt}
> **อ่านอย่างเดียว** — สคริปต์นี้ไม่แก้ข้อมูลใด ๆ

## สรุป

| ตัวชี้วัด | ค่า |
|---|---|
| แถวทั้งหมด | ${summary.totalRows.toLocaleString('en-US')} |
| แถวที่เปิดสาธารณะ (is_public) | ${summary.publicRows.toLocaleString('en-US')} |
| รหัสตัวเลข 1-6 หลัก (ใช้ได้) | ${summary.canonicalNumeric.toLocaleString('en-US')} |
| รหัสเป็น GUID | ${summary.guidLike.toLocaleString('en-US')} |
| รหัสเป็นข้อความอื่น (ชื่อ/เบอร์) | ${summary.otherText.toLocaleString('en-US')} |
| ไม่มีรหัส | ${summary.emptyCode.toLocaleString('en-US')} |
| รหัสตัวเลขสูงสุด | ${summary.maxCanonicalCode} |
| รหัสถัดไปที่ระบบจะแนะนำ | **${summary.nextCode}** |
| รหัสตัวเลขซ้ำกัน | ${summary.duplicateCanonicalCodes.toLocaleString('en-US')} |

## ตัวอย่างรหัสที่ต้องตัดสินใจ

### GUID
${samples(buckets.guid).map((r) => `- \`${r.code}\` (public: ${r.is_public}, ${r.created_at})`).join('\n') || '- ไม่มี'}

### ข้อความอื่น
${samples(buckets.other).map((r) => `- \`${r.code}\` (public: ${r.is_public}, ${r.created_at})`).join('\n') || '- ไม่มี'}

### รหัสตัวเลขซ้ำ
${duplicates.slice(0, 15).map(([code, list]) => `- \`${code}\` × ${list.length}`).join('\n') || '- ไม่มี'}

## ทางเลือกที่แนะนำ

1. **ไม่แตะรหัสเดิม** (ปลอดภัยสุด) — ลูกค้าที่เคยอ้างรหัสยังอ้างได้เหมือนเดิม ระบบสร้างรหัสใหม่จาก max+1 ต่อไป
2. **เติมรหัสให้แถวที่ไม่มีรหัสตัวเลข** โดยเริ่มจาก ${summary.nextCode} — ต้องยืนยันก่อนว่าลูกค้าไม่ได้อ้างรหัส GUID/ชื่อเหล่านั้น
3. ทำความสะอาดเฉพาะแถวที่ \`is_public = false\` และไม่มีการส่งงานใช้งานอยู่
`;

fs.writeFileSync('docs/banner-code-audit.md', md, 'utf8');
console.log('\nเขียนรายงานที่ docs/banner-code-audit.md');
