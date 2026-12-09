import nodemailer, { type Transporter } from 'nodemailer'

/**
 * Email from the API (password reset and email confirmation links). Off until the server has SMTP
 * settings, e.g. a Hostinger mailbox:
 *   SMTP_HOST=smtp.hostinger.com  SMTP_PORT=465  SMTP_USER=hello@nomnomtails.in  SMTP_PASS=...
 *   MAIL_FROM="Nom Nom Tails <hello@nomnomtails.in>"
 * While it is off, the website shows "message us on WhatsApp" for a forgotten password, and the
 * owner can make a one-time reset link in admin to send on WhatsApp.
 */
export interface Mail {
  to: string
  subject: string
  text: string
  html: string
  /** Sender, e.g. "Nom Nom Tails Orders <orders@nomnomtails.in>"; default MAIL_FROM. */
  from?: string
  replyTo?: string
}

let sent: Mail[] = []
/** Tests read what would have been sent. */
export const sentMailForTest = () => sent

export const emailEnabled = () => process.env.NODE_ENV === 'test' ? process.env.MAIL_TEST_ENABLED === '1' : !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)

let transport: Transporter | null = null

export async function sendMail(mail: Mail): Promise<boolean> {
  if (!emailEnabled()) return false
  if (process.env.NODE_ENV === 'test') {
    sent.push(mail)
    return true
  }
  const port = Number(process.env.SMTP_PORT ?? 465)
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  })
  try {
    await transport.sendMail({ ...mail, from: mail.from || process.env.MAIL_FROM || process.env.SMTP_USER })
    return true
  } catch (err) {
    console.error('email failed', (err as Error).message)
    return false
  }
}

const escHtml = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** A short branded email with one button. */
export function buttonEmail(o: { to: string; subject: string; greeting: string; lines: string[]; button: string; url: string; footer: string }): Mail {
  const text = `${o.greeting}\n\n${o.lines.join('\n\n')}\n\n${o.button}: ${o.url}\n\n${o.footer}\n\nNom Nom Tails`
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#3b2a20">
<p>${escHtml(o.greeting)}</p>${o.lines.map((l) => `<p>${escHtml(l)}</p>`).join('')}
<p style="margin:24px 0"><a href="${escHtml(o.url)}" style="background:#ea7a1f;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">${escHtml(o.button)}</a></p>
<p style="font-size:13px;color:#7a6a60">${escHtml(o.footer)}</p><p>Nom Nom Tails</p></div>`
  return { to: o.to, subject: o.subject, text, html }
}
