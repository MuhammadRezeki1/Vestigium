'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type Options = { title?: string; message: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean };
type Pending = Options & { resolve: (value: boolean) => void };
const ConfirmContext = createContext<((options: Options) => Promise<boolean>) | null>(null);

function buttonMessage(button: HTMLElement) {
  const custom = button.dataset.confirmMessage?.trim();
  if (custom) return custom;
  const label = (button.getAttribute('aria-label') || button.getAttribute('title') || button.textContent || button.getAttribute('value') || '')
    .replace(/\s+/g, ' ').trim().slice(0, 72);
  if (/\bkeluar\b/i.test(label)) return 'Keluar dari akun?';
  if (/^\d+$/.test(label)) return `Pilih nomor ${label}?`;
  const section = button.closest('section, article, form, main')?.querySelector('h1, h2, h3')?.textContent?.trim();
  if (!label || /^[\W_]+$/u.test(label)) {
    return section ? `Lanjutkan tindakan di ${section.slice(0, 48)}?` : 'Lanjutkan tindakan ini?';
  }
  if (section && /^(hapus|simpan|ubah|tambah|kirim|segarkan|buka|tutup|batalkan|lanjutkan)$/i.test(label)) {
    return `${label} ${section.slice(0, 48)}?`;
  }
  return `${label.replace(/[?.!]+$/, '')}?`;
}

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  const pendingButtonRef = useRef<HTMLElement | null>(null);
  const replayingClickRef = useRef(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirm = useCallback((options: Options) => {
    // An action already approved by the shared click dialog must not open a
    // second dialog in handlers that still call useConfirm explicitly.
    if (replayingClickRef.current) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      pendingRef.current?.resolve(false);
      const next = { ...options, resolve };
      pendingRef.current = next;
      setPending(next);
    });
  }, []);
  const finish = useCallback((value: boolean) => {
    const button = pendingButtonRef.current;
    pendingButtonRef.current = null;
    pendingRef.current?.resolve(value);
    pendingRef.current = null;
    setPending(null);
    if (value && button?.isConnected) {
      replayingClickRef.current = true;
      try { button.click(); } finally { replayingClickRef.current = false; }
    }
    if (button?.isConnected) requestAnimationFrame(() => button.focus());
  }, []);
  useEffect(() => {
    const onButtonClick = (event: MouseEvent) => {
      if (replayingClickRef.current || !event.isTrusted || pendingRef.current) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const button = target.closest<HTMLElement>('[data-confirm-action], button[type="submit"]');
      if (!button || button.closest('[data-confirm-dialog], [data-confirm-skip]') || button.matches(':disabled, [aria-disabled="true"]')) return;
      if (button instanceof HTMLButtonElement && button.type === 'submit' && button.form && !button.form.checkValidity()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      pendingButtonRef.current = button;
      const message = buttonMessage(button);
      void confirm({
        message,
        danger: /\b(hapus|keluar|tolak|batalkan)\b/i.test(message),
      });
    };
    document.addEventListener('click', onButtonClick, true);
    return () => document.removeEventListener('click', onButtonClick, true);
  }, [confirm]);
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
    {pending && <div data-confirm-dialog className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) finish(false); }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message" className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl">
        <h2 id="confirm-title" className="text-lg font-bold">{pending.title || 'Konfirmasi'}</h2>
        <p id="confirm-message" className="mt-3 text-sm leading-6 text-slate-300">{pending.message}</p>
        <div className="mt-6 flex justify-end gap-3">
          <button ref={cancelRef} type="button" onClick={() => finish(false)} className="rounded-lg border border-slate-600 px-4 py-2 text-sm hover:bg-slate-800">Tidak</button>
          <button type="button" onClick={() => finish(true)} className={`rounded-lg px-4 py-2 text-sm font-semibold text-slate-950 ${pending.danger ? 'bg-rose-400 hover:bg-rose-300' : 'bg-amber-400 hover:bg-amber-300'}`}>Ya</button>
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
