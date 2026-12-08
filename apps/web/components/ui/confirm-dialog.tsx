'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type Options = { title?: string; message: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean };
type Pending = Options & { resolve: (value: boolean) => void };
const ConfirmContext = createContext<((options: Options) => Promise<boolean>) | null>(null);

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirm = useCallback((options: Options) => new Promise<boolean>((resolve) => {
    pendingRef.current?.resolve(false);
    const next = { ...options, resolve };
    pendingRef.current = next;
    setPending(next);
  }), []);
  const finish = useCallback((value: boolean) => {
    pendingRef.current?.resolve(value);
    pendingRef.current = null;
    setPending(null);
  }, []);
  useEffect(() => {
    if (!pending) return;
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') finish(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending, finish]);
  useEffect(() => () => { pendingRef.current?.resolve(false); }, []);
  return <ConfirmContext.Provider value={confirm}>
    {children}
    {pending && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) finish(false); }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message" className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl">
        <h2 id="confirm-title" className="text-lg font-bold">{pending.title || 'Konfirmasi tindakan'}</h2>
        <p id="confirm-message" className="mt-3 text-sm leading-6 text-slate-300">{pending.message}</p>
        <div className="mt-6 flex justify-end gap-3">
          <button ref={cancelRef} type="button" onClick={() => finish(false)} className="rounded-lg border border-slate-600 px-4 py-2 text-sm hover:bg-slate-800">{pending.cancelLabel || 'Batal'}</button>
          <button type="button" onClick={() => finish(true)} className={`rounded-lg px-4 py-2 text-sm font-semibold text-slate-950 ${pending.danger ? 'bg-rose-400 hover:bg-rose-300' : 'bg-amber-400 hover:bg-amber-300'}`}>{pending.confirmLabel || 'Ya, lanjutkan'}</button>
        </div>
      </div>
    </div>}
  </ConfirmContext.Provider>;
}

export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm harus digunakan di dalam ConfirmDialogProvider');
  return confirm;
}
