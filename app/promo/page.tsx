import type { Metadata } from 'next';
import Image from 'next/image';
import { Bell, CalendarDays, MapPin, TicketCheck, ArrowRight, Sparkles, ArrowUpRight } from 'lucide-react';
import MetaPixel from '@/components/MetaPixel';
import Logo from '@/components/Logo';
import InstagramIcon, { JCHING_INSTAGRAM_URL } from '@/components/InstagramIcon';
import PromoSubscribeForm from './PromoSubscribeForm';
import EventStackSwitcher from '@/components/EventStackSwitcher';

export const metadata: Metadata = {
  title: '港台日本女星活動週曆｜JCHING',
  description: 'JCHING 每週整合香港同台北日本女星攝影會、見面會、POP UP 同寫真展資料。免費 Telegram 訂閱新活動通知。',
  robots: { index: false, follow: false },
};

const features = [
  { icon: CalendarDays, title: '每週更新', text: '香港同台灣活動按日期排清，一頁掌握最新安排。' },
  { icon: MapPin, title: '資料一目了然', text: '日期、時間、場地同活動類型集中整理。' },
  { icon: TicketCheck, title: '票券資訊清晰', text: '以官方公佈為依據，減少四圍搵資料嘅時間。' },
];

const TYPE_LABEL: Record<string, string> = {
  meet: '見面會',
  photo: '攝影會',
  off: 'OFF 會',
  offkai: 'OFF 會',
  flash: '快閃活動',
  other: '活動',
  dvd: '活動',
};

interface ApiEvent {
  id: string;
  title: string;
  date_iso: string | null;
  prefecture: string | null;
  venue: string | null;
  event_type: string | null;
  actress_id?: string | null;
}

async function getUpcomingEvents(): Promise<ApiEvent[]> {
  const base = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.jching-calendar.com';
  try {
    // API 預設日期降序；要攞最就近活動必須叫佢升序，否則近期 row 會被 limit 截走
    const hk = await fetch(`${base}/api/events?region=hk&limit=100&sort=datetime&order=asc`, { next: { revalidate: 300 } });
    if (!hk.ok) return [];
    const hkJson = await hk.json();
    const all: ApiEvent[] = hkJson.data || [];
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    // 篩當月活動
    const thisMonth = all.filter((e) => {
      if (!e.date_iso) return false;
      const d = new Date(`${e.date_iso}T00:00:00+08:00`);
      return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    });
    // 同一女優只保留最早一條 row，避免 stack 出現重複女優
    const seen = new Set<string>();
    const deduplicated = thisMonth
      .filter((e) => !seen.has(e.actress_id || '') && seen.add(e.actress_id || ''));
    // JAVStarMeet 活動優先（標題含 javstarmeet / JAVStarMeet），其餘由近到遠
    const withDate = deduplicated.map((e) => ({ e, d: new Date(`${e.date_iso}T00:00:00+08:00`) }));
    const isJsm = (t: string) => /javstarmeet/i.test(t || '');
    withDate.sort((a, b) => {
      const aJsm = isJsm(a.e.title);
      const bJsm = isJsm(b.e.title);
      if (aJsm && !bJsm) return -1;
      if (!aJsm && bJsm) return 1;
      return a.d.getTime() - b.d.getTime();
    });
    return withDate.slice(0, 8).map((x) => x.e);
  } catch {
    return [];
  }
}

