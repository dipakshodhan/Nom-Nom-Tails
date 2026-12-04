/** About, contact and policy pages, in the order the footer and menus show them. */
export const POLICY_LINKS = [
  { to: '/about', label: 'About us' },
  { to: '/contact', label: 'Contact us' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/shipping-policy', label: 'Shipping & delivery' },
  { to: '/refund-policy', label: 'Cancellation & refunds' },
  { to: '/terms', label: 'Terms & conditions' },
  { to: '/privacy', label: 'Privacy policy' },
] as const

/** When the policy text last changed (shown on each page). */
export const POLICIES_UPDATED = '4 December 2026'
