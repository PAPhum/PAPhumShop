import { NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { jsonNoStore, requireAdmin } from '@/lib/auth/guard';
import { dbErrorResponse, serverErrorResponse } from '@/lib/api-error';

interface VisitorStats {
  today: number;
  last7Days: number;
  total30Days: number;
}

/**
 * สถิติ 3 ตัวเดิมคำนวณใหม่ทุกครั้งที่เปลี่ยนหน้า (3 count: exact ต่อการคลิก 1 ครั้ง)
 * ตอนนี้จำไว้ 60 วินาที — ตัวเลขช้าได้ไม่เกิน 1 นาที
 */
const STATS_TTL_MS = 60_000;
let statsCache: { at: number; data: VisitorStats } | null = null;

async function getVisitorStats(
  supabase: SupabaseClient,
  startOfTodayBangkok: string,
  sevenDaysAgo: string
): Promise<VisitorStats> {
  if (statsCache && Date.now() - statsCache.at < STATS_TTL_MS) {
    return statsCache.data;
  }

  const [todayRes, weekRes, totalRes] = await Promise.all([
    supabase
      .from('visitor_logs')
      .select('id', { count: 'estimated', head: true })
      .gte('visited_at', startOfTodayBangkok),
    supabase
      .from('visitor_logs')
      .select('id', { count: 'estimated', head: true })
      .gte('visited_at', sevenDaysAgo),
    supabase
      .from('visitor_logs')
      .select('id', { count: 'estimated', head: true }),
  ]);

  const data: VisitorStats = {
    today: todayRes.count ?? 0,
    last7Days: weekRes.count ?? 0,
    total30Days: totalRes.count ?? 0,
  };

  statsCache = { at: Date.now(), data };
  return data;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdmin({ ownerOnly: true });
    if (!auth.ok) return auth.response;

    const { supabase } = auth.ctx;
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const pageSize = 25;
    const query = (searchParams.get('q') ?? '').trim();
    // คำนวณเวลาเริ่มวันของไทย (UTC+7)
    const now = new Date();
    const bangkokNow = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const startOfTodayBangkok = new Date(
      Date.UTC(
        bangkokNow.getUTCFullYear(),
        bangkokNow.getUTCMonth(),
        bangkokNow.getUTCDate(),
        0,
        0,
        0
      ) -
        7 * 60 * 60 * 1000
    ).toISOString();

    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

    let listQuery = supabase
      .from('visitor_logs')
      .select('*', { count: 'exact' })
      .order('visited_at', { ascending: false });

    if (query) {
      const safe = query.replace(/[\\%_,()]/g, '');
      if (safe) {
        listQuery = listQuery.or(
          `ip_address.ilike.%${safe}%,device_model.ilike.%${safe}%,browser_name.ilike.%${safe}%,path.ilike.%${safe}%,location.ilike.%${safe}%`
        );
      }
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const stats = await getVisitorStats(supabase, startOfTodayBangkok, sevenDaysAgo);
    const listRes = await listQuery.range(from, to);

    if (listRes.error) {
      return dbErrorResponse('visitor_logs.list', listRes.error, 500);
    }

    return jsonNoStore({
      stats,
      logs: listRes.data ?? [],
      totalFiltered: listRes.count ?? 0,
      page,
      pageSize,
    });
  } catch (err) {
    return serverErrorResponse('visitor_logs.get', err);
  }
}

export async function DELETE() {
  try {
    const auth = await requireAdmin({ ownerOnly: true });
    if (!auth.ok) return auth.response;

    const { supabase } = auth.ctx;
    const { error } = await supabase
      .from('visitor_logs')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000');

    if (error) {
      return dbErrorResponse('visitor_logs.clear', error, 400);
    }

    // ล้างสถิติที่แคชไว้ ไม่งั้นตัวเลขบนการ์ดค้างอยู่ 60 วินาทีหลังล้างข้อมูล
    statsCache = null;

    return jsonNoStore({ ok: true });
  } catch (err) {
    return serverErrorResponse('visitor_logs.delete', err);
  }
}