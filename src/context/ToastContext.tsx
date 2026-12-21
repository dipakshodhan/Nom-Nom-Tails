import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import Puppy from '../components/Puppy'

interface ToastState {
  message: string
  dishName: string
  visible: boolean
}

const ToastContext = createContext<{ showToast: (dishName: string, message?: string) => void } | null>(null)

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState>({ message: '', dishName: '', visible: false })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showToast = useCallback((dishName: string, message = 'Added to cart') => {
    if (timer.current) clearTimeout(timer.current)
    setToast({ message, dishName, visible: true })
    timer.current = setTimeout(() => setToast((t) => ({ ...t, visible: false })), 2500)
  }, [])

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <CartToast toast={toast} />
    </ToastContext.Provider>
  )
}

function CartToast({ toast }: { toast: ToastState }) {
  return (
    <div
      className={`fixed bottom-[calc(env(safe-area-inset-bottom)+9.5rem)] md:bottom-8 left-1/2 -translate-x-1/2 z-50 transition-[transform,opacity] duration-300 ease-out ${
        toast.visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'
      }`}
    >
      <div className="flex items-center gap-3 bg-gray-900 text-white px-4 py-3 rounded-2xl shadow-xl min-w-[220px] max-w-xs">
        <Puppy size={34} excited className="shrink-0 -my-1" />
        <div className="flex flex-col leading-tight">
          <span className="text-xs font-semibold text-orange-400 truncate max-w-[140px]">{toast.dishName}</span>
          <span className="text-xs text-gray-300">{toast.message}</span>
        </div>
        <span className="ml-auto text-green-400 text-base">✓</span>
      </div>
    </div>
  )
}
