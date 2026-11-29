import { NextRequest } from 'next/server';
import { revalidateTag } from 'next/cache';
import { jsonNoStore, requireAdmin } from '@/lib/auth/guard';
import { dbErrorResponse, serverErrorResponse } from '@/lib/api-error';
import { isR2PublicUrl } from '@/lib/r2';

function makeSlug(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9ก-๙@_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || `cat-${Date.now()}`;
}

/** คืนค่า null หากไม่มีค่า, undefined หาก URL ไม่ผ่านการตรวจ */
function parseLogoUrl(value: unknown): string | null | undefined {
  const raw = value ? String(value).trim() : '';
  if (!raw) return null;
  return isR2PublicUrl(raw) ? raw : undefined;
}

export async function GET() {
  try {
    return await listCategories();
  } catch (err) {
    return serverErrorResponse('banner_categories.get', err);
  }
}

async function listCategories() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { supabase } = auth.ctx;

  const { data: categories, error } = await supabase
    .from('banner_categories')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    return dbErrorResponse('banner_categories.list', error, 500);
  }

  const enriched = await Promise.all(
    (categories ?? []).map(async (cat) => {
      const [totalRes, pinnedRes] = await Promise.all([
        supabase
          .from('banners')
          .select('id', { count: 'exact', head: true })
          .contains('category_ids', [cat.id]),
        supabase
          .from('banners')
          .select('id', { count: 'exact', head: true })
          .contains('category_ids', [cat.id])
          .contains('pinned_category_ids', [cat.id]),
      ]);

      return {
        ...cat,
        total_count: totalRes.count ?? 0,
        pinned_count: pinnedRes.count ?? 0,
      };
    })
  );

  return jsonNoStore({ categories: enriched });
}

export async function POST(req: NextRequest) {
  try {
    return await createCategory(req);
  } catch (err) {
    return serverErrorResponse('banner_categories.post', err);
  }
}

async function createCategory(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { supabase } = auth.ctx;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return jsonNoStore({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  }

  const name = String(body.name ?? '').trim();
  if (!name) {
    return jsonNoStore({ error: 'กรุณาระบุชื่อหมวดหมู่' }, { status: 400 });
  }

  const logoUrl = parseLogoUrl(body.logo_url);
  if (logoUrl === undefined) {
    return jsonNoStore(
      { error: 'โลโก้ต้องเป็นไฟล์บนพื้นที่จัดเก็บของร้านเท่านั้น' },
      { status: 400 }
    );
  }

  const { data: maxRow } = await supabase
    .from('banner_categories')
    .select('sort_order')
    .eq('hide_preview', false)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextOrder = (maxRow?.sort_order ?? 0) + 1;

  const { data: created, error } = await supabase
    .from('banner_categories')
    .insert({
      name,
      slug: makeSlug(name),
      description: body.description ? String(body.description).trim() : null,
      logo_url: logoUrl,
      sort_order: nextOrder,
      hide_preview: Boolean(body.hide_preview),
    })
    .select('*')
    .single();

  if (error) {
    return dbErrorResponse('banner_categories.insert', error, 400);
  }

  revalidateTag('categories', { expire: 0 });
  revalidateTag('banners', { expire: 0 });
  return jsonNoStore({ category: created });
}

export async function PATCH(req: NextRequest) {
  try {
    return await updateCategory(req);
  } catch (err) {
    return serverErrorResponse('banner_categories.patch', err);
  }
}

async function updateCategory(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { supabase } = auth.ctx;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return jsonNoStore({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  }

  if (body.action === 'reorder' && Array.isArray(body.orderedIds)) {
    const ids: string[] = body.orderedIds
      .slice(0, 200)
      .map((value: unknown) => String(value));
    await Promise.all(
      ids.map((id, idx) =>
        supabase
          .from('banner_categories')
          .update({ sort_order: idx + 1 })
          .eq('id', id)
      )
    );
    revalidateTag('categories', { expire: 0 });
    revalidateTag('banners', { expire: 0 });
    return jsonNoStore({ ok: true });
  }

  const id = String(body.id ?? '').trim();
  const name = String(body.name ?? '').trim();
  if (!id || !name) {
    return jsonNoStore({ error: 'ข้อมูลไม่ครบถ้วน' }, { status: 400 });
  }

  const logoUrl = parseLogoUrl(body.logo_url);
  if (logoUrl === undefined) {
    return jsonNoStore(
      { error: 'โลโก้ต้องเป็นไฟล์บนพื้นที่จัดเก็บของร้านเท่านั้น' },
      { status: 400 }
    );
  }

  const updatePayload: Record<string, unknown> = {
    name,
    description: body.description ? String(body.description).trim() : null,
    logo_url: logoUrl,
  };

  if (typeof body.hide_preview === 'boolean') {
    updatePayload.hide_preview = body.hide_preview;
  }

  const { data: updated, error } = await supabase
    .from('banner_categories')
    .update(updatePayload)
    .eq('id', id)
    .select('*')
    .single();

  if (error) {
    return dbErrorResponse('banner_categories.update', error, 400);
  }

  revalidateTag('categories', { expire: 0 });
  revalidateTag('banners', { expire: 0 });
  return jsonNoStore({ category: updated });
}

export async function DELETE(req: NextRequest) {
  try {
    return await deleteCategory(req);
  } catch (err) {
    return serverErrorResponse('banner_categories.delete', err);
  }
}

async function deleteCategory(req: NextRequest) {
  const auth = await requireAdmin({ ownerOnly: true });
  if (!auth.ok) return auth.response;

  const { supabase } = auth.ctx;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) {
    return jsonNoStore({ error: 'Missing id' }, { status: 400 });
  }

  // ตัดหมวดหมู่ออกจากผลงานก่อน เพื่อไม่ให้เหลือ id ที่ไม่มีอยู่จริงใน category_ids
  const { data: affected } = await supabase
    .from('banners')
    .select('id, category_id, category_ids, pinned_category_ids, pin_orders')
    .contains('category_ids', [id]);

  if (affected && affected.length > 0) {
    await Promise.all(
      affected.map((row) => {
        const nextCategoryIds = (row.category_ids ?? []).filter(
          (catId: string) => catId !== id
        );
        const nextPinned = (row.pinned_category_ids ?? []).filter(
          (catId: string) => catId !== id
        );
        const nextPinOrders: Record<string, number> = {
          ...((row.pin_orders ?? {}) as Record<string, number>),
        };
        delete nextPinOrders[id];

        return supabase
          .from('banners')
          .update({
            category_ids: nextCategoryIds,
            category_id:
              row.category_id === id ? nextCategoryIds[0] ?? null : row.category_id,
            pinned_category_ids: nextPinned,
            pin_orders: nextPinOrders,
            is_pinned: nextPinned.length > 0,
          })
          .eq('id', row.id);
      })
    );
  }

  const { error } = await supabase
    .from('banner_categories')
    .delete()
    .eq('id', id);

  if (error) {
    return dbErrorResponse('banner_categories.delete', error, 400);
  }

  revalidateTag('categories', { expire: 0 });
  revalidateTag('banners', { expire: 0 });
  return jsonNoStore({ ok: true });
}