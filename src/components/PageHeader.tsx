import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiArrowLeft } from 'react-icons/fi'

/** Sticky white header with a back button, used by the account sub-pages. */
export default function PageHeader({ title, right }: { title: string; right?: ReactNode }) {
  const navigate = useNavigate()
  return (
    <div
      className="bg-white/85 backdrop-blur-lg backdrop-saturate-150 px-4 pb-4 border-b border-gray-100 sticky top-0 z-10"
      style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1.5rem)' }}
    >
      <div className="flex items-center gap-3 max-w-lg mx-auto">
        <button
          onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/profile'))}
          className="p-2 rounded-full hover:bg-gray-100 transition-colors"
          aria-label="Back"
        >
          <FiArrowLeft size={20} className="text-gray-700" />
        </button>
        <h1 className={`text-lg font-bold text-gray-900${right !== undefined ? ' flex-1' : ''}`}>{title}</h1>
        {right}
      </div>
    </div>
  )
}
