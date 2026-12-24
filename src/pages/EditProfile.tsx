import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiCheck } from 'react-icons/fi'
import PageHeader from '../components/PageHeader'
import { heroActionClass } from '../components/PageHero'
import { useAuth } from '../context/AuthContext'
import { ApiError, MeApi } from '../lib/api'

const meApi = new MeApi()
const inputClass =
  'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-orange-400 transition-colors'

export default function EditProfile() {
  const navigate = useNavigate()
  const { user, token, refreshUser, adoptSession } = useAuth()
  const [name, setName] = useState(user?.name ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  useEffect(() => {
    if (user) {
      setName(user.name)
      setEmail(user.email)
      setPhone(user.phone ?? '')
    }
  }, [user])

  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const save = async () => {
    setError('')
    setFieldErrors({})
    if (newPassword && newPassword !== confirmPassword) {
      setFieldErrors({ confirmPassword: 'Passwords do not match' })
      return
    }
    // Accept "98765 43210", "+91 98765-43210", "09876543210" and store +919876543210.
    let cleanPhone = phone.replace(/[\s()-]/g, '')
    if (/^0?\d{10}$/.test(cleanPhone)) cleanPhone = '+91' + cleanPhone.slice(-10)
    else if (/^91\d{10}$/.test(cleanPhone)) cleanPhone = '+' + cleanPhone
    if (cleanPhone && !/^\+\d{11,14}$/.test(cleanPhone)) {
      setFieldErrors({ phone: 'Enter a valid phone number (e.g. +91 98765 43210)' })
      return
    }
    if (!token) return
    const changes: Record<string, unknown> = {}
    if (name !== user?.name) changes.name = name
    if (email !== user?.email) {
      changes.email = email
      changes.currentPassword = currentPassword
    }
    if (cleanPhone !== (user?.phone ?? '')) changes.phone = cleanPhone || null
    if (newPassword) {
      changes.currentPassword = currentPassword
      changes.newPassword = newPassword
    }
    if (Object.keys(changes).length === 0) {
      navigate(-1)
      return
    }
    setSaving(true)
    try {
      const updated = await meApi.updateMe(token, changes)
      // A new password signed out every other device; keep this one signed in with the fresh token.
      if (updated.token) {
        const { token: fresh, ...me } = updated
        adoptSession(fresh, me)
      } else await refreshUser()
      setSaved(true)
      setTimeout(() => navigate('/profile'), 2000)
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fields?.length) {
          const errs: Record<string, string> = {}
          err.fields.forEach((f) => (errs[f.path] = f.message))
          setFieldErrors(errs)
        } else {
          setError(err.message)
        }
      } else {
        setError('Something went wrong. Please try again.')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div
        className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-50 transition-[transform,opacity] duration-300 ease-out ${
          saved ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3 bg-gray-900 text-white px-5 py-3 rounded-2xl shadow-xl">
          <FiCheck size={16} className="text-green-400" />
          <span className="text-sm font-medium">Profile updated</span>
        </div>
      </div>
      <PageHeader
        title="Edit profile"
        eyebrow="Account"
        art={null}
        right={
          <button
            onClick={save}
            disabled={saving || saved}
            className={heroActionClass}
          >
            {saved ? <FiCheck size={16} /> : null}
            {saving ? 'Saving…' : saved ? 'Saved' : 'Save'}
          </button>
        }
      />
      <div className="max-w-lg mx-auto px-4 py-6 flex flex-col gap-5">
        {error && <div className="bg-red-50 border border-red-200 text-red-600 text-sm px-4 py-3 rounded-xl">{error}</div>}
        {saved && (
          <div className="bg-green-50 border border-green-200 text-green-700 text-sm px-4 py-3 rounded-xl flex items-center gap-2">
            <FiCheck size={16} />
            Profile updated
          </div>
        )}
        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm overflow-hidden">
          <p className="px-4 pt-4 pb-2 text-xs font-semibold text-gray-400">Basic info</p>
          <div className="px-4 pb-4 flex flex-col gap-4">
            <Field label="Full name" error={fieldErrors.name}>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="Your name" />
            </Field>
            <Field label="Email" error={fieldErrors.email}>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="your@email.com" />
              {email !== user?.email && <p className="text-xs text-gray-500 mt-1">Enter your current password below to change your email</p>}
            </Field>
            <Field label="Phone number" error={fieldErrors.phone}>
              <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} placeholder="+91 98765 43210" />
            </Field>
          </div>
        </div>
        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm overflow-hidden">
          <p className="px-4 pt-4 pb-2 text-xs font-semibold text-gray-400">
            Change password <span className="normal-case font-normal text-gray-300">(optional)</span>
          </p>
          <div className="px-4 pb-4 flex flex-col gap-4">
            <Field label="Current password" error={fieldErrors.currentPassword}>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className={inputClass}
                placeholder="Enter current password"
              />
            </Field>
            <Field label="New password">
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={inputClass}
                placeholder="Enter new password"
              />
            </Field>
            <Field label="Confirm new password" error={fieldErrors.confirmPassword}>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={inputClass}
                placeholder="Repeat new password"
              />
            </Field>
          </div>
        </div>
      </div>
    </div>
  )
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block">
        <span className="block text-sm font-medium text-gray-700 mb-1">{label}</span>
        {children}
      </label>
      {error && <p className="text-red-500 text-xs mt-1">{error}</p>}
    </div>
  )
}
