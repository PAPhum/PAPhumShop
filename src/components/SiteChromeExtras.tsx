'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  MessageCircle,
  ShieldCheck,
  UserCheck,
  ArrowUpRight,
  Gamepad2,
  Image as ImageIcon,
} from 'lucide-react';

const FACEBOOK_PROFILE_URL = 'https://www.facebook.com/phurinat.preedasuriyachai';
const FACEBOOK_CREDIT_URL = 'https://www.facebook.com/share/1Gn515Xq7N/';
const FACEBOOK_MIDDLEMAN_MAY_URL =
  'https://www.facebook.com/profile.php?id=61594199001325&locale=th_TH';

export default function SiteChromeExtras() {
  const pathname = usePathname() || '/store';
  const isAdminRoute = pathname.startsWith('/admin');
  const isDeliverRoute = pathname.startsWith('/deliver');

  const footerRef = useRef<HTMLElement | null>(null);
  const [hideFloatingCta, setHideFloatingCta] = useState(false);

  useEffect(() => {
    if (isAdminRoute || isDeliverRoute) return;
    const footerEl = footerRef.current;
    if (!footerEl) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setHideFloatingCta(entry.isIntersecting);
      },
      {
        root: null,
        threshold: 0.05,
      }
    );

    observer.observe(footerEl);
    return () => observer.disconnect();
  }, [isAdminRoute, isDeliverRoute, pathname]);

  if (isAdminRoute || isDeliverRoute) {
    return null;
  }

  return (
    <>
      {/* ปุ่มลอยมุมขวาล่าง (สไลด์หลบออกทางขวาเมื่อเลื่อนถึง Footer) */}
      <a
        href={FACEBOOK_PROFILE_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="ติดต่อ Facebook ร้าน PAPhum"
        aria-hidden={hideFloatingCta}
        tabIndex={hideFloatingCta ? -1 : 0}
        className={`fixed bottom-20 right-5 z-40 inline-flex h-11 items-center gap-2 rounded-full border border-[#93C5FD]/40 bg-[#12141C]/90 px-4 text-xs font-semibold text-[#F1F5F9] shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-md transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 hover:border-[#93C5FD] hover:bg-[#191D29] hover:text-[#93C5FD] ${
          hideFloatingCta
            ? 'pointer-events-none translate-x-[135%] opacity-0'
            : 'translate-x-0 opacity-100'
        }`}
      >
        <MessageCircle className="h-4 w-4 text-[#93C5FD]" />
        <span>ติดต่อเฟสร้าน</span>
      </a>

      {/* แถบ Footer ด้านล่างสุด */}
      <footer
        ref={footerRef}
        className="mt-auto border-t border-white/[0.08] bg-[#08090D]/80 backdrop-blur-xl"
      >
        <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <img
                src="/me.webp"
            width={200}
            height={200}
                alt="PAPhum"
                className="h-9 w-9 shrink-0 rounded-xl border border-[#93C5FD]/40 object-cover object-top"
              />
              <div>
                <span className="block text-sm font-bold tracking-tight text-[#F1F5F9]">
                  PAPhum
                </span>
                <a
                  href={FACEBOOK_PROFILE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#93C5FD] transition-colors hover:underline"
                >
                  <span>FB: Phurinat Preedasuriyachai (ภูมิ)</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            <p className="text-xs text-zinc-400">
              ร้านซื้อ-ขายไอดีเกม RoV ผ่อนได้ และบริการออกแบบตัดรูปป้ายสกินครบวงจร
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-zinc-400">
              <Link
                href="/store"
                className="inline-flex items-center gap-1 transition-colors hover:text-[#93C5FD]"
              >
                <Gamepad2 className="h-3.5 w-3.5" />
                <span>ซื้อ-ขายไอดี</span>
              </Link>
              <span className="text-zinc-700">|</span>
              <Link
                href="/banners"
                className="inline-flex items-center gap-1 transition-colors hover:text-[#93C5FD]"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>ตัวอย่างงานตัดป้าย</span>
              </Link>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={FACEBOOK_MIDDLEMAN_MAY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#12141C] px-4 py-2 text-xs font-semibold text-zinc-200 transition-all active:scale-95 hover:border-[#93C5FD]/45 hover:text-[#93C5FD]"
            >
              <UserCheck className="h-3.5 w-3.5 text-[#93C5FD]" />
              <span>ผ่านกลาง@เมย์ได้</span>
              <ArrowUpRight className="h-3.5 w-3.5 opacity-70" />
            </a>

            <a
              href={FACEBOOK_CREDIT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#12141C] px-4 py-2 text-xs font-semibold text-zinc-200 transition-all active:scale-95 hover:border-[#93C5FD]/45 hover:text-[#93C5FD]"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#93C5FD]" />
              <span>เช็คเครดิต (ปกเฟส)</span>
              <ArrowUpRight className="h-3.5 w-3.5 opacity-70" />
            </a>

            <a
              href={FACEBOOK_PROFILE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#F1F5F9] px-4 py-2 text-xs font-semibold text-[#08090D] shadow-[0_2px_14px_rgba(241,245,249,0.2)] transition-all active:scale-95 hover:bg-white"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>Facebook ร้าน</span>
              <ArrowUpRight className="h-3.5 w-3.5 opacity-75" />
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}