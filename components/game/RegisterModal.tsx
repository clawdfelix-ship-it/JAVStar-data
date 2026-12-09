'use client';

import { useState } from 'react';

export default function RegisterModal({ onDone }: { onDone: (token: string) => void }) {
  const [type, setType] = useState<'tg' | 'ig' | 'email'>('tg');
  const [value, setValue] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setErr('');
    try {
      const r = await fetch('/api/game/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ contact_type: type, contact: value }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || '登記失敗');
      onDone(j.game_token);
    } catch (e: any) {
      setErr(e.message || '登記失敗');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5">
        <h2 className="text-lg font-bold text-text-primary">開始配對 ♥</h2>
        <p className="text-sm text-text-secondary mt-1">留低一個聯絡方法就得（用嚟儲分同發獎）。</p>
        <div className="flex gap-2 mt-4">
          {(['tg', 'ig', 'email'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setType(t)}
              className={`flex-1 py-2 rounded-lg text-sm border ${type === t ? 'bg-[rgba(var(--color-nadeshiko),0.18)] border-[rgb(var(--color-wine))] text-[rgb(var(--color-wine))] font-semibold' : 'border-border text-text-secondary'}`}
            >{t.toUpperCase()}</button>
          ))}
        </div>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={type === 'email' ? 'you@example.com' : '@handle'}
          className="w-full mt-3 px-3 py-2.5 rounded-lg border border-border text-sm"
        />
        {err && <p className="text-red-500 text-xs mt-2">{err}</p>}
        <button
          disabled={busy || !value.trim()}
          onClick={submit}
          className="w-full mt-4 py-3 rounded-lg bg-[rgb(var(--color-wine))] text-white font-semibold disabled:opacity-50"
        >{busy ? '登記中…' : '開始玩'}</button>
      </div>
    </div>
  );
}
