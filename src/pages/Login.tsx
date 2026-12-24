import PageHero from '../components/PageHero'
import Puppy from '../components/Puppy'
import BrandLogo from '../components/BrandLogo'
import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { FiEye, FiEyeOff, FiLock, FiMail } from 'react-icons/fi'
import { useAuth } from '../context/AuthContext'
import GoogleSignInButton from '../components/GoogleSignInButton'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const from: string = (useLocation().state as { from?: string } | null)?.from ?? '/profile'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await login(email, password)
      navigate(from, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't log in. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-cream flex flex-col">
      <div className="w-full max-w-sm mx-auto px-4 pt-8 pb-5">
        <BrandLogo className="h-10 w-auto mb-4 mx-auto animate-pop" />
        <PageHero wide eyebrow="Welcome back" title="Log in" sub="Fresh meals for your furbaby, a tap away." art={<Puppy size={92} excited className="w-[78px] md:w-[92px] h-auto mb-1" />} />
      </div>
      <div className="flex-1 bg-white rounded-t-3xl px-6 pt-8 pb-10 shadow-[0_-4px_20px_rgba(0,0,0,0.05)]">
        <form onSubmit={onSubmit} className="flex flex-col gap-4 max-w-sm mx-auto">
          {error && <div className="bg-red-50 border border-red-200 text-red-600 text-sm rounded-xl px-4 py-3">{error}</div>}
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
                className="w-full pl-10 pr-4 py-3 border border-gray-200 rounded-xl text-sm outline-none focus:border-orange-400 transition-colors"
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
                placeholder="••••••••"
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
          </div>
          <Link to="/forgot-password" state={{ email }} className="-mt-2 self-end text-xs font-semibold text-orange-700">
            Forgot password?
          </Link>
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-cocoa hover:bg-cocoa-soft disabled:opacity-60 text-white font-bold py-3.5 rounded-xl transition-colors mt-2 shadow-lg shadow-cocoa/15"
          >
            {loading ? <span className="loading loading-spinner loading-sm" /> : 'Log in'}
          </button>
          <GoogleSignInButton mode="signin" from={from} onError={setError} />
          <p className="text-center text-sm text-gray-500">
            Don't have an account?{' '}
            <Link to="/signup" state={{ from }} className="text-orange-700 font-semibold">
              Sign up
            </Link>
          </p>
        </form>
      </div>
    </div>
  )
}
