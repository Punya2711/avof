
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';

import { getDb, getCurrentUser } from '@/lib/auth';
import { sendOrderEmails } from '@/lib/email';

import {
  verifySignature,
  fetchRzpPayment,
  RAZORPAY_ENABLED,
} from '@/lib/razorpay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// ============================================================
// RESPONSE HELPER
// ============================================================

function json(data, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}

// ============================================================
// PAYMENT ID VALIDATION
// ============================================================

function validPaymentIds(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return false;
  }

  const {
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
  } = body;

  return (
    typeof razorpay_order_id === 'string' &&
    razorpay_order_id.length <= 100 &&
    typeof razorpay_payment_id === 'string' &&
    razorpay_payment_id.length <= 100 &&
    typeof razorpay_signature === 'string' &&
    razorpay_signature.length === 64 &&
    razorpay_order_id.trim().length > 0 &&
    razorpay_payment_id.trim().length > 0
  );
}

// ============================================================
// EXISTING ORDER RECOVERY
// ============================================================

async function recoverExistingOrder({
  orders,
  attempts,
  attempt,
  paymentId,
  razorpayOrderId,
}) {
  const existing = await orders.findOne({
    razorpay_payment_id: paymentId,
    user_id: attempt.user_id,
  });

  if (!existing) {
    return null;
  }

  // Ensure the existing order belongs to this exact payment attempt.
  if (
    existing.order_id !== attempt.order_id ||
    existing.razorpay_order_id !== razorpayOrderId
  ) {
    throw new Error(
      'Payment is already associated with a different order.'
    );
  }

  // Reconcile an order that was inserted successfully even if
  // the payment-attempt completion update previously failed.
  await attempts.updateOne(
    {
      _id: attempt._id,
      user_id: attempt.user_id,
      status: { $in: ['pending', 'processing'] },
    },
    {
      $set: {
        status: 'completed',
        razorpay_payment_id: paymentId,
        completed_at: new Date().toISOString(),
      },
      $unset: {
        processing_at: '',
        last_error: '',
      },
    }
  );

  return existing;
}

// ============================================================
// VERIFY PAYMENT
// ============================================================

