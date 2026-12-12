'use client';

import { useState } from 'react';
import { isOptimizableImageUrl, toThumbnailUrl } from '@/lib/image-url';

interface R2ImageProps {
  src: string;
  alt: string;
  /**
   * ความกว้างที่รูปจะถูกวาดจริง (หรือ media query) — ใช้เลือกไฟล์ระหว่าง
   * thumbnail 480px กับไฟล์เต็ม 1600px ที่อัปโหลดไว้แล้วบน R2
   */
  sizes: string;
  className?: string;
  /** ตั้งเฉพาะรูปแรกที่เห็นบนจอจริง — นอกนั้นปล่อย lazy */
  priority?: boolean;
  draggable?: boolean;
  onClick?: () => void;
}

/**
 * รูปจาก R2 แบบไม่ผ่าน Image Optimization ของ Vercel
 *
 * ไฟล์ถูกแปลงเป็น WebP (≤1600px) ตั้งแต่ตอนอัปโหลดและมี `_thumb.webp` (480px)
 * อยู่ข้างกันแล้ว จึงเสิร์ฟจาก CDN ของ Cloudflare ตรง ๆ ด้วย srcset 2 ระดับ
 * เพื่อไม่ให้เกิด transformation ที่กินโควต้า Vercel และไม่ให้หน้าเว็บล่มเมื่อโควต้าหมด
 */
export default function R2Image({
  src,
  alt,
  sizes,
  className,
  priority = false,
  draggable,
  onClick,
}: R2ImageProps) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const thumb = isOptimizableImageUrl(src) ? toThumbnailUrl(src) : null;
  const useThumb = Boolean(thumb) && !thumbFailed;

  return (
    // eslint-disable-next-line @next/next/no-img-element -- จงใจไม่ใช้ next/image (โควต้า Vercel)
    <img
      src={useThumb ? (thumb as string) : src}
      srcSet={useThumb ? `${thumb} 480w, ${src} 1600w` : undefined}
      sizes={useThumb ? sizes : undefined}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
      draggable={draggable}
      onClick={onClick}
      onError={() => {
        // รูปเก่าบางไฟล์ยังไม่มี thumbnail — ถอยไปใช้ไฟล์เต็มแทนที่จะขึ้นรูปแตก
        if (useThumb) setThumbFailed(true);
      }}
      className={className}
    />
  );
}
