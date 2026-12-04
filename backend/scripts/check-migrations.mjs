#!/usr/bin/env node
// Guards the database update files in migrations/. Runs in CI on every pull request.
//
// The server remembers each update by its full file name (schema_migrations) and runs any file it
// has not seen yet. So an update that already ran on the live database must never be edited,
// renamed or deleted: an edit would never run, a rename would run twice. And a new update must
// come after every existing one, so it runs in the same order everywhere.
//
// Usage: node scripts/check-migrations.mjs [base-git-ref]
//   Without a base ref only the file-name rules are checked.
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const dir = path.resolve(here, '../migrations')
const base = process.argv[2]

// Numbers that were used twice before this check existed. Both files already ran on the live
// database under their own names, so they stay as they are. Do not add to this list.
const KNOWN_DUPLICATES = new Set(['017'])

const NAME = /^(\d{3})_[a-z0-9_]+\.sql$/
const errors = []
const files = readdirSync(dir).filter((f) => !f.startsWith('.')).sort()
const byNumber = new Map()
for (const f of files) {
  const m = NAME.exec(f)
  if (!m) {
    errors.push(`${f}: name must look like 021_short_description.sql (3 digits, lowercase letters, digits and _)`)
    continue
  }
  byNumber.set(m[1], [...(byNumber.get(m[1]) ?? []), f])
}
for (const [num, names] of byNumber) {
  if (names.length > 1 && !KNOWN_DUPLICATES.has(num)) errors.push(`number ${num} is used by more than one file: ${names.join(', ')}. Give the new one the next free number.`)
}

if (base) {
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' })
  const mergeBase = git('merge-base', base, 'HEAD').trim()
  const changes = git('diff', '--name-status', '--no-renames', mergeBase, 'HEAD', '--', '.')
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\t'))
  const before = git('ls-tree', '--name-only', mergeBase, '.')
    .split('\n')
    .map((f) => path.basename(f))
    .filter((f) => NAME.test(f))
  const highest = before.map((f) => f.slice(0, 3)).sort().at(-1) ?? '000'
  for (const [status, file] of changes) {
    const name = path.basename(file)
    if (status !== 'A') {
      errors.push(`${name}: already-released database updates must not be ${status === 'D' ? 'deleted' : 'changed'}. Add a new migration file instead.`)
    } else if (NAME.test(name) && name.slice(0, 3) <= highest) {
      errors.push(`${name}: new updates must be numbered after ${highest} (the highest on ${base}). Rename it to ${String(Number(highest) + 1).padStart(3, '0')}_${name.slice(4)}.`)
    }
  }
}

if (errors.length) {
  console.error('Migration check failed:\n' + errors.map((e) => `  - ${e}`).join('\n'))
  process.exit(1)
}
console.log(`Migration check passed (${files.length} files${base ? `, compared with ${base}` : ''}).`)