export async function POST(request) {
  let db;
  let attempt;
  let claimed = false;
  let orderInserted = false;

  try {
    // --------------------------------------------------------
    // 1. Check Razorpay configuration
    // --------------------------------------------------------

    if (!RAZORPAY_ENABLED) {
      return json(
        { error: 'Razorpay is not configured' },
        503
      );
    }

    // --------------------------------------------------------
    // 2. Require authenticated user
    // --------------------------------------------------------

    const user = await getCurrentUser();

    if (!user) {
      return json(
        { error: 'Please log in to verify payment' },
        401
      );
    }

    // --------------------------------------------------------
    // 3. Parse request
    // --------------------------------------------------------

    let body;

    try {
      body = await request.json();
    } catch {
      return json(
        { error: 'Invalid verification request' },
        400
      );
    }

    if (!validPaymentIds(body)) {
      return json(
        { error: 'Missing or invalid payment verification details' },
        400
      );
    }

    const razorpay_order_id = body.razorpay_order_id.trim();
    const razorpay_payment_id = body.razorpay_payment_id.trim();
    const razorpay_signature = body.razorpay_signature.trim();

    // --------------------------------------------------------
    // 4. Verify Razorpay signature
    // --------------------------------------------------------

    const signatureValid = verifySignature({
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    });

    if (!signatureValid) {
      return json(
        { error: 'Payment signature verification failed' },
        400
      );
    }

    // --------------------------------------------------------
    // 5. Connect to database
    // --------------------------------------------------------

    db = await getDb();

    const orders = db.collection('orders');
    const attempts = db.collection('payment_attempts');

    // --------------------------------------------------------
    // 6. Find the payment attempt belonging to this user
    // --------------------------------------------------------

    attempt = await attempts.findOne({
      razorpay_order_id,
      user_id: user.user_id,
    });

    if (!attempt) {
      return json(
        { error: 'Payment order not found' },
        404
      );
    }

    // --------------------------------------------------------
    // 7. Check whether this payment already created an order
    // --------------------------------------------------------

    const existingOrder = await recoverExistingOrder({
      orders,
      attempts,
      attempt,
      paymentId: razorpay_payment_id,
      razorpayOrderId: razorpay_order_id,
    });

    if (existingOrder) {
      return json({
        ok: true,
        order_id: existingOrder.order_id,
        duplicate: true,
      });
    }

    // --------------------------------------------------------
    // 8. Check attempt status
    // --------------------------------------------------------

    if (attempt.status === 'completed') {
      return json(
        {
          error: 'Payment was already processed. Please contact support if your order is missing.',
        },
        409
      );
    }

    if (attempt.status !== 'pending') {
      return json(
        {
          error: 'Payment verification is already in progress. Please try again shortly.',
        },
        409
      );
    }

    // --------------------------------------------------------
    // 9. Fetch payment directly from Razorpay
    // --------------------------------------------------------

    const payment = await fetchRzpPayment(
      razorpay_payment_id
    );

    if (
      !payment ||
      payment.order_id !== razorpay_order_id ||
      payment.amount !== Math.round(attempt.total * 100) ||
      payment.currency !== 'INR'
    ) {
      return json(
        { error: 'Payment details do not match the order' },
        400
      );
    }

    if (
      payment.status !== 'captured' ||
      payment.captured !== true
    ) {
      return json(
        {
          error: 'Payment has not been captured yet. Please contact support if money was deducted.',
        },
        409
      );
    }

    // --------------------------------------------------------
    // 10. Atomically claim the payment attempt
    // --------------------------------------------------------

    const claim = await attempts.updateOne(
      {
        _id: attempt._id,
        user_id: user.user_id,
        status: 'pending',
      },
      {
        $set: {
          status: 'processing',
          processing_at: new Date().toISOString(),
          razorpay_payment_id,
        },
      }
    );

    if (claim.modifiedCount !== 1) {
      // Another request may have completed the order while
      // this request was verifying the payment.
      const latestAttempt = await attempts.findOne({
        _id: attempt._id,
        user_id: user.user_id,
      });

      const duplicate = await recoverExistingOrder({
        orders,
        attempts,
        attempt: latestAttempt || attempt,
        paymentId: razorpay_payment_id,
        razorpayOrderId: razorpay_order_id,
      });

      if (duplicate) {
        return json({
          ok: true,
          order_id: duplicate.order_id,
          duplicate: true,
        });
      }

      return json(
        {
          error: 'Payment verification is already in progress. Please try again shortly.',
        },
        409
      );
    }

    claimed = true;

    // --------------------------------------------------------
    // 11. Build order from trusted payment attempt data
    // --------------------------------------------------------

    const order = {
      _id: randomUUID(),

      order_id: attempt.order_id,
      user_id: attempt.user_id,

      name: attempt.customer.name,
      phone: attempt.customer.phone,
      email: attempt.customer.email,
      address: attempt.customer.address,
      city: attempt.customer.city,
      pincode: attempt.customer.pincode,
      notes: attempt.customer.notes || '',

      items: attempt.items,

      subtotal: attempt.subtotal,
      delivery: attempt.delivery,
      discount: attempt.discount,
      total: attempt.total,

      payment_method: 'RAZORPAY',
      payment_status: 'paid',
      status: 'placed',

      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,

      created_at: new Date().toISOString(),
    };

    // --------------------------------------------------------
    // 12. Save order
    // --------------------------------------------------------

    await orders.insertOne(order);
    orderInserted = true;

    // --------------------------------------------------------
    // 13. Mark payment attempt completed
    // --------------------------------------------------------

    await attempts.updateOne(
      {
        _id: attempt._id,
        user_id: user.user_id,
        status: 'processing',
      },
      {
        $set: {
          status: 'completed',
          razorpay_payment_id,
          completed_at: new Date().toISOString(),
        },
        $unset: {
          processing_at: '',
          last_error: '',
        },
      }
    );

    // --------------------------------------------------------
    // 14. Send order emails
    // --------------------------------------------------------

    sendOrderEmails(order).catch((error) => {
      console.error(
        '[email] Razorpay order email failed:',
        error
      );
    });

    console.log(
      '[Razorpay] Payment verified and order saved:',
      order.order_id
    );

    return json({
      ok: true,
      order_id: order.order_id,
    });

  } catch (error) {
    console.error(
      '[Razorpay] Verification failed:',
      error
    );

    // --------------------------------------------------------
    // 15. Safe recovery
    // --------------------------------------------------------

    // Only release the processing claim if the order was NOT
    // inserted. If it was inserted, leave the attempt in
    // processing so a retry can reconcile it with the order.
    if (
      db &&
      attempt?._id &&
      claimed &&
      !orderInserted
    ) {
      await db.collection('payment_attempts').updateOne(
        {
          _id: attempt._id,
          status: 'processing',
        },
        {
          $set: {
            status: 'pending',
            last_error: 'Payment verification could not be completed.',
          },
          $unset: {
            processing_at: '',
          },
        }
      ).catch((updateError) => {
        console.error(
          '[Razorpay] Payment attempt recovery failed:',
          updateError
        );
      });
    }

    return json(
      {
        error: 'Payment verification failed. If money was deducted, please contact support before attempting another payment.',
      },
      500
    );
  }
}
