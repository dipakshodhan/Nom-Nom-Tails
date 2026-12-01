export default function Spinner({ fullPage = false }: { fullPage?: boolean }) {
  if (fullPage) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <span className="loading loading-spinner loading-lg text-orange-700" />
      </div>
    )
  }
  return <span className="loading loading-spinner loading-md text-orange-700" />
}
