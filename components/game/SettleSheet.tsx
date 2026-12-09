'use client';

export default function SettleSheet({
  earned, balance, streak, onAgain, onClose,
}: {
  earned: number; balance: number; streak: number;
  onAgain: () => void; onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[60] grid place-items-end bg-black/40">
      <div className="w-full max-w-md mx-auto rounded-t-3xl bg-white p-6">
        <h2 className="text-xl font-bold text-text-primary">一輪完成 🎉</h2>
        <div className="grid grid-cols-3 gap-3 mt-4 text-center">
          <div><p className="text-2xl font-extrabold text-[rgb(var(--color-wine))]">{earned}</p><p className="text-xs text-text-secondary">今輪得分</p></div>
          <div><p className="text-2xl font-extrabold text-text-primary">{balance}</p><p className="text-xs text-text-secondary">累計積分</p></div>
          <div><p className="text-2xl font-extrabold text-text-primary">{streak}</p><p className="text-xs text-text-secondary">連續日數</p></div>
        </div>
        <button onClick={onAgain} className="w-full mt-5 py-3 rounded-xl bg-[rgb(var(--color-wine))] text-white font-semibold">再玩一輪</button>
        <button onClick={onClose} className="w-full mt-2 py-3 rounded-xl border border-border text-text-primary font-medium">去兌換獎品</button>
      </div>
    </div>
  );
}
