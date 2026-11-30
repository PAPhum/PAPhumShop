'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertCircle, RotateCcw } from 'lucide-react';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // เก็บไว้ให้เห็นใน console ฝั่งเซิร์ฟเวอร์เท่านั้น ไม่ส่งข้อมูลลับออกไป
    void error.digest;
  }, [error]);

  return (
    <div className="mx-auto max-w-md pt-10">
      <div className="frost-card space-y-4 rounded-2xl p-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/10 text-red-400">
          <AlertCircle className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h1 className="text-base font-bold text-[#F1F5F9]">โหลดข้อมูลไม่สำเร็จ</h1>
          <p className="text-xs leading-relaxed text-zinc-400">
            ระบบดึงข้อมูลไม่สำเร็จชั่วคราว ลองอีกครั้งได้เลย
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#F1F5F9] px-4 py-2 text-xs font-semibold text-[#090B10] active:scale-95 hover:bg-white"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>ลองอีกครั้ง</span>
          </button>
          <Link
            href="/store"
            className="inline-flex items-center justify-center rounded-full border border-white/[0.12] px-4 py-2 text-xs font-semibold text-zinc-200 hover:text-white"
          >
            กลับหน้ารวมไอดี
          </Link>
        </div>
      </div>
    </div>
  );
}