// EverGreen 排版：全屏暗色 hero、浮動玻璃 nav、hero 下沿白色浮卡（活動＋訂閱）、
// 淺灰 features、深色 CTA。保留現有資料來源同轉換邏輯。
export default async function PromoPage() {
  const events = await getUpcomingEvents();

  return (
    <main className="min-h-screen bg-[#FFF5F7] text-[#644D57]">
      <MetaPixel />

      {/* ── Hero：全屏圖＋櫻色漸層，nav 浮喺上面 ───────────────────── */}
      <section className="relative isolate">
        <div className="absolute inset-0 -z-10">
          <Image
            src="/promo/hero-calendar.jpg"
            alt="整潔工作枱上嘅月曆、拍立得同咖啡，象徵每週活動週曆整理"
            fill
            priority
            sizes="100vw"
            className="object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-pink-500/60 via-pink-400/45 to-pink-600/70" />
        </div>

        {/* 浮動玻璃 nav：左 brand／中膠囊 menu／右 CTA（mobile 藏 menu） */}
        <header className="absolute inset-x-0 top-0 z-30">
          <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-5 md:px-8">
            <span className="flex items-center gap-2.5 text-white">
              <Logo size={32} withText={false} />
              <span className="leading-none">
                <span className="block text-base font-extrabold tracking-tight">JCHING</span>
                <span className="mt-0.5 block text-[9px] font-light tracking-[0.22em] text-white/70">CALENDAR</span>
              </span>
            </span>

            <nav className="hidden items-center gap-1 rounded-full border border-white/15 bg-white/10 p-1.5 backdrop-blur-md md:flex" aria-label="頁面導覽">
              {['首頁', '週曆', '訂閱'].map((label, i) => (
                <a
                  key={label}
                  href={['#top', 'https://www.jching-calendar.com', '#subscribe'][i]}
                  className={
                    i === 0
                      ? 'rounded-full bg-white px-5 py-2 text-xs font-bold text-pink-600'
                      : 'rounded-full px-5 py-2 text-xs font-semibold text-white/90 transition hover:bg-white/10'
                  }
                >
                  {label}
                </a>
              ))}
            </nav>

            <a
              href="#subscribe"
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-xs font-bold text-pink-600 transition hover:bg-pink-50"
            >
              <Bell className="h-3.5 w-3.5" aria-hidden />
              立即訂閱
            </a>
          </div>
        </header>

        {/* Hero 文案：左對齊標籤＋大標＋副文；留白撐位畀下沿浮卡 */}
        <div id="top" className="mx-auto max-w-6xl px-5 pb-[380px] pt-40 md:px-8 md:pb-64 md:pt-48">
          <div className="max-w-3xl">
            <ul className="promo-rise promo-rise-1 mb-6 flex flex-wrap gap-2.5">
              {['攝影會', '見面會', 'POP UP', '寫真展'].map((tag) => (
                <li key={tag} className="rounded-full bg-white px-4 py-1.5 text-[11px] font-bold text-pink-600">
                  {tag}
                </li>
              ))}
            </ul>
            <h1 className="promo-rise promo-rise-2 text-4xl font-semibold leading-[1.12] tracking-tight text-white md:text-6xl">
              港台日本女星活動，
              <br />
              一張週曆即時睇晒。
            </h1>
            <p className="promo-rise promo-rise-3 mt-6 max-w-xl text-base font-medium leading-relaxed text-white/90 md:text-lg">
              JCHING 中立整合港台公開活動資料，新場次同開票公佈第一時間經 Telegram 通知你，唔使四圍搵。
            </p>
          </div>
        </div>

      </section>

      {/* ── 白色浮卡：normal flow＋負 margin 拉上半疊 hero 圖下沿 ─── */}
      <div className="relative z-20 px-5 md:-mt-[192px] md:px-8">
        <div className="mx-auto -mt-[345px] grid max-w-6xl gap-0 overflow-hidden rounded-3xl bg-white shadow-[0_40px_90px_-32px_rgba(219,39,119,0.35)] md:mt-0 md:grid-cols-[1.15fr_.85fr]">
            {/* 左：即將活動 */}
            <div className="border-b border-pink-100 p-7 md:border-b-0 md:border-r md:p-9">
              <div className="mb-5 flex items-center justify-between">
                <h2 className="text-lg font-bold text-[#644D57]">睇吓即將舉行</h2>
                <a
                  href="https://www.jching-calendar.com"
                  className="inline-flex items-center gap-1 text-xs font-bold text-pink-500 transition hover:text-pink-600"
                >
                  完整週曆
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </a>
              </div>
              {events.length > 0 ? (
                <EventStackSwitcher events={events} typeLabels={TYPE_LABEL} />
              ) : (
                <p className="py-8 text-sm text-[#88707A]">活動資料更新中，請稍後再試。</p>
              )}
            </div>

            {/* 右：訂閱 */}
            <div id="subscribe" className="scroll-mt-28 bg-pink-50 p-7 md:p-9">
              <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-pink-500 text-white">
                <Bell className="h-5 w-5" aria-hidden />
              </div>
              <h2 className="text-xl font-bold tracking-tight text-[#644D57]">新活動，第一時間通知你</h2>
              <p className="mb-6 mt-2 text-sm leading-relaxed text-[#88707A]">
                免費 Telegram 訂閱，最新週曆同開票公佈直接送達。
              </p>
              <PromoSubscribeForm />
            </div>
          </div>
        </div>

      {/* ── Features ──────────────────────────────────────────────── */}
      <section className="px-5 pb-20 pt-24 md:px-8 md:pb-24 md:pt-28">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 max-w-xl">
            <p className="mb-3 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-pink-400">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              Why JCHING
            </p>
            <h2 className="text-3xl font-bold tracking-tight text-[#644D57] md:text-4xl">活動資料，唔使再四周圍搵</h2>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {features.map(({ icon: Icon, title, text }, i) => (
              <div
                key={title}
                className="group rounded-3xl border border-pink-100 bg-white p-8 transition hover:-translate-y-1 hover:shadow-[0_30px_60px_-30px_rgba(219,39,119,0.3)]"
              >
                <span className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-pink-100 text-pink-600 transition group-hover:bg-pink-500 group-hover:text-white">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <h3 className="text-lg font-bold text-[#644D57]">{title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[#88707A]">{text}</p>
                <span className="mt-6 inline-flex items-center gap-1 text-xs font-bold text-pink-400">
                  0{i + 1}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 粉色 CTA ───────────────────────────────────────────────── */}
      <section className="px-5 pb-20 md:px-8">
        <div className="mx-auto max-w-6xl overflow-hidden rounded-3xl bg-gradient-to-br from-pink-500 to-pink-600 px-8 py-16 text-center md:px-16 md:py-20">
          <h2 className="mx-auto max-w-2xl text-3xl font-semibold tracking-tight text-white md:text-4xl">
            下次開票，唔好再後知後覺
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-white/90 md:text-base">
            免費訂閱 JCHING Telegram，港台日本女星活動週曆每週自動送到。
          </p>
          <div className="mt-9 flex justify-center">
            <a
              href="https://t.me/jching_calendar_bot"
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex items-center gap-2 rounded-full bg-white px-8 py-3.5 text-sm font-bold text-pink-600 transition hover:bg-pink-50"
            >
              立即 Telegram 訂閱
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden />
            </a>
          </div>
        </div>
      </section>

      {/* ── Footer ─────────────────────────────────────────────────── */}
      <footer className="border-t border-pink-100 px-5 py-12 text-center text-xs text-[#88707A] md:px-8">
        <a
          href={JCHING_INSTAGRAM_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="mx-auto mb-5 inline-flex items-center gap-2 rounded-full border border-pink-200 bg-white px-4 py-2 text-sm font-bold text-pink-600 transition hover:shadow-md"
        >
          <InstagramIcon className="h-4 w-4" />
          Instagram：@jching.calendar
        </a>
        <p>JCHING CALENDAR · 中立活動情報整理 · 資料以官方公佈為準</p>
      </footer>
    </main>
  );
}
