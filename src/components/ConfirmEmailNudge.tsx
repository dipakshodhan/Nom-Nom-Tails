import { useState } from 'react'
import { FiMail } from 'react-icons/fi'
import { useAuth } from '../context/AuthContext'
import { MeApi } from '../lib/api'
import { useAuthConfig } from '../lib/authConfig'

const meApi = new MeApi()

/**
 * A gentle "confirm your email" card on the profile. Ordering never waits for it: it only helps us
 * reach the customer and lets them reset a forgotten password by email. Hidden until the server can send email.
 */
export default function ConfirmEmailNudge() {
  const { user, token } = useAuth()
  const cfg = useAuthConfig()
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState('')
  if (!user || !token || user.emailVerified !== false || !cfg?.email) return null

  const send = async () => {
    setError('')
    setState('sending')
    try {
      await meApi.sendVerifyEmail(token)
      setState('sent')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send. Please try again.')
      setState('idle')
    }
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 mb-4 flex items-start gap-3">
      <span className="w-9 h-9 rounded-full bg-orange-50 text-orange-700 flex items-center justify-center shrink-0">
        <FiMail size={16} />
      </span>
      <div className="flex-1 text-sm">
        <p className="font-semibold text-gray-800">Confirm your email</p>
        <p className="text-gray-500 mt-0.5">
          {state === 'sent' ? `We sent a link to ${user.email}. Tap it to confirm (check spam too).` : 'So you can reset your password by email if you ever forget it.'}
        </p>
        {error && <p className="text-red-600 mt-1">{error}</p>}
        {state !== 'sent' && (
          <button onClick={send} disabled={state === 'sending'} className="mt-2 text-orange-700 font-semibold disabled:opacity-60">
            {state === 'sending' ? 'Sending…' : 'Send me the link'}
          </button>
        )}
      </div>
    </div>
  )
}
