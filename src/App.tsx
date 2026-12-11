import type { ReactNode } from 'react'
import {
  Navigate,
  useLocation,
  Outlet,
  Route,
  RouterProvider,
  ScrollRestoration,
  createBrowserRouter,
  createHashRouter,
  createRoutesFromElements,
} from 'react-router-dom'
import AppLayout from './components/AppLayout'
import NotificationPopups from './components/NotificationPopups'
import SeoManager from './components/SeoManager'
import SiteFooter from './components/SiteFooter'
import { AuthProvider, useAuth } from './context/AuthContext'
import { CartProvider } from './context/CartContext'
import { ToastProvider } from './context/ToastContext'
import { enableViewTransitions } from './lib/viewTransitions'
import Cart from './pages/Cart'
import Checkout from './pages/Checkout'
import DeliveryAreas from './pages/DeliveryAreas'
import DishDetail from './pages/DishDetail'
import EditProfile from './pages/EditProfile'
import Home from './pages/Home'
import Kindness from './pages/Kindness'
import Sponsor from './pages/Sponsor'
import Login from './pages/Login'
import ManageAddresses from './pages/ManageAddresses'
import NotificationSettings from './pages/NotificationSettings'
import Notifications from './pages/Notifications'
import Orders from './pages/Orders'
import PetProfile from './pages/PetProfile'
import Pets from './pages/Pets'
import Pricing from './pages/policies/Pricing'
import { About, Contact, PoliciesHub, Privacy, RefundPolicy, ShippingPolicy, Terms } from './pages/policies/Policies'
import Premium from './pages/Premium'
import Profile from './pages/Profile'
import Settings from './pages/Settings'
import Signup from './pages/Signup'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import VerifyEmail from './pages/VerifyEmail'
import SubscribeDish from './pages/SubscribeDish'
import SubscriptionCheckout from './pages/SubscriptionCheckout'
import Subscriptions from './pages/Subscriptions'

/** Screens outside the tabbed layout: entrance animation (browsers without view transitions) and the site footer. */
function Animated({ children }: { children: ReactNode }) {
  return (
    <div className="animate-page-in">
      {children}
      <SiteFooter className="mt-8 mb-28 md:mb-0" pup={false} />
    </div>
  )
}

/** Account-only screens: send signed-out visitors to login, then bring them back here. */
function SignedIn({ children }: { children: ReactNode }) {
  const { token } = useAuth()
  const { pathname } = useLocation()
  if (!token) return <Navigate to="/login" replace state={{ from: pathname }} />
  return <>{children}</>
}

/** App-wide providers. Lives inside the router so every provider can use router hooks. */
function Root() {
  return (
    <>
      <SeoManager />
      {/* New pages open at the top; Back returns to where you were. */}
      <ScrollRestoration />
      <AuthProvider>
        <CartProvider>
          <ToastProvider>
            <NotificationPopups />
            <Outlet />
          </ToastProvider>
        </CartProvider>
      </AuthProvider>
    </>
  )
}

const routes = createRoutesFromElements(
  <Route element={<Root />}>
    <Route path="/login" element={<Animated><Login /></Animated>} />
    <Route path="/signup" element={<Animated><Signup /></Animated>} />
    <Route path="/forgot-password" element={<Animated><ForgotPassword /></Animated>} />
    <Route path="/reset-password" element={<Animated><ResetPassword /></Animated>} />
    <Route path="/verify-email" element={<Animated><VerifyEmail /></Animated>} />
    <Route path="/orders" element={<SignedIn><Animated><Orders /></Animated></SignedIn>} />
    <Route path="/profile/edit" element={<SignedIn><Animated><EditProfile /></Animated></SignedIn>} />
    <Route path="/profile/address" element={<SignedIn><Animated><ManageAddresses /></Animated></SignedIn>} />
    <Route path="/profile/notifications" element={<SignedIn><Animated><NotificationSettings /></Animated></SignedIn>} />
    <Route path="/profile/settings" element={<SignedIn><Animated><Settings /></Animated></SignedIn>} />
    <Route path="/subscription-checkout" element={<Animated><SubscriptionCheckout /></Animated>} />
    <Route path="/subscribe-dish" element={<Animated><SubscribeDish /></Animated>} />
    <Route path="/dish/:id" element={<Animated><DishDetail /></Animated>} />
    <Route path="/notifications" element={<SignedIn><Animated><Notifications /></Animated></SignedIn>} />
    <Route path="/pets" element={<Animated><Pets /></Animated>} />
    <Route path="/pets/new" element={<Animated><PetProfile /></Animated>} />
    <Route path="/pets/:id" element={<Animated><PetProfile key="edit" /></Animated>} />
    <Route path="/subscriptions" element={<Animated><Subscriptions /></Animated>} />
    <Route path="/sponsor" element={<Animated><Sponsor /></Animated>} />
    <Route element={<AppLayout />}>
      <Route index element={<Home />} />
      <Route path="/premium" element={<Premium />} />
      <Route path="/cart" element={<Cart />} />
      <Route path="/kindness" element={<Kindness />} />
      <Route path="/profile" element={<Profile />} />
      <Route path="/checkout" element={<Checkout />} />
      <Route path="/delivery-areas" element={<DeliveryAreas />} />
      <Route path="/about" element={<About />} />
      <Route path="/contact" element={<Contact />} />
      <Route path="/pricing" element={<Pricing />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/refund-policy" element={<RefundPolicy />} />
      <Route path="/shipping-policy" element={<ShippingPolicy />} />
      <Route path="/policies" element={<PoliciesHub />} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Route>,
)

// Static hosts without SPA rewrites (e.g. a shared preview) can build with VITE_HASH_ROUTER=true.
const router = enableViewTransitions(
  import.meta.env.VITE_HASH_ROUTER === 'true' ? createHashRouter(routes) : createBrowserRouter(routes),
)

export default function App() {
  return <RouterProvider router={router} />
}
