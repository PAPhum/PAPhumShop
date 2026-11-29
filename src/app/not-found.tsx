import Link from 'next/link';
import { SearchX, ArrowLeft } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md pt-10">
      <div className="frost-card space-y-4 rounded-2xl p-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.12] bg-[#0D0F14] text-[#93C5FD]">
          <SearchX className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h1 className="text-base font-bold text-[#F1F5F9]">ไม่พบหน้าที่ต้องการ</h1>
          <p className="text-xs leading-relaxed text-zinc-400">
            ลิงก์อาจถูกเปลี่ยนหรือข้อมูลถูกลบไปแล้ว
          </p>
        </div>
        <Link
          href="/store"
          className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#0D0F14] px-4 py-2 text-xs font-semibold text-zinc-200 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>กลับหน้ารวมไอดี</span>
        </Link>
      </div>
    </div>
  );
}
