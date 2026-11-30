import type { SupabaseClient } from '@supabase/supabase-js';

export interface CategoryCount {
  total_count: number;
  pinned_count: number;
}

const PAGE_SIZE = 1000;

/**
 * นับจำนวนผลงานต่อหมวดหมู่ด้วยการดึงครั้งเดียว (แบบแบ่งหน้าให้ครบ)
 * แทนการยิง `count: exact` 2 ครั้งต่อ 1 หมวด ซึ่งเป็น 1 + 2N query
 *
 * ความหมายเดิม: นับทุกแถวในหมวด ไม่กรอง is_public
 * และ pinned = แถวที่อยู่ในหมวดนั้นและถูกปักหมุดในหมวดนั้นด้วย
 */
export async function getBannerCountsByCategory(
  supabase: SupabaseClient,
  categoryIds: string[]
): Promise<Map<string, CategoryCount>> {
  const counts = new Map<string, CategoryCount>();
  for (const id of categoryIds) {
    counts.set(id, { total_count: 0, pinned_count: 0 });
  }
  if (categoryIds.length === 0) return counts;

  let from = 0;

  for (;;) {
    const { data, error } = await supabase
      .from('banners')
      .select('category_ids, pinned_category_ids')
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;

    const rows = data ?? [];

    for (const row of rows) {
      const record = row as { category_ids?: unknown; pinned_category_ids?: unknown };
      const categories = Array.isArray(record.category_ids) ? record.category_ids : [];
      const pinnedCategories = Array.isArray(record.pinned_category_ids)
        ? record.pinned_category_ids.map((v) => String(v))
        : [];

      const rowCategories = new Set(categories.map((value) => String(value)));

      for (const key of rowCategories) {
        const entry = counts.get(key);
        if (!entry) continue;
        entry.total_count += 1;
        if (pinnedCategories.includes(key)) entry.pinned_count += 1;
      }
    }

    if (rows.length === 0) break;
    from += rows.length;
  }

  return counts;
}

export function withCategoryCounts<T extends { id: string }>(
  categories: T[],
  counts: Map<string, CategoryCount>
): (T & CategoryCount)[] {
  return categories.map((cat) => {
    const entry = counts.get(cat.id);
    return {
      ...cat,
      total_count: entry?.total_count ?? 0,
      pinned_count: entry?.pinned_count ?? 0,
    };
  });
}
