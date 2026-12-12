import type { Metadata } from 'next';
import { Suspense } from 'react';
import { getCachedStoreAccounts } from '@/lib/public-data';
import AccountCatalogClient from '@/components/AccountCatalogClient';

export const metadata: Metadata = {
  title: 'ไอดีเกมพร้อมขาย | PAPhum',
  description:
    'รวมไอดี RoV พร้อมขาย ผ่อนรายสัปดาห์หรือรายเดือน ผ่านกลางได้ ดูราคาและยอดดาวน์ได้ทันที',
  alternates: { canonical: '/store' },
};

async function StoreAccountsList() {
  const accounts = await getCachedStoreAccounts();
  return <AccountCatalogClient accounts={accounts} />;
}

export default function StorePage() {
  return (
    <div className="space-y-5">
      <header className="space-y-1.5">
        <h1 className="text-lg font-bold tracking-tight text-[#F1F5F9] sm:text-xl">
          ไอดีเกมพร้อมขาย
        </h1>
        <p className="text-xs text-zinc-400 sm:text-sm">
          เลือกไอดีที่ต้องการ ผ่อนรายสัปดาห์หรือรายเดือน ผ่านกลางได้
        </p>
      </header>

      <Suspense
        fallback={
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={`store-skel-${i}`}
                className="aspect-[4/5] animate-pulse rounded-2xl border border-white/[0.06] bg-[#111216]"
              />
            ))}
          </div>
        }
      >
        <StoreAccountsList />
      </Suspense>
    </div>
  );
}
