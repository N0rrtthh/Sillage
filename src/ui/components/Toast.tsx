import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

interface ToastItem {
  id: number;
  text: string;
  tone: 'info' | 'error';
  action?: { label: string; run: () => void | Promise<void> };
}

interface ToastApi {
  show: (text: string, opts?: { tone?: 'info' | 'error'; action?: ToastItem['action']; ms?: number }) => void;
  error: (e: unknown) => void;
}

const Ctx = createContext<ToastApi | null>(null);

export function errorText(e: unknown): string {
  if (e && typeof e === 'object' && 'issues' in e && Array.isArray((e as { issues: unknown[] }).issues)) {
    const first = (e as { issues: { message: string }[] }).issues[0];
    if (first) return first.message;
  }
  if (e instanceof Error) return e.message;
  return String(e);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const show = useCallback<ToastApi['show']>(
    (text, opts) => {
      const id = next.current++;
      setItems((l) => [...l.slice(-2), { id, text, tone: opts?.tone ?? 'info', action: opts?.action }]);
      setTimeout(() => dismiss(id), opts?.ms ?? (opts?.action ? 7000 : 3500));
    },
    [dismiss],
  );
  const api = useMemo<ToastApi>(() => ({ show, error: (e) => show(errorText(e), { tone: 'error', ms: 6000 }) }), [show]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={t.tone === 'error' ? 'toast error' : 'toast'}>
            <span>{t.text}</span>
            {t.action ? (
              <button
                type="button"
                onClick={async () => {
                  dismiss(t.id);
                  try {
                    await t.action!.run();
                  } catch (e) {
                    api.error(e);
                  }
                }}
              >
                {t.action.label}
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): ToastApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useToast outside ToastProvider');
  return v;
}
