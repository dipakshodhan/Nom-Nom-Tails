import type { Campaign, MealPlan, Product, TimeSlot } from '../types'

// Sample data for demo mode. Products and meal plans were copied from the live API
// (api.nomnomtails.com) on 28 Nov 2026; long dish descriptions are shortened.
// Time slots and campaigns are made up, because the live API only returns them to signed-in users.

const IMG = 'https://nomnomtails.com/storage/dog-dash'

export const products: Product[] = [
  {
    id: 'cmp4actgq001507ryr3pc7rpy',
    name: 'Classic Chicken Bowl: Daily Meal for Community Dogs',
    description:
      'Cooked fresh every morning in our Sahakar Nagar Kindness Kitchen, this bowl gives community dogs the nourishment they need to thrive on the streets.',
    price: 3500,
    imageUrl: `${IMG}/products/cmp4actgq001507ryr3pc7rpy/aadb9f30-cd09-4c7f-8b5b-ff8c3879b592.avif`,
    isActive: true,
  },
  {
    id: 'cmp5humwo003k07ry9rkjnyrj',
    name: 'SmartBase: Boneless & Veggies Patty (250 g x 5 Patties)',
    description: "The ultimate foundational protein mix for your dog's daily bowl. No chopping, no measuring, zero guesswork.",
    price: 49900,
    imageUrl: `${IMG}/products/cmp5humwo003k07ry9rkjnyrj/36da25f6-0de8-40ee-ae1d-443854df3f39.avif`,
    isActive: true,
  },
  {
    id: 'cmp5hwcb5003o07ryhf1tvl9k',
    name: 'SmartBase: Organ Boost Patty (250g x 2 Patties)',
    description:
      'The essential weekly nutrient reload. A high-value blend of prime chicken, iron-rich liver, and zinc-dense gizzards.',
    price: 19900,
    imageUrl: `${IMG}/products/cmp5hwcb5003o07ryhf1tvl9k/0a297593-3b7f-4d46-8a05-98b230b11b17.avif`,
    isActive: true,
  },
  {
    id: 'cmrj7g58x000c07r6uxmp7oed',
    name: 'abc',
    description: 'abcbabcabcbabc',
    price: 1000,
    imageUrl: `${IMG}/products/cmrj7g58x000c07r6uxmp7oed/6a26765c-c359-477a-879f-32a9f0b4da66.avif`,
    isActive: true,
  },
]

export const mealPlans: MealPlan[] = [
  {
    id: 'cmpid9fay001w07o54sjay16s',
    name: 'Classic Chicken Bowl 1 kg Monthly Subscription',
    description:
      'Nourishment for the Streeties You Love.\n\nYou show up for your neighbourhood streeties every single day. We’re here to make that daily act of compassion easier, healthier, and much more sustainable for you. Cooked fresh every morning in our Sahakar Nagar Kindness Kitchen, this bowl gives community dogs the exact nourishment they need to thrive on the streets, without straining your budget.',
    price: 105000,
    imageUrl: `${IMG}/meal-plans/cmpid9fay001w07o54sjay16s/7a5b9598-880d-4e0c-9f39-03c9768bb6b6.avif`,
    isActive: true,
    dishes: [
      {
        id: 'cmpid9fb0001x07o5xeldl212',
        dishId: 'cmp4actgq001507ryr3pc7rpy',
        name: 'Classic Chicken Bowl: Daily Meal for Community Dogs',
        description: 'Nourishment for the Streeties You Love. Cooked fresh every morning in our Sahakar Nagar Kindness Kitchen.',
        price: 3500,
        imageUrl: `${IMG}/products/cmp4actgq001507ryr3pc7rpy/aadb9f30-cd09-4c7f-8b5b-ff8c3879b592.avif`,
        isActive: false,
      },
    ],
  },
  {
    id: 'cmp5huywn003m07ryei7sanhy',
    name: 'SmartBase: 7-Day Balanced Meal',
    description:
      "The perfect nutritional rotation, pre-portioned for the week. 5 days of lean muscle maintenance balanced with 2 days of vital organ nourishment. Zero prep, zero guesswork.\n\nThe Biologically Perfect Week\nWe created the SmartBase: 7-Day Balanced Meal to take the mental load completely off your shoulders. In a biologically appropriate whole-food diet, dogs thrive on a specific rotation of lean meats and rich organs. Feeding heavy organ meat every day can overload their system, while feeding none deprives them of nature's multivitamin.\n\nThe 5:2 ratio is the sweet spot. We’ve pre-portioned and perfectly balanced your dog's entire week so you just have to reach into the freezer, boil, and serve.",
    price: 69900,
    imageUrl: `${IMG}/meal-plans/cmp5huywn003m07ryei7sanhy/cca9933d-f1c6-4052-a7f2-b0a5c4757f8d.avif`,
    isActive: true,
    dishes: [
      {
        id: 'cmpurp7hm000007o09p1b8hhv',
        dishId: 'cmp5humwo003k07ry9rkjnyrj',
        name: 'SmartBase: Boneless & Veggies Patty (250 g x 5 Patties)',
        description: "The ultimate foundational protein mix for your dog's daily bowl. No chopping, no measuring, zero guesswork.",
        price: 49900,
        imageUrl: `${IMG}/products/cmp5humwo003k07ry9rkjnyrj/36da25f6-0de8-40ee-ae1d-443854df3f39.avif`,
        isActive: false,
      },
      {
        id: 'cmpurp7ho000107o0k0pkow0s',
        dishId: 'cmp5hwcb5003o07ryhf1tvl9k',
        name: 'SmartBase: Organ Boost Patty (250g x 2 Patties)',
        description: 'The essential weekly nutrient reload. A high-value blend of prime chicken, iron-rich liver, and zinc-dense gizzards.',
        price: 19900,
        imageUrl: `${IMG}/products/cmp5hwcb5003o07ryhf1tvl9k/0a297593-3b7f-4d46-8a05-98b230b11b17.avif`,
        isActive: false,
      },
    ],
  },
]

const days = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'] as const
export const timeSlots: TimeSlot[] = days.flatMap((day) => [
  { id: `slot-${day}-am`, day, startTime: '07:00', endTime: '09:00', isActive: true },
  { id: `slot-${day}-pm`, day, startTime: '17:00', endTime: '19:00', isActive: true },
])

export const campaigns: Campaign[] = [
  {
    id: 'demo-campaign-vaccines',
    name: 'Vaccinate a Streetie',
    description: 'Anti-rabies and core vaccines for community dogs in Sahakar Nagar.',
    imageUrl: null,
    costAmount: 25000,
    summary: { totalRaised: 162500, successfulContributionCount: 65 },
  },
]
