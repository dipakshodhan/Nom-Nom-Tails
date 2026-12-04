export function ProductCardSkeleton() {
  return (
    <div className="bg-white rounded-3xl p-2 shadow-sm ring-1 ring-orange-100/70 flex flex-col">
      <div className="w-full aspect-square rounded-2xl skeleton-shimmer" />
      <div className="px-1.5 pt-2.5 pb-1 flex flex-col gap-2">
        <div className="h-3.5 w-3/4 rounded-full skeleton-shimmer" />
        <div className="h-3 w-full rounded-full skeleton-shimmer" />
        <div className="flex items-center justify-between pt-2">
          <div className="h-4 w-10 rounded-full skeleton-shimmer" />
          <div className="h-7 w-16 rounded-full skeleton-shimmer" />
        </div>
      </div>
    </div>
  )
}

export function MealPlanSkeleton() {
  return (
    <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
      <div className="w-full h-44 skeleton-shimmer" />
      <div className="p-4 flex flex-col gap-2.5">
        <div className="h-4 w-2/3 rounded-full skeleton-shimmer" />
        <div className="h-3 w-full rounded-full skeleton-shimmer" />
        <div className="h-3 w-5/6 rounded-full skeleton-shimmer" />
        <div className="h-11 w-full rounded-xl skeleton-shimmer mt-2" />
      </div>
    </div>
  )
}
