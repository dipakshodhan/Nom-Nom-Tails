import { useEffect, useState } from 'react'
import { FiCopy, FiGift, FiShare2 } from 'react-icons/fi'
import { useAuth } from '../context/AuthContext'
import { MeApi } from '../lib/api'
import { toRupees } from '../lib/money'
import type { Rewards } from '../types'

const meApi = new MeApi()

/** The customer's invite code and referral credit. Hidden while referrals are off and there's no credit. */
export default function InviteFriendsCard() {
  const { token } = useAuth()
  const [rewards, setRewards] = useState<Rewards | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!token) return
    meApi.rewards(token).then(setRewards).catch(() => setRewards(null))
  }, [token])

  if (!rewards || (!rewards.referralsEnabled && rewards.creditBalance <= 0)) return null

  const hash = import.meta.env.VITE_HASH_ROUTER === 'true' ? '/#' : ''
  const link = `${window.location.origin}${hash}/signup?ref=${rewards.referralCode}`
  const message = `Try Nom Nom Tails, fresh home-cooked meals for furbabies 🐾 Sign up with my code ${rewards.referralCode} and get ₹${toRupees(rewards.friendDiscount)} off your first order: ${link}`

  const share = async () => {
    if (navigator.share) {
      await navigator.share({ title: 'Nom Nom Tails', text: message }).catch(() => {})
      return
    }
    await navigator.clipboard?.writeText(message).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const copyCode = async () => {
    await navigator.clipboard?.writeText(rewards.referralCode).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 mb-4">
      <div className="flex items-center gap-2 mb-2">
        <div className="w-9 h-9 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center">
          <FiGift size={18} />
        </div>
        <div className="flex-1">
          <h3 className="font-bold text-gray-800 text-sm">Invite friends, earn credit</h3>
          {rewards.creditBalance > 0 && (
            <p className="text-xs text-green-700 font-semibold">₹{toRupees(rewards.creditBalance)} credit ready to use at checkout</p>
          )}
        </div>
      </div>
      {rewards.referralsEnabled && (
        <>
          <p className="text-xs text-gray-500 mb-3">
            Friends get ₹{toRupees(rewards.friendDiscount)} off their first order. You get ₹{toRupees(rewards.rewardAmount)} credit once
            they've had their first meal.
          </p>
          <div className="flex gap-2">
            <button
              onClick={copyCode}
              className="flex-1 flex items-center justify-center gap-2 border-2 border-dashed border-orange-300 rounded-xl py-2.5 font-black tracking-widest text-orange-700"
              aria-label="Copy your invite code"
            >
              {rewards.referralCode} <FiCopy size={14} />
            </button>
            <button
              onClick={share}
              className="flex items-center gap-1.5 bg-cocoa hover:bg-cocoa-soft text-white text-sm font-bold px-4 rounded-xl transition-colors"
            >
              <FiShare2 size={14} /> Share
            </button>
          </div>
          <p className="text-[11px] text-gray-400 mt-2">
            {copied
              ? 'Copied!'
              : rewards.friendsJoined > 0
                ? `${rewards.friendsJoined} friend${rewards.friendsJoined === 1 ? '' : 's'} joined · ${rewards.friendsRewarded} rewarded`
                : 'No friends joined yet'}
          </p>
        </>
      )}
    </div>
  )
}
