'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Upload,
  Check,
  Link2,
  Loader2,
  Tag,
  X,
  ImageOff,
  ShieldCheck,
} from 'lucide-react';
import { BannerCategory } from '@/types/database';
import { processImageToWebP, processImageToThumbnail } from '@/lib/image-processor';

interface BannerBulkUploaderProps {
  categories: BannerCategory[];
  /** เรียกหลังอัปโหลดสำเร็จ เพื่อให้ตัวเลขจำนวนรูปของหมวดหมู่อัปเดต */
  onUploaded?: () => void;
}

interface UploadedResultItem {
  filename: string;
  code: string | null;
  deliveryLink: string | null;
  watermarkedUrl: string;
}

interface StagedFile {
  id: string;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  problem: string | null;
  selected: boolean;
}

const MAX_BYTES = 20 * 1024 * 1024;
const MIN_WIDTH = 1200;

const EXTENSION_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const ACCEPT_ATTRIBUTE = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';

function getExtension(filename: string): string {
  const match = /\.([a-zA-Z0-9]+)$/.exec(filename);
  return match ? match[1].toLowerCase() : '';
}

async function readImageSize(
  file: File
): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const size = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return size;
    } catch {
      // ตกไปใช้ Image ด้านล่าง
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('อ่านขนาดรูปไม่สำเร็จ'));
    };
    img.src = url;
  });
}

interface PresignFile {
  folder: string;
  filename: string;
  contentType: string;
  size: number;
  suffix: string;
}

interface PresignedUpload {
  publicUrl: string;
  key: string;
  uploadUrl: string;
}

async function presignFiles(files: PresignFile[]): Promise<PresignedUpload[]> {
  const presignRes = await fetch('/api/admin/upload/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files }),
  });

  const presign = await presignRes.json().catch(() => ({}));
  if (!presignRes.ok || !Array.isArray(presign.uploads) || presign.uploads.length === 0) {
    throw new Error(
      presign.error ?? `ขอสิทธิ์อัปโหลดไม่สำเร็จ (${presignRes.status})`
    );
  }

  return presign.uploads as PresignedUpload[];
}

async function putBlob(
  upload: PresignedUpload,
  blob: Blob,
  contentType: string
): Promise<void> {
  const putRes = await fetch(upload.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: blob,
  });
  if (!putRes.ok) {
    throw new Error(`อัปโหลดไฟล์ขึ้น Cloudflare R2 ไม่สำเร็จ (${putRes.status})`);
  }
}

async function uploadBlobToR2(
  blob: Blob,
  folder: string,
  filename: string,
  contentType: string
): Promise<{ publicUrl: string; key: string }> {
  const presignRes = await fetch('/api/admin/upload/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      folder,
      filename,
      contentType,
      size: blob.size,
    }),
  });

  const presign = await presignRes.json().catch(() => ({}));
  if (!presignRes.ok || !presign.uploadUrl) {
    throw new Error(presign.error ?? `ขอสิทธิ์อัปโหลดไม่สำเร็จ (${presignRes.status})`);
  }

  const putRes = await fetch(presign.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: blob,
  });

  if (!putRes.ok) {
    throw new Error(`อัปโหลดไฟล์ขึ้น Cloudflare R2 ไม่สำเร็จ (${putRes.status})`);
  }

  return {
    publicUrl: presign.publicUrl,
    key: presign.key ?? '',
  };
}

