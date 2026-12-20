import type { Campaign, MealPlan, Product, ServiceableArea } from '../types'

// Sample data for demo mode. Products and meal plans were copied from the live API
// (api.nomnomtails.com) on 28 Nov 2026; long dish descriptions are shortened.
// Campaigns are made up, because the live API only returns them to signed-in users.

// Photos are bundled with the demo (copied from nomnomtails.com/storage/dog-dash) so the
// preview works where outside images are blocked.
const photos = import.meta.glob<string>('./img/*.avif', { eager: true, import: 'default' })
const img = (file: string) => photos[`./img/${file}`]

export const products: Product[] = [
  {
    // SAMPLE sized dish (like EasyBase) so the weight-band pages can be previewed in demo mode.
    id: 'demo-easybase',
    slug: 'easybase',
    isCommunityMeal: true, // like live: ticked so orders count towards the dogs-fed meter
    name: 'EasyBase: Chicken Gravy with Rice',
    description: 'Fresh chicken gravy with rice, portioned to your dog\'s weight. One or two meals a day.',
    price: 5300,
    imageUrl: img('meal-plans-7a5b9598-880d-4e0c-9f39-03c9768bb6b6.avif'),
    isActive: true,
    sizing: {
      mealsPerDay: 2,
      mealOptions: [1, 2],
      deliveryFeePerDay: 2000,
      trial: true,
      weeklyDiscountPct: 2,
      monthlyDiscountPct: 5,
      sizes: [
        { id: 's', name: 'Small', maxWeightKg: 10, baseGrams: 200, options: { GRAVY_RICE: { grams: 200, mealPrice: 5300 } } },
        { id: 'm', name: 'Medium', maxWeightKg: 20, baseGrams: 350, options: { GRAVY_RICE: { grams: 350, mealPrice: 8900 } } },
        { id: 'l', name: 'Large', maxWeightKg: 35, baseGrams: 550, options: { GRAVY_RICE: { grams: 550, mealPrice: 15000 } } },
      ],
      styles: [{ id: 'GRAVY_RICE', label: 'With rice' }],
      terms: [
        { id: 'WEEK', label: 'Weekly', days: 7, discountPct: 2 },
        { id: 'MONTH', label: 'Monthly', days: 30, discountPct: 5 },
      ],
    },
  },
  {
    id: 'cmp4actgq001507ryr3pc7rpy',
    name: 'Classic Chicken Bowl: Daily Meal for Community Dogs',
    description:
      'Cooked fresh every morning in our Sahakar Nagar Kindness Kitchen, this bowl gives community dogs the nourishment they need to thrive on the streets.',
    price: 3500,
    imageUrl: img('products-aadb9f30-cd09-4c7f-8b5b-ff8c3879b592.avif'),
    isActive: true,
  },
  {
    id: 'cmp5humwo003k07ry9rkjnyrj',
    name: 'SmartBase: Boneless & Veggies Patty (250 g x 5 Patties)',
    description: "The ultimate foundational protein mix for your dog's daily bowl. No chopping, no measuring, zero guesswork.",
    price: 49900,
    imageUrl: img('products-36da25f6-0de8-40ee-ae1d-443854df3f39.avif'),
    isActive: true,
  },
  {
    id: 'cmp5hwcb5003o07ryhf1tvl9k',
    name: 'SmartBase: Organ Boost Patty (250g x 2 Patties)',
    description:
      'The essential weekly nutrient reload. A high-value blend of prime chicken, iron-rich liver, and zinc-dense gizzards.',
    price: 19900,
    imageUrl: img('products-0a297593-3b7f-4d46-8a05-98b230b11b17.avif'),
    isActive: true,
  },
  {
    id: 'cmrj7g58x000c07r6uxmp7oed',
    name: 'abc',
    description: 'abcbabcabcbabc',
    price: 1000,
    imageUrl: img('products-6a26765c-c359-477a-879f-32a9f0b4da66.avif'),
    isActive: true,
  },
]

// Ingredient details are SAMPLE values for the demo only, so the dish page can be previewed.
// The real ones are entered by the kitchen on the admin page (Products > Edit).
const sampleDetails: Record<string, Partial<Product>> = {
  cmp4actgq001507ryr3pc7rpy: {
    ingredients: ['Chicken', 'Rice', 'Pumpkin', 'Turmeric'],
    allergens: ['chicken', 'rice'],
    nutrition: { kcalPer100g: 140, proteinPct: 11, fatPct: 5, fibrePct: 1, moisturePct: 70 },
    benefits: 'A filling, gentle bowl: lean chicken for protein, rice for slow energy and pumpkin for easy digestion. Made for dogs who live outdoors.',
    isCommunityMeal: true,
  },
  cmp5humwo003k07ry9rkjnyrj: {
    ingredients: ['Boneless chicken', 'Carrot', 'Beans', 'Spinach'],
    allergens: ['chicken'],
    nutrition: { kcalPer100g: 125, proteinPct: 15, fatPct: 5, fibrePct: 1.5, moisturePct: 72 },
    benefits: 'Lean muscle meat with vegetables for fibre and vitamins, pre-portioned so daily feeding stays consistent.',
  },
  cmp5hwcb5003o07ryhf1tvl9k: {
    ingredients: ['Chicken', 'Chicken liver', 'Chicken gizzard'],
    allergens: ['chicken'],
    nutrition: { kcalPer100g: 150, proteinPct: 17, fatPct: 7, moisturePct: 70 },
    benefits: 'Liver brings iron and vitamin A, gizzards bring zinc. Twice a week tops up what muscle meat alone misses.',
  },
}
for (const p of products) Object.assign(p, sampleDetails[p.id] ?? {})

