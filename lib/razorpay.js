
import Razorpay from 'razorpay';
import crypto from 'crypto';

// ============================================================
// CONFIGURATION
// ============================================================

const MODE = (process.env.RAZORPAY_MODE || 'test')
  .trim()
  .toLowerCase();

if (!['test', 'live'].includes(MODE)) {
  throw new Error(
    'RAZORPAY_MODE must be either "test" or "live".'
  );
}

const KEY_ID =
  MODE === 'live'
    ? process.env.RAZORPAY_LIVE_KEY_ID || ''
    : process.env.RAZORPAY_TEST_KEY_ID || '';

const KEY_SECRET =
  MODE === 'live'
    ? process.env.RAZORPAY_LIVE_KEY_SECRET || ''
    : process.env.RAZORPAY_TEST_KEY_SECRET || '';

const ENABLED = Boolean(KEY_ID && KEY_SECRET);

// ============================================================
// RAZORPAY CLIENT
// ============================================================

const rzp = ENABLED
  ? new Razorpay({
      key_id: KEY_ID,
      key_secret: KEY_SECRET,
    })
  : null;

// ============================================================
// CONFIGURATION EXPORTS
// ============================================================

export {
  ENABLED as RAZORPAY_ENABLED,
  KEY_ID as RAZORPAY_KEY_ID,
};

// ============================================================
// CONFIGURATION GUARD
// ============================================================

function requireRazorpay() {
  if (!ENABLED || !rzp) {
    throw new Error('Razorpay is not configured.');
  }
}

// ============================================================
// CREATE PAYMENT ORDER
// ============================================================

export async function createRzpOrder({
  amountInr,
  receipt,
  notes = {},
}) {
  requireRazorpay();

  if (
    typeof amountInr !== 'number' ||
    !Number.isFinite(amountInr) ||
    amountInr <= 0
  ) {
    throw new Error('Invalid payment amount.');
  }

  const amountPaise = Math.round(amountInr * 100);

  if (
    !Number.isSafeInteger(amountPaise) ||
    amountPaise <= 0
  ) {
    throw new Error('Invalid payment amount.');
  }

  if (
    typeof receipt !== 'string' ||
    !receipt.trim() ||
    receipt.length > 40
  ) {
    throw new Error('Invalid payment receipt.');
  }

  if (
    !notes ||
    typeof notes !== 'object' ||
    Array.isArray(notes)
  ) {
    throw new Error('Invalid payment notes.');
  }

  return rzp.orders.create({
    amount: amountPaise,
    currency: 'INR',
    receipt: receipt.trim(),
    notes,
  });
}

// ============================================================
// FETCH PAYMENT
// ============================================================

export async function fetchRzpPayment(paymentId) {
  requireRazorpay();

  if (
    typeof paymentId !== 'string' ||
    !paymentId.trim() ||
    paymentId.length > 100
  ) {
    throw new Error('Invalid Razorpay payment ID.');
  }

  return rzp.payments.fetch(paymentId.trim());
}

// ============================================================
// CREATE FULL REFUND
// ============================================================


export async function refundRzpPayment(
  paymentId,
  {
    receipt,
    notes = {},
    idempotencyKey,
  } = {}
) {
  requireRazorpay();

  if (
    typeof paymentId !== 'string' ||
    !paymentId.trim() ||
    paymentId.length > 100
  ) {
    throw new Error('Invalid Razorpay payment ID.');
  }

  if (
    typeof idempotencyKey !== 'string' ||
    !/^[A-Za-z0-9_-]{10,}$/.test(idempotencyKey)
  ) {
    throw new Error('A valid refund idempotency key is required.');
  }

  if (
    receipt !== undefined &&
    (
      typeof receipt !== 'string' ||
      !receipt.trim() ||
      receipt.length > 40
    )
  ) {
    throw new Error('Invalid refund receipt.');
  }

  if (
    !notes ||
    typeof notes !== 'object' ||
    Array.isArray(notes)
  ) {
    throw new Error('Invalid refund notes.');
  }

  const entries = Object.entries(notes);

  if (
    entries.length > 15 ||
    entries.some(([key, value]) =>
      typeof value !== 'string' ||
      key.length > 255 ||
      value.length > 512
    )
  ) {
    throw new Error('Invalid refund notes.');
  }

  const payload = { notes };

  if (receipt !== undefined) {
    payload.receipt = receipt.trim();
  }

  const response = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId.trim())}/refund`,
    {
      method: 'POST',
      headers: {
        Authorization:
          `Basic ${Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64')}`,
        'Content-Type': 'application/json',
        'X-Refund-Idempotency': idempotencyKey,
      },
      body: JSON.stringify(payload),
      cache: 'no-store',
    }
  );

  const result = await response.json().catch(() => null);

  if (!response.ok) {
    console.error(
      '[Razorpay] Refund API rejected request:',
      response.status,
      result?.error?.code || 'UNKNOWN_ERROR'
    );

    throw new Error(
      `Razorpay refund request failed (${response.status}).`
    );
  }

  return result;
}

// ============================================================
// VERIFY PAYMENT SIGNATURE
// ============================================================

export function verifySignature({
  razorpay_order_id,
  razorpay_payment_id,
  razorpay_signature,
}) {
  if (!ENABLED) {
    return false;
  }

  if (
    typeof razorpay_order_id !== 'string' ||
    typeof razorpay_payment_id !== 'string' ||
    typeof razorpay_signature !== 'string'
  ) {
    return false;
  }

  if (
    !razorpay_order_id.trim() ||
    !razorpay_payment_id.trim() ||
    !/^[a-f0-9]{64}$/i.test(razorpay_signature)
  ) {
    return false;
  }

  try {
    const body =
      `${razorpay_order_id}|${razorpay_payment_id}`;

    const expected = crypto
      .createHmac('sha256', KEY_SECRET)
      .update(body)
      .digest();

    const received = Buffer.from(
      razorpay_signature,
      'hex'
    );

    if (received.length !== expected.length) {
      return false;
    }

    return crypto.timingSafeEqual(
      expected,
      received
    );
  } catch {
    return false;
  }
}
