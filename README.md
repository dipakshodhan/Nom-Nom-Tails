# Nom Nom Tails

A rebuild of the [nomnomtails.com](https://nomnomtails.com/) customer app: fresh meals for pets and community dogs, with a 5% "Kindness Meter" donation on every order.

It is a mobile-first React PWA that talks to the existing Nom Nom Tails API (`https://api.nomnomtails.com`). Screens, copy, colours and behaviour match the live site as of 28 Nov 2026.

## Stack

- React 19 + TypeScript, built with Vite 7
- React Router 7
- Tailwind CSS 4 + daisyUI 5 (light theme)
- react-icons (Feather icons, plus the Game Icons paw on the Kindness tab)
- vite-plugin-pwa for the manifest, service worker and "Install app" prompt

## Getting started

```bash
npm install
npm run dev          # http://localhost:5173, against the live API
```

Branding follows the Nom Nom Tails Care Collective brand kit: logos in `public/brand/` (SVG), app icons `icon-192/512.png`, `maskable-512.png`, `apple-touch-icon.png` and `favicon-48.png` made from the kit's profile picture and paw icon. Colours are tokens in `src/index.css` (the Tailwind orange and gray scales are rebuilt around brand orange #F48229 and brown #3B2A22; `cocoa`, `cream`, `peach` are added). Headlines use Baloo 2, body Nunito, tracked labels Montserrat (`.brand-label`). Buttons are brown pills; text on orange is brown. The home banners are drawn in code in the brand-kit style (`src/components/HomeBanners.tsx`). Demo-mode product photos are bundled from `src/demo/img/`.

### Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `https://api.nomnomtails.com` | API base URL |
| `VITE_WHATSAPP_NUMBER` | `919916869595` | WhatsApp number (country code, no +) for delivery enquiries from outside our area |
| `VITE_DEMO` | unset | `true` serves the API from in-browser sample data (see below) |
| `VITE_HASH_ROUTER` | unset | `true` uses `#/` URLs, for static hosts without SPA rewrites |

### Demo mode

`VITE_DEMO=true npm run dev` (or `npm run build:demo`) runs the whole app without the backend. In demo mode an order counts as delivered and paid a minute after it's placed (so the kindness counter can be previewed), and the ingredient details in `src/demo/data.ts` are sample values. Requests to the API are answered from `src/demo/`, and state (account, cart, addresses, orders, subscriptions) is kept in `localStorage`. Any email and an 8+ character password signs in. Products and meal plans are real data copied from the live API; the sample campaign is made up because the API only returns it to signed-in users.

## Screens

| Route | Screen |
| --- | --- |
| `/` | Community: location picker, WhatsApp and meal-plan banners, product search and grid |
| `/premium` | My Pet: monthly meal plans |
| `/subscription-checkout` | Plan duration, delivery days and times, auto-renewal |
| `/cart` | Cart and bill summary |
| `/checkout` | Address, delivery calendar, kindness contribution, campaigns, order success with shareable badge |
| `/kindness` | Community meter (guests) or personal tiers and progress (signed in) |
| `/profile` | Account hub: kindness impact counter ("You've fed 12 community dogs") with shareable badges, my pets, my meal plans, order shortcuts, logout |
| `/orders` | Order history with status filters, search and one-tap reorder |
| `/profile/edit`, `/profile/address`, `/profile/notifications`, `/profile/settings` | Account settings |
| `/notifications` | Notification inbox |
| `/login`, `/signup` | Auth |
| `/dish/:id` | Dish detail: ingredients, nutrition, why it's good for dogs, allergy warnings for your pets (loads by id, so it can be linked) |
| `/pets`, `/pets/new`, `/pets/:id` | Pet profiles (asked right after sign-up) with a daily portion and the meal plan that suits each pet |
| `/subscriptions` | My meal plans: pause, skip a delivery, change plan or day, auto-renewal |

## Project layout

```
src/
  lib/          API client, geocoding, address storage, money and kindness helpers
  context/      Auth, cart (guest cart in localStorage, synced on login) and toast providers
  hooks/        Location, addresses, PWA install
  components/   Shared UI (bottom nav, cards, sheets, calendar parts)
  pages/        One file per screen
  demo/         Sample data and the in-browser demo API
```

Prices from the API are in paise; `toRupees()` converts them for display.
