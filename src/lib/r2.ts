import crypto from 'node:crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectsCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export type R2FolderCategory = 'portfolio' | 'accounts' | 'temp-deliveries';

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/webp',
  'image/png',
  'image/jpeg',
  'image/jpg',
]);

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicBaseUrl: string;
}

export function getR2ConfigFromEnv(): R2Config {
  const accountId = process.env.R2_ACCOUNT_ID ?? '';
  const accessKeyId = process.env.R2_ACCESS_KEY_ID ?? '';
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY ?? '';
  const bucketName = process.env.R2_BUCKET_NAME ?? '';
  const publicBaseUrl = (process.env.R2_PUBLIC_URL ?? '').replace(/\/+$/, '');

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName || !publicBaseUrl) {
    throw new Error('Missing required Cloudflare R2 environment variables.');
  }

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicBaseUrl,
  };
}

export function createR2Client(config: R2Config): S3Client {
  return new S3Client({
    region: 'auto',
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    // ปิดการคำนวณ checksum อัตโนมัติ เพราะ presigned PUT จะฝัง checksum ของ body ว่าง
    // ทำให้เบราว์เซอร์อัปโหลดไฟล์จริงแล้ว signature ไม่ตรง
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

export function isAllowedImageMimeType(contentType: string): boolean {
  return ALLOWED_IMAGE_MIME_TYPES.has(contentType.toLowerCase().trim());
}

/** โฟลเดอร์ที่สร้างลิงก์ส่งงานได้ (ห้ามชี้ไปโฟลเดอร์ของ owner) */
export const DELIVERY_KEY_PREFIX = 'temp-deliveries/';

/**
 * แปลง URL รูปสาธารณะกลับเป็น object key ของ R2
 * คืนค่า null หาก URL ไม่ได้อยู่บน host ของ R2_PUBLIC_URL (กันการลบไฟล์ผิด object)
 */
export function r2KeyFromPublicUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  const baseUrl = (process.env.R2_PUBLIC_URL ?? '').replace(/\/+$/, '');
  if (!baseUrl) return null;

  if (!trimmed.startsWith(`${baseUrl}/`)) return null;

  const key = trimmed.slice(baseUrl.length + 1);
  return key || null;
}

/** true เมื่อ URL เป็นรูป https บน host ของ R2 เท่านั้น */
export function isR2PublicUrl(url: string | null | undefined): boolean {
  return r2KeyFromPublicUrl(url) !== null;
}

/**
 * ตรวจอาร์เรย์ URL รูปให้เป็นไฟล์บน R2 ทั้งหมด
 * คืน null เมื่อข้อมูลไม่ถูกต้อง เพื่อให้ route ตอบ 400 ได้
 */
export function normalizeR2ImageUrls(
  value: unknown,
  limit = 20
): string[] | null {
  if (!Array.isArray(value)) return null;

  const urls = value.map((item) => String(item).trim()).filter(Boolean);
  if (urls.length > limit) return null;
  if (!urls.every((url) => isR2PublicUrl(url))) return null;

  return urls;
}

/**
 * สร้าง Object Key แยกโฟลเดอร์ตามประเภทการใช้งาน
 */
export function buildR2ObjectKey(
  folder: R2FolderCategory,
  originalFilename: string,
  date: Date = new Date()
): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const randomId = crypto.randomBytes(8).toString('hex');

  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(originalFilename.trim());
  const safeExt = extMatch ? extMatch[1].toLowerCase() : 'webp';

  return `${folder}/${year}/${month}/${randomId}.${safeExt}`;
}

/**
 * สร้าง Presigned PUT URL ให้ฝั่งแอดมินอัปโหลดไฟล์จากเบราว์เซอร์ตรงเข้า R2 โดยไม่ผ่าน Server
 */
export async function createPresignedUploadUrl(
  params: {
    folder: R2FolderCategory;
    filename: string;
    contentType: string;
  },
  customConfig?: R2Config
): Promise<{
  key: string;
  uploadUrl: string;
  publicUrl: string;
}> {
  if (!isAllowedImageMimeType(params.contentType)) {
    throw new Error(`Unsupported file type: ${params.contentType}`);
  }

  const config = customConfig ?? getR2ConfigFromEnv();
  const client = createR2Client(config);
  const key = buildR2ObjectKey(params.folder, params.filename);

  const command = new PutObjectCommand({
    Bucket: config.bucketName,
    Key: key,
    ContentType: params.contentType,
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn: 600 }); // อายุลิงก์อัปโหลด 10 นาที
  const publicUrl = `${config.publicBaseUrl}/${key}`;

  return {
    key,
    uploadUrl,
    publicUrl,
  };
}

/**
 * สร้างลิงก์ดาวน์โหลดตรงพร้อม Header บังคับเซฟลงเครื่อง (Content-Disposition: attachment)
 */
export async function createPresignedAttachmentDownloadUrl(
  params: {
    key: string;
    downloadFilename: string;
  },
  customConfig?: R2Config
): Promise<string> {
  const config = customConfig ?? getR2ConfigFromEnv();
  const client = createR2Client(config);

  const safeFilename = params.downloadFilename.replace(/["\\\r\n]/g, '_');
  const command = new GetObjectCommand({
    Bucket: config.bucketName,
    Key: params.key,
    ResponseContentDisposition: `attachment; filename="${safeFilename}"`,
  });

  return getSignedUrl(client, command, { expiresIn: 3600 }); // อายุลิงก์โหลด 1 ชั่วโมง
}

/**
 * client ที่ใช้ซ้ำทั้งโปรเซส — สร้างใหม่ทุกไฟล์หมายถึง TLS handshake ใหม่ทุกครั้ง
 * (เดิมลบ 10 ไฟล์ = 10 handshake)
 */
let cachedDefaultClient: { fingerprint: string; client: S3Client } | null = null;

/**
 * ตัวช่วยเรียก command บน client
 * (type ของ `send` ในเวอร์ชัน SDK ที่ติดตั้งอยู่ resolve ไม่ตรง จึงผ่าน helper นี้จุดเดียว)
 */
type R2Sendable = { send(command: unknown): Promise<unknown> };

/**
 * คีย์ของ thumbnail ที่อยู่คู่กับรูปหลัก (ใช้ตอนลบไฟล์ ไม่ให้ thumb ค้างใน R2)
 */
export function thumbnailKeyFor(key: string): string | null {
  if (!key.toLowerCase().endsWith('.webp')) return null;
  return key.replace(/\.webp$/i, '_thumb.webp');
}

async function sendCommand<T>(client: S3Client, command: unknown): Promise<T> {
  return (client as unknown as R2Sendable).send(command) as Promise<T>;
}

function getDefaultClient(config: R2Config): S3Client {
  const fingerprint = `${config.accountId}:${config.bucketName}:${config.accessKeyId}`;
  if (cachedDefaultClient && cachedDefaultClient.fingerprint === fingerprint) {
    return cachedDefaultClient.client;
  }
  const client = createR2Client(config);
  cachedDefaultClient = { fingerprint, client };
  return client;
}

/**
 * ลบไฟล์ออกจาก Cloudflare R2 (ใช้ตอนแอดมินลบไอดีหรือลบผลงาน)
 */
export async function deleteR2Object(
  key: string,
  customConfig?: R2Config
): Promise<void> {
  await deleteR2Objects([key], customConfig);
}

/**
 * ลบหลายไฟล์ในคำขอเดียว (S3 รับได้ถึง 1,000 key ต่อครั้ง)
 */
export async function deleteR2Objects(
  keys: string[],
  customConfig?: R2Config
): Promise<void> {
  const clean = Array.from(new Set(keys.map((k) => k.trim()).filter(Boolean)));
  if (clean.length === 0) return;

  const config = customConfig ?? getR2ConfigFromEnv();
  const client = customConfig ? createR2Client(config) : getDefaultClient(config);

  for (let i = 0; i < clean.length; i += 1000) {
    const batch = clean.slice(i, i + 1000);
    await sendCommand(client, new DeleteObjectsCommand({
      Bucket: config.bucketName,
      Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
    }));
  }
}

/**
 * อ่านไฟล์จาก R2 เป็น Buffer (ใช้สำหรับประมวลผลรูปฝั่ง server เช่นไฟล์พร้อมโพสต์ FB)
 */
export async function getR2ObjectBuffer(
  key: string,
  customConfig?: R2Config
): Promise<Buffer> {
  if (!key) throw new Error('ไม่พบไฟล์ต้นฉบับ');
  const config = customConfig ?? getR2ConfigFromEnv();
  const client = customConfig ? createR2Client(config) : getDefaultClient(config);

  const res = await sendCommand<{
    Body?: { transformToByteArray(): Promise<Uint8Array> };
  }>(client, new GetObjectCommand({ Bucket: config.bucketName, Key: key }));

  if (!res.Body) throw new Error('ไม่พบไฟล์ต้นฉบับ');
  const bytes = await res.Body.transformToByteArray();
  return Buffer.from(bytes);
}