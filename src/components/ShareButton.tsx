import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FiCheck, FiCopy, FiMail, FiMoreHorizontal, FiShare2, FiX } from 'react-icons/fi'
import { FaFacebookF, FaTelegramPlane, FaWhatsapp } from 'react-icons/fa'
import { FaXTwitter } from 'react-icons/fa6'
import { canShareNatively, copyText, prefersNativeShare, SHARE_CHANNELS, shareNatively, type ShareChannel, type ShareTarget } from '../lib/share'

const CHANNEL_STYLE: Record<ShareChannel, { icon: ReactNode; className: string }> = {
  whatsapp: { icon: <FaWhatsapp size={22} />, className: 'bg-[#25D366] text-white' },
  facebook: { icon: <FaFacebookF size={19} />, className: 'bg-[#1877F2] text-white' },
  x: { icon: <FaXTwitter size={19} />, className: 'bg-black text-white' },
  telegram: { icon: <FaTelegramPlane size={20} />, className: 'bg-[#229ED9] text-white' },
  email: { icon: <FiMail size={19} />, className: 'bg-gray-700 text-white' },
}

interface Props {
  share: ShareTarget
  /** 'icon': round button for photo headers; 'pill': small labelled button; 'row': menu row. */
  variant?: 'icon' | 'pill' | 'row'
  label?: string
  className?: string
}

/**
 * Share a page. On phones it opens the system share sheet (every app the person has); elsewhere,
 * or if that isn't available, our own sheet with WhatsApp, Facebook, X, Telegram, email and copy link.
 */
export default function ShareButton({ share, variant = 'icon', label = 'Share', className = '' }: Props) {
  const [open, setOpen] = useState(false)

  const onClick = async () => {
    if (prefersNativeShare()) {
      const r = await shareNatively(share)
      if (r !== 'failed') return
    }
    setOpen(true)
  }

  const button =
    variant === 'icon' ? (
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        title={label}
        className={`w-9 h-9 bg-white/90 backdrop-blur-sm rounded-full flex items-center justify-center shadow-md hover:bg-white transition-colors ${className}`}
      >
        <FiShare2 size={17} className="text-gray-800" />
      </button>
    ) : variant === 'row' ? (
      <button type="button" onClick={onClick} className={className}>
        {label}
      </button>
    ) : (
      <button
        type="button"
        onClick={onClick}
        className={`inline-flex items-center gap-1.5 text-sm font-semibold text-orange-700 bg-white border border-orange-100 hover:bg-orange-50 px-3.5 py-1.5 rounded-full shadow-sm transition-colors ${className}`}
      >
        <FiShare2 size={14} /> {label}
      </button>
    )

  return (
    <>
      {button}
      {open && <ShareSheet share={share} onClose={() => setOpen(false)} />}
    </>
  )
}

export function ShareSheet({ share, onClose }: { share: ShareTarget; onClose: () => void }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const copy = async () => {
    if (await copyText(share.url)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center" role="dialog" aria-modal="true" aria-label="Share">
      <div className="absolute inset-0 bg-black/40 animate-fade-in" onClick={onClose} />
      <div
        className="relative w-full md:max-w-md bg-white rounded-t-3xl md:rounded-3xl shadow-xl p-5 animate-fade-up"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 20px)' }}
      >
        <div className="flex items-center justify-between mb-1">
          <h2 className="font-bold text-gray-900 text-lg">Share</h2>
          <button type="button" onClick={onClose} className="p-2 -mr-2 rounded-full hover:bg-gray-100" aria-label="Close">
            <FiX size={18} className="text-gray-500" />
          </button>
        </div>
        <p className="text-sm text-gray-500 mb-4 line-clamp-2">{share.title}</p>
        <div className="grid grid-cols-5 gap-2 mb-5">
          {SHARE_CHANNELS.map((c) => (
            <a
              key={c.id}
              href={c.href(share)}
              target={c.id === 'email' ? undefined : '_blank'}
              rel="noopener noreferrer"
              onClick={() => setTimeout(onClose, 300)}
              className="flex flex-col items-center gap-1.5 group"
            >
              <span className={`w-12 h-12 rounded-full flex items-center justify-center shadow-sm transition-transform group-hover:-translate-y-0.5 ${CHANNEL_STYLE[c.id].className}`}>
                {CHANNEL_STYLE[c.id].icon}
              </span>
              <span className="text-[11px] font-medium text-gray-600">{c.label}</span>
            </a>
          ))}
        </div>
        <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-2xl pl-3 pr-1.5 py-1.5">
          <span className="flex-1 min-w-0 truncate text-sm text-gray-600" title={share.url}>
            {share.url.replace(/^https?:\/\//, '')}
          </span>
          <button
            type="button"
            onClick={copy}
            className={`shrink-0 inline-flex items-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-xl transition-colors ${
              copied ? 'bg-green-600 text-white' : 'bg-cocoa text-white hover:bg-cocoa-soft'
            }`}
          >
            {copied ? <FiCheck size={15} /> : <FiCopy size={15} />} {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
        {canShareNatively(share) && (
          <button
            type="button"
            onClick={async () => {
              if ((await shareNatively(share)) === 'shared') onClose()
            }}
            className="mt-3 w-full inline-flex items-center justify-center gap-2 text-sm font-semibold text-gray-600 py-2.5 rounded-xl hover:bg-gray-50"
          >
            <FiMoreHorizontal size={16} /> More apps
          </button>
        )}
      </div>
    </div>,
    document.body,
  )
}
