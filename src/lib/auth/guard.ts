import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { AdminRole } from '@/types/database';

export const NO_STORE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, max-age=0',
};

export function jsonNoStore(
  body: unknown,
  init?: { status?: number; headers?: Record<string, string> }
) {
  return NextResponse.json(body, {
    status: init?.status ?? 200,
    headers: { ...NO_STORE_HEADERS, ...(init?.headers ?? {}) },
  });
}

type ServerSupabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export interface AdminUser {
  id: string;
  email?: string | null;
}

export interface AdminContext {
  supabase: ServerSupabase;
  user: AdminUser;
  role: AdminRole;
}

export type AdminGuardResult =
  | { ok: true; ctx: AdminContext }
  | { ok: false; response: NextResponse };

/** อายุ cache ของ role — ถอดสิทธิ์แล้วมีผลช้าสุด 60 วินาที (หลังบ้านมีผู้ใช้ 3 คน) */
const ROLE_CACHE_TTL_MS = 60_000;
const roleCache = new Map<string, { role: AdminRole; expiresAt: number }>();

function readCachedRole(userId: string): AdminRole | null {
  const hit = roleCache.get(userId);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    roleCache.delete(userId);
    return null;
  }
  return hit.role;
}

/**
 * หา user id โดยไม่ต้องยิง network ถ้าโปรเจกต์ใช้ asymmetric JWT key
 * (getClaims ตรวจลายเซ็นด้วย JWKS ที่ cache ไว้) — ถ้าใช้ไม่ได้ให้ fallback ไป getUser()
 * ซึ่งเป็น network call ไป Supabase Auth เหมือนเดิม
 *
 * `verifyRevocation` = true สำหรับ route ที่แตะข้อมูลสำคัญ: getClaims ไม่รู้ว่าผู้ใช้
 * ถูกลบ/แบนไปแล้ว จึงต้องถาม GoTrue ตรง ๆ
 */
async function resolveUser(
  supabase: ServerSupabase,
  verifyRevocation: boolean
): Promise<AdminUser | null> {
  if (!verifyRevocation) {
    try {
      const { data, error } = await supabase.auth.getClaims();
      const sub = data?.claims?.sub;
      if (!error && typeof sub === 'string' && sub) {
        return { id: sub, email: (data?.claims?.email as string | undefined) ?? null };
      }
    } catch {
      // getClaims ใช้ไม่ได้ (เช่นโปรเจกต์ยังใช้ symmetric secret) → fallback ด้านล่าง
    }
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;
  return { id: user.id, email: user.email ?? null };
}

export async function requireAdmin(options?: {
  ownerOnly?: boolean;
}): Promise<AdminGuardResult> {
  const supabase = await createSupabaseServerClient();
  const user = await resolveUser(supabase, Boolean(options?.ownerOnly));

  if (!user) {
    return {
      ok: false,
      response: jsonNoStore({ error: 'Unauthorized' }, { status: 401 }),
    };
  }

  const cachedRole = readCachedRole(user.id);

  let role: AdminRole;

  if (cachedRole) {
    role = cachedRole;
  } else {
    const { data: roleRow, error: roleError } = await supabase
      .from('admin_roles')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle();

    if (roleError) {
      return {
        ok: false,
        response: jsonNoStore(
          { error: 'ตรวจสอบสิทธิ์ไม่สำเร็จ' },
          { status: 500 }
        ),
      };
    }

    if (!roleRow) {
      return {
        ok: false,
        response: jsonNoStore(
          { error: 'ไม่มีสิทธิ์เข้าถึงหลังบ้าน' },
          { status: 403 }
        ),
      };
    }

    role = roleRow.role === 'owner' ? 'owner' : 'staff';
    roleCache.set(user.id, { role, expiresAt: Date.now() + ROLE_CACHE_TTL_MS });
  }

  if (options?.ownerOnly && role !== 'owner') {
    return {
      ok: false,
      response: jsonNoStore({ error: 'เฉพาะ Owner เท่านั้น' }, { status: 403 }),
    };
  }

  return { ok: true, ctx: { supabase, user, role } };
}
