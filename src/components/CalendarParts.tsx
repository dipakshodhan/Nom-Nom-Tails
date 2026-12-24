import { FiChevronLeft, FiChevronRight } from 'react-icons/fi'

export const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'] as const
export const WEEKDAY_HEADERS = ['Su', 'M', 'T', 'W', 'Th', 'F', 'S']

export interface MonthCursor {
  year: number
  month: number
}

export function currentMonth(): MonthCursor {
  const d = new Date()
  return { year: d.getFullYear(), month: d.getMonth() }
}

export function prevMonth(c: MonthCursor): MonthCursor {
  return { year: c.month === 0 ? c.year - 1 : c.year, month: c.month === 0 ? 11 : c.month - 1 }
}

export function nextMonth(c: MonthCursor): MonthCursor {
  return { year: c.month === 11 ? c.year + 1 : c.year, month: c.month === 11 ? 0 : c.month + 1 }
}

export function toDateString(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Splits a month into weeks of 7 cells, padding with nulls. */
export function buildWeeks<T>(cursor: MonthCursor, makeCell: (date: Date) => T): (T | null)[][] {
  const first = new Date(cursor.year, cursor.month, 1)
  const last = new Date(cursor.year, cursor.month + 1, 0)
  const cells: (T | null)[] = []
  for (let i = 0; i < first.getDay(); i++) cells.push(null)
  for (let d = 1; d <= last.getDate(); d++) cells.push(makeCell(new Date(cursor.year, cursor.month, d)))
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: (T | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

export function MonthNav({ cursor, onChange }: { cursor: MonthCursor; onChange: (c: MonthCursor) => void }) {
  return (
    <>
      <div className="flex items-center justify-between mb-3">
        <button onClick={() => onChange(prevMonth(cursor))} aria-label="Previous month" className="p-2.5 hover:bg-gray-100 rounded-full transition-colors">
          <FiChevronLeft size={18} className="text-gray-600" />
        </button>
        <span className="text-sm font-bold text-gray-800">
          {new Date(cursor.year, cursor.month).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
        </span>
        <button onClick={() => onChange(nextMonth(cursor))} aria-label="Next month" className="p-2.5 hover:bg-gray-100 rounded-full transition-colors">
          <FiChevronRight size={18} className="text-gray-600" />
        </button>
      </div>
      <div className="grid grid-cols-7 mb-1">
        {WEEKDAY_HEADERS.map((d) => (
          <div key={d} className="text-center text-xs text-gray-400 font-medium py-1">
            {d}
          </div>
        ))}
      </div>
    </>
  )
}

export function CalendarLegend({ lastLabel }: { lastLabel: string }) {
  return (
    <div className="flex items-center gap-4 mt-3 pt-3 border-t border-gray-100">
      <div className="flex items-center gap-1.5 text-xs text-gray-400">
        <div className="w-3 h-3 rounded-full bg-orange-500" /> Selected
      </div>
      <div className="flex items-center gap-1.5 text-xs text-gray-400">
        <div className="w-3 h-3 rounded-full border border-gray-300" /> Available
      </div>
      <div className="flex items-center gap-1.5 text-xs text-gray-400">
        <div className="w-3 h-3 rounded-full bg-gray-100" /> {lastLabel}
      </div>
    </div>
  )
}

export function RadioDot({ selected }: { selected: boolean }) {
  return (
    <div
      className={`w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-colors ${
        selected ? 'border-orange-500 bg-orange-500' : 'border-gray-300'
      }`}
    >
      {selected && <div className="w-2 h-2 rounded-full bg-white" />}
    </div>
  )
}
