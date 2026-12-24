import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { FiArrowLeft, FiCheck, FiMoon } from 'react-icons/fi'
import { GiPawPrint, GiRunningShoe, GiTennisBall } from 'react-icons/gi'
import PetRecommendation from '../components/PetRecommendation'
import Toggle from '../components/Toggle'
import { useAuth } from '../context/AuthContext'
import { usePlanCatalog } from '../hooks/usePlanCatalog'
import { ApiError, PetsApi } from '../lib/api'
import { ACTIVITY_LABELS, ALLERGEN_LABELS } from '../lib/petPlan'
import PawPattern from '../components/PawPattern'
import Puppy from '../components/Puppy'
import { ALLERGENS, type Activity, type Allergen, type Pet, type PetInput } from '../types'

const petsApi = new PetsApi()
const STEPS = ['Name', 'Age & weight', 'Lifestyle', 'Allergies'] as const

const empty: PetInput = { name: '', ageMonths: 24, weightKg: 0, activity: 'NORMAL', isNeutered: true, allergies: [] }

/**
 * Pet profile in four short steps, then a portion and meal plan suggestion.
 * Opened right after sign-up (onboarding), from My pets to add another, or to edit one (/pets/:id).
 */
export default function PetProfile() {
  const navigate = useNavigate()
  const { id } = useParams()
  const state = useLocation().state as { onboarding?: boolean; from?: string; pet?: Pet } | null
  const onboarding = !!state?.onboarding
  const after = state?.from && state.from !== '/profile' ? state.from : '/'
  const { token, user } = useAuth()
  const { recommendFor, loading: plansLoading } = usePlanCatalog()

  const [pet, setPet] = useState<PetInput>(state?.pet ?? empty)
  const [weightText, setWeightText] = useState(state?.pet ? String(state.pet.weightKg) : '')
  const [step, setStep] = useState(0)
  const [saved, setSaved] = useState<Pet | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token) navigate('/login', { replace: true, state: { from: '/pets/new' } })
  }, [token, navigate])

  // Editing by link: load the pet if it wasn't passed along.
  useEffect(() => {
    if (!id || state?.pet || !token) return
    petsApi
      .list(token)
      .then((list) => {
        const found = list.find((p) => p.id === id)
        if (!found) return navigate('/pets', { replace: true })
        setPet(found)
        setWeightText(String(found.weightKg))
      })
      .catch(() => setError('Could not load this pet.'))
  }, [id, state?.pet, token, navigate])

  const years = Math.floor(pet.ageMonths / 12)
  const months = pet.ageMonths % 12
  const setAge = (y: number, m: number) => setPet((p) => ({ ...p, ageMonths: Math.max(1, y * 12 + m) }))
  const toggleAllergy = (a: Allergen) =>
    setPet((p) => ({ ...p, allergies: p.allergies.includes(a) ? p.allergies.filter((x) => x !== a) : [...p.allergies, a] }))

  const weight = Number(weightText)
  const stepValid = [pet.name.trim().length > 0, weight >= 0.5 && weight <= 120 && pet.ageMonths >= 1, true, true][step]

  const next = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!stepValid) return
    setError('')
    if (step < STEPS.length - 1) {
      setStep(step + 1)
      return
    }
    if (!token) return
    setSaving(true)
    try {
      const body = { ...pet, name: pet.name.trim(), weightKg: weight }
      setSaved(id ? await petsApi.update(token, id, body) : await petsApi.create(token, body))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const back = () => (step === 0 ? navigate(-1) : setStep(step - 1))

  if (saved) {
    const rec = recommendFor(saved)
    return (
      <Shell>
        <div className="text-center pt-8 pb-5">
          <div className="w-16 h-16 mx-auto rounded-full bg-green-100 text-green-600 flex items-center justify-center mb-3 animate-pop">
            <FiCheck size={30} strokeWidth={3} />
          </div>
          <h1 className="font-display text-2xl text-gray-900">{id ? `${saved.name} is updated` : `Nice to meet you, ${saved.name}!`}</h1>
          <p className="text-sm text-gray-500 mt-1">Here's what we'd serve, based on what you told us.</p>
        </div>
        {plansLoading ? (
          <div className="h-40 rounded-2xl skeleton-shimmer" />
        ) : (
          <PetRecommendation pet={saved} rec={rec} />
        )}
        <div className="flex flex-col gap-2 mt-5">
          <button
            onClick={() => navigate(onboarding ? after : '/pets', { replace: true })}
            className="w-full border-2 border-orange-300 text-orange-700 font-bold py-3 rounded-xl text-sm"
          >
            {onboarding ? 'Browse the menu first' : 'Back to my pets'}
          </button>
        </div>
      </Shell>
    )
  }

  return (
    <Shell>
      <div className="flex items-center justify-between pt-5 pb-2">
        <button onClick={back} className="p-2 -ml-2 rounded-full hover:bg-gray-100" aria-label="Back">
          <FiArrowLeft size={20} className="text-gray-700" />
        </button>
        {onboarding && (
          <button onClick={() => navigate(after, { replace: true })} className="text-sm font-semibold text-gray-400 hover:text-gray-600">
            Skip for now
          </button>
        )}
      </div>

      <div className="flex gap-1.5 mb-6" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((s, i) => (
          <div key={s} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= step ? 'bg-orange-500' : 'bg-gray-200'}`} />
        ))}
      </div>

      <form onSubmit={next} className="flex flex-col gap-5">
        {step === 0 && (
          <>
            <Heading
              kicker={onboarding ? `Welcome${user ? `, ${user.name.split(' ')[0]}` : ''}` : id ? 'Edit pet' : 'Add a pet'}
              title="What's your furbaby's name?"
              sub="We'll use it to suggest the right meal plan and portion."
            />
            <input
              autoFocus
              value={pet.name}
              onChange={(e) => setPet({ ...pet, name: e.target.value })}
              aria-label="Your furbaby's name"
              placeholder="e.g. Bruno"
              maxLength={60}
              className="w-full px-4 py-3.5 bg-white border border-gray-200 rounded-2xl text-lg font-semibold outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-100"
            />
          </>
        )}

        {step === 1 && (
          <>
            <Heading kicker={pet.name} title={`How old is ${pet.name}, and how much do they weigh?`} />
            <div>
              <p className="text-xs font-medium text-gray-500 mb-1.5">Age</p>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={years}
                  onChange={(e) => setAge(Number(e.target.value), months)}
                  className="px-3 py-3 bg-white border border-gray-200 rounded-xl text-sm outline-none focus:border-orange-400"
                  aria-label="Years"
                >
                  {Array.from({ length: 21 }, (_, y) => (
                    <option key={y} value={y}>
                      {y} year{y === 1 ? '' : 's'}
                    </option>
                  ))}
                </select>
                <select
                  value={months}
                  onChange={(e) => setAge(years, Number(e.target.value))}
                  className="px-3 py-3 bg-white border border-gray-200 rounded-xl text-sm outline-none focus:border-orange-400"
                  aria-label="Months"
                >
                  {Array.from({ length: 12 }, (_, m) => (
                    <option key={m} value={m} disabled={years === 0 && m === 0}>
                      {m} month{m === 1 ? '' : 's'}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500 mb-1.5">Weight</p>
              <div className="relative">
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min="0.5"
                  max="120"
                  value={weightText}
                  onChange={(e) => setWeightText(e.target.value)}
                  placeholder="e.g. 18"
                  className="w-full pl-4 pr-12 py-3 bg-white border border-gray-200 rounded-xl text-sm outline-none focus:border-orange-400"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm text-gray-400">kg</span>
              </div>
              <div className="flex gap-2 mt-2 flex-wrap">
                {[
                  ['Small', 6],
                  ['Medium', 15],
                  ['Large', 28],
                  ['Giant', 45],
                ].map(([label, kg]) => (
                  <button
                    type="button"
                    key={label}
                    onClick={() => setWeightText(String(kg))}
                    className="text-xs px-3 py-1.5 rounded-full border border-orange-100 bg-orange-50 text-orange-700 font-semibold"
                  >
                    {label} · ~{kg} kg
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-gray-400 mt-1.5">Not sure? Pick the closest size and update it later.</p>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <Heading kicker={pet.name} title={`How active is ${pet.name}?`} />
            <div className="flex flex-col gap-2">
              {(Object.keys(ACTIVITY_LABELS) as Activity[]).map((a) => (
                <button
                  type="button"
                  key={a}
                  onClick={() => setPet({ ...pet, activity: a })}
                  className={`flex items-center gap-3 px-4 py-3 rounded-2xl border-2 text-left transition-colors ${
                    pet.activity === a ? 'border-orange-400 bg-orange-50' : 'border-gray-100 bg-white'
                  }`}
                >
                  <span className="text-2xl text-orange-700">{a === 'LOW' ? <FiMoon /> : a === 'NORMAL' ? <GiTennisBall /> : <GiRunningShoe />}</span>
                  <span>
                    <span className="block font-bold text-gray-800 text-sm">{ACTIVITY_LABELS[a].label}</span>
                    <span className="block text-xs text-gray-500">{ACTIVITY_LABELS[a].hint}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-3 bg-white rounded-2xl px-4 py-3 border border-gray-100">
              <span className="text-sm font-semibold text-gray-700">Spayed or neutered</span>
              <Toggle label="Spayed or neutered" enabled={pet.isNeutered} onChange={() => setPet({ ...pet, isNeutered: !pet.isNeutered })} />
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <Heading kicker={pet.name} title={`Is ${pet.name} allergic to anything?`} sub="Tap all that apply. We'll keep these out of the plan we suggest." />
            <div className="grid grid-cols-2 gap-2">
              {ALLERGENS.map((a) => {
                const on = pet.allergies.includes(a)
                return (
                  <button
                    type="button"
                    key={a}
                    onClick={() => toggleAllergy(a)}
                    aria-pressed={on}
                    className={`flex items-center justify-between px-4 py-3 rounded-2xl border-2 text-sm font-semibold transition-colors ${
                      on ? 'border-orange-400 bg-orange-50 text-orange-800' : 'border-gray-100 bg-white text-gray-700'
                    }`}
                  >
                    {ALLERGEN_LABELS[a]}
                    {on && <FiCheck size={16} strokeWidth={3} />}
                  </button>
                )
              })}
            </div>
            <p className="text-xs text-gray-400 text-center">No allergies? Just tap below.</p>
          </>
        )}

        {error && <p className="bg-red-50 border border-red-200 text-red-600 text-sm rounded-xl px-4 py-3">{error}</p>}

        <button
          type="submit"
          disabled={!stepValid || saving}
          className="w-full bg-cocoa hover:bg-cocoa-soft disabled:opacity-40 text-white font-bold py-3.5 rounded-xl transition-colors shadow-lg shadow-cocoa/15 flex items-center justify-center gap-2"
        >
          {saving ? (
            <span className="loading loading-spinner loading-sm" />
          ) : step === STEPS.length - 1 ? (
            <>
              <GiPawPrint /> {pet.allergies.length ? 'See my recommendation' : 'No allergies, show my plan'}
            </>
          ) : (
            'Continue'
          )}
        </button>
      </form>
    </Shell>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-cream">
      <div className="max-w-md mx-auto px-5 pb-12">{children}</div>
    </div>
  )
}

function Heading({ kicker, title, sub }: { kicker: string; title: string; sub?: string }) {
  return (
    <div className="relative overflow-hidden rounded-3xl bg-cocoa text-white p-4 pr-[96px] shadow-lg shadow-cocoa/20">
      <span className="absolute -right-16 -top-16 w-48 h-48 rounded-full bg-orange-500/30 blur-2xl" aria-hidden />
      <PawPattern />
      <p className="relative inline-flex rounded-full bg-orange-500 text-cocoa text-[11px] font-extrabold px-2.5 py-1 mb-1.5">{kicker}</p>
      <h1 className="relative font-display text-2xl font-extrabold leading-[1.1]">{title}</h1>
      {sub && <p className="relative text-sm text-white/75 mt-1">{sub}</p>}
      <div className="absolute right-3 bottom-0" aria-hidden>
        <Puppy peek size={84} className="pup-peek-in" />
      </div>
    </div>
  )
}
