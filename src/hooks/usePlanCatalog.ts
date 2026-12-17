import { useCallback, useEffect, useMemo, useState } from 'react'
import { MealPlansApi, ProductsApi } from '../lib/api'
import { recommend } from '../lib/petPlan'
import type { MealPlan, Pet, PetInput, Product } from '../types'

const mealPlansApi = new MealPlansApi()
const productsApi = new ProductsApi()

/** Active meal plans and dishes sized by weight, for recommending a dish or plan and a portion to a pet. */
export function usePlanCatalog() {
  const [plans, setPlans] = useState<MealPlan[] | null>(null)
  const [products, setProducts] = useState<Product[] | null>(null)

  useEffect(() => {
    mealPlansApi
      .list()
      .then((list) => setPlans(list.filter((p) => p.isActive)))
      .catch(() => setPlans([]))
    productsApi.list().then(setProducts).catch(() => setProducts([]))
  }, [])

  // Average calories per 100 g across a plan's dishes, when the kitchen has entered them.
  const density = useCallback(
    (plan: MealPlan) => {
      const values = plan.dishes
        .map((d) => products?.find((p) => p.id === d.dishId)?.nutrition?.kcalPer100g)
        .filter((v): v is number => typeof v === 'number' && v > 0)
      return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
    },
    [products],
  )

  const sized = useMemo(() => (products ?? []).filter((p) => p.isActive && p.sizing), [products])
  const recommendFor = useCallback((pet: PetInput | Pet) => recommend(pet, plans ?? [], density, sized), [plans, density, sized])
  return { plans, loading: plans === null || products === null, recommendFor }
}
