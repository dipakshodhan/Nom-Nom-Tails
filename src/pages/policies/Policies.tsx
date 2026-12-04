import { Link } from 'react-router-dom'
import { FiChevronRight, FiMail, FiMapPin, FiMessageCircle, FiPhone } from 'react-icons/fi'
import { legalName, taxNote, useBusiness, whatsappUrl } from '../../lib/business'
import { POLICY_LINKS } from '../../lib/policies'
import PolicyLayout, { Fact, List, Section } from './PolicyLayout'

const link = 'font-semibold text-orange-700 underline'

/** Phone, WhatsApp and email in one line, used at the end of each policy. */
function ReachUs() {
  const b = useBusiness()
  return (
    <p>
      Questions? WhatsApp or call <a href={whatsappUrl(b.phone)} className={link}>{b.phone}</a>
      {b.email && (
        <>
          {' '}or email <a href={`mailto:${b.email}`} className={link}>{b.email}</a>
        </>
      )}
      . More on our <Link to="/contact" className={link}>Contact page</Link>.
    </p>
  )
}

// ---------------------------------------------------------------- About

export function About() {
  const b = useBusiness()
  return (
    <PolicyLayout title="About us" intro="Fresh home-cooked meals for furbabies in Bengaluru" updated={false}>
      <Section title="Who we are">
        <p>
          {b.businessName} cooks fresh, home-style meals for furbabies in our Bengaluru kitchen and delivers them to your door.
          No kibble, no preservatives: real food, cooked daily.
        </p>
      </Section>
      <Section title="What we sell">
        <List
          items={[
            'Fresh cooked dog food meals, ordered one day at a time.',
            'Weekly and monthly meal plans, portioned to your furbaby’s weight.',
            'Meals for community dogs (streeties), added to an order or sponsored on their own.',
          ]}
        />
        <p>
          See the <Link to="/premium" className={link}>menu</Link> and our <Link to="/pricing" className={link}>prices</Link>.
        </p>
      </Section>
      <Section title="Why we do it">
        <p>
          5% of every order helps feed community dogs. Read more on our <Link to="/kindness" className={link}>kindness page</Link>.
        </p>
      </Section>
      <Section title="Business details">
        <List
          items={[
            <>Registered name: <Fact value={b.legalName || b.businessName} what="registered name" /></>,
            <>GSTIN: <Fact value={b.gstin} what="GSTIN" /></>,
            <>Address: <Fact value={b.address} what="registered address" /></>,
            <>Phone / WhatsApp: {b.phone}</>,
            <>Email: <Fact value={b.email} what="email" /></>,
          ]}
        />
      </Section>
    </PolicyLayout>
  )
}

// ---------------------------------------------------------------- Contact

export function Contact() {
  const b = useBusiness()
  const tel = b.phone.replace(/[^\d+]/g, '')
  const rows = [
    { icon: <FiMessageCircle size={18} />, label: 'WhatsApp', value: b.phone, href: whatsappUrl(b.phone) },
    { icon: <FiPhone size={18} />, label: 'Call', value: b.phone, href: `tel:${tel}` },
    { icon: <FiMail size={18} />, label: 'Email', value: b.email, href: b.email ? `mailto:${b.email}` : '' },
  ]
  return (
    <PolicyLayout title="Contact us" intro="We’re happy to help with orders, plans and payments" updated={false}>
      <div className="grid gap-2">
        {rows.map((r) =>
          r.value && r.href ? (
            <a key={r.label} href={r.href} className="flex items-center gap-3 rounded-xl border border-gray-100 px-4 py-3 hover:bg-orange-50 transition-colors">
              <span className="text-orange-700">{r.icon}</span>
              <span className="flex-1">
                <span className="block text-xs text-gray-400">{r.label}</span>
                <span className="font-semibold text-gray-800">{r.value}</span>
              </span>
              <FiChevronRight className="text-gray-300" />
            </a>
          ) : (
            <div key={r.label} className="flex items-center gap-3 rounded-xl border border-gray-100 px-4 py-3">
              <span className="text-orange-700">{r.icon}</span>
              <span>
                <span className="block text-xs text-gray-400">{r.label}</span>
                <Fact value="" what={r.label.toLowerCase()} />
              </span>
            </div>
          ),
        )}
      </div>
      <Section title="Support hours">
        <p>
          <Fact value={b.supportHours} what="support hours" />. We reply within one working day.
        </p>
      </Section>
      <Section title="Address">
        <p className="flex gap-2">
          <FiMapPin className="text-orange-700 mt-1 shrink-0" />
          <span>
            {legalName(b)}
            <br />
            <Fact value={b.address} what="registered address" />
          </span>
        </p>
        {b.gstin && <p>GSTIN: {b.gstin}</p>}
      </Section>
      <Section title="Complaints (grievance officer)">
        <p>
          Not happy with how we handled something? Write to our grievance officer,{' '}
          <Fact value={b.grievanceOfficer} what="grievance officer name" />, at <Fact value={b.email} what="email" /> or on WhatsApp{' '}
          {b.phone}. We acknowledge complaints within 48 hours and resolve them within 30 days.
        </p>
      </Section>
    </PolicyLayout>
  )
}

