import { GiPawPrint } from 'react-icons/gi'

/** Full-page loader: three paws stepping in turn. Inline loader: the small spinner. */
export default function Spinner({ fullPage = false }: { fullPage?: boolean }) {
  if (fullPage) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]" role="status" aria-label="Loading">
        <div className="paw-loader flex items-end gap-2 text-orange-500">
          <span className="-rotate-12"><GiPawPrint size={22} /></span>
          <span className="mb-2 rotate-6"><GiPawPrint size={22} /></span>
          <span className="-rotate-6"><GiPawPrint size={22} /></span>
        </div>
      </div>
    )
  }
  return <span className="loading loading-spinner loading-md text-orange-700" />
}
