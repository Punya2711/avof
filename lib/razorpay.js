
import Razorpay from 'razorpay';
import crypto from 'crypto';

const MODE = (process.env.RAZORPAY_MODE || 'test').toLowerCase();

if (!['test', 'live'].includes(MODE)) {
  throw new Error('RAZORPAY_MODE must be either "test" or "live"');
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

const rzp = ENABLED
  ? new Razorpay({
      key_id: KEY_ID,
      key_secret: KEY_SECRET,
    })
  : null;

export {
  ENABLED as RAZORPAY_ENABLED,
  KEY_ID as RAZORPAY_KEY_ID,
};

export async function createRzpOrder({ amountInr, receipt, notes = {} }) {
  if (!ENABLED) {
    throw new Error('Razorpay is not configured');
  }

  return rzp.orders.create({
    amount: Math.round(amountInr * 100),
    currency: 'INR',
    receipt,
    notes,
  });
}

export async function fetchRzpPayment(paymentId) {
  if (!ENABLED) {
    throw new Error('Razorpay is not configured');
  }

  return rzp.payments.fetch(paymentId);
}

export function verifySignature({
  razorpay_order_id,
  razorpay_payment_id,
  razorpay_signature,
}) {
  if (
    !ENABLED ||
    !razorpay_order_id ||
    !razorpay_payment_id ||
    !razorpay_signature
  ) {
    return false;
  }

  const body = `${razorpay_order_id}|${razorpay_payment_id}`;

  const expected = crypto
    .createHmac('sha256', KEY_SECRET)
    .update(body)
    .digest('hex');

  try {
    const expectedBuffer = Buffer.from(expected, 'hex');
    const receivedBuffer = Buffer.from(razorpay_signature, 'hex');

    return (
      expectedBuffer.length === receivedBuffer.length &&
      crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
    );
  } catch {
    return false;
  }
}
