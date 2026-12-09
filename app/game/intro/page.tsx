import type { Metadata } from 'next';
import Link from 'next/link';
import { Heart, Star, X, Gift, Sparkles, ArrowRight } from 'lucide-react';

export const metadata: Metadata = {
  title: '女優配對小遊戲 | JCHING CALENDAR',
  description: '左滑 Skip、右滑 Like、中間 Super Like，配對你心水女優，每日儲分換優惠碼。',
};

const steps = [
  {
    icon: X,
    title: '左滑 ✕ Skip',
    desc: '唔啱心水，跳過佢，去下一張。',
    tone: 'bg-[rgba(var(--color-sakura-gray),0.35)] text-[rgb(var(--color-umenezumi))]',
  },
  {
    icon: Star,
    title: '中間 ★ Super Like',
    desc: '必中配對！仲會幫你投一票去女優排名（每日限 3 次）。',
    tone: 'bg-[rgb(var(--color-wine))] text-white',
    feature: true,
  },
  {
    icon: Heart,
    title: '右滑 ♥ Like',
    desc: '即刻加入追蹤，仲有機會配對成功。',
    tone: 'bg-[rgba(var(--color-nadeshiko),0.18)] text-[rgb(var(--color-nadeshiko-dark))]',
  },
];

export default function GameIntroPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 md:py-16">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[rgb(var(--color-wine))] to-[rgb(var(--color-nadeshiko))] p-8 md:p-12 text-white shadow-xl">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-semibold backdrop-blur">
          <Sparkles className="w-3.5 h-3.5" /> 全新小遊戲
        </span>
        <h1 className="mt-4 text-3xl md:text-4xl font-extrabold tracking-tight">
          女優配對小遊戲
        </h1>
        <p className="mt-3 max-w-xl text-sm md:text-base text-white/90 leading-relaxed">
          好似交友 app 咁，一張一張咁揀女優。左滑 Skip、右滑 Like、中間 Super Like，
          配對到你嘅心水，仲可以每日累積積分，換優惠券同折扣碼。
        </p>
        <Link
          href="/game"
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-7 py-3 text-base font-bold text-[rgb(var(--color-wine))] shadow-lg transition-transform active:scale-[0.98] hover:-translate-y-0.5"
        >
          <Heart className="w-5 h-5" /> 開始配對
        </Link>
      </section>

      {/* How to play */}
      <section className="mt-10">
        <h2 className="text-xl font-bold text-text-primary">點玩？</h2>
        <p className="mt-1 text-sm text-text-secondary">一輪 12 張卡，睇你嘅直覺。</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          {steps.map((s) => {
            const Icon = s.icon;
            return (
              <div
                key={s.title}
                className={`rounded-2xl border p-5 ${
                  s.feature
                    ? 'border-[rgb(var(--color-wine))] shadow-lg'
                    : 'border-[rgba(var(--color-sakura-gray),0.7)]'
                } bg-white`}
              >
                <span className={`inline-flex h-11 w-11 items-center justify-center rounded-full ${s.tone}`}>
                  <Icon className="w-5 h-5" />
                </span>
                <h3 className="mt-3 text-base font-bold text-text-primary">{s.title}</h3>
                <p className="mt-1 text-sm text-text-secondary leading-relaxed">{s.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Rewards */}
      <section className="mt-10 rounded-2xl border border-[rgba(var(--color-nadeshiko),0.35)] bg-[rgba(var(--color-sakura),0.5)] p-6 md:p-8">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[rgb(var(--color-wine))] text-white">
            <Gift className="w-5 h-5" />
          </span>
          <h2 className="text-xl font-bold text-text-primary">儲分換獎</h2>
        </div>
        <p className="mt-3 text-sm text-text-secondary leading-relaxed">
          Like 得少分、Super Like 得高分，每日完成一輪就儲到積分。積分夠就可以即時兌換
          優惠券同折扣碼，即刻有得用。
        </p>
        <div className="mt-5 grid grid-cols-2 gap-3 text-center">
          <div className="rounded-xl bg-white p-4 border border-[rgba(var(--color-sakura-gray),0.6)]">
            <p className="text-2xl font-extrabold text-[rgb(var(--color-nadeshiko-dark))]">+2</p>
            <p className="mt-1 text-xs text-text-secondary">每個 Like（每日封頂）</p>
          </div>
          <div className="rounded-xl bg-white p-4 border border-[rgba(var(--color-sakura-gray),0.6)]">
            <p className="text-2xl font-extrabold text-[rgb(var(--color-wine))]">+10</p>
            <p className="mt-1 text-xs text-text-secondary">每個 Super Like</p>
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="mt-10 text-center">
        <Link
          href="/game"
          className="inline-flex items-center gap-2 rounded-full bg-[rgb(var(--color-wine))] px-8 py-3.5 text-base font-bold text-white shadow-lg transition-transform active:scale-[0.98] hover:-translate-y-0.5"
        >
          立即開始配對 <ArrowRight className="w-5 h-5" />
        </Link>
        <p className="mt-3 text-xs text-text-secondary">
          首次進入只需用 TG / IG 或 Email 登記，跨裝置都可以繼續玩。
        </p>
      </section>
    </main>
  );
}
