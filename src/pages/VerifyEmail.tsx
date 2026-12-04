import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FiCheckCircle, FiAlertCircle } from 'react-icons/fi'
import BrandLogo from '../components/BrandLogo'
import { useAuth } from '../context/AuthContext'
import { AuthApi } from '../lib/api'

const authApi = new AuthApi()

/** Opened from the "Confirm my email" link. */
export default function VerifyEmail() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const { user, refreshUser } = useAuth()
  const [state, setState] = useState<'checking' | 'done' | 'failed'>(token ? 'checking' : 'failed')
  const [message, setMessage] = useState(token ? '' : 'This link is incomplete.')
  const ran = useRef(false)

  useEffect(() => {
    if (!token || ran.current) return
    ran.current = true
    authApi
      .verifyEmail(token)
      .then(() => {
        setState('done')
        refreshUser().catch(() => {})
      })
      .catch((err) => {
        setState('failed')
        setMessage(err instanceof Error ? err.message : 'This link did not work.')
      })
  }, [token, refreshUser])

  return (
    <div className="min-h-screen bg-gradient-to-b from-orange-50 to-white flex flex-col items-center px-6 pt-14 text-center">
      <BrandLogo variant="stacked" className="h-24 w-auto mb-6" />
      {state === 'checking' && <span className="loading loading-spinner loading-md text-orange-500" />}
      {state === 'done' && (
        <>
          <FiCheckCircle className="text-green-600 mb-3" size={40} />
          <h1 className="text-2xl font-bold text-gray-900">Email confirmed</h1>
          <p className="text-gray-500 text-sm mt-1">Thank you! Order updates and password help will come to this email.</p>
        </>
      )}
      {state === 'failed' && (
        <>
          <FiAlertCircle className="text-orange-600 mb-3" size={40} />
          <h1 className="text-2xl font-bold text-gray-900">That link didn't work</h1>
          <p className="text-gray-500 text-sm mt-1 max-w-sm">{message} {user ? 'You can send a new one from your profile.' : 'Log in to send a new one from your profile.'}</p>
        </>
      )}
      <Link to={user ? '/profile' : '/login'} className="mt-6 bg-cocoa text-white font-bold py-3 px-6 rounded-xl">
        {user ? 'Go to my profile' : 'Log in'}
      </Link>
    </div>
  )
}
