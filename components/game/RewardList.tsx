'use client';

export interface Reward {
  id: string;
  title: string;
  description: string | null;
  cost_points: number;
  codes_left: number;
}

export default function RewardList({
  rewards, balance, onRedeem, busyId,
}: {
  rewards: Reward[];
  balance: number;
  onRedeem: (r: Reward) => void;
  busyId: string | null;
}) {
  return (
    <ul className="space-y-3">
      {rewards.map((r) => {
        const enough = balance >= r.cost_points && r.codes_left > 0;
        return (
          <li key={r.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border">
            <div>
              <p className="font-semibold text-text-primary text-sm">{r.title}</p>
              {r.description && <p className="text-xs text-text-secondary">{r.description}</p>}
              <p className="text-xs text-text-secondary mt-0.5">{r.cost_points} 分 ・ 剩 {r.codes_left} 個</p>
            </div>
            <button
              disabled={!enough || busyId === r.id}
              onClick={() => onRedeem(r)}
              className="shrink-0 px-4 py-2 rounded-lg text-sm font-semibold bg-[rgb(var(--color-wine))] text-white disabled:opacity-40"
            >{busyId === r.id ? '…' : '兌換'}</button>
          </li>
        );
      })}
    </ul>
  );
}
