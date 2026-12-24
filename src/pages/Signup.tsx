import PageHero from '../components/PageHero'
import Puppy from '../components/Puppy'
import BrandLogo from '../components/BrandLogo'
import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { FiEye, FiEyeOff, FiGift, FiLock, FiMail, FiUser } from 'react-icons/fi'
import { useAuth } from '../context/AuthContext'
import GoogleSignInButton from '../components/GoogleSignInButton'

export default function Signup() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const from: string = (useLocation().state as { from?: string } | null)?.from ?? '/profile'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  // A friend's invite link is /signup?ref=CODE; keep the code if they wander off and come back.
  const [params] = useSearchParams()
  const [inviteCode, setInviteCode] = useState(() => {
    const fromLink = (params.get('ref') ?? '').trim().toUpperCase()
    try {
      if (fromLink) sessionStorage.setItem('nnt_invite', fromLink)
      return fromLink || sessionStorage.getItem('nnt_invite') || ''
    } catch {
      return fromLink
    }
  })

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    setError('')
    setLoading(true)
    try {
      await register(name, email, password, inviteCode.trim() || undefined)
      try {
        sessionStorage.removeItem('nnt_invite')
      } catch {
        /* storage blocked */
      }
      // Ask about their dog first, so we can suggest a meal plan and portion. They can skip it.
      navigate('/pets/new', { replace: true, state: { onboarding: true, from } })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't sign you up. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  const inputClass =
    'w-full pl-10 pr-4 py-3 border border-gray-200 rounded-xl text-sm outline-none focus:border-orange-400 transition-colors'

  return (
    <div className="min-h-screen bg-cream flex flex-col">
      <div className="w-full max-w-sm mx-auto px-4 pt-8 pb-5">
        <BrandLogo className="h-10 w-auto mb-4 mx-auto animate-pop" />
        <PageHero wide tone="orange" eyebrow="Join the pack" title="Create account" sub="Treat your furbaby to fresh home-cooked meals." art={<Puppy size={92} excited className="w-[78px] md:w-[92px] h-auto mb-1" />} />
      </div>
      <div className="flex-1 bg-white rounded-t-3xl px-6 pt-8 pb-10 shadow-[0_-4px_20px_rgba(0,0,0,0.05)]">
        <form onSubmit={onSubmit} className="flex flex-col gap-4 max-w-sm mx-auto">
          {error && <div className="bg-red-50 border border-red-200 text-red-600 text-sm rounded-xl px-4 py-3">{error}</div>}
          <div>
            <label htmlFor="name" className="text-xs font-medium text-gray-500 mb-1.5 block">Full name</label>
            <div className="relative">
              <FiUser className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" size={16} />
              <input
                id="name"
                type="text"
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label htmlFor="email" className="text-xs font-medium text-gray-500 mb-1.5 block">Email</label>
            <div className="relative">
              <FiMail className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" size={16} />
              <input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label htmlFor="password" className="text-xs font-medium text-gray-500 mb-1.5 block">Password</label>
            <div className="relative">
              <FiLock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" size={16} />
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Min 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full pl-10 pr-10 py-3 border border-gray-200 rounded-xl text-sm outline-none focus:border-orange-400 transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute p-2 right-1 top-1/2 -translate-y-1/2 text-gray-300"
              >
                {showPassword ? <FiEyeOff size={16} /> : <FiEye size={16} />}
              </button>
            </div>
            {password.length > 0 && (
              <div className="mt-1.5 flex gap-1">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className={`h-1 flex-1 rounded-full ${
                      password.length >= n * 2 ? (password.length >= 8 ? 'bg-green-400' : 'bg-orange-400') : 'bg-gray-200'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
          <div>
            <label htmlFor="invite" className="text-xs font-medium text-gray-500 mb-1.5 block">Invite code from a friend (optional)</label>
            <div className="relative">
              <FiGift className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" size={16} />
              <input
                id="invite"
                type="text"
                placeholder="e.g. ASHA7K2P"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase().replace(/\s/g, ''))}
                maxLength={30}
                autoCapitalize="characters"
                className={`${inputClass} uppercase tracking-wider`}
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-cocoa hover:bg-cocoa-soft disabled:opacity-60 text-white font-bold py-3.5 rounded-xl transition-colors mt-2 shadow-lg shadow-cocoa/15"
          >
            {loading ? <span className="loading loading-spinner loading-sm" /> : 'Create account'}
          </button>
          <GoogleSignInButton mode="signup" from={from} referralCode={inviteCode.trim() || undefined} onError={setError} />
          <p className="text-center text-sm text-gray-500">
            Already have an account?{' '}
            <Link to="/login" state={{ from }} className="text-orange-700 font-semibold">
              Login
            </Link>
          </p>
        </form>
      </div>
    </div>
  )
}
