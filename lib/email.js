
import { Resend } from 'resend';

const FROM =
  process.env.RESEND_FROM || 'Avani Organics <onboarding@resend.dev>';

const ADMIN_TO =
  process.env.ADMIN_EMAIL_TO || 'info@avaniorganic.com';

const BASE_URL =
  (process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

const forestGreen = '#1f3a2b';
const gold = '#c9a85c';
const cream = '#faf6ec';

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

function money(value) {
  const amount = Number(value) || 0;
  return `₹${amount.toLocaleString('en-IN')}`;
}

function formatDate(value) {
  const date = value ? new Date(value) : new Date();

  if (Number.isNaN(date.getTime())) {
    return 'Not available';
  }

  return date.toLocaleString('en-IN', {
    dateStyle: 'long',
    timeStyle: 'short',
  });
}

function itemRows(items = []) {
  return items.map((item) => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #ece2c8;">
        <b>${escapeHtml(item.name)}</b>
        <span style="color:#888;font-size:12px">
          — ${escapeHtml(item.weight || '')}
        </span>
      </td>
      <td align="center" style="padding:10px 0;border-bottom:1px solid #ece2c8;">
        ${Number(item.qty) || 0}
      </td>
      <td align="right" style="padding:10px 0;border-bottom:1px solid #ece2c8;font-weight:600;">
        ${money((Number(item.price) || 0) * (Number(item.qty) || 0))}
      </td>
    </tr>
  `).join('');
}

function itemRowsExt(items = []) {
  return items.map((item) => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #ece2c8;">
        <b>${escapeHtml(item.name)}</b>
        <br/>
        <span style="color:#888;font-size:11px">
          Pack: ${escapeHtml(item.weight || '')}
        </span>
      </td>
      <td align="center" style="padding:10px 0;border-bottom:1px solid #ece2c8;">
        ${Number(item.qty) || 0}
      </td>
      <td align="right" style="padding:10px 0;border-bottom:1px solid #ece2c8;color:#666;">
        ${money(item.price)}
      </td>
      <td align="right" style="padding:10px 0;border-bottom:1px solid #ece2c8;font-weight:600;">
        ${money((Number(item.price) || 0) * (Number(item.qty) || 0))}
      </td>
    </tr>
  `).join('');
}

function emailLayout(content, heading = 'Avani Organics') {
  return `<!doctype html>
  <html>
    <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:${cream};padding:24px;margin:0;">
      <table cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #ece2c8;">
        <tr>
          <td style="background:${forestGreen};padding:28px 24px;text-align:center;">
            <div style="color:${gold};letter-spacing:4px;font-size:11px;text-transform:uppercase;">
              Avani Organics
            </div>
            <h1 style="margin:8px 0 0;color:#fff;font-size:27px;font-weight:400;">
              ${escapeHtml(heading)}
            </h1>
          </td>
        </tr>
        <tr>
          <td style="padding:30px 24px;color:#555;line-height:1.7;font-size:14px;">
            ${content}
          </td>
        </tr>
        <tr>
          <td style="background:#f5efe0;padding:18px;text-align:center;font-size:11px;color:#888;line-height:1.7;">
            🌿 BHOOMI Sustainable Development Society<br/>
            R C Road, Hassan, Karnataka — 573201<br/>
            © ${new Date().getFullYear()} Avani Organics. All rights reserved.
          </td>
        </tr>
      </table>
    </body>
  </html>`;
}

// --------------------------------------------------
// EMAIL SENDING
// --------------------------------------------------

async function sendEmail({ to, subject, html }) {
  if (!resend) {
    console.log('[email] RESEND_API_KEY not configured. Skipping:', subject);
    return { skipped: true };
  }

  if (!to) {
    console.warn('[email] No recipient provided. Skipping:', subject);
    return { skipped: true };
  }

  try {
    const result = await resend.emails.send({
      from: FROM,
      to,
      subject,
      html,
    });

    if (result.error) {
      console.error('[email] Resend error:', result.error);
      return { error: result.error.message || 'Email delivery failed' };
    }

    return { success: true, id: result.data?.id };
  } catch (error) {
    console.error('[email] Sending failed:', error);
    return { error: error.message || 'Email sending failed' };
  }
}

// --------------------------------------------------
// 1. WELCOME EMAIL
// --------------------------------------------------

export async function sendWelcomeEmail(user) {
  const name = escapeHtml(user.name || 'there');

  const html = emailLayout(`
    <h2 style="color:${forestGreen};font-weight:500;">
      Welcome to the Avani family, ${name}! 🌿
    </h2>

    <p>
      Thank you for joining Avani Organics. We're delighted to have you
      with us on a journey towards natural, thoughtful and sustainable living.
    </p>

    <p>
      Your account has been created successfully. You can now explore
      our products, place orders and keep track of your purchases.
    </p>

    <div style="text-align:center;margin:28px 0;">
      <a href="${escapeHtml(BASE_URL)}/shop"
         style="display:inline-block;background:${forestGreen};color:#fff;text-decoration:none;padding:13px 28px;border-radius:30px;font-weight:600;">
        Explore Avani
      </a>
    </div>

    <p style="font-size:12px;color:#888;">
      If you did not create this account, please contact our support team.
    </p>
  `, 'Welcome to Avani!');

  return sendEmail({
    to: user.email,
    subject: '🌿 Welcome to Avani Organics!',
    html,
  });
}

// --------------------------------------------------
// 2. LOGIN SECURITY NOTIFICATION
// --------------------------------------------------

export async function sendLoginAlertEmail(user) {
  const name = escapeHtml(user.name || 'there');

  const html = emailLayout(`
    <h2 style="color:${forestGreen};font-weight:500;">
      Hello ${name},
    </h2>

    <p>
      This is a security notification to let you know that your
      Avani Organics account was just accessed successfully.
    </p>

    <div style="background:${cream};padding:16px;border-radius:10px;margin:20px 0;">
      <b style="color:${forestGreen};">Login details</b>
      <p style="margin:8px 0 0;">Account: ${escapeHtml(user.email)}</p>
      <p style="margin:4px 0 0;">Time: ${escapeHtml(formatDate(new Date()))}</p>
    </div>

    <p>
      If this was you, no action is needed.
    </p>

    <p>
      If you don't recognize this activity, reset your password
      immediately and contact us.
    </p>

    <p>
      <a href="${escapeHtml(BASE_URL)}/forgot-password"
         style="color:${forestGreen};font-weight:600;">
        Reset your password
      </a>
    </p>
  `, 'New Login Detected');

  return sendEmail({
    to: user.email,
    subject: '🔐 Avani Organics account login notification',
    html,
  });
}

// --------------------------------------------------
// 3. PASSWORD RESET EMAIL
// --------------------------------------------------

export async function sendPasswordResetEmail(user, resetUrl) {
  const name = escapeHtml(user.name || 'there');
  const safeUrl = escapeHtml(resetUrl);

  const html = emailLayout(`
    <h2 style="color:${forestGreen};font-weight:500;">
      Hi ${name},
    </h2>

    <p>
      We received a request to reset the password associated
      with your Avani Organics account.
    </p>

    <div style="text-align:center;margin:30px 0;">
      <a href="${safeUrl}"
         style="display:inline-block;background:${forestGreen};color:#fff;text-decoration:none;padding:14px 30px;border-radius:30px;font-weight:600;">
        Reset Password
      </a>
    </div>

    <p>
      This link is valid for <b>30 minutes</b> and can only be used once.
    </p>

    <p>
      If the button doesn't work, copy and paste this link into your browser:
    </p>

    <p style="font-size:12px;word-break:break-all;color:${forestGreen};">
      ${safeUrl}
    </p>

    <p style="font-size:12px;color:#888;">
      If you didn't request a password reset, you can safely ignore this email.
      Your password will remain unchanged.
    </p>
  `, 'Password Reset');

  return sendEmail({
    to: user.email,
    subject: '🔐 Reset your Avani Organics password',
    html,
  });
}

// --------------------------------------------------
// 4. CUSTOMER ORDER CONFIRMATION
// --------------------------------------------------

function customerEmailHtml(order) {
  return `<!doctype html>
  <html>
  <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:${cream};padding:24px;margin:0;">
    <table cellpadding="0" cellspacing="0" width="100%" style="max-width:640px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #ece2c8;">

      <tr>
        <td style="background:${forestGreen};padding:32px 24px;text-align:center;">
          <div style="color:${gold};letter-spacing:4px;font-size:11px;text-transform:uppercase;">
            Avani Organics
          </div>
          <h1 style="margin:8px 0 0;color:#fff;font-size:32px;font-weight:400;">
            Order confirmed ✨
          </h1>
          <p style="margin:6px 0 0;color:#cbd5b5;font-size:14px;">
            Order ${escapeHtml(order.order_id)}
          </p>
        </td>
      </tr>

      <tr>
        <td style="padding:32px 24px;">

          <p style="font-size:16px;color:${forestGreen};margin:0 0 12px;">
            Hi ${escapeHtml(order.name || 'there')},
          </p>

          <p style="color:#555;line-height:1.6;margin:0 0 20px;">
            Thank you for choosing organic. We've received your order
            and our farmers are getting it ready for you.
            <b>Expected processing: within 24–48 hours.</b>
            We'll email you again with tracking details once it's on the way.
          </p>

          <table width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;background:${cream};border-radius:8px;">
            <tr>
              <td style="padding:14px 16px;">
                <table width="100%" cellpadding="0" cellspacing="0" style="font-size:12px;color:#555;">
                  <tr>
                    <td style="padding:3px 0;width:50%">
                      <b style="color:#888;font-size:10px;">ORDER ID</b><br/>
                      <span style="color:${forestGreen};font-weight:600;">
                        ${escapeHtml(order.order_id)}
                      </span>
                    </td>
                    <td style="padding:3px 0">
                      <b style="color:#888;font-size:10px;">ORDER DATE</b><br/>
                      <span style="color:${forestGreen};font-weight:600;">
                        ${escapeHtml(formatDate(order.created_at))}
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:8px 0 3px">
                      <b style="color:#888;font-size:10px;">PAYMENT</b><br/>
                      <span style="color:${forestGreen};font-weight:600;">
                        ${escapeHtml(order.payment_method || 'Not specified')}
                        ${order.payment_status === 'paid' ? ' · Paid ✓' : ''}
                      </span>
                    </td>
                    <td style="padding:8px 0 3px">
                      <b style="color:#888;font-size:10px;">CUSTOMER</b><br/>
                      <span style="color:${forestGreen};font-weight:600;">
                        ${escapeHtml(order.name)}
                        <br/>
                        <span style="font-weight:400;font-size:11px;">
                          ${escapeHtml(order.phone)}
                        </span>
                      </span>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>

          <h2 style="font-size:16px;color:${forestGreen};border-bottom:2px solid ${gold};padding-bottom:6px;display:inline-block;margin:24px 0 12px;">
            Order summary
          </h2>

          <table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;color:#333;">
            <thead>
              <tr>
                <th align="left" style="padding-bottom:6px;color:#888;">Item</th>
                <th align="center" style="padding-bottom:6px;color:#888;">Qty</th>
                <th align="right" style="padding-bottom:6px;color:#888;">Unit</th>
                <th align="right" style="padding-bottom:6px;color:#888;">Amount</th>
              </tr>
            </thead>
            <tbody>${itemRowsExt(order.items || [])}</tbody>
          </table>

          <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;font-size:14px;">
            <tr>
              <td align="right" style="padding:4px 0;color:#666">Subtotal</td>
              <td align="right" style="padding:4px 0;width:120px">${money(order.subtotal)}</td>
            </tr>
            <tr>
              <td align="right" style="padding:4px 0;color:#666">Delivery</td>
              <td align="right" style="padding:4px 0">
                ${Number(order.delivery) === 0
                  ? '<span style="color:#6b7e3a;font-weight:600">FREE</span>'
                  : money(order.delivery)}
              </td>
            </tr>
            <tr>
              <td align="right" style="padding:10px 0;border-top:1px solid #ece2c8;font-weight:600;font-size:16px;">
                Total
              </td>
              <td align="right" style="padding:10px 0;border-top:1px solid #ece2c8;font-weight:700;font-size:18px;color:${gold};">
                ${money(order.total)}
              </td>
            </tr>
          </table>

          <h3 style="font-size:14px;color:${forestGreen};margin:24px 0 6px;">
            Delivery address
          </h3>

          <p style="font-size:13px;color:#555;line-height:1.5;margin:0;">
            <b>${escapeHtml(order.name)}</b><br/>
            ${escapeHtml(order.address)}<br/>
            ${escapeHtml(order.city)} — ${escapeHtml(order.pincode)}<br/>
            📞 ${escapeHtml(order.phone)}
          </p>

          ${order.notes ? `
            <p style="font-size:12px;color:#888;font-style:italic;margin-top:8px;">
              Delivery note: ${escapeHtml(order.notes)}
            </p>
          ` : ''}

          <p style="margin:24px 0 0;font-size:12px;color:#888;">
            Questions? Reply to this email or write to
            <a href="mailto:info@avaniorganic.com" style="color:${forestGreen}">
              info@avaniorganic.com
            </a>.
          </p>

        </td>
      </tr>

      <tr>
        <td style="background:#f5efe0;padding:18px;text-align:center;font-size:11px;color:#888;">
          🌿 BHOOMI Sustainable Development Society • R C Road, Hassan, Karnataka — 573201<br/>
          © ${new Date().getFullYear()} Avani Organics. All rights reserved.
        </td>
      </tr>

    </table>
  </body>
  </html>`;
}

// --------------------------------------------------
// 5. ADMIN NEW ORDER EMAIL
// --------------------------------------------------

function adminEmailHtml(order) {
  const adminUrl = `${BASE_URL}/admin`;

  return `<!doctype html>
  <html>
  <body style="font-family:-apple-system,sans-serif;background:#f5efe0;padding:20px;margin:0;">
    <table cellpadding="0" cellspacing="0" width="100%" style="max-width:640px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #ddd;">

      <tr>
        <td style="background:${forestGreen};padding:20px;color:#fff;">
          <div style="color:${gold};letter-spacing:3px;font-size:10px;text-transform:uppercase;">
            New Order — Avani Admin
          </div>
          <h2 style="margin:6px 0 0;font-size:22px;font-weight:500;">
            ${escapeHtml(order.order_id)}
          </h2>
          <p style="margin:4px 0 0;font-size:12px;color:#cbd5b5;">
            Placed ${escapeHtml(formatDate(order.created_at))}
          </p>
        </td>
      </tr>

      <tr>
        <td style="padding:20px;">

          <table width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;">
            <tr>
              <td style="width:30%;color:#888">Customer</td>
              <td><b>${escapeHtml(order.name)}</b></td>
            </tr>
            <tr>
              <td style="color:#888;padding-top:6px">Phone</td>
              <td style="padding-top:6px">
                <a href="tel:${escapeHtml(order.phone)}" style="color:${forestGreen}">
                  ${escapeHtml(order.phone)}
                </a>
              </td>
            </tr>
            <tr>
              <td style="color:#888;padding-top:6px">Email</td>
              <td style="padding-top:6px">${escapeHtml(order.email)}</td>
            </tr>
            <tr>
              <td style="color:#888;padding-top:6px;vertical-align:top">Address</td>
              <td style="padding-top:6px">
                ${escapeHtml(order.address)}, ${escapeHtml(order.city)} — ${escapeHtml(order.pincode)}
              </td>
            </tr>
            ${order.notes ? `
              <tr>
                <td style="color:#888;padding-top:6px">Notes</td>
                <td style="padding-top:6px;font-style:italic">
                  ${escapeHtml(order.notes)}
                </td>
              </tr>
            ` : ''}
            <tr>
              <td style="color:#888;padding-top:6px">Payment</td>
              <td style="padding-top:6px">
                <b>${escapeHtml(order.payment_method)}</b> — ${escapeHtml(order.payment_status)}
              </td>
            </tr>
          </table>

          <h3 style="font-size:14px;color:${forestGreen};margin:20px 0 8px;border-bottom:1px solid #ece2c8;padding-bottom:6px;">
            Items (${(order.items || []).length})
          </h3>

          <table width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;">
            <thead>
              <tr>
                <th align="left" style="color:#888;padding-bottom:4px;">Item</th>
                <th align="center" style="color:#888;padding-bottom:4px;">Qty</th>
                <th align="right" style="color:#888;padding-bottom:4px;">Amount</th>
              </tr>
            </thead>
            <tbody>${itemRows(order.items || [])}</tbody>
          </table>

          <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;font-size:13px;">
            <tr>
              <td align="right" style="color:#666">Subtotal</td>
              <td align="right" style="width:100px">${money(order.subtotal)}</td>
            </tr>
            <tr>
              <td align="right" style="color:#666">Delivery</td>
              <td align="right">${money(order.delivery)}</td>
            </tr>
            <tr>
              <td align="right" style="padding-top:8px;border-top:1px solid #ece2c8;font-weight:700">
                Total
              </td>
              <td align="right" style="padding-top:8px;border-top:1px solid #ece2c8;font-weight:700;color:${gold};font-size:16px">
                ${money(order.total)}
              </td>
            </tr>
          </table>

          <p style="margin:20px 0 0;font-size:12px;color:#888;">
            Open in admin dashboard:
            <a href="${escapeHtml(adminUrl)}" style="color:${forestGreen}">
              ${escapeHtml(adminUrl)}
            </a>
          </p>

        </td>
      </tr>
    </table>
  </body>
  </html>`;
}

// --------------------------------------------------
// 6. SEND ORDER CONFIRMATION + ADMIN NOTIFICATION
// --------------------------------------------------

export async function sendOrderEmails(order) {
  const results = await Promise.all([
    sendEmail({
      to: order.email,
      subject: `🌿 Your Avani Organics order ${order.order_id}`,
      html: customerEmailHtml(order),
    }),

    sendEmail({
      to: ADMIN_TO,
      subject: `New order ${order.order_id} — ${order.name} — ${money(order.total)}`,
      html: adminEmailHtml(order),
    }),
  ]);

  return {
    customer: results[0],
    admin: results[1],
  };
}

// --------------------------------------------------
// 7. ORDER STATUS EMAILS
// --------------------------------------------------

const ORDER_STATUS_MESSAGES = {
  confirmed: {
    subject: 'Your Avani Organics order is confirmed',
    heading: 'Order Confirmed',
    message: 'Your order has been confirmed and is being prepared.',
  },

  shipped: {
    subject: 'Your Avani Organics order is on its way!',
    heading: 'Your Order Has Shipped 🚚',
    message: 'Great news! Your order has been dispatched and is on its way to you.',
  },

  delivered: {
    subject: 'Your Avani Organics order has been delivered',
    heading: 'Order Delivered 🌿',
    message: 'Your order has been marked as delivered. We hope you enjoy your products!',
  },

  cancelled: {
    subject: 'Your Avani Organics order has been cancelled',
    heading: 'Order Cancelled',
    message: 'Your order has been cancelled. If a payment was already made, any applicable refund will be handled separately.',
  },
};

export async function sendOrderStatusEmail(order, status, options = {}) {
  const config = ORDER_STATUS_MESSAGES[String(status).toLowerCase()];

  if (!config) {
    console.warn('[email] No email template for order status:', status);
    return { skipped: true, reason: 'Unsupported order status' };
  }

  const trackingNumber = options.trackingNumber || order.awb || '';
  const trackingUrl = options.trackingUrl || '';

  const trackingSection = status === 'shipped' && trackingNumber
    ? `
      <div style="background:${cream};padding:16px;border-radius:10px;margin:20px 0;">
        <b style="color:${forestGreen};">Tracking number</b>
        <p style="margin:6px 0 0;">${escapeHtml(trackingNumber)}</p>
        ${trackingUrl ? `
          <p style="margin:10px 0 0;">
            <a href="${escapeHtml(trackingUrl)}" style="color:${forestGreen};font-weight:600;">
              Track your shipment
            </a>
          </p>
        ` : ''}
      </div>
    `
    : '';

  const html = emailLayout(`
    <h2 style="color:${forestGreen};font-weight:500;">
      Hi ${escapeHtml(order.name || 'there')},
    </h2>

    <p>${escapeHtml(config.message)}</p>

    <div style="background:${cream};padding:16px;border-radius:10px;margin:20px 0;">
      <b style="color:${forestGreen};">Order details</b>
      <p style="margin:8px 0 0;">Order ID: ${escapeHtml(order.order_id)}</p>
      <p style="margin:4px 0 0;">Total: ${money(order.total)}</p>
    </div>

    ${trackingSection}

    <p>
      Thank you for choosing Avani Organics. 🌿
    </p>

    <p>
      <a href="${escapeHtml(BASE_URL)}/account"
         style="color:${forestGreen};font-weight:600;">
        View your account
      </a>
    </p>
  `, config.heading);

  return sendEmail({
    to: order.email,
    subject: `${config.subject} — ${order.order_id}`,
    html,
  });
}