// ---------------------------------------------------------------- Shipping & delivery

export function ShippingPolicy() {
  return (
    <PolicyLayout title="Shipping & delivery" intro="Fresh meals, delivered to your door in Bengaluru">
      <Section title="Where we deliver">
        <p>
          We deliver only to the Bengaluru pincodes on our <Link to="/delivery-areas" className={link}>delivery areas</Link> page. Checkout
          tells you if your address is covered. We don’t ship outside these areas or outside India.
        </p>
      </Section>
      <Section title="When it arrives">
        <List
          items={[
            'Orders placed before 12 am (midnight, IST) can be delivered the next day. Same-day delivery is not available.',
            'You pick the delivery date at checkout. Meal plans deliver on your plan days.',
            'Meals are cooked fresh daily for the day they’re delivered.',
            'If we’re running late, we’ll message you on WhatsApp.',
          ]}
        />
      </Section>
      <Section title="Delivery charges">
        <p>A delivery charge for each delivery day is already included in the prices you see. There are no extra charges at your door.</p>
      </Section>
      <Section title="Receiving your order">
        <List
          items={[
            'Please give a full address and a phone number that’s reachable on delivery day.',
            'Refrigerate meals soon after delivery and follow the storage note on the pack.',
          ]}
        />
      </Section>
      <Section title="Missed or failed deliveries">
        <p>
          If we miss a delivery, we redeliver or refund that day in full. If a delivery fails because of a wrong address or no one to receive it,
          we can’t refund it, as the food is cooked fresh for you. See our <Link to="/refund-policy" className={link}>refund policy</Link>.
        </p>
      </Section>
      <ReachUs />
    </PolicyLayout>
  )
}

// ---------------------------------------------------------------- Cancellation & refunds

export function RefundPolicy() {
  return (
    <PolicyLayout title="Cancellation & refunds" intro="Fresh food is cooked for you, so timing matters">
      <Section title="Cancelling a one-time order">
        <List
          items={[
            'Cancel before 12 am (midnight, IST) the night before delivery for a full refund. Message us on WhatsApp to cancel.',
            'After that, cooking has started and the order can’t be cancelled or refunded.',
            'Orders that are never paid are cancelled. Nothing is charged.',
          ]}
        />
      </Section>
      <Section title="Meal plans">
        <List
          items={[
            <>
              Skip a day or pause your plan in <Link to="/subscriptions" className={link}>My Meal Plans</Link> before 12 am the night before.
              Skipped and paused days are added to the end of your plan, so you don’t lose them.
            </>,
            'To stop a plan early, message us. We refund the days not yet delivered at the plan’s daily rate.',
            'Changes made after the midnight cut-off apply from the next delivery day.',
          ]}
        />
      </Section>
      <Section title="Problems with an order">
        <p>
          If a meal is missing, wrong, damaged or not up to our standard, WhatsApp us a photo on the day of delivery. We’ll replace it or refund
          it in full.
        </p>
      </Section>
      <Section title="Streetie meals and sponsorships">
        <p>
          Meals for community dogs (added at checkout or sponsored on their own) are non-refundable once paid, as they’re cooked and served to
          streeties. If you cancel the whole order before the cut-off, these meals are refunded with it. Paid twice by mistake? We refund the
          extra payment.
        </p>
      </Section>
      <Section title="How refunds are paid">
        <List
          items={[
            'Approved refunds are paid to the original payment method (the same UPI ID, card or account).',
            'We start the refund within 2 working days of approval. It reaches you within 5–7 working days.',
            'Coupon discounts are not paid out as cash.',
          ]}
        />
      </Section>
      <ReachUs />
    </PolicyLayout>
  )
}

// ---------------------------------------------------------------- Terms

