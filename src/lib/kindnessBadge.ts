/** Draws the shareable "Kindness Meter" badge shown after an order, as a PNG blob. */
export function drawKindnessBadge(opts: {
  totalRaised: number
  thisOrder: number
  percent: number
  ordersMade: number
}): Promise<Blob | null> {
  const { totalRaised, thisOrder, percent, ordersMade } = opts
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 380
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.resolve(null)

  const roundRect = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + w - r, y)
    ctx.quadraticCurveTo(x + w, y, x + w, y + r)
    ctx.lineTo(x + w, y + h - r)
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
    ctx.lineTo(x + r, y + h)
    ctx.quadraticCurveTo(x, y + h, x, y + h - r)
    ctx.lineTo(x, y + r)
    ctx.quadraticCurveTo(x, y, x + r, y)
    ctx.closePath()
  }

  const bg = ctx.createLinearGradient(0, 0, 640, 380)
  bg.addColorStop(0, '#3b2a22')
  bg.addColorStop(0.6, '#4a3328')
  bg.addColorStop(1, '#5e3c2a')
  roundRect(0, 0, 640, 380, 24)
  ctx.fillStyle = bg
  ctx.fill()

  ctx.fillStyle = '#f48229'
  ctx.font = 'bold 12px system-ui'
  ctx.fillText('NOM NOM TAILS · KINDNESS METER', 32, 42)
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 26px system-ui'
  ctx.fillText(`Raised ₹${totalRaised.toLocaleString('en-IN')} for stray dogs`, 32, 84)
  ctx.fillStyle = 'rgba(244,130,41,0.85)'
  ctx.font = '15px system-ui'
  ctx.fillText(`+₹${thisOrder} contributed from this order`, 32, 110)

  roundRect(32, 132, 576, 10, 5)
  ctx.fillStyle = 'rgba(255,255,255,0.1)'
  ctx.fill()
  roundRect(32, 132, Math.max(16, (576 * percent) / 100), 10, 5)
  ctx.fillStyle = '#f48229'
  ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.3)'
  ctx.font = '11px system-ui'
  ctx.fillText(`${percent}% of monthly feeding goal`, 32, 158)

  ;[
    { label: 'Total Raised', value: `₹${totalRaised.toLocaleString('en-IN')}`, color: '#f69a50' },
    { label: 'Orders Made', value: String(ordersMade), color: '#fbbf24' },
  ].forEach((stat, i) => {
    const x = 32 + i * 288
    roundRect(x, 176, 280, 78, 12)
    ctx.fillStyle = 'rgba(255,255,255,0.07)'
    ctx.fill()
    ctx.fillStyle = stat.color
    ctx.font = 'bold 20px system-ui'
    ctx.textAlign = 'center'
    ctx.fillText(stat.value, x + 140, 216)
    ctx.fillStyle = 'rgba(244,130,41,0.6)'
    ctx.font = '11px system-ui'
    ctx.fillText(stat.label, x + 140, 238)
  })

  ctx.textAlign = 'left'
  roundRect(32, 274, 576, 66, 12)
  ctx.fillStyle = 'rgba(255,255,255,0.07)'
  ctx.fill()
  ctx.fillStyle = '#fff6ee'
  ctx.font = '13px system-ui'
  ctx.fillText(`Your ₹${thisOrder} just helped fund care for a stray dog in Bangalore.`, 48, 302)
  ctx.fillStyle = 'rgba(244,130,41,0.7)'
  ctx.font = 'bold 12px system-ui'
  ctx.fillText('#NomNomTails  #KindnessMeter', 48, 324)
  ctx.fillStyle = 'rgba(244,130,41,0.35)'
  ctx.font = '11px system-ui'
  ctx.textAlign = 'right'
  ctx.fillText('nom-nom-tails.com', 608, 366)

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}
