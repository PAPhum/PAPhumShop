// สร้าง thumbnail 480px ให้รูปที่มีอยู่แล้ว (รูปเก่าที่ยังไม่มีไฟล์ _thumb.webp)
// ใช้ S3 API อ่าน/เขียนตรง ไม่ผ่าน r2.dev (โดเมน r2.dev มี rate limit)
//
// รัน: node scripts/backfill-thumbs.mjs --limit 5     (ทดลอง)
//      node scripts/backfill-thumbs.mjs               (ทั้งหมด)
import 'dotenv/config';
import { config } from 'dotenv';
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import fs from 'node:fs';

config({ path: '.env.local', quiet: true });

const limitArgIndex = process.argv.indexOf('--limit');
const LIMIT =
  limitArgIndex >= 0 ? Number(process.argv[limitArgIndex + 1]) : Infinity;
const CONCURRENCY = 4;
const THUMB_WIDTH = 480;
const THUMB_QUALITY = 75;

const R2_PUBLIC_URL = (process.env.R2_PUBLIC_URL ?? '').replace(/\/+$/, '');
const client = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});
const Bucket = process.env.R2_BUCKET_NAME;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

function keyFromUrl(url) {
  if (!url || !R2_PUBLIC_URL) return null;
  if (!url.startsWith(`${R2_PUBLIC_URL}/`)) return null;
  return url.slice(R2_PUBLIC_URL.length + 1);
}

async function exists(key) {
  try {
    await client.send(new HeadObjectCommand({ Bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}

async function makeThumb(key) {
  if (!key.toLowerCase().endsWith('.webp')) return 'skip-format';
  const thumbKey = key.replace(/\.webp$/i, '_thumb.webp');
  if (await exists(thumbKey)) return 'exists';

  const obj = await client.send(new GetObjectCommand({ Bucket, Key: key }));
  const bytes = Buffer.from(await obj.Body.transformToByteArray());

  const out = await sharp(bytes)
    .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
    .webp({ quality: THUMB_QUALITY })
    .toBuffer();

  await client.send(
    new PutObjectCommand({
      Bucket,
      Key: thumbKey,
      Body: out,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );

  return `made ${Math.round(out.length / 1024)}KB`;
}

async function collectUrls() {
  const urls = [];
  const pageSize = 1000;

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('banners')
      .select('watermarked_url')
      .order('created_at', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    for (const row of data ?? []) {
      if (row.watermarked_url) urls.push(row.watermarked_url);
    }
    if ((data ?? []).length < pageSize) break;
  }

  const { data: accounts, error: accountError } = await supabase
    .from('accounts_public')
    .select('main_image_url, gallery_urls')
    .order('created_at', { ascending: true });
  if (accountError) throw accountError;

  for (const acc of accounts ?? []) {
    if (acc.main_image_url) urls.push(acc.main_image_url);
    for (const url of acc.gallery_urls ?? []) urls.push(url);
  }

  return urls;
}

async function main() {
  if (!R2_PUBLIC_URL || !Bucket) {
    throw new Error('ขาด R2_PUBLIC_URL / R2_BUCKET_NAME ใน .env.local');
  }

  const urls = (await collectUrls()).slice(0, LIMIT === Infinity ? undefined : LIMIT);
  const unique = Array.from(new Set(urls)).filter((u) => keyFromUrl(u));

  console.log(`พบรูป ${unique.length} รูป — เริ่มสร้าง thumbnail (concurrency ${CONCURRENCY})`);

  const stats = { made: 0, exists: 0, skip: 0, failed: 0 };
  let cursor = 0;
  let done = 0;

  const worker = async () => {
    while (cursor < unique.length) {
      const index = cursor++;
      const key = keyFromUrl(unique[index]);
      try {
        const result = await makeThumb(key);
        if (result.startsWith('made')) stats.made += 1;
        else if (result === 'exists') stats.exists += 1;
        else stats.skip += 1;
      } catch (err) {
        stats.failed += 1;
        console.error(`ล้มเหลว: ${key} — ${err.message}`);
      }
      done += 1;
      if (done % 25 === 0 || done === unique.length) {
        console.log(
          `${done}/${unique.length} · สร้างใหม่ ${stats.made} · มีแล้ว ${stats.exists} · ข้าม ${stats.skip} · พลาด ${stats.failed}`
        );
        fs.writeFileSync(
          '.backfill-thumbs.json',
          JSON.stringify({ done, total: unique.length, stats }, null, 2)
        );
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, unique.length) }, () => worker())
  );

  console.log('เสร็จแล้ว', stats);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
