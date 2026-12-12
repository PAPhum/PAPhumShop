'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import R2Image from '@/components/R2Image';
import {
  ArrowLeft,
  Calculator,
  Copy,
  Check,
  Images,
  ShieldCheck,
  PackageX,
} from 'lucide-react';
import { AccountPublic, InstallmentSettings } from '@/types/database';
import {
  calculateInstallmentPlan,
  getDefaultInstallmentMode,
} from '@/lib/installment';
import { resolveInstallmentRates } from '@/lib/installment-config';
import ImageLightbox from './ImageLightbox';

interface AccountDetailClientProps {
  account: AccountPublic;
  settings?: InstallmentSettings;
}

const HIDDEN_PLAN_TAGS = new Set(['ผ่อนรายสัปดาห์', 'ผ่อนรายเดือน']);

function resolveAccountPlanMode(
  tags: string[] | undefined,
  price: number
): 'weekly' | 'monthly' {
  const normalized = (tags ?? []).map((t) => t.trim());
  if (normalized.includes('ผ่อนรายเดือน')) return 'monthly';
  if (normalized.includes('ผ่อนรายสัปดาห์')) return 'weekly';
  return getDefaultInstallmentMode(price);
}

/** ทางสำรองสำหรับเบราว์เซอร์ที่ไม่มี navigator.clipboard (in-app browser / http) */
function copyTextFallback(text: string): boolean {
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.top = '-9999px';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export default function AccountDetailClient({
  account,
  settings,
}: AccountDetailClientProps) {
  const allImages = useMemo(() => {
    const list: string[] = [];
    if (account.main_image_url) list.push(account.main_image_url);
    for (const img of account.gallery_urls ?? []) {
      if (img && !list.includes(img)) list.push(img);
    }
    return list;
  }, [account]);

  const displayTags = useMemo(
    () => (account.tags ?? []).filter((t) => !HIDDEN_PLAN_TAGS.has(t.trim())),
    [account.tags]
  );

  const rates = useMemo(() => resolveInstallmentRates(settings), [settings]);

  const planType = resolveAccountPlanMode(account.tags, account.price);

  const minDown =
    planType === 'weekly'
      ? account.min_down_weekly
      : account.min_down_monthly;

  const freePeriods =
    planType === 'weekly'
      ? account.interest_free_weeks
      : account.interest_free_months;

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  // เก็บเป็น string เพื่อให้ลบ/แก้ตัวเลขในช่องได้จริง (controlled number ทำให้ลบไม่ได้)
  const [downPaymentInput, setDownPaymentInput] = useState<string>(() =>
    String(Math.min(minDown, account.price))
  );
  const [periodInput, setPeriodInput] = useState<string>(() =>
    String(Math.max(1, freePeriods || (planType === 'weekly' ? 4 : 2)))
  );
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>(
    'idle'
  );

  const canCalculate = Number.isFinite(account.price) && account.price > 0;

  const calculation = useMemo(() => {
    if (!canCalculate) return null;

    const minDownPayment = Math.max(0, Math.min(minDown, account.price));
    const parsedDown = Number(downPaymentInput.trim());
    const safeDown = Math.min(
      account.price,
      Math.max(
        minDownPayment,
        Number.isFinite(parsedDown) && parsedDown > 0 ? parsedDown : minDownPayment
      )
    );
    const parsedPeriods = Number.parseInt(periodInput, 10);
    const periods = Math.min(
      24,
      Math.max(1, Number.isFinite(parsedPeriods) ? parsedPeriods : 1)
    );

    try {
      return calculateInstallmentPlan({
        price: account.price,
        downPayment: safeDown,
        minDownPayment,
        mode: planType,
        periods,
        interestFreePeriods: Number.isFinite(freePeriods) ? freePeriods : 0,
        weeklyRate: rates.weeklyRate,
        monthlyRate: rates.monthlyRate,
      });
    } catch {
      return null;
    }
  }, [
    canCalculate,
    account.price,
    minDown,
    downPaymentInput,
    periodInput,
    freePeriods,
    planType,
    rates,
  ]);

  const unitLabel = planType === 'weekly' ? 'สัปดาห์' : 'เดือน';

  const quoteText = calculation
    ? [
        `สนใจไอดี ${account.code}`,
        `ราคา: ${account.price.toLocaleString('en-US')} บาท`,
        `ผ่อนราย${unitLabel} (ดาวน์ ${calculation.downPayment.toLocaleString('en-US')} / ${calculation.periods} ${unitLabel})`,
        `งวดละ ${calculation.amountPerPeriod.toLocaleString('en-US')} บาท`,
      ].join('\n')
    : '';

  const handleCopyInquiry = async () => {
    if (!calculation) return;

    const text = quoteText;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else if (!copyTextFallback(text)) {
        throw new Error('clipboard unavailable');
      }
      setCopyStatus('copied');
      window.setTimeout(() => setCopyStatus('idle'), 2500);
    } catch {
      setCopyStatus('failed');
    }
  };

  return (
    <>
      <div className="space-y-6 animate-panel-in">
        <div className="flex items-center justify-between">
          <Link
            href="/store"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#12141C] px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-colors active:scale-95 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>กลับหน้ารวมไอดี</span>
          </Link>

          <span className="rounded-full border border-[#93C5FD]/30 bg-[#93C5FD]/12 px-3.5 py-1 text-xs font-bold tabular-nums text-[#93C5FD]">
            {account.code}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            {allImages.length > 0 && (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setLightboxIndex(0)}
                  className="frost-card-interactive group relative mx-auto block aspect-[4/5] w-full max-w-md overflow-hidden rounded-2xl bg-[#0D0F14]"
                >
                  <R2Image
                    src={allImages[0]}
                    alt={`ป้ายขายไอดี ${account.code}`}
                    priority
                    sizes="(max-width: 768px) 92vw, 448px"
                    className="absolute inset-0 h-full w-full object-cover object-top transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.02]"
                  />
                  <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#090B10]/85 px-3 py-1.5 text-xs font-medium text-zinc-200">
                    <Images className="h-3.5 w-3.5 text-[#93C5FD]" />
                    <span>ดูรูปใหญ่ ({allImages.length})</span>
                  </span>
                </button>

                {allImages.length > 1 && (
                  <div className="space-y-2 pt-2">
                    <p className="text-xs font-semibold text-zinc-400">
                      รูปเพิ่มเติม ({allImages.length - 1})
                    </p>
                    <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                      {allImages.slice(1).map((imgUrl, idx) => (
                        <button
                          key={`${account.id}-thumb-${idx}`}
                          type="button"
                          onClick={() => setLightboxIndex(idx + 1)}
                          className="frost-card-interactive relative aspect-square overflow-hidden rounded-xl bg-[#0D0F14]"
                        >
                          <R2Image
                            src={imgUrl}
                            alt={`รูปที่ ${idx + 2} ของไอดี ${account.code}`}
                            sizes="(max-width: 640px) 22vw, 120px"
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="frost-card space-y-4 rounded-2xl p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/[0.07] pb-4">
                <div>
                  <p className="text-xs text-zinc-400">รหัสไอดี</p>
                  <h1 className="text-xl font-bold tabular-nums text-[#F1F5F9]">
                    {account.code}
                  </h1>
                </div>

                <div className="text-right">
                  <p className="text-xs text-zinc-400">ราคา</p>
                  <p className="text-2xl font-bold tabular-nums text-[#F1F5F9]">
                    {account.price.toLocaleString('en-US')}.-
                  </p>
                </div>
              </div>

              {displayTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {displayTags.map((tag, idx) => (
                    <span
                      key={`${account.id}-detail-tag-${idx}`}
                      className="rounded-lg border border-white/[0.09] bg-[#0D0F14] px-3 py-1 text-xs font-medium text-zinc-200"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {account.description && (
                <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-300">
                  {account.description}
                </p>
              )}

              <div className="flex items-center gap-2 rounded-xl border border-[#93C5FD]/20 bg-[#93C5FD]/8 px-3.5 py-2.5 text-xs text-zinc-300">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#93C5FD]" />
                <span>ตรวจสอบข้อมูลบัญชีเรียบร้อย</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            {account.status === 'SoldOut' ? (
              <div className="frost-card sticky top-20 space-y-3 rounded-2xl p-5">
                <div className="flex items-center gap-2.5 border-b border-white/[0.07] pb-3.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.1] bg-[#0D0F14] text-zinc-400">
                    <PackageX className="h-4 w-4" />
                  </span>
                  <h2 className="text-sm font-bold text-[#F1F5F9]">
                    ไอดีนี้ขายแล้ว
                  </h2>
                </div>
                <p className="text-sm leading-relaxed text-zinc-300">
                  ไอดีนี้ปิดการขายแล้ว ดูไอดีที่พร้อมขายอื่นได้เลย
                </p>
                <Link
                  href="/store"
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-[#F1F5F9] py-3 text-xs font-semibold text-[#090B10] transition-all active:scale-95 hover:bg-white sm:text-sm"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>ดูไอดีที่พร้อมขาย</span>
                </Link>
              </div>
            ) : !calculation ? (
              <div className="frost-card sticky top-20 space-y-3 rounded-2xl p-5">
                <h2 className="text-sm font-bold text-[#F1F5F9]">
                  คำนวณยอดผ่อน
                </h2>
                <p className="text-sm leading-relaxed text-zinc-400">
                  ยังคำนวณยอดผ่อนไม่ได้ กรุณาทักแชทร้านเพื่อสอบถามราคา
                </p>
              </div>
            ) : (
              <div className="frost-card sticky top-20 space-y-4 rounded-2xl p-5">
                <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#93C5FD]/30 bg-[#93C5FD]/10 text-[#93C5FD]">
                      <Calculator className="h-4 w-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-bold text-[#F1F5F9]">
                        คำนวณยอดผ่อน
                      </h2>
                      <p className="text-[11px] text-zinc-400">
                        เป็นการคำนวณคร่าวๆ สามารถคุยในแชทได้
                      </p>
                    </div>
                  </div>

                  <span className="shrink-0 rounded-full border border-[#93C5FD]/35 bg-[#93C5FD]/12 px-3 py-1 text-xs font-semibold text-[#93C5FD]">
                    ผ่อนราย{unitLabel}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label className="text-zinc-400">เงินดาวน์ (บาท)</label>
                    <span className="tabular-nums text-[#93C5FD]">
                      ขั้นต่ำ {minDown.toLocaleString('en-US')}.-
                    </span>
                  </div>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={Math.max(0, Math.min(minDown, account.price))}
                    max={account.price}
                    step={100}
                    value={downPaymentInput}
                    onChange={(e) => setDownPaymentInput(e.target.value)}
                    aria-label="เงินดาวน์ (บาท)"
                    className="w-full rounded-xl border border-white/[0.1] bg-[#0D0F14] px-3.5 py-2.5 text-sm font-semibold tabular-nums text-[#F1F5F9] focus:border-[#93C5FD]/50 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label className="text-zinc-400">
                      จำนวนงวด ({unitLabel})
                    </label>
                    <span className="text-[#93C5FD]">
                      {calculation.interestFreePeriods > 0
                        ? `ฟรีดอก ${calculation.interestFreePeriods} ${unitLabel}`
                        : `ดอก ${calculation.interestRatePerPeriod.toLocaleString('en-US')}.- / ${unitLabel}`}
                    </span>
                  </div>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={24}
                    value={periodInput}
                    onChange={(e) => setPeriodInput(e.target.value)}
                    aria-label={`จำนวนงวด (${unitLabel})`}
                    className="w-full rounded-xl border border-white/[0.1] bg-[#0D0F14] px-3.5 py-2.5 text-sm font-semibold tabular-nums text-[#F1F5F9] focus:border-[#93C5FD]/50 focus:outline-none"
                  />
                </div>

                <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#0D0F14]/90 p-4 text-xs">
                  <div className="flex justify-between text-zinc-400">
                    <span>ดาวน์</span>
                    <span className="font-semibold tabular-nums text-[#F1F5F9]">
                      {calculation.downPayment.toLocaleString('en-US')} บาท
                    </span>
                  </div>
                  <div className="flex justify-between text-zinc-400">
                    <span>ยอดเหลือ</span>
                    <span className="tabular-nums text-zinc-200">
                      {calculation.principal.toLocaleString('en-US')} บาท
                    </span>
                  </div>
                  <div className="flex justify-between text-zinc-400">
                    <span>ดอก</span>
                    <span className="tabular-nums text-zinc-200">
                      +{calculation.totalInterest.toLocaleString('en-US')} บาท
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between border-t border-white/[0.08] pt-2.5">
                    <span className="font-semibold text-zinc-200">
                      ผ่อนงวดละ ({calculation.periods} งวด)
                    </span>
                    <span className="text-lg font-bold tabular-nums text-[#93C5FD]">
                      {calculation.amountPerPeriod.toLocaleString('en-US')}.-
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCopyInquiry}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-[#F1F5F9] py-3 text-xs font-semibold text-[#090B10] transition-all active:scale-95 hover:bg-white sm:text-sm"
                >
                  {copyStatus === 'copied' ? (
                    <>
                      <Check className="h-4 w-4" />
                      <span>คัดลอกแล้ว</span>
                    </>
                  ) : copyStatus === 'failed' ? (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>คัดลอกอัตโนมัติไม่ได้ — แตะข้อความด้านล่าง</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>คัดลอกยอดผ่อน</span>
                    </>
                  )}
                </button>

                {copyStatus === 'failed' && quoteText && (
                  <pre className="select-all whitespace-pre-wrap rounded-xl border border-white/[0.08] bg-[#0D0F14] p-3 text-xs leading-relaxed text-zinc-300">
                    {quoteText}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {lightboxIndex !== null && (
        <ImageLightbox
          images={allImages}
          initialIndex={lightboxIndex}
          isOpen={true}
          onClose={() => setLightboxIndex(null)}
          title={account.code}
        />
      )}
    </>
  );
}