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

`VITE_DEMO=true npm run dev` (or `npm run build:demo`) runs the whole app without the backend. Requests to the API are answered from `src/demo/`, and state (account, cart, addresses, orders, subscriptions) is kept in `localStorage`. Any email and an 8+ character password signs in. Products and meal plans are real data copied from the live API; delivery slots and the sample campaign are made up because the API only returns those to signed-in users.

## Screens

| Route | Screen |
| --- | --- |
| `/` | Community: location picker, WhatsApp and meal-plan banners, product search and grid |
| `/premium` | My Pet: monthly meal plans |
| `/subscription-checkout` | Plan duration, delivery days and times, auto-renewal |
| `/cart` | Cart and bill summary |
| `/checkout` | Address, delivery calendar, kindness contribution, campaigns, order success with shareable badge |
| `/kindness` | Community meter (guests) or personal tiers and progress (signed in) |
| `/profile` | Account hub, order shortcuts, logout |
| `/orders` | Order history with status filters and search |
| `/profile/edit`, `/profile/address`, `/profile/notifications`, `/profile/settings` | Account settings |
| `/notifications` | Notification inbox |
| `/login`, `/signup` | Auth |
| `/dish/:id` | Dish detail (opened with the dish in router state) |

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
