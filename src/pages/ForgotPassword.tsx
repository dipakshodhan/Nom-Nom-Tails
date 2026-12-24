import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { FiArrowLeft, FiMail, FiMessageCircle } from 'react-icons/fi'
import BrandLogo from '../components/BrandLogo'
import PageHero from '../components/PageHero'
import Puppy from '../components/Puppy'
import { AuthApi } from '../lib/api'
import { useAuthConfig } from '../lib/authConfig'
import { useBusiness, whatsappUrl } from '../lib/business'

const authApi = new AuthApi()

/** Forgot password: we email a one-time link, or (until email is set up) the customer asks us on WhatsApp. */
export default function ForgotPassword() {
  const cfg = useAuthConfig()
  const b = useBusiness()
  const [email, setEmail] = useState((useLocation().state as { email?: string } | null)?.email ?? '')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const waText = `Hi Nom Nom Tails, I forgot my password. Please send me a reset link. My account email: ${email || '…'}`
  const wa = `${whatsappUrl(b.phone)}?text=${encodeURIComponent(waText)}`

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await authApi.forgotPassword(email)
      setSent(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-cream flex flex-col">
      <div className="w-full max-w-sm mx-auto px-4 pt-8 pb-5">
        <BrandLogo className="h-10 w-auto mb-4 mx-auto" />
        <PageHero wide back="/login" eyebrow="No worries" title="Forgot password?" sub="We'll help you set a new one." art={<Puppy size={92} className="w-[78px] h-auto mb-1" />} />
      </div>
      <div className="flex-1 bg-white rounded-t-3xl px-6 pt-8 pb-10 shadow-[0_-4px_20px_rgba(0,0,0,0.05)]">
        <div className="flex flex-col gap-4 max-w-sm mx-auto">
          {sent ? (
            <div className="bg-green-50 border border-green-200 text-green-800 text-sm rounded-xl px-4 py-3">
              If <b>{email}</b> has an account, a link to set a new password is on its way. It works once, for 30 minutes. Check your spam folder too.
            </div>
          ) : cfg?.email ? (
            <form onSubmit={onSubmit} className="flex flex-col gap-4">
              {error && <div className="bg-red-50 border border-red-200 text-red-600 text-sm rounded-xl px-4 py-3">{error}</div>}
              <div>
                <label htmlFor="email" className="text-xs font-medium text-gray-500 mb-1.5 block">Your account email</label>
                <div className="relative">
                  <FiMail className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" size={16} />
                  <input
                id="email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="w-full pl-10 pr-4 py-3 border border-gray-200 rounded-xl text-sm outline-none focus:border-orange-400 transition-colors"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full bg-cocoa hover:bg-cocoa-soft disabled:opacity-60 text-white font-bold py-3.5 rounded-xl transition-colors shadow-lg shadow-cocoa/15"
              >
                {loading ? <span className="loading loading-spinner loading-sm" /> : 'Email me a reset link'}
              </button>
            </form>
          ) : cfg ? (
            <p className="text-sm text-gray-600 text-center">Message us on WhatsApp and we'll send you a link to set a new password.</p>
          ) : (
            <span className="loading loading-spinner loading-md mx-auto text-orange-500" />
          )}
          {cfg && (
            <a
              href={wa}
              target="_blank"
              rel="noopener noreferrer"
              className={`flex items-center justify-center gap-2 text-sm font-semibold rounded-xl py-3 ${cfg.email ? 'text-green-700' : 'bg-green-600 text-white'}`}
            >
              <FiMessageCircle size={16} /> {cfg.email ? 'No email? Ask us on WhatsApp' : 'Ask on WhatsApp'}
            </a>
          )}
          <Link to="/login" className="flex items-center justify-center gap-1 text-sm text-gray-500">
            <FiArrowLeft size={14} /> Back to login
          </Link>
        </div>
      </div>
    </div>
  )
}
