import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// 只讀內部 overview，供中央 control-center（BFF）聚合。
// 鑑權：header `x-cc-service-token` 必須等於 env CC_SERVICE_TOKEN。
function isAuthorized(provided: string | null): boolean {
  const expected = process.env.CC_SERVICE_TOKEN;
  if (!expected || !provided) return false;

  const expectedBytes = Buffer.from(expected, 'utf8');
  const providedBytes = Buffer.from(provided, 'utf8');

  // 先做長度預檢（timingSafeEqual 要求同長度）
  if (expectedBytes.length !== providedBytes.length) return false;

  return timingSafeEqual(expectedBytes, providedBytes);
}

async function countRows(query: string): Promise<number> {
  const rows = (await getSql().query(query)) as Array<{ n: number | string }>;
  return Number(rows[0]?.n ?? 0);
}

export async function GET(request: NextRequest) {
  if (!isAuthorized(request.headers.get('x-cc-service-token'))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  try {
    const [actresses, videos, videosToday, newsPublished, photobooksPublished, pendingNews, pendingSubmissions, pendingFanPhotos] =
      await Promise.all([
        countRows(`SELECT count(*)::int AS n FROM actresses`),
        countRows(`SELECT count(*)::int AS n FROM new_releases`),
        // 今日新增影片（以香港時區計「今日」）
        countRows(
          `SELECT count(*)::int AS n FROM new_releases
            WHERE created_at::timestamptz >= (date_trunc('day', now() AT TIME ZONE 'Asia/Hong_Kong') AT TIME ZONE 'Asia/Hong_Kong')`
        ),
        countRows(`SELECT count(*)::int AS n FROM news_items WHERE status = 'published'`),
        countRows(`SELECT count(*)::int AS n FROM photobooks WHERE status = 'published'`),
        countRows(`SELECT count(*)::int AS n FROM news_items WHERE status = 'pending'`),
        countRows(`SELECT count(*)::int AS n FROM event_submissions WHERE status = 'pending'`),
        countRows(`SELECT count(*)::int AS n FROM actress_fan_photos WHERE status = 'pending'`),
      ]);

    return NextResponse.json({
      slug: 'javstar-data',
      generatedAt: new Date().toISOString(),
      metrics: [
        { key: 'actresses_total', label: '女優總數', value: actresses },
        { key: 'videos_total', label: '影片總數', value: videos },
        { key: 'videos_today', label: '今日新增影片', value: videosToday },
        { key: 'news_published', label: '已發佈資訊', value: newsPublished },
        { key: 'photobooks_published', label: '已上架寫真集', value: photobooksPublished },
      ],
      pending: [
        {
          id: 'pending_news',
          title: '待審女優資訊',
          count: pendingNews,
          severity: 'warning',
          href: '/admin/news',
        },
        {
          id: 'pending_event_submissions',
          title: '待審活動報料',
          count: pendingSubmissions,
          severity: 'info',
          href: '/admin/event-submissions',
        },
        {
          id: 'pending_fan_photos',
          title: '待審粉絲相冊',
          count: pendingFanPhotos,
          severity: 'info',
          href: '/admin',
        },
      ],
    });
  } catch (error) {
    console.error('[internal/admin/overview] failed:', error);
    return NextResponse.json({ error: 'overview_failed' }, { status: 500 });
  }
}
