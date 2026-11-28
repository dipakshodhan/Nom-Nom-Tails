import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiArrowLeft } from 'react-icons/fi'

/** Sticky white header with a back button, used by the account sub-pages. */
export default function PageHeader({ title, right }: { title: string; right?: ReactNode }) {
  const navigate = useNavigate()
  return (
    <div className="bg-white px-4 pt-6 pb-4 border-b border-gray-100 sticky top-0 z-10">
      <div className="flex items-center gap-3 max-w-lg mx-auto">
        <button onClick={() => navigate(-1)} className="p-2 rounded-full hover:bg-gray-100 transition-colors">
          <FiArrowLeft size={20} className="text-gray-700" />
        </button>
        <h1 className={`text-lg font-bold text-gray-900${right !== undefined ? ' flex-1' : ''}`}>{title}</h1>
        {right}
      </div>
    </div>
  )
}