export function Terms() {
  const b = useBusiness()
  const name = legalName(b)
  return (
    <PolicyLayout title="Terms & conditions" intro="The rules for ordering from us, in plain words">
      <p>
        These terms apply when you use nomnomtails.in or our app, run by {name}
        {b.address ? `, ${b.address}` : ', Bengaluru, Karnataka'}. By ordering, you agree to them.
      </p>
      <Section title="Your account">
        <List
          items={[
            'You must be 18 or older to order.',
            'Keep your login safe. You’re responsible for orders placed from your account.',
            'Give us a correct name, phone number and delivery address.',
          ]}
        />
      </Section>
      <Section title="Prices and payment">
        <List
          items={[
            `All prices are in Indian Rupees (₹), rounded to whole rupees, with delivery and ${taxNote(b)}.`,
            'Pay by UPI (we WhatsApp you an invoice with a QR code) or online through our payment partner, when offered.',
            'Your order or meal plan is confirmed only after payment is received.',
            b.gstin ? 'We send a GST invoice for every paid order.' : 'We send an invoice for every paid order.',
            'Card and bank details are handled by our payment partner. We never see or store them.',
          ]}
        />
      </Section>
      <Section title="Orders and meal plans">
        <List
          items={[
            'Orders placed before 12 am (midnight, IST) can be delivered from the next day.',
            'Dishes are cooked in limited batches. A date may sell out.',
            'The trial meal for a dish can be ordered once per customer.',
            'Plan discounts apply to the full plan. Skips and pauses must be made before 12 am the night before.',
            <>
              Cancellations and refunds follow our <Link to="/refund-policy" className={link}>refund policy</Link>. Delivery follows our{' '}
              <Link to="/shipping-policy" className={link}>delivery policy</Link>.
            </>,
          ]}
        />
      </Section>
      <Section title="Your furbaby’s health">
        <List
          items={[
            'Our meals are food, not medicine. Portion advice is a guide, not veterinary advice.',
            'Tell us about allergies, and check the ingredients on each dish.',
            'Switch to new food slowly over a few days. For a medical condition, ask your vet first.',
          ]}
        />
      </Section>
      <Section title="Coupons, referrals and kindness">
        <List
          items={[
            'Coupons and referral rewards have their own limits, can’t be exchanged for cash, and may end at any time.',
            '5% of every paid order goes from us towards feeding community dogs. Streetie meals you add are cooked and served to community dogs.',
          ]}
        />
      </Section>
      <Section title="Our responsibility">
        <p>
          We cook with care and deliver on time. If something goes wrong, our responsibility is limited to the amount you paid for that order.
        </p>
      </Section>
      <Section title="Fair use">
        <p>Don’t misuse the site, place fake orders or try to break it. We may close accounts that do.</p>
      </Section>
      <Section title="Changes and law">
        <p>
          We may update these terms. The date below shows the latest version. These terms follow Indian law, and courts in Bengaluru have
          jurisdiction.
        </p>
      </Section>
      <ReachUs />
    </PolicyLayout>
  )
}

// ---------------------------------------------------------------- Privacy

export function Privacy() {
  const b = useBusiness()
  return (
    <PolicyLayout title="Privacy policy" intro="What we collect, why, and how we keep it safe">
      <p>{legalName(b)} (“we”) respects your privacy. This policy covers nomnomtails.in and our app.</p>
      <Section title="What we collect">
        <List
          items={[
            'Account: name, phone number, email and password (stored hashed, never in plain text). With Google sign-in: your Google name and email.',
            'Delivery: addresses and pincode. Your location only if you tap “Use my location”.',
            'Your furbaby: name, age, weight, activity and allergies, to suggest portions.',
            'Orders: what you buy, delivery dates, invoices and payment status.',
            'Device: notification and app settings saved in your browser.',
          ]}
        />
      </Section>
      <Section title="Why we use it">
        <List
          items={[
            'To cook, deliver and bill your orders and meal plans.',
            'To send order updates, invoices and payment requests (in the app and on WhatsApp).',
            'To answer your questions and keep the service safe.',
            'To meet tax and legal duties, such as keeping invoice records.',
          ]}
        />
        <p>We don’t sell your data, and we don’t use it for third-party advertising.</p>
      </Section>
      <Section title="Who we share it with">
        <List
          items={[
            'Our kitchen and delivery team, only what they need for your order.',
            'Payment partner (Razorpay), to process online payments. They handle card and bank details; we never see them.',
            'Google, if you choose Google sign-in.',
            'OpenStreetMap and BigDataCloud, to turn your location into an address when you tap “Use my location”.',
            'Our hosting provider, which stores our data securely.',
            'Government authorities, when the law requires it.',
          ]}
        />
      </Section>
      <Section title="How long we keep it">
        <p>As long as your account is open. Invoices and payment records are kept as long as tax law requires, even after you leave.</p>
      </Section>
      <Section title="Your choices">
        <List
          items={[
            'See and edit your details, addresses and pets in your profile.',
            'Turn off notifications any time in Settings.',
            'Ask us for a copy of your data, or to delete your account, by WhatsApp or email.',
          ]}
        />
      </Section>
      <Section title="Keeping it safe">
        <p>Our site uses HTTPS encryption. Passwords are stored hashed (scrambled), and only our team can access customer details.</p>
      </Section>
      <Section title="Contact for privacy">
        <p>
          Write to our grievance officer, <Fact value={b.grievanceOfficer} what="grievance officer name" />, at{' '}
          <Fact value={b.email} what="email" /> or WhatsApp {b.phone}.
        </p>
      </Section>
    </PolicyLayout>
  )
}

// ---------------------------------------------------------------- Hub

export function PoliciesHub() {
  return (
    <PolicyLayout title="Policies & help" intro="Everything about ordering, delivery and your data" updated={false}>
      <div className="grid gap-2">
        {POLICY_LINKS.map((l) => (
          <Link key={l.to} to={l.to} className="flex items-center justify-between rounded-xl border border-gray-100 px-4 py-3 font-semibold text-gray-800 hover:bg-orange-50">
            {l.label} <FiChevronRight className="text-gray-300" />
          </Link>
        ))}
      </div>
    </PolicyLayout>
  )
}
