interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 5_000;

function sweep(now: number) {
  if (buckets.size < MAX_BUCKETS) return;

  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }

  // ถ้ายังเต็มอยู่ ให้ไล่ลบตัวเก่าสุดออก เพื่อไม่ให้หน่วยความจำโตไม่จำกัด
  while (buckets.size >= MAX_BUCKETS) {
    const oldest = buckets.keys().next();
    if (oldest.done) break;
    buckets.delete(oldest.value);
  }
}

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfter: number;
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  sweep(now);

  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: Math.max(0, limit - 1), retryAfter: 0 };
  }

  if (existing.count >= limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return { ok: true, remaining: Math.max(0, limit - existing.count), retryAfter: 0 };
}

const IP_PATTERN = /^[0-9a-fA-F.:]{3,45}$/;

function normalizeIp(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim();
  if (!value || value.length > 45 || !IP_PATTERN.test(value)) return null;
  return value;
}

/**
 * IP ของผู้เรียก — ใช้ค่าที่ proxy ใส่ให้ก่อน (x-real-ip) และถอยไปใช้ hop ขวาสุด
 * ของ x-forwarded-for เพราะ hop ซ้ายสุดเป็นค่าที่ client ปลอมมาได้
 */
export function getClientIp(req: Request): string {
  const realIp = normalizeIp(req.headers.get('x-real-ip'));
  if (realIp) return realIp;

  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const hops = forwarded.split(',').map((hop) => hop.trim()).filter(Boolean);
    for (let i = hops.length - 1; i >= 0; i -= 1) {
      const ip = normalizeIp(hops[i]);
      if (ip) return ip;
    }
  }

  return 'unknown';
}
