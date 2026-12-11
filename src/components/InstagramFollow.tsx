import { FaInstagram } from 'react-icons/fa'
import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from '../lib/social'

/** "Follow @nomnomtails" pill that opens our Instagram in a new tab. */
export default function InstagramFollow({ className = '' }: { className?: string }) {
  return (
    <a
      href={INSTAGRAM_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Follow @${INSTAGRAM_HANDLE} on Instagram`}
      className={`inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#f58529] via-[#dd2a7b] to-[#8134af] px-4 py-2 text-sm font-semibold text-white shadow-sm transition-transform hover:scale-[1.03] active:scale-95 ${className}`}
    >
      <FaInstagram size={18} />
      <span>
        Follow <span className="font-bold">@{INSTAGRAM_HANDLE}</span>
      </span>
    </a>
  )
}
