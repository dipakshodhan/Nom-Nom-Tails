import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiEdit2, FiPlus, FiTrash2 } from 'react-icons/fi'
import PageHeader from '../components/PageHeader'
import { heroActionClass } from '../components/PageHero'
import PetRecommendation from '../components/PetRecommendation'
import { useAuth } from '../context/AuthContext'
import { usePlanCatalog } from '../hooks/usePlanCatalog'
import { PetsApi } from '../lib/api'
import { ACTIVITY_LABELS, ALLERGEN_LABELS, formatAge } from '../lib/petPlan'
import type { Pet } from '../types'
import EmptyArt from '../components/EmptyArt'

const petsApi = new PetsApi()

export default function Pets() {
  const navigate = useNavigate()
  const { token } = useAuth()
  const { recommendFor, loading: plansLoading } = usePlanCatalog()
  const [pets, setPets] = useState<Pet[] | null>(null)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  useEffect(() => {
    if (!token) {
      navigate('/login', { replace: true, state: { from: '/pets' } })
      return
    }
    petsApi
      .list(token)
      .then(setPets)
      .catch(() => {
        setPets([])
        setError('Could not load your pets.')
      })
  }, [token, navigate])

  const remove = async (id: string) => {
    if (!token) return
    setConfirmDelete(null)
    try {
      await petsApi.remove(token, id)
      setPets((list) => list?.filter((p) => p.id !== id) ?? null)
    } catch {
      setError("Couldn't remove that furbaby. Please try again.")
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <PageHeader
        title="My pets"
        eyebrow="Furbabies"
        sub="Portions sized to each pup."
        right={
          <button
            onClick={() => navigate('/pets/new')}
            className={heroActionClass}
          >
            <FiPlus size={15} /> Add
          </button>
        }
      />
      <div className="max-w-lg mx-auto px-4 py-4 flex flex-col gap-4">
        {pets === null ? (
          <div className="h-48 rounded-2xl skeleton-shimmer" />
        ) : pets.length === 0 ? (
          <div className="text-center py-16">
            <EmptyArt />
            <p className="font-bold text-gray-800">{error || 'Tell us about your furbaby'}</p>
            <p className="text-sm text-gray-500 mt-1 mb-5">We'll suggest a meal plan and how much to serve each day.</p>
            <button onClick={() => navigate('/pets/new')} className="bg-cocoa text-white font-bold px-6 py-3 rounded-2xl">
              Add my furbaby
            </button>
          </div>
        ) : (
          pets.map((pet) => (
            <div key={pet.id} className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4">
              <div className="flex items-start gap-3 mb-3">
                <div className="w-12 h-12 rounded-full bg-orange-100 text-orange-700 flex items-center justify-center font-display text-xl shrink-0">
                  {pet.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-display text-xl text-gray-900 leading-tight">{pet.name}</p>
                  <p className="text-xs text-gray-500">
                    {formatAge(pet.ageMonths)} · {pet.weightKg} kg · {ACTIVITY_LABELS[pet.activity].label}
                  </p>
                  {pet.allergies.length > 0 && (
                    <p className="text-xs text-orange-700 mt-0.5">
                      Allergic to {pet.allergies.map((a) => ALLERGEN_LABELS[a].toLowerCase()).join(', ')}
                    </p>
                  )}
                </div>
                <button
                  onClick={() => navigate(`/pets/${pet.id}`, { state: { pet } })}
                  className="p-2 rounded-full hover:bg-gray-100 text-gray-400"
                  aria-label={`Edit ${pet.name}`}
                >
                  <FiEdit2 size={16} />
                </button>
                <button
                  onClick={() => setConfirmDelete(pet.id)}
                  className="p-2 rounded-full hover:bg-red-50 text-gray-400 hover:text-red-500"
                  aria-label={`Remove ${pet.name}`}
                >
                  <FiTrash2 size={16} />
                </button>
              </div>
              {confirmDelete === pet.id && (
                <div className="flex items-center gap-2 bg-red-50 rounded-xl p-3 mb-3 animate-fade-up">
                  <p className="text-xs text-red-600 flex-1">Remove {pet.name}'s profile?</p>
                  <button onClick={() => setConfirmDelete(null)} className="text-xs font-semibold text-gray-500 px-2 py-1">
                    Cancel
                  </button>
                  <button onClick={() => remove(pet.id)} className="text-xs font-semibold text-white bg-red-500 rounded-lg px-3 py-1">
                    Remove
                  </button>
                </div>
              )}
              {plansLoading ? <div className="h-32 rounded-2xl skeleton-shimmer" /> : <PetRecommendation pet={pet} rec={recommendFor(pet)} />}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
