import { FiPlusSquare, FiShare } from 'react-icons/fi'
import { usePwaInstall } from '../hooks/usePwaInstall'

export default function InstallPrompt({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { install, iosManual } = usePwaInstall()
  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/20 animate-fade-in" onClick={onClose} />
      <div className="fixed bottom-24 right-4 md:bottom-20 md:right-6 z-50 w-72 animate-fade-up">
        <div className="bg-white rounded-2xl shadow-xl border border-orange-100 p-4">
          <div className="flex items-center gap-3 mb-3">
            <img src={`${import.meta.env.BASE_URL}nomnomlogo_192.png`} alt="Nom Nom Tails" className="w-12 h-12 rounded-xl flex-shrink-0" />
            <div>
              <p className="font-bold text-gray-800 text-sm">Nom Nom Tails</p>
              <p className="text-gray-400 text-xs">Add to your home screen</p>
            </div>
          </div>
          <p className="text-gray-500 text-xs mb-4 leading-relaxed">
            Install the app for a faster, native-like experience — works offline too!
          </p>
          {iosManual ? (
            <>
              <ol className="flex flex-col gap-2 mb-4 text-xs text-gray-600">
                <li className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-orange-50 text-orange-500 flex items-center justify-center shrink-0">
                    <FiShare size={13} />
                  </span>
                  Tap <strong className="text-gray-800">Share</strong> in Safari's toolbar
                </li>
                <li className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-orange-50 text-orange-500 flex items-center justify-center shrink-0">
                    <FiPlusSquare size={13} />
                  </span>
                  Choose <strong className="text-gray-800">Add to Home Screen</strong>
                </li>
              </ol>
              <button
                onClick={onClose}
                className="w-full bg-orange-400 hover:bg-orange-500 text-white text-sm font-semibold py-2 rounded-xl transition-colors"
              >
                Got it
              </button>
            </>
          ) : (
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="flex-1 border border-gray-200 text-gray-500 text-sm font-medium py-2 rounded-xl hover:bg-gray-50 transition-colors"
            >
              Not now
            </button>
            <button
              onClick={async () => {
                await install()
                onClose()
              }}
              className="flex-1 bg-orange-400 hover:bg-orange-500 text-white text-sm font-semibold py-2 rounded-xl transition-colors"
            >
              Install
            </button>
          </div>
          )}
        </div>
      </div>
    </>
  )
}
