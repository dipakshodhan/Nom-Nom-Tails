import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import AppLayout from './components/AppLayout'
import { AuthProvider } from './context/AuthContext'
import { CartProvider } from './context/CartContext'
import { ToastProvider } from './context/ToastContext'
import Cart from './pages/Cart'
import Checkout from './pages/Checkout'
import DishDetail from './pages/DishDetail'
import EditProfile from './pages/EditProfile'
import Home from './pages/Home'
import Kindness from './pages/Kindness'
import Login from './pages/Login'
import ManageAddresses from './pages/ManageAddresses'
import NotificationSettings from './pages/NotificationSettings'
import Notifications from './pages/Notifications'
import Orders from './pages/Orders'
import Premium from './pages/Premium'
import Profile from './pages/Profile'
import Settings from './pages/Settings'
import Signup from './pages/Signup'
import SubscriptionCheckout from './pages/SubscriptionCheckout'

// Static hosts without SPA rewrites (e.g. a shared preview) can build with VITE_HASH_ROUTER=true.
const Router = import.meta.env.VITE_HASH_ROUTER === 'true' ? HashRouter : BrowserRouter

export default function App() {
  return (
    <Router>
      <AuthProvider>
        <CartProvider>
          <ToastProvider>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/signup" element={<Signup />} />
              <Route path="/orders" element={<Orders />} />
              <Route path="/profile/edit" element={<EditProfile />} />
              <Route path="/profile/address" element={<ManageAddresses />} />
              <Route path="/profile/notifications" element={<NotificationSettings />} />
              <Route path="/profile/settings" element={<Settings />} />
              <Route path="/subscription-checkout" element={<SubscriptionCheckout />} />
              <Route path="/dish/:id" element={<DishDetail />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route element={<AppLayout />}>
                <Route index element={<Home />} />
                <Route path="/premium" element={<Premium />} />
                <Route path="/cart" element={<Cart />} />
                <Route path="/kindness" element={<Kindness />} />
                <Route path="/profile" element={<Profile />} />
                <Route path="/checkout" element={<Checkout />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ToastProvider>
        </CartProvider>
      </AuthProvider>
    </Router>
  )
}
