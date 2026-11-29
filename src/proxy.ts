import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/** อายุการจดจำ session ฝั่งเบราว์เซอร์: 30 วัน */
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

/**
 * Proxy ทำหน้าที่ต่ออายุ session ของ Supabase ฝั่งเซิร์ฟเวอร์
 * (Server Component เขียน cookie ไม่ได้ ถ้าไม่มีชั้นนี้ access token จะหมดอายุแล้วเด้งออก)
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
          });

          response = NextResponse.next({ request });

          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, {
              ...options,
              maxAge: SESSION_MAX_AGE_SECONDS,
            });
          });
        },
      },
    }
  );

  // เรียก getUser เพื่อให้ token ถูกต่ออายุและเขียน cookie กลับ
  await supabase.auth.getUser();

  return response;
}

export const config = {
  matcher: ['/admin', '/admin/:path*', '/api/admin/:path*'],
};
