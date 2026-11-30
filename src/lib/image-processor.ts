export interface ProcessImageOptions {
  watermarkText?: string;
  quality?: number; // 0.1 - 1.0 (ค่าเริ่มต้น 0.88)
  maxWidth?: number; // จำกัดความกว้างสูงสุดเพื่อประหยัดพื้นที่ R2 (ค่าเริ่มต้น 1600px)
}

interface LoadedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

/**
 * โหลดรูปเป็น bitmap — ใช้ createImageBitmap ซึ่งถอดรหัสและย่อได้เร็วกว่า <img>
 * ถ้าเบราว์เซอร์ไม่รองรับค่อยถอยไปใช้ <img>
 */
async function loadImage(file: File): Promise<LoadedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // ตกไปใช้ <img> ด้านล่าง
    }
  }

  const img = await loadImageElement(file);
  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    release: () => undefined,
  };
}

/**
 * แปลงไฟล์ภาพเป็น WebP บนเบราว์เซอร์ก่อนอัปโหลด
 * หากระบุ watermarkText จะประทับลายน้ำร้านแนวทแยงมุมอัตโนมัติ
 */
export async function processImageToWebP(
  file: File,
  options: ProcessImageOptions = {}
): Promise<Blob> {
  const { watermarkText, quality = 0.88, maxWidth = 1600 } = options;
  return renderToWebP(file, { watermarkText, quality, maxWidth });
}

/**
 * สร้าง thumbnail ขนาดเล็กสำหรับแสดงในหลังบ้าน (480px กว้าง ~40-60 KB)
 * ไม่ประทับลายน้ำซ้ำ เพราะต้นฉบับมีลายน้ำอยู่แล้ว
 */
export async function processImageToThumbnail(
  file: File | Blob,
  maxWidth = 480,
  quality = 0.75
): Promise<Blob> {
  const asFile =
    file instanceof File
      ? file
      : new File([file], 'thumb.webp', { type: 'image/webp' });
  return renderToWebP(asFile, { quality, maxWidth });
}

async function renderToWebP(
  file: File,
  options: ProcessImageOptions
): Promise<Blob> {
  const { watermarkText, quality = 0.88, maxWidth = 1600 } = options;

  const image = await loadImage(file);
  try {
    const { width, height } = calculateScaledDimensions(
      image.width,
      image.height,
      maxWidth
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('ไม่สามารถสร้าง Canvas 2D Context ได้');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image.source, 0, 0, width, height);

    if (watermarkText && watermarkText.trim().length > 0) {
      drawDiagonalWatermark(ctx, width, height, watermarkText.trim());
    }

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('แปลงไฟล์ภาพเป็น WebP ไม่สำเร็จ'));
            return;
          }
          resolve(blob);
        },
        'image/webp',
        quality
      );
    });
  } finally {
    image.release();
  }
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`ไม่สามารถอ่านไฟล์รูปภาพ "${file.name}" ได้`));
    };
    img.src = objectUrl;
  });
}

function calculateScaledDimensions(
  originalWidth: number,
  originalHeight: number,
  maxWidth: number
): { width: number; height: number } {
  if (originalWidth <= maxWidth) {
    return { width: originalWidth, height: originalHeight };
  }
  const ratio = maxWidth / originalWidth;
  return {
    width: Math.round(originalWidth * ratio),
    height: Math.round(originalHeight * ratio),
  };
}

/**
 * วาดลายน้ำร้านแนวทแยงทั่วภาพแบบโปร่งแสง เพื่อป้องกันมิจฉาชีพนำรูปพอร์ตไปแอบอ้าง
 * ปรับให้จางลงและห่างขึ้น เพื่อไม่ให้ภาพดูฝ้าจนเสียความคม
 */
function drawDiagonalWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  text: string
): void {
  ctx.save();

  const fontSize = Math.max(18, Math.round(width * 0.026));
  ctx.font = `700 ${fontSize}px "Space Grotesk", "IBM Plex Sans Thai", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const angle = (-28 * Math.PI) / 180;
  const stepX = Math.max(390, fontSize * 13.5);
  const stepY = Math.max(270, fontSize * 9);

  ctx.translate(width / 2, height / 2);
  ctx.rotate(angle);

  const diagonal = Math.hypot(width, height);
  for (let y = -diagonal; y <= diagonal; y += stepY) {
    for (let x = -diagonal; x <= diagonal; x += stepX) {
      // ขอบเงาเข้มบางๆ เพื่อให้อ่านออกทั้งบนพื้นหลังสว่างและมืด
      ctx.fillStyle = 'rgba(9, 13, 22, 0.14)';
      ctx.fillText(text, x + 1.5, y + 1.5);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillText(text, x, y);
    }
  }

  ctx.restore();
}
