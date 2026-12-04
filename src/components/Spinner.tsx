import Puppy from './Puppy'

/** Full-page loader: our puppy bouncing on its shadow. Inline loader: the small spinner. */
export default function Spinner({ fullPage = false }: { fullPage?: boolean }) {
  if (fullPage) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]" role="status" aria-label="Loading">
        <div className="pup-bounce">
          <Puppy size={72} excited />
        </div>
        <span className="pup-shadow block w-14 h-2.5 rounded-full bg-cocoa -mt-1" />
        <span className="mt-3 text-xs font-semibold text-gray-400">Fetching…</span>
      </div>
    )
  }
  return <span className="loading loading-spinner loading-md text-orange-700" />
}
