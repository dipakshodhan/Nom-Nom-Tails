/** Kindness badges, earned from community dogs fed and money raised (paid orders only). */
export interface ImpactBadge {
  id: string
  emoji: string
  title: string
  /** What earns it, e.g. "Feed 10 community dogs". */
  goal: string
  earned: (i: { dogs: number; rupees: number }) => boolean
}

export const IMPACT_BADGES: ImpactBadge[] = [
  { id: 'first-bowl', emoji: '🥣', title: 'First Bowl', goal: 'Feed your first community dog', earned: (i) => i.dogs >= 1 },
  { id: 'pack-friend', emoji: '🐾', title: 'Pack Friend', goal: 'Feed 10 community dogs', earned: (i) => i.dogs >= 10 },
  { id: 'street-hero', emoji: '🦸', title: 'Street Hero', goal: 'Feed 25 community dogs', earned: (i) => i.dogs >= 25 },
  { id: 'kitchen-regular', emoji: '🍳', title: 'Kindness Regular', goal: 'Feed 50 community dogs', earned: (i) => i.dogs >= 50 },
  { id: 'champion', emoji: '🏆', title: 'Community Champion', goal: 'Feed 100 community dogs', earned: (i) => i.dogs >= 100 },
  { id: 'rescue-backer', emoji: '💛', title: 'Community Backer', goal: 'Raise ₹500 to feed community dogs', earned: (i) => i.rupees >= 500 },
]

const SITE = 'nomnomtails.in'

export function shareText(dogs: number, rupees: number, badge?: ImpactBadge) {
  const fed = dogs > 0 ? `I've fed ${dogs} community dog${dogs === 1 ? '' : 's'}` : "I'm feeding community dogs"
  return `${badge ? `${badge.emoji} ${badge.title}! ` : ''}${fed}${rupees > 0 ? ` and raised ₹${rupees.toLocaleString('en-IN')} to feed community dogs` : ''} with Nom Nom Tails. Join me: https://${SITE}`
}

/** Square share card for Instagram/WhatsApp status: the badge, the counts and the site. */
export function drawImpactBadge(opts: { badge: ImpactBadge; dogs: number; rupees: number; name: string }): Promise<Blob | null> {
  const { badge, dogs, rupees, name } = opts
  const S = 1080
  const canvas = document.createElement('canvas')
  canvas.width = S
  canvas.height = S
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.resolve(null)
  const display = '"Baloo 2", "Nunito", system-ui, sans-serif'
  const label = '"Montserrat", "Nunito", system-ui, sans-serif'

  // Brand orange with soft "kibble" dots, a cocoa medal in the middle.
  ctx.fillStyle = '#f48229'
  ctx.fillRect(0, 0, S, S)
  ctx.fillStyle = 'rgba(253,220,194,0.55)'
  for (const [x, y, r] of [
    [120, 140, 70],
    [960, 210, 110],
    [180, 900, 90],
    [930, 960, 60],
    [540, 60, 30],
  ]) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.textAlign = 'center'
  ctx.fillStyle = '#3b2a22'
  ctx.font = `700 34px ${label}`
  ctx.fillText('NOM NOM TAILS · KINDNESS BADGE', S / 2, 150)

  ctx.beginPath()
  ctx.arc(S / 2, 420, 190, 0, Math.PI * 2)
  ctx.fillStyle = '#3b2a22'
  ctx.fill()
  ctx.lineWidth = 14
  ctx.strokeStyle = '#fff6ee'
  ctx.stroke()
  ctx.font = `180px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`
  ctx.textBaseline = 'middle'
  ctx.fillText(badge.emoji, S / 2, 430)
  ctx.textBaseline = 'alphabetic'

  ctx.fillStyle = '#3b2a22'
  ctx.font = `800 92px ${display}`
  ctx.fillText(badge.title, S / 2, 720)

  ctx.font = `600 46px ${display}`
  const line = dogs > 0 ? `${name} has fed ${dogs} community dog${dogs === 1 ? '' : 's'}` : `${name} is feeding community dogs`
  ctx.fillText(line, S / 2, 800)
  if (rupees > 0) {
    ctx.font = `500 38px ${display}`
    ctx.fillText(`and raised ₹${rupees.toLocaleString('en-IN')} to feed community dogs`, S / 2, 856)
  }

  ctx.fillStyle = '#fff6ee'
  const pillW = 420
  ctx.beginPath()
  ctx.roundRect((S - pillW) / 2, 940, pillW, 74, 37)
  ctx.fill()
  ctx.fillStyle = '#3b2a22'
  ctx.font = `700 36px ${label}`
  ctx.fillText(SITE, S / 2, 990)

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

/** Shares the PNG with the phone's share sheet, or downloads it where sharing files isn't supported. */
export async function shareImage(blob: Blob, filename: string, text: string) {
  const file = new File([blob], filename, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return 'downloaded'
}
