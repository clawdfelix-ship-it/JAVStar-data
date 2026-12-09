import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { getClientIp } from '@/lib/client-ip';
import { ensureGameTables, getBalance } from '@/lib/game/db';
import { normalizeContact, newGameToken, cleanHandle } from '@/lib/game/identity';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    await ensureGameTables();
    const b = await req.json();
    const norm = normalizeContact({
      contact_type: String(b?.contact_type ?? ''),
      contact: String(b?.contact ?? ''),
    });
    if (!norm) {
      return NextResponse.json({ error: '聯絡方法格式唔啱（TG / IG / Email 任一）' }, { status: 400 });
    }
    const deviceToken = cleanHandle(b?.device_token).slice(0, 128) || null;
    const ip = getClientIp(req);
    const sql = getSql();

    const rows = (await sql.query(
      `INSERT INTO game_players
         (identity_key, email, tg_handle, ig_handle, channel_pref, game_token, device_token, ip_address)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (identity_key) DO UPDATE SET
         email = EXCLUDED.email, tg_handle = EXCLUDED.tg_handle, ig_handle = EXCLUDED.ig_handle,
         channel_pref = EXCLUDED.channel_pref,
         device_token = COALESCE(EXCLUDED.device_token, game_players.device_token),
         ip_address = EXCLUDED.ip_address, last_seen_at = now()
       RETURNING game_token, identity_key`,
      [
        norm.identityKey,
        norm.email || null,
        norm.tg || null,
        norm.ig || null,
        b.contact_type === 'email' || b.contact_type === 'tg' || b.contact_type === 'ig'
          ? b.contact_type
          : 'tg',
        newGameToken(),
        deviceToken,
        ip,
      ]
    )) as any[];

    const r = rows[0];
    const balance = await getBalance(r.identity_key);
    return NextResponse.json({ game_token: r.game_token, points: balance });
  } catch (e) {
    console.error('game register error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
