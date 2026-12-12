const TRUSTED_R2_HOSTS = new Set([
  'pub-a4f6e5ad0c7d4b4195b80612e4e42779.r2.dev',
]);

const configuredPublicUrl = process.env.NEXT_PUBLIC_R2_PUBLIC_URL?.trim();
if (configuredPublicUrl) {
  try {
    TRUSTED_R2_HOSTS.add(new URL(configuredPublicUrl).hostname);
  } catch {
    // ignore malformed env
  }
}

export function isOptimizableImageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  if (url.startsWith('//')) return false;
  if (url.startsWith('/')) return true;

  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' && TRUSTED_R2_HOSTS.has(parsed.hostname)
    );
  } catch {
    return false;
  }
}

/**
 * แปลง URL ของรูปเต็มเป็น URL ของ thumbnail (480px) ที่อัปโหลดไว้ข้างกัน
 * คืน null เมื่อรูปไม่ใช่ WebP ของเรา (เช่นรูปเก่าที่ไม่มี thumbnail)
 * ผู้เรียกต้องมี fallback ไปรูปเต็มเมื่อไฟล์ thumb ไม่มีอยู่จริง
 */
export function toThumbnailUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (!/\.webp(?:[?#].*)?$/i.test(url)) return null;
  // เฉพาะไฟล์ที่อยู่บน host ของเรา — ไฟล์ในโปรเจกต์ (ขึ้นต้นด้วย /) ไม่มี thumb คู่กัน
  if (!url.startsWith('http')) return null;
  if (!isOptimizableImageUrl(url)) return null;
  return url.replace(/\.webp(?=[?#]|$)/i, '_thumb.webp');
}