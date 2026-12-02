// Shared bits for the Stock, Purchasing and Accounts pages.
import { $, esc, icon, refresh, toast } from '../lib.js'

/** 2.5 → "2.5", 0.0184 → "0.018"; Indian digit grouping. */
export const qtyText = (n, unit = '') => `${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ''}`
export const UNIT_LABELS = { kg: 'kg', g: 'grams', l: 'litres', ml: 'ml', pcs: 'pieces' }
export const METHOD_LABELS = { CASH: 'Cash', UPI: 'UPI', BANK: 'Bank transfer', CARD: 'Card', ONLINE: 'Online' }
export const METHODS = ['UPI', 'CASH', 'BANK', 'CARD'].map((m) => ({ value: m, label: METHOD_LABELS[m] }))
export const rupeeInput = (paise) => (paise == null || paise === '' ? '' : Number(paise) / 100)

/** Chips used as tabs: [[id, label, badge?]] */
export const tabs = (list, current) =>
  `<div class="chips tabs" role="tablist">${list.map(([id, label, badge]) => `<button class="chip ${id === current ? 'on' : ''}" role="tab" aria-selected="${id === current}" data-tab="${id}">${esc(label)}${badge ? ` <b>${badge}</b>` : ''}</button>`).join('')}</div>`

/**
 * A dialog with custom content. onSubmit(form) does the saving; throw to show the message and keep
 * the dialog open. Resolves true when saved.
 */
export function openDialog(title, body, { submitLabel = 'Save', wide = false, onOpen, onSubmit, extraButtons = '', successMsg = 'Saved' } = {}) {
  const dialog = $('#dialog')
  const form = $('#dialog-form')
  dialog.classList.toggle('wide', wide)
  form.innerHTML = `<div class="dialog-head"><h3>${esc(title)}</h3><button type="button" value="cancel" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div>
    <div class="dialog-body">${body}</div>
    <p class="error" id="dialog-error"></p>
    <div class="dialog-actions">${extraButtons}<button type="button" class="ghost" data-close>Cancel</button><button value="ok" type="submit">${esc(submitLabel)}</button></div>`
  return new Promise((resolve) => {
    let saved = false
    form.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => dialog.close('cancel')))
    form.onsubmit = async (e) => {
      e.preventDefault()
      const btn = form.querySelector('button[type=submit]')
      btn.disabled = true
      try {
        await onSubmit(form)
        saved = true
        dialog.close('saved')
        if (successMsg) toast(successMsg)
        refresh()
      } catch (err) {
        $('#dialog-error', form).textContent = err.message
      } finally {
        btn.disabled = false
      }
    }
    dialog.addEventListener('close', function onClose() {
      dialog.removeEventListener('close', onClose)
      dialog.classList.remove('wide')
      form.onsubmit = null
      resolve(saved)
    })
    onOpen?.(form)
    dialog.showModal()
  })
}

/** Date range chips for accounts: this month, last month, this financial year (April to March), or custom. */
export function periodRange(kind, custom = {}) {
  const t = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)
  const [y, m] = t.split('-').map(Number)
  const ym = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}`
  const lastDay = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10)
  if (kind === 'last-month') {
    const [ly, lm] = m === 1 ? [y - 1, 12] : [y, m - 1]
    return { from: `${ym(ly, lm)}-01`, to: lastDay(ly, lm), label: new Date(Date.UTC(ly, lm - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) }
  }
  if (kind === 'fy') {
    const start = m >= 4 ? y : y - 1
    return { from: `${start}-04-01`, to: t, label: `FY ${start}-${String(start + 1).slice(2)} so far` }
  }
  if (kind === 'custom' && custom.from && custom.to) return { from: custom.from, to: custom.to, label: 'Custom dates' }
  return { from: `${ym(y, m)}-01`, to: t, label: new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) }
}
