const SENSITIVE_KEY_PATTERN = /(password|passwd|secret|token|pin|salt|key|authorization|cookie)/i;
const REDACTED = '[redacted]';
const MAX_DEPTH = 4;

/** ตัด token/JWT ที่อาจหลุดมาในข้อความ error */
export function redactText(text: string): string {
  return text
    .replace(/(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, `$1${REDACTED}`)
    .replace(
      /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
      REDACTED
    );
}

/**
 * ทำข้อมูลให้ปลอดภัยก่อนเขียนลง log — ตรวจทุกชั้น (มีเพดานความลึกกัน object วนซ้ำ)
 * key ที่มีคำว่า password/secret/token/key/authorization/cookie ถูกแทนทั้งค่า
 * ค่าที่เป็น string จะถูกตรวจ pattern token/JWT ด้วย
 */
export function sanitizeForLog(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') {
    return redactText(value);
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  if (depth >= MAX_DEPTH) {
    return '[object]';
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForLog(item, depth + 1));
  }

  const input = value as Record<string, unknown>;
  const sanitized: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(input)) {
    sanitized[key] = SENSITIVE_KEY_PATTERN.test(key)
      ? REDACTED
      : sanitizeForLog(val, depth + 1);
  }

  return sanitized;
}

export function logServerError(
  context: string,
  error: unknown,
  extra?: Record<string, unknown>
): void {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error);

  const safeExtra = extra
    ? (sanitizeForLog(extra) as Record<string, unknown>)
    : {};

  console.error(
    JSON.stringify({
      ...safeExtra,
      level: 'error',
      context,
      message: redactText(message),
    })
  );
}
