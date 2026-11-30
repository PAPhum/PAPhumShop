import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getBannerCountsByCategory,
  withCategoryCounts,
} from '../../src/lib/banner-counts';

interface BannerRow {
  id: string;
  category_ids: string[];
  pinned_category_ids: string[];
}

/**
 * client ปลอมที่เลียนแบบ PostgREST: select().order().range() คืนข้อมูลทีละหน้า
 * พร้อมบันทึกว่าเรียกกี่ครั้ง (ต้องเป็น 1 ครั้งต่อหน้า ไม่ใช่ 1 ครั้งต่อหมวด)
 */
function makeClient(rows: BannerRow[], maxRows = Number.POSITIVE_INFINITY) {
  const rangeCalls: number[] = [];

  const client = {
    from() {
      return {
        select() {
          return {
            order() {
              return {
                async range(from: number, to: number) {
                  rangeCalls.push(from);
                  const end = Math.min(to + 1, from + maxRows);
                  return { data: rows.slice(from, end), error: null };
                },
              };
            },
          };
        },
      };
    },
  };

  return { client: client as unknown as SupabaseClient, rangeCalls };
}

function makeRows(count: number, categoryId: string, pinnedEvery = 0) {
  return Array.from({ length: count }, (_, i) => ({
    id: `banner-${i}`,
    category_ids: [categoryId],
    pinned_category_ids: pinnedEvery > 0 && i % pinnedEvery === 0 ? [categoryId] : [],
  }));
}

describe('getBannerCountsByCategory', () => {
  it('counts totals and pinned per category from a single paginated scan', async () => {
    const rows = makeRows(140, 'cat-a', 2);
    const { client, rangeCalls } = makeClient(rows);

    const counts = await getBannerCountsByCategory(client, ['cat-a']);

    expect(counts.get('cat-a')).toEqual({ total_count: 140, pinned_count: 70 });
    // หน้าสุดท้ายจะมีการยิง probe เพิ่ม 1 ครั้งเพื่อยืนยันว่าไม่มีข้อมูลเหลือ
    expect(rangeCalls).toEqual([0, 140]);
  });

  it('pages through more than 1000 rows instead of stopping early', async () => {
    const rows = makeRows(1450, 'cat-b', 5);
    const { client, rangeCalls } = makeClient(rows);

    const counts = await getBannerCountsByCategory(client, ['cat-b']);

    expect(counts.get('cat-b')?.total_count).toBe(1450);
    expect(counts.get('cat-b')?.pinned_count).toBe(290);
    expect(rangeCalls).toEqual([0, 1000, 1450]);
  });

  it('keeps scanning when the server returns fewer rows than requested (max-rows)', async () => {
    // จำลอง PostgREST ที่ตั้ง db-max-rows ไว้ 500 แม้จะขอ 1000
    const rows = makeRows(1200, 'cat-c');
    const { client, rangeCalls } = makeClient(rows, 500);

    const counts = await getBannerCountsByCategory(client, ['cat-c']);

    expect(counts.get('cat-c')?.total_count).toBe(1200);
    expect(rangeCalls.length).toBeGreaterThan(2);
  });

  it('ignores categories that are not requested and rows with no categories', async () => {
    const rows: BannerRow[] = [
      { id: '1', category_ids: ['cat-a'], pinned_category_ids: [] },
      { id: '2', category_ids: [], pinned_category_ids: [] },
      { id: '3', category_ids: ['cat-z'], pinned_category_ids: ['cat-z'] },
    ];
    const { client } = makeClient(rows);

    const counts = await getBannerCountsByCategory(client, ['cat-a', 'cat-empty']);

    expect(counts.get('cat-a')).toEqual({ total_count: 1, pinned_count: 0 });
    expect(counts.get('cat-empty')).toEqual({ total_count: 0, pinned_count: 0 });
    expect(counts.has('cat-z')).toBe(false);
  });

  it('counts a row once even if it lists the same category twice', async () => {
    const rows: BannerRow[] = [
      { id: '1', category_ids: ['cat-a', 'cat-a'], pinned_category_ids: ['cat-a'] },
    ];
    const { client } = makeClient(rows);

    const counts = await getBannerCountsByCategory(client, ['cat-a']);

    expect(counts.get('cat-a')).toEqual({ total_count: 1, pinned_count: 1 });
  });

  it('does not hit the database when no categories are requested', async () => {
    const { client, rangeCalls } = makeClient([]);

    const counts = await getBannerCountsByCategory(client, []);

    expect(counts.size).toBe(0);
    expect(rangeCalls).toEqual([]);
  });

  it('merges counts onto category rows', () => {
    const merged = withCategoryCounts(
      [{ id: 'cat-a', name: 'A' }],
      new Map([['cat-a', { total_count: 3, pinned_count: 1 }]])
    );

    expect(merged).toEqual([
      { id: 'cat-a', name: 'A', total_count: 3, pinned_count: 1 },
    ]);
  });
});
