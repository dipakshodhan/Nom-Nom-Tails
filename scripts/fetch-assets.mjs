// Downloads the brand images used by the app from the live site into public/.
import { writeFile, mkdir } from 'node:fs/promises'

const ORIGIN = 'https://nomnomtails.com'
const FILES = ['heroaa.jpg', 'herob.jpg', 'nomnomlogo_192.png', 'nomnomlogo_512.png']

await mkdir(new URL('../public/', import.meta.url), { recursive: true })
for (const name of FILES) {
  const res = await fetch(`${ORIGIN}/${name}`)
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  await writeFile(new URL(`../public/${name}`, import.meta.url), buf)
  console.log(`saved public/${name} (${buf.length} bytes)`)
}
