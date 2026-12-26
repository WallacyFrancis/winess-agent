import React, { useEffect } from 'react'
import { AlertCircle, AlertTriangle, Info, X } from 'lucide-react'

export type ToastVariant = 'default' | 'info' | 'warning' | 'error'

export interface ToastProps {
  message: string
  variant?: ToastVariant
  actionLabel?: string
  onAction?: () => void
  onClose: () => void
  duration?: number
}

export const Toast: React.FC<ToastProps> = ({
  message,
  variant = 'default',
  actionLabel,
  onAction,
  onClose,
  duration = 5000
}) => {
  useEffect(() => {
    if (duration <= 0) return
    const timer = window.setTimeout(() => {
      onClose()
    }, duration)
    return () => window.clearTimeout(timer)
  }, [duration, onClose])

  const handleAction = (e: React.MouseEvent): void => {
    e.stopPropagation()
    if (onAction) {
      onAction()
    }
    onClose()
  }

  const renderIcon = (): React.ReactNode => {
    switch (variant) {
      case 'error':
        return <AlertCircle className="w-4 h-4 text-[var(--red)] shrink-0" />
      case 'warning':
        return <AlertTriangle className="w-4 h-4 text-[var(--amber)] shrink-0" />
      case 'info':
        return <Info className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
      default:
        return null
    }
  }

  const getVariantStyles = (): {
    container: string
    text: string
    button: string
  } => {
    switch (variant) {
      case 'error':
        return {
          container: 'border-[var(--red-line)] bg-[var(--side)]',
          text: 'text-[var(--red-text)]',
          button:
            'bg-[var(--red)] hover:opacity-90 text-white border-transparent focus-visible:ring-[var(--red)]'
        }
      case 'warning':
        return {
          container: 'border-[var(--amber-line)] bg-[var(--side)]',
          text: 'text-[var(--amber-text)]',
          button:
            'bg-[var(--amber-btn)] hover:opacity-95 text-white border-transparent focus-visible:ring-[var(--amber)]'
        }
      case 'info':
        return {
          container: 'border-[var(--line)] bg-[var(--side)]',
          text: 'text-[var(--text)]',
          button:
            'bg-[var(--accent)] hover:opacity-90 text-white border-transparent focus-visible:ring-[var(--accent)]'
        }
      case 'default':
      default:
        return {
          container: 'border-[var(--line)] bg-[var(--side)]',
          text: 'text-[var(--text)]',
          button:
            'bg-[var(--accent)] hover:opacity-90 text-white border-transparent focus-visible:ring-[var(--accent)]'
        }
    }
  }

  const styles = getVariantStyles()
  const isAlert = variant === 'error' || variant === 'warning'
  const progressBarColor =
    variant === 'error'
      ? 'bg-rose-500'
      : variant === 'warning'
        ? 'bg-amber-500'
        : 'bg-[var(--accent)]'

  return (
    <div
      role={isAlert ? 'alert' : 'status'}
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
      className={`fixed bottom-5 right-5 z-50 rounded-[10px] px-4 py-3 shadow-xl flex items-center justify-between gap-3 max-w-md select-none text-xs transition-all duration-150 overflow-hidden border ${styles.container}`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {renderIcon()}
        <span className={`truncate max-w-[280px] ${styles.text}`} title={message}>
          {message}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {actionLabel && (
          <button
            type="button"
            onClick={handleAction}
            className={`px-2.5 py-1 text-xs font-medium rounded-[6px] border transition-colors focus-visible:outline-none focus-visible:ring-1 shrink-0 cursor-pointer ${styles.button}`}
          >
            {actionLabel}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar notificação"
          className="p-1 rounded-[5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors cursor-pointer focus-visible:outline-none shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {duration > 0 && (
        <div
          className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--line)] overflow-hidden pointer-events-none"
          aria-hidden="true"
        >
          <div
            className={`w-full h-full ${progressBarColor} animate-toast-countdown`}
            style={{ animationDuration: `${duration}ms` }}
          />
        </div>
      )}
    </div>
  )
}
