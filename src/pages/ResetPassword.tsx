import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { FiEye, FiEyeOff, FiLock } from 'react-icons/fi'
import BrandLogo from '../components/BrandLogo'
import PageHero from '../components/PageHero'
import Puppy from '../components/Puppy'
import { useAuth } from '../context/AuthContext'
import { AuthApi } from '../lib/api'

const authApi = new AuthApi()

/** Opened from a reset link: set a new password, which signs out every other device and signs in here. */
export default function ResetPassword() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const { adoptSession } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (password.length < 8) return setError('Password must be at least 8 characters.')
    if (password !== confirm) return setError('The two passwords do not match.')
    setLoading(true)
    try {
      const res = await authApi.resetPassword(token, password)
      adoptSession(res.token, res.user)
      navigate('/profile', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const input = 'w-full pl-10 pr-10 py-3 border border-gray-200 rounded-xl text-sm outline-none focus:border-orange-400 transition-colors'
  return (
    <div className="min-h-screen bg-cream flex flex-col">
      <div className="w-full max-w-sm mx-auto px-4 pt-8 pb-5">
        <BrandLogo className="h-10 w-auto mb-4 mx-auto" />
        <PageHero wide back="/login" eyebrow="Account" title="New password" sub="You stay signed in here; other devices are signed out." art={<Puppy size={92} className="w-[78px] h-auto mb-1" />} />
      </div>
      <div className="flex-1 bg-white rounded-t-3xl px-6 pt-8 pb-10 shadow-[0_-4px_20px_rgba(0,0,0,0.05)]">
        {!token ? (
          <p className="text-sm text-gray-600 text-center max-w-sm mx-auto">
            This link is incomplete. <Link to="/forgot-password" className="text-orange-700 font-semibold">Ask for a new one</Link>.
          </p>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-4 max-w-sm mx-auto">
            {error && (
              <div className="bg-red-50 border border-red-200 text-red-600 text-sm rounded-xl px-4 py-3">
                {error}{' '}
                {/expired|used/i.test(error) && <Link to="/forgot-password" className="font-semibold underline">Get a new link</Link>}
              </div>
            )}
            {[
              ['New password', password, setPassword],
              ['Type it again', confirm, setConfirm],
            ].map(([label, value, set]) => (
              <div key={label as string}>
                <label className="text-xs font-medium text-gray-500 mb-1.5 block">{label as string}</label>
                <div className="relative">
                  <FiLock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" size={16} />
                  <input
                    aria-label={label as string}
                    type={show ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={8}
                    value={value as string}
                    onChange={(e) => (set as (v: string) => void)(e.target.value)}
                    required
                    className={input}
                  />
                  <button type="button" onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-300" aria-label={show ? 'Hide password' : 'Show password'}>
                    {show ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                  </button>
                </div>
              </div>
            ))}
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-cocoa hover:bg-cocoa-soft disabled:opacity-60 text-white font-bold py-3.5 rounded-xl transition-colors shadow-lg shadow-cocoa/15"
            >
              {loading ? <span className="loading loading-spinner loading-sm" /> : 'Save new password'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
