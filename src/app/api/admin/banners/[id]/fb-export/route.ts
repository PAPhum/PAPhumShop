import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { jsonNoStore, requireAdmin } from '@/lib/auth/guard';
import { getR2ObjectBuffer, DELIVERY_KEY_PREFIX } from '@/lib/r2';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { serverErrorResponse } from '@/lib/api-error';

const MAX_LONG_EDGE = 2048;

/**
 * สร้างไฟล์ "พร้อมโพสต์ Facebook" จากต้นฉบับที่ส่งให้ลูกค้า
 * - ย่อด้านยาวสุดไม่เกิน 2048px (ไม่ขยายถ้าต้นฉบับเล็กกว่า)
 * - แปลงเป็น sRGB + JPEG q92 + sharpen เบา ๆ
 * เพื่อให้ FB บีบอัดซ้ำแล้วยังคมกว่ารูปดิบ/PNG
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    // ตาราง deliveries อ่านได้เฉพาะ owner — แต่ staff ต้อง export รูปได้
    // จึงอ่านผ่าน service role หลังผ่าน requireAdmin() แล้ว
    const supabase = createSupabaseAdminClient();

    const { data: delivery, error } = await supabase
      .from('deliveries')
      .select('original_r2_key, original_filename')
      .eq('banner_id', id)
      .gt('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      return jsonNoStore({ error: 'อ่านข้อมูลไฟล์ต้นฉบับไม่สำเร็จ' }, { status: 500 });
    }

    if (!delivery?.original_r2_key) {
      return jsonNoStore(
        { error: 'ไฟล์ต้นฉบับของรูปนี้หมดอายุแล้ว' },
        { status: 404 }
      );
    }

    // อ่านได้เฉพาะไฟล์ในโฟลเดอร์ส่งงาน — กันการอ้าง key อื่นใน bucket
    const originalKey = String(delivery.original_r2_key);
    if (!originalKey.startsWith(DELIVERY_KEY_PREFIX)) {
      return jsonNoStore(
        { error: 'ไฟล์ต้นฉบับของรูปนี้หมดอายุแล้ว' },
        { status: 404 }
      );
    }

    let source: Buffer;
    try {
      source = await getR2ObjectBuffer(originalKey);
    } catch {
      // ไฟล์ถูกลบไปแล้ว (ลิงก์หมดอายุ / R2 lifecycle rule)
      return jsonNoStore(
        { error: 'ไฟล์ต้นฉบับของรูปนี้หมดอายุแล้ว' },
        { status: 404 }
      );
    }

    const output = await sharp(source)
      .rotate()
      .resize({
        width: MAX_LONG_EDGE,
        height: MAX_LONG_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
        kernel: 'lanczos3',
      })
      .sharpen({ sigma: 0.6 })
      .toColourspace('srgb')
      .jpeg({ quality: 92, mozjpeg: true })
      .toBuffer();

    const baseName = String(delivery.original_filename ?? 'image')
      .replace(/\.[^.]+$/, '')
      .replace(/["\\\r\n]/g, '_');
    const filename = `FB-${baseName}.jpg`;

    return new Response(new Uint8Array(output), {
      status: 200,
      headers: {
        'Content-Type': 'image/jpeg',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(output.length),
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (err) {
    return serverErrorResponse('banners.fb_export', err);
  }
}
