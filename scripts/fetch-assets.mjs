// Downloads the home-page banners from the live site into public/.
// Logos and app icons come from the brand kit (public/brand, public/icon-*.png).
import { writeFile, mkdir } from 'node:fs/promises'

const ORIGIN = 'https://nomnomtails.com'
const FILES = ['heroaa.jpg', 'herob.jpg']

await mkdir(new URL('../public/', import.meta.url), { recursive: true })
for (const name of FILES) {
  const res = await fetch(`${ORIGIN}/${name}`)
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  await writeFile(new URL(`../public/${name}`, import.meta.url), buf)
  console.log(`saved public/${name} (${buf.length} bytes)`)
}