export const mealPlans: MealPlan[] = [
  {
    id: 'cmpid9fay001w07o54sjay16s',
    name: 'Classic Chicken Bowl 1 kg Monthly Subscription',
    description:
      'Nourishment for the Streeties You Love.\n\nYou show up for your neighbourhood streeties every single day. We’re here to make that daily act of compassion easier, healthier, and much more sustainable for you. Cooked fresh every morning in our Sahakar Nagar Kindness Kitchen, this bowl gives community dogs the exact nourishment they need to thrive on the streets, without straining your budget.',
    price: 105000,
    imageUrl: img('meal-plans-7a5b9598-880d-4e0c-9f39-03c9768bb6b6.avif'),
    isActive: true,
    dishes: [
      {
        id: 'cmpid9fb0001x07o5xeldl212',
        dishId: 'cmp4actgq001507ryr3pc7rpy',
        name: 'Classic Chicken Bowl: Daily Meal for Community Dogs',
        description: 'Nourishment for the Streeties You Love. Cooked fresh every morning in our Sahakar Nagar Kindness Kitchen.',
        price: 3500,
        imageUrl: img('products-aadb9f30-cd09-4c7f-8b5b-ff8c3879b592.avif'),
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
    imageUrl: img('meal-plans-cca9933d-f1c6-4052-a7f2-b0a5c4757f8d.avif'),
    isActive: true,
    dishes: [
      {
        id: 'cmpurp7hm000007o09p1b8hhv',
        dishId: 'cmp5humwo003k07ry9rkjnyrj',
        name: 'SmartBase: Boneless & Veggies Patty (250 g x 5 Patties)',
        description: "The ultimate foundational protein mix for your dog's daily bowl. No chopping, no measuring, zero guesswork.",
        price: 49900,
        imageUrl: img('products-36da25f6-0de8-40ee-ae1d-443854df3f39.avif'),
        isActive: false,
      },
      {
        id: 'cmpurp7ho000107o0k0pkow0s',
        dishId: 'cmp5hwcb5003o07ryhf1tvl9k',
        name: 'SmartBase: Organ Boost Patty (250g x 2 Patties)',
        description: 'The essential weekly nutrient reload. A high-value blend of prime chicken, iron-rich liver, and zinc-dense gizzards.',
        price: 19900,
        imageUrl: img('products-0a297593-3b7f-4d46-8a05-98b230b11b17.avif'),
        isActive: false,
      },
    ],
  },
]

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

/** Demo copy of the starting delivery coverage. The real app always reads coverage from the API. */
export const serviceableAreas: ServiceableArea[] = [
  {"pincode": "562110", "areaName": "Devanahalli", "localities": ["Devanahalli Town and surrounding areas"], "zone": "North & Airport Corridor", "latitude": 13.2473, "longitude": 77.712},
  {"pincode": "560300", "areaName": "Kempegowda International Airport", "localities": ["Kempegowda International Airport (KIAL)", "Airport Road belt"], "zone": "North & Airport Corridor", "latitude": 13.1986, "longitude": 77.7066},
  {"pincode": "562149", "areaName": "Bagaluru & Aerospace Park", "localities": ["Bagaluru", "Sathanur", "Chagalahatti", "Gummanahalli", "Marenahalli", "Dasanayakanahalli", "Bandikodigehalli", "Aerospace Park belt", "Mahadevakodigehalli", "Mylanahalli", "Huvinayakanahalli", "Kannur", "Mittaganahalli", "Kadusonnappanahalli", "Bellahalli Bande", "Byrathibande"], "zone": "North & Airport Corridor", "latitude": 13.136, "longitude": 77.67},
  {"pincode": "562157", "areaName": "Chikkajala & Bettahalasur", "localities": ["Chikkajala", "Bettahalasur", "Doddajala", "Hunasamaranahalli", "Tarahunise", "Vidyanagara", "Kadiganahalli", "Meenakunte Hosuru", "Sonnappanahalli", "Maranayakanahalli", "Uttanahalli", "Tarabanahalli", "Kodagalahatti"], "zone": "North & Airport Corridor", "latitude": 13.165, "longitude": 77.625},
  {"pincode": "560063", "areaName": "Air Force Station Yelahanka", "localities": ["Air Force Station Yelahanka", "BSF Campus Yelahanka"], "zone": "North & Airport Corridor", "latitude": 13.135, "longitude": 77.607},
  {"pincode": "560064", "areaName": "Yelahanka & Jakkur", "localities": ["Yelahanka", "Yelahanka New Town", "Singanayakanahalli", "Nitte Meenakshi Institute of Technology (NMIT)", "Govindapura", "Rajanakunte", "Avalahalli (Yelahanka)", "CRPF Campus", "Addiganahalli", "Jakkur", "Kogilu", "Agrahara Layout", "Attur Layout", "Bellahalli"], "zone": "North & Airport Corridor", "latitude": 13.1007, "longitude": 77.5963},
  {"pincode": "560065", "areaName": "Yelahanka (GKVK)", "localities": ["Yelahanka (GKVK & Ambedkar Colony belt)"], "zone": "North & Airport Corridor", "latitude": 13.078, "longitude": 77.577},
  {"pincode": "560092", "areaName": "Sahakar Nagar & Amruthahalli", "localities": ["Sahakar Nagar", "Amruthahalli", "Kodigehalli", "Byatarayanapura", "Telecom Layout"], "zone": "Core North & Northwest", "latitude": 13.062, "longitude": 77.588},
  {"pincode": "560097", "areaName": "Vidyaranyapura", "localities": ["Vidyaranyapura", "Tindlu", "Doddabommasandra", "MS Palya"], "zone": "Core North & Northwest", "latitude": 13.077, "longitude": 77.556},
  {"pincode": "560024", "areaName": "Hebbal", "localities": ["Hebbal", "Hebbal Kempapura", "Anand Nagar", "Dasarahalli (Hebbal)"], "zone": "Core North & Northwest", "latitude": 13.0358, "longitude": 77.597},
  {"pincode": "560014", "areaName": "Jalahalli East", "localities": ["Jalahalli East"], "zone": "Core North & Northwest", "latitude": 13.048, "longitude": 77.545},
  {"pincode": "560013", "areaName": "Jalahalli Village", "localities": ["Jalahalli Village"], "zone": "Core North & Northwest", "latitude": 13.04, "longitude": 77.53},
  {"pincode": "560090", "areaName": "Abbigere", "localities": ["Abbigere"], "zone": "Core North & Northwest", "latitude": 13.07, "longitude": 77.528},
  {"pincode": "560094", "areaName": "Sanjaynagar & RMV 2nd Stage", "localities": ["Sanjaynagar", "RMV 2nd Stage", "Dollars Colony", "Ashwath Nagar", "Bhoopasandra", "Geddalahalli", "Lottegollahalli", "Nagashettyhalli"], "zone": "Southwest & Central-North", "latitude": 13.035, "longitude": 77.575},
  {"pincode": "560054", "areaName": "Mathikere & BEL Road", "localities": ["Mathikere", "MSRIT", "BEL Road", "Gokula Extension"], "zone": "Southwest & Central-North", "latitude": 13.033, "longitude": 77.563},
  {"pincode": "560022", "areaName": "Yeshwanthpur", "localities": ["Yeshwanthpur"], "zone": "Southwest & Central-North", "latitude": 13.023, "longitude": 77.551},
  {"pincode": "560003", "areaName": "Malleswaram", "localities": ["Malleswaram"], "zone": "Southwest & Central-North", "latitude": 13.003, "longitude": 77.571},
  {"pincode": "560055", "areaName": "Malleswaram West", "localities": ["Malleswaram West"], "zone": "Southwest & Central-North", "latitude": 13.006, "longitude": 77.56},
  {"pincode": "560080", "areaName": "Sadashivanagar", "localities": ["Sadashivanagar", "RMV Extension (1st Stage)"], "zone": "Southwest & Central-North", "latitude": 13.007, "longitude": 77.58},
  {"pincode": "560012", "areaName": "IISc Campus", "localities": ["Indian Institute of Science (IISc) Campus"], "zone": "Southwest & Central-North", "latitude": 13.0219, "longitude": 77.5671},
  {"pincode": "560032", "areaName": "RT Nagar & Ganganagar", "localities": ["RT Nagar", "Ganganagar", "Sultanpalya", "Manorayanapalya", "Cholanayakanahalli", "Kaval Byrasandra", "Matadahalli"], "zone": "Southwest & Central-North", "latitude": 13.022, "longitude": 77.595},
  {"pincode": "560077", "areaName": "Thanisandra & Kothanur", "localities": ["Thanisandra", "Kothanur", "Narayanapura", "Hegde Nagar", "Sampigehalli", "Chokkanahalli", "Rachenahalli"], "zone": "Northeast & East", "latitude": 13.056, "longitude": 77.633},
  {"pincode": "560045", "areaName": "Nagavara & Manyata Tech Park", "localities": ["Nagavara", "Manyata Tech Park", "Arabic College", "Venkateshapura", "Govindapura", "HBR Layout (5th Block)", "KG Halli"], "zone": "Northeast & East", "latitude": 13.041, "longitude": 77.62},
  {"pincode": "560043", "areaName": "Banaswadi & Kalyan Nagar", "localities": ["Banaswadi", "Kalyan Nagar", "HRBR Layout", "Kammanahalli", "HBR Layout (1st–4th Blocks)", "Hennur", "Horamavu", "Horamavu Agara", "Kalkere", "Kasturi Nagar"], "zone": "Northeast & East", "latitude": 13.014, "longitude": 77.648},
  {"pincode": "560084", "areaName": "Lingarajapuram & St. Thomas Town", "localities": ["Lingarajapuram", "St. Thomas Town", "Kadugondanahalli (parts)", "HBR Layout (parts)"], "zone": "Northeast & East", "latitude": 13.015, "longitude": 77.626},
  {"pincode": "560016", "areaName": "Ramamurthy Nagar", "localities": ["Ramamurthy Nagar", "Vijinapura"], "zone": "Northeast & East", "latitude": 13.013, "longitude": 77.677},
]
