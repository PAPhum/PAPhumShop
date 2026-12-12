import { NextRequest } from 'next/server';
import { revalidateTag } from 'next/cache';
import { AccountStatus } from '@/types/database';
import { jsonNoStore, requireAdmin } from '@/lib/auth/guard';
import { dbErrorResponse, serverErrorResponse } from '@/lib/api-error';
import {
  deleteR2Objects,
  isR2PublicUrl,
  normalizeR2ImageUrls,
  r2KeyFromPublicUrl,
  thumbnailKeyFor,
} from '@/lib/r2';

const VALID_STATUSES: AccountStatus[] = ['Available', 'SoldOut'];

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const auth = await requireAdmin({ ownerOnly: true });
    if (!auth.ok) return auth.response;

    const { supabase } = auth.ctx;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return jsonNoStore({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
    }

    const now = new Date().toISOString();

    if (body.quickStatusOnly === true) {
      if (!VALID_STATUSES.includes(body.status)) {
        return jsonNoStore({ error: 'สถานะไม่ถูกต้อง' }, { status: 400 });
      }

      const { error } = await supabase
        .from('accounts')
        .update({ status: body.status, updated_at: now })
        .eq('id', id);

      if (error) {
        return dbErrorResponse('accounts.id.quick_status', error, 400);
      }

      revalidateTag('accounts', { expire: 0 });
      return jsonNoStore({ ok: true });
    }

    const code = String(body.code ?? '').trim();
    if (!code) {
      return jsonNoStore({ error: 'กรุณาระบุรหัสไอดี' }, { status: 400 });
    }

    const nextMainUrl = body.main_image_url ? String(body.main_image_url).trim() : '';
    if (!nextMainUrl) {
      return jsonNoStore({ error: 'กรุณาอัปโหลดรูปป้ายหลักก่อนบันทึก' }, { status: 400 });
    }

    if (!isR2PublicUrl(nextMainUrl)) {
      return jsonNoStore(
        { error: 'รูปป้ายหลักต้องเป็นไฟล์บนพื้นที่จัดเก็บของร้านเท่านั้น' },
        { status: 400 }
      );
    }

    const { data: beforeRow } = await supabase
      .from('accounts')
      .select('main_image_url, gallery_urls, tags, price, status')
      .eq('id', id)
      .maybeSingle();

    const nextGalleryUrls = normalizeR2ImageUrls(
      body.gallery_urls ?? beforeRow?.gallery_urls ?? []
    );
    if (nextGalleryUrls === null) {
      return jsonNoStore(
        { error: 'รูปในแกลเลอรีต้องเป็นไฟล์บนพื้นที่จัดเก็บของร้าน (ไม่เกิน 20 รูป)' },
        { status: 400 }
      );
    }

    // ห้ามเดาสถานะ: PATCH ที่ไม่ส่ง status ต้องไม่เปลี่ยนขายแล้วกลับเป็นพร้อมขาย
    if (!VALID_STATUSES.includes(body.status)) {
      return jsonNoStore({ error: 'สถานะไม่ถูกต้อง' }, { status: 400 });
    }
    const status = body.status as AccountStatus;

    const priceNum = Number(body.price);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      return jsonNoStore({ error: 'ราคาไม่ถูกต้อง' }, { status: 400 });
    }

    const updateData = {
      code,
      status,
      price: priceNum,
      min_down_weekly: Math.max(0, Math.trunc(Number(body.min_down_weekly) || 0)),
      min_down_monthly: Math.max(0, Math.trunc(Number(body.min_down_monthly) || 0)),
      interest_free_weeks: Math.max(0, Math.trunc(Number(body.interest_free_weeks) || 0)),
      interest_free_months: Math.max(0, Math.trunc(Number(body.interest_free_months) || 0)),
      tags: Array.isArray(body.tags) ? body.tags : (beforeRow?.tags ?? []),
      description: body.description ? String(body.description) : null,
      main_image_url: nextMainUrl,
      gallery_urls: nextGalleryUrls,
      updated_at: now,
    };

    const { error: updateError } = await supabase
      .from('accounts')
      .update(updateData)
      .eq('id', id);

    if (updateError) {
      return dbErrorResponse('accounts.id.update', updateError, 400);
    }

    if (beforeRow) {
      const keepUrls = new Set<string>([nextMainUrl, ...nextGalleryUrls]);
      const oldUrls = [
        ...(beforeRow.main_image_url ? [String(beforeRow.main_image_url)] : []),
        ...(Array.isArray(beforeRow.gallery_urls)
          ? beforeRow.gallery_urls.map((u) => String(u))
          : []),
      ];
      const orphanKeys = new Set<string>();
      for (const oldUrl of oldUrls) {
        if (!keepUrls.has(oldUrl)) {
          const key = r2KeyFromPublicUrl(oldUrl);
          if (key) {
            orphanKeys.add(key);
            const thumbKey = thumbnailKeyFor(key);
            if (thumbKey) orphanKeys.add(thumbKey);
          }
        }
      }
      if (orphanKeys.size > 0) {
        try {
          await deleteR2Objects([...orphanKeys]);
        } catch {
          // ไฟล์กำพร้าไม่ควรทำให้การบันทึกข้อมูลล้มเหลว
        }
      }
    }

    revalidateTag('accounts', { expire: 0 });
    return jsonNoStore({ ok: true });
  } catch (err) {
    return serverErrorResponse('accounts.id.patch', err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const auth = await requireAdmin({ ownerOnly: true });
    if (!auth.ok) return auth.response;

    const { supabase } = auth.ctx;

    const { data: existing } = await supabase
      .from('accounts')
      .select('main_image_url, gallery_urls')
      .eq('id', id)
      .maybeSingle();

    const { error: deleteError } = await supabase
      .from('accounts')
      .delete()
      .eq('id', id);

    if (deleteError) {
      return dbErrorResponse('accounts.id.delete', deleteError, 400);
    }

    if (existing) {
      const keys = new Set<string>();
      const mainKey = r2KeyFromPublicUrl(existing.main_image_url);
      if (mainKey) {
        keys.add(mainKey);
        const thumbKey = thumbnailKeyFor(mainKey);
        if (thumbKey) keys.add(thumbKey);
      }

      if (Array.isArray(existing.gallery_urls)) {
        for (const url of existing.gallery_urls) {
          const k = r2KeyFromPublicUrl(String(url));
          if (k) {
            keys.add(k);
            const thumbKey = thumbnailKeyFor(k);
            if (thumbKey) keys.add(thumbKey);
          }
        }
      }

      if (keys.size > 0) {
        try {
          await deleteR2Objects([...keys]);
        } catch {
          // แถวถูกลบไปแล้ว — อย่าตอบ 500 จากปัญหา R2 ชั่วคราว
        }
      }
    }

    revalidateTag('accounts', { expire: 0 });
    return jsonNoStore({ ok: true });
  } catch (err) {
    return serverErrorResponse('accounts.id.delete', err);
  }
}