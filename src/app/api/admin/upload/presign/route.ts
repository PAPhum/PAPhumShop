import { NextRequest } from 'next/server';
import { randomBytes } from 'node:crypto';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  buildR2ObjectKey,
  createR2Client,
  getR2ConfigFromEnv,
  type R2Config,
  type R2FolderCategory,
} from '@/lib/r2';
import { jsonNoStore, requireAdmin } from '@/lib/auth/guard';
import { serverErrorResponse } from '@/lib/api-error';

const ALLOWED_MIME = new Set(['image/webp', 'image/png', 'image/jpeg']);
const ALLOWED_EXT = new Set(['webp', 'png', 'jpg', 'jpeg']);
const ALLOWED_FOLDERS = new Set<R2FolderCategory>([
  'portfolio',
  'accounts',
  'temp-deliveries',
]);

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_ORIGINAL_BYTES = 20 * 1024 * 1024;
const MAX_BATCH_FILES = 10;

const EXT_MIME: Record<string, string> = {
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

interface FileRequest {
  folder: string;
  contentType: string;
  filename: string;
  size: number;
  suffix: string;
}

interface PresignedFile {
  key: string;
  uploadUrl: string;
  publicUrl: string;
}

type Validation =
  | { ok: true; value: FileRequest }
  | { ok: false; error: string; status?: number };

function validateFile(raw: unknown, role: string): Validation {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'ข้อมูลอัปโหลดไม่ถูกต้อง' };
  }

  const body = raw as Record<string, unknown>;
  const folder = String(body.folder ?? '') as R2FolderCategory;

  if (!ALLOWED_FOLDERS.has(folder)) {
    return { ok: false, error: 'โฟลเดอร์อัปโหลดไม่ถูกต้อง' };
  }

  if (folder === 'accounts' && role !== 'owner') {
    return { ok: false, error: 'เฉพาะ Owner เท่านั้น', status: 403 };
  }

  const contentType = String(body.contentType ?? '').toLowerCase().trim();
  if (!ALLOWED_MIME.has(contentType)) {
    return { ok: false, error: 'ชนิดไฟล์ไม่รองรับ' };
  }

  const filename = String(body.filename ?? '').trim();
  const extMatch = filename.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';

  if (!ALLOWED_EXT.has(ext) || EXT_MIME[ext] !== contentType) {
    return { ok: false, error: 'นามสกุลไฟล์ไม่ตรงกับชนิดไฟล์' };
  }

  const size = Number(body.size);
  const maxBytes = folder === 'temp-deliveries' ? MAX_ORIGINAL_BYTES : MAX_IMAGE_BYTES;

  if (!Number.isInteger(size) || size <= 0) {
    return { ok: false, error: 'ไม่พบขนาดไฟล์' };
  }

  if (size > maxBytes) {
    return {
      ok: false,
      error: `ไฟล์ใหญ่เกินกำหนด (สูงสุด ${Math.round(maxBytes / 1024 / 1024)} MB)`,
    };
  }

  const suffixRaw = String(body.suffix ?? '').trim();
  if (suffixRaw && !/^_[a-z0-9]{1,16}$/i.test(suffixRaw)) {
    return { ok: false, error: 'นามสกุลไฟล์เสริมไม่ถูกต้อง' };
  }

  return {
    ok: true,
    value: { folder, contentType, filename, size, suffix: suffixRaw },
  };
}

async function signWithKey(
  config: R2Config,
  key: string,
  contentType: string,
  size: number
): Promise<PresignedFile> {
  const client = createR2Client(config);

  const command = new PutObjectCommand({
    Bucket: config.bucketName,
    Key: key,
    ContentType: contentType,
    ContentLength: size,
  });

  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: 300,
    signableHeaders: new Set(['content-type', 'content-length']),
  });

  return {
    uploadUrl,
    publicUrl: `${config.publicBaseUrl}/${key}`,
    key,
  };
}

function buildSiblingKey(
  folder: string,
  baseId: string,
  suffix: string,
  filename: string
): string {
  const year = new Date().getUTCFullYear();
  const month = String(new Date().getUTCMonth() + 1).padStart(2, '0');
  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(filename.trim());
  const ext = extMatch ? extMatch[1].toLowerCase() : 'webp';
  return `${folder}/${year}/${month}/${baseId}${suffix}.${ext}`;
}

async function signOne(
  config: R2Config,
  file: FileRequest
): Promise<PresignedFile> {
  const key = buildR2ObjectKey(file.folder as R2FolderCategory, file.filename);
  return signWithKey(config, key, file.contentType, file.size);
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    const { role } = auth.ctx;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return jsonNoStore({ error: 'ข้อมูลอัปโหลดไม่ถูกต้อง' }, { status: 400 });
    }

    let config: R2Config;
    try {
      config = getR2ConfigFromEnv();
    } catch {
      return jsonNoStore(
        {
          error:
            'ยังไม่ได้ตั้งค่า R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET_NAME / R2_PUBLIC_URL',
        },
        { status: 500 }
      );
    }

    // โหมดใหม่: ส่งหลายไฟล์ในครั้งเดียว (จ่ายค่าตรวจสิทธิ์ครั้งเดียว)
    const batch = (body as Record<string, unknown>).files;

    if (Array.isArray(batch)) {
      if (batch.length === 0 || batch.length > MAX_BATCH_FILES) {
        return jsonNoStore(
          { error: `อัปโหลดได้ครั้งละ 1-${MAX_BATCH_FILES} ไฟล์` },
          { status: 400 }
        );
      }

      const uploads: PresignedFile[] = [];
      // ทุกไฟล์ในชุดใช้ base เดียวกัน เพื่อให้ thumbnail อยู่ข้างไฟล์หลักได้
      const baseId = randomBytes(8).toString('hex');

      for (const raw of batch) {
        const result = validateFile(raw, role);
        if (!result.ok) {
          return jsonNoStore(
            { error: result.error },
            { status: result.status ?? 400 }
          );
        }
        const file = result.value;
        const key = buildSiblingKey(file.folder, baseId, file.suffix, file.filename);
        uploads.push(
          await signWithKey(config, key, file.contentType, file.size)
        );
      }

      return jsonNoStore({ uploads });
    }

    // โหมดเดิม: ไฟล์เดียว
    const single = validateFile(body, role);
    if (!single.ok) {
      return jsonNoStore(
        { error: single.error },
        { status: single.status ?? 400 }
      );
    }

    const signed = await signOne(config, single.value);
    return jsonNoStore(signed);
  } catch (err) {
    return serverErrorResponse('upload.presign', err);
  }
}