export default function BannerBulkUploader({
  categories,
  onUploaded,
}: BannerBulkUploaderProps) {
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>(
    categories[0]?.id ? [categories[0].id] : []
  );
  const [bannerCode, setBannerCode] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [createDeliveryLink, setCreateDeliveryLink] = useState(true);
  const [watermarkText, setWatermarkText] = useState('PAPhum');

  const [staged, setStaged] = useState<StagedFile[]>([]);
  const [inspecting, setInspecting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failures, setFailures] = useState<string[]>([]);
  const [results, setResults] = useState<UploadedResultItem[]>([]);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const stagedRef = useRef<StagedFile[]>([]);

  useEffect(() => {
    stagedRef.current = staged;
  }, [staged]);

  useEffect(() => {
    return () => {
      for (const item of stagedRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const fetchNextBannerCode = async () => {
    try {
      const res = await fetch('/api/admin/banners?meta=next_code');
      const data = await res.json();
      if (res.ok && data.nextCode) {
        setBannerCode(String(data.nextCode));
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchNextBannerCode();
  }, []);

  const toggleCategory = (catId: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const removeStaged = (id: string) => {
    setStaged((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const clearStaged = () => {
    for (const item of staged) URL.revokeObjectURL(item.previewUrl);
    setStaged([]);
  };

  const toggleStaged = (id: string) => {
    setStaged((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, selected: !item.selected } : item
      )
    );
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setInspecting(true);
    setUploadError(null);
    setFailures([]);

    const inspected: StagedFile[] = [];

    for (const file of files) {
      const ext = getExtension(file.name);
      const expectedMime = EXTENSION_MIME[ext];
      let problem: string | null = null;
      let width = 0;
      let height = 0;

      if (!expectedMime) {
        problem = 'นามสกุลไม่รองรับ (ใช้ jpg, png, webp)';
      } else if (file.size > MAX_BYTES) {
        problem = 'ไฟล์ใหญ่เกิน 20 MB';
      } else {
        try {
          const size = await readImageSize(file);
          width = size.width;
          height = size.height;
          if (width < MIN_WIDTH) {
            problem = `ความกว้างต่ำกว่า ${MIN_WIDTH}px`;
          }
        } catch {
          problem = 'อ่านรูปไม่สำเร็จ';
        }
      }

      inspected.push({
        id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        width,
        height,
        problem,
        selected: problem === null,
      });
    }

    setStaged((prev) => [...prev, ...inspected]);
    setInspecting(false);
  };

  const readyItems = staged.filter((item) => item.selected && !item.problem);

  const handleConfirm = async () => {
    if (readyItems.length === 0 || uploading) return;

    if (selectedCategoryIds.length === 0) {
      setUploadError('เลือกหมวดหมู่อย่างน้อย 1 หมวดก่อนยืนยัน');
      return;
    }

    setUploading(true);
    setUploadError(null);
    setFailures([]);

    const trimmedCode = bannerCode.trim();
    const isNumericCode = /^\d+$/.test(trimmedCode);
    const startingNumber = isNumericCode ? parseInt(trimmedCode, 10) : null;

    const uploadedBatch: UploadedResultItem[] = [];
    const failedItems: string[] = [];
    const completedIds = new Set<string>();

    let processed = 0;
    const processItem = async (item: StagedFile, i: number) => {
      processed += 1;
      const file = item.file;
      const contentType = EXTENSION_MIME[getExtension(file.name)] ?? 'image/png';
      const currentCode =
        startingNumber !== null ? String(startingNumber + i) : trimmedCode || null;

      setProgressText(
        `กำลังบันทึก ${processed}/${readyItems.length}...`
      );

      try {
        const watermarkedBlob = await processImageToWebP(file, {
          watermarkText: watermarkText.trim() || undefined,
          quality: 0.88,
          maxWidth: 1600,
        });

        // thumbnail 480px อยู่ข้างไฟล์หลัก (ไฟล์ในชุดเดียวกันใช้ base key เดียวกัน)
        const thumbBlob = await processImageToThumbnail(
          watermarkedBlob,
          480,
          0.75
        ).catch(() => null);

        const baseName = file.name.replace(/\.[^.]+$/, '');
        const portfolioPayload: PresignFile[] = [
          {
            folder: 'portfolio',
            filename: `${baseName}.webp`,
            contentType: 'image/webp',
            size: watermarkedBlob.size,
            suffix: '',
          },
        ];
        if (thumbBlob) {
          portfolioPayload.push({
            folder: 'portfolio',
            filename: `${baseName}_thumb.webp`,
            contentType: 'image/webp',
            size: thumbBlob.size,
            suffix: '_thumb',
          });
        }

        const portfolioUploads = await presignFiles(portfolioPayload);
        const portUploaded = portfolioUploads[0];

        await Promise.all(
          portfolioUploads.map(async (upload, index) => {
            if (index === 0) {
              await putBlob(upload, watermarkedBlob, 'image/webp');
            } else if (thumbBlob) {
              await putBlob(upload, thumbBlob, 'image/webp');
            }
          })
        );

        let originalR2Key: string | null = null;
        if (createDeliveryLink) {
          const origUploaded = await uploadBlobToR2(
            file,
            'temp-deliveries',
            file.name,
            contentType
          );
          originalR2Key = origUploaded.key || null;
        }

        const saveRes = await fetch('/api/admin/banners', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            categoryIds: selectedCategoryIds,
            code: currentCode,
            watermarkedUrl: portUploaded.publicUrl,
            isPublic,
            originalR2Key,
            originalFilename: file.name,
          }),
        });

        const saveData = await saveRes.json().catch(() => ({}));
        if (!saveRes.ok) {
          throw new Error(saveData.error ?? 'บันทึกข้อมูลผลงานลงฐานข้อมูลไม่สำเร็จ');
        }

        const origin = window.location.origin;

        uploadedBatch.push({
          filename: file.name,
          code: currentCode,
          watermarkedUrl: portUploaded.publicUrl,
          deliveryLink: saveData.deliveryToken
            ? `${origin}/deliver/${saveData.deliveryToken}`
            : null,
        });
        completedIds.add(item.id);
      } catch (err) {
        failedItems.push(
          `${file.name}: ${err instanceof Error ? err.message : 'ไม่สำเร็จ'}`
        );
      }
    };

    // บันทึกพร้อมกันสูงสุด 3 รูป — แต่ละรูปมี try/catch ของตัวเอง ผลลัพธ์ของรูปที่สำเร็จไม่หาย
    let cursor = 0;
    const worker = async () => {
      while (cursor < readyItems.length) {
        const index = cursor++;
        await processItem(readyItems[index], index);
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(3, readyItems.length) }, () => worker())
    );

    if (uploadedBatch.length > 0) {
      setResults((prev) => [...uploadedBatch, ...prev]);
      onUploaded?.();
      await fetchNextBannerCode();
    }

    setStaged((prev) => {
      for (const item of prev) {
        if (completedIds.has(item.id)) URL.revokeObjectURL(item.previewUrl);
      }
      return prev.filter((item) => !completedIds.has(item.id));
    });

    setFailures(failedItems);
    setUploading(false);
    setProgressText('');
  };

  const copyLink = async (link: string, index: number) => {
    try {
      await navigator.clipboard.writeText(link);
      setCopiedIndex(index);
      setTimeout(() => setCopiedIndex(null), 2000);
    } catch {
      setUploadError('คัดลอกอัตโนมัติไม่สำเร็จ กรุณากดลิงก์ค้างแล้วคัดลอกเอง');
    }
  };

  return (
    <div className="space-y-4">
      <div className="frost-card space-y-5 rounded-2xl p-5">
        <div className="space-y-1">
          <h2 className="text-sm font-bold text-[#F1F5F9]">
            อัปโหลดผลงานตัดป้าย / สร้างลิงก์ส่งงาน
          </h2>
          <p className="text-xs text-zinc-500">
            เลือกรูปก่อน ตรวจความชัด แล้วค่อยกดยืนยัน ระบบจะออกเลขงานและลิงก์ส่งงานให้
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
              <Tag className="h-3.5 w-3.5 text-[#93C5FD]" />
              <span>เลือกหมวดหมู่ (เลือกได้มากกว่า 1 หมวด แต่นับเป็น 1 ผลงาน)</span>
            </label>
            <span className="text-[11px] tabular-nums text-[#93C5FD]">
              เลือกอยู่ {selectedCategoryIds.length} หมวด
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5 rounded-xl border border-white/[0.08] bg-[#0D0F14]/90 p-3">
            {categories.map((cat) => {
              const active = selectedCategoryIds.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => toggleCategory(cat.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all active:scale-95 ${
                    active
                      ? 'border-[#93C5FD] bg-[#93C5FD]/20 text-[#93C5FD]'
                      : 'border-white/[0.08] bg-[#141720] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {active && <Check className="h-3 w-3" />}
                  <span>{cat.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-zinc-400">
              รหัสงาน (ค่าเริ่มต้นนับต่อจากจำนวนงานทั้งหมด)
            </label>
            <input
              type="text"
              value={bannerCode}
              onChange={(e) => setBannerCode(e.target.value)}
              placeholder="1231"
              className="w-full rounded-xl border border-white/[0.1] bg-[#0D0F14] px-3.5 py-2 text-xs tabular-nums text-[#F1F5F9] placeholder:text-zinc-600 focus:border-[#93C5FD]/60 focus:outline-none sm:text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-400">ลายน้ำหน้าพอร์ต</label>
            <input
              type="text"
              value={watermarkText}
              onChange={(e) => setWatermarkText(e.target.value)}
              className="w-full rounded-xl border border-white/[0.1] bg-[#0D0F14] px-3.5 py-2 text-xs text-[#F1F5F9] focus:border-[#93C5FD]/60 focus:outline-none sm:text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-5 text-xs text-zinc-300">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="h-4 w-4 rounded accent-[#93C5FD]"
            />
            <span>แสดงบนหน้าพอร์ตโฟลิโอทันที</span>
          </label>

          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={createDeliveryLink}
              onChange={(e) => setCreateDeliveryLink(e.target.checked)}
              className="h-4 w-4 rounded accent-[#93C5FD]"
            />
            <span>สร้างลิงก์ดาวน์โหลดต้นฉบับ (หมดอายุ 7 วัน)</span>
          </label>
        </div>

        {uploadError && (
          <p className="rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-400">
            {uploadError}
          </p>
        )}

        <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.16] bg-[#0D0F14] px-4 py-8 text-center transition-colors hover:border-[#93C5FD]/60">
          {inspecting ? (
            <>
              <Loader2 className="mb-2 h-6 w-6 animate-spin text-[#93C5FD]" />
              <span className="text-xs font-medium text-[#93C5FD] sm:text-sm">
                กำลังตรวจรูป...
              </span>
            </>
          ) : (
            <>
              <Upload className="mb-2 h-6 w-6 text-[#93C5FD]" />
              <span className="text-xs font-semibold text-[#F1F5F9] sm:text-sm">
                แตะเพื่อเลือกรูปภาพ (เลือกได้หลายไฟล์)
              </span>
              <span className="mt-1 text-xs text-zinc-500">
                jpg / png / webp · กว้างอย่างน้อย {MIN_WIDTH}px · ไม่เกิน 20 MB
              </span>
            </>
          )}
          <input
            type="file"
            accept={ACCEPT_ATTRIBUTE}
            multiple
            disabled={inspecting || uploading}
            onChange={handleFilesSelected}
            className="hidden"
          />
        </label>
      </div>

      {staged.length > 0 && (
        <div className="frost-card space-y-4 rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-zinc-300">
              ตรวจรูปก่อนยืนยัน ({readyItems.length}/{staged.length} ผ่าน)
            </h3>
            <button
              type="button"
              onClick={clearStaged}
              disabled={uploading}
              className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] px-3 py-1 text-[11px] font-semibold text-zinc-400 hover:text-white disabled:opacity-50"
            >
              <X className="h-3 w-3" />
              <span>ล้างที่เลือก</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {staged.map((item) => (
              <div
                key={item.id}
                className={`overflow-hidden rounded-xl border ${
                  item.problem
                    ? 'border-red-500/40 bg-red-500/[0.06]'
                    : item.selected
                      ? 'border-[#93C5FD]/50 bg-[#0D0F14]'
                      : 'border-white/[0.08] bg-[#0D0F14] opacity-70'
                }`}
              >
                <div className="relative aspect-[4/5] bg-[#090B10]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.previewUrl}
                    alt={item.file.name}
                    loading="lazy"
                    className="h-full w-full object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => removeStaged(item.id)}
                    disabled={uploading}
                    aria-label={`เอา ${item.file.name} ออก`}
                    className="absolute right-1.5 top-1.5 rounded-full bg-black/70 p-1 text-zinc-200 hover:text-white disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                  {!item.problem && (
                    <button
                      type="button"
                      onClick={() => toggleStaged(item.id)}
                      disabled={uploading}
                      aria-pressed={item.selected}
                      aria-label={`เลือก ${item.file.name}`}
                      className={`absolute left-1.5 top-1.5 rounded-md p-1 ${
                        item.selected
                          ? 'bg-[#93C5FD] text-[#090B10]'
                          : 'bg-black/70 text-zinc-300'
                      } disabled:opacity-50`}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="space-y-1 p-2">
                  <p className="truncate text-[11px] font-medium text-[#F1F5F9]">
                    {item.file.name}
                  </p>
                  {item.problem ? (
                    <p className="flex items-center gap-1 text-[11px] text-red-400">
                      <ImageOff className="h-3 w-3 shrink-0" />
                      <span>{item.problem}</span>
                    </p>
                  ) : (
                    <p className="text-[11px] tabular-nums text-zinc-500">
                      {item.width} x {item.height}px ·{' '}
                      {(item.file.size / 1024 / 1024).toFixed(1)} MB
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-2 border-t border-white/[0.06] pt-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-1.5 text-[11px] text-zinc-500">
              <ShieldCheck className="h-3.5 w-3.5 text-[#93C5FD]" />
              <span>ยังไม่อัปโหลดและยังไม่สร้างลิงก์จนกว่าจะกดยืนยัน</span>
            </p>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={uploading || readyItems.length === 0}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#F1F5F9] px-4 py-2 text-xs font-semibold text-[#090B10] active:scale-95 hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {uploading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{progressText || 'กำลังบันทึก...'}</span>
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>ยืนยันสร้างงาน {readyItems.length} รายการ</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {failures.length > 0 && (
        <div className="frost-card space-y-1.5 rounded-2xl border border-red-500/25 p-4">
          <h3 className="text-xs font-semibold text-red-300">
            บันทึกไม่สำเร็จ {failures.length} รายการ
          </h3>
          {failures.map((message, idx) => (
            <p key={`fail-${idx}`} className="text-[11px] text-red-400">
              {message}
            </p>
          ))}
        </div>
      )}

      {results.length > 0 && (
        <div className="frost-card rounded-2xl p-4">
          <h3 className="mb-3 text-xs font-semibold text-zinc-400">
            อัปโหลดล่าสุด ({results.length})
          </h3>
          <div className="divide-y divide-white/[0.06]">
            {results.map((item, idx) => (
              <div
                key={`res-${idx}`}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-[#F1F5F9]">
                    {item.code ? `#${item.code} — ` : ''}
                    {item.filename}
                  </p>
                  {item.deliveryLink && (
                    <p className="truncate text-xs tabular-nums text-[#93C5FD]">
                      {item.deliveryLink}
                    </p>
                  )}
                </div>

                {item.deliveryLink && (
                  <button
                    type="button"
                    onClick={() => copyLink(item.deliveryLink!, idx)}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#F1F5F9] px-3.5 py-1.5 text-xs font-semibold text-[#090B10] active:scale-95 hover:bg-white"
                  >
                    {copiedIndex === idx ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>คัดลอกแล้ว</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="h-3.5 w-3.5" />
                        <span>คัดลอกลิงก์ส่งงาน</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
