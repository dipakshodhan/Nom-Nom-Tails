import type { ReactNode } from 'react'
import PageHero, { type HeroTone } from './PageHero'

/** Header for the account sub-pages: the shared hero card with a back button (falls back to Account). */
export default function PageHeader({
  title,
  right,
  eyebrow,
  sub,
  art,
  tone,
}: {
  title: string
  right?: ReactNode
  eyebrow?: ReactNode
  sub?: ReactNode
  art?: ReactNode | null
  tone?: HeroTone
}) {
  return <PageHero title={title} right={right ?? undefined} eyebrow={eyebrow} sub={sub} art={art} tone={tone} back="/profile" />
}
