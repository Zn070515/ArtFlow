import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

type ToastTone = "success" | "error";

interface ToastItem {
  readonly id: number;
  readonly message: string;
  readonly tone: ToastTone;
}

interface ToastApi {
  readonly push: (message: string, tone?: ToastTone) => void;
}

const NOOP_TOAST: ToastApi = { push: () => undefined };
const ToastContext = createContext<ToastApi>(NOOP_TOAST);

export function ToastProvider({ children }: { readonly children: ReactNode }) {
  const [items, setItems] = useState<readonly ToastItem[]>([]);

  const push = useCallback((message: string, tone: ToastTone = "success") => {
    const trimmed = message.trim();
    if (trimmed === "") return;
    const id = Date.now() + Math.random();
    setItems((current) => [...current, { id, message: trimmed, tone }]);
    window.setTimeout(() => {
      setItems((current) => current.filter((item) => item.id !== id));
    }, 3600);
  }, []);

  const api = useMemo(() => ({ push }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-stack" aria-live="polite" aria-atomic="false">
        {items.map((item) => (
          <p className={`toast toast--${item.tone}`} role="status" key={item.id}>
            {item.message}
          </p>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext);
}
