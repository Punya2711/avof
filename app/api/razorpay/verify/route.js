
import { NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';

import { getDb, getCurrentUser } from '@/lib/auth';
import { sendOrderEmails } from '@/lib/email';

import {
  verifySignature,
  fetchRzpPayment,
  RAZORPAY_ENABLED,
} from '@/lib/razorpay';

export const runtime = 'nodejs';

function json(data, status = 200) {
  return NextResponse.json(data, { status });
}

export async function POST(request) {
  let db;
  let attempt;

  try {
    if (!RAZORPAY_ENABLED) {
      return json({ error: 'Razorpay is not configured' }, 503);
    }

    const user = await getCurrentUser();

    if (!user) {
      return json({ error: 'Please log in to verify payment' }, 401);
    }

    const body = await request.json();

    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return json({ error: 'Missing payment verification details' }, 400);
    }

    const signatureValid = verifySignature({
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    });

    if (!signatureValid) {
      return json({ error: 'Payment signature verification failed' }, 400);
    }

    db = await getDb();

    const orders = db.collection('orders');
    const attempts = db.collection('payment_attempts');

    const existing = await orders.findOne({
      razorpay_payment_id,
    });

    if (existing) {
      return json({
        ok: true,
        order_id: existing.order_id,
        duplicate: true,
      });
    }

    attempt = await attempts.findOne({
      razorpay_order_id,
      user_id: user.user_id,
    });

    if (!attempt) {
      return json({ error: 'Payment order not found' }, 404);
    }

    if (attempt.status !== 'pending') {
      return json({
        error: 'This payment attempt has already been processed',
      }, 409);
    }

    const payment = await fetchRzpPayment(razorpay_payment_id);

    if (
      payment.order_id !== razorpay_order_id ||
      payment.amount !== Math.round(attempt.total * 100) ||
      payment.currency !== 'INR'
    ) {
      return json({ error: 'Payment details do not match the order' }, 400);
    }

    if (payment.status !== 'captured' || payment.captured !== true) {
      return json({
        error: 'Payment has not been captured yet. Please contact support if money was deducted.',
      }, 409);
    }

    // Claim this attempt so simultaneous verification requests
    // cannot create duplicate orders.
    const claim = await attempts.updateOne(
      {
        _id: attempt._id,
        status: 'pending',
      },
      {
        $set: {
          status: 'processing',
          processing_at: new Date().toISOString(),
        },
      }
    );

    if (!claim.modifiedCount) {
      const duplicate = await orders.findOne({
        razorpay_payment_id,
      });

      if (duplicate) {
        return json({
          ok: true,
          order_id: duplicate.order_id,
          duplicate: true,
        });
      }

      return json({
        error: 'Payment verification is already in progress',
      }, 409);
    }

    const order = {
      _id: uuidv4(),
      order_id: attempt.order_id,
      user_id: attempt.user_id,

      name: attempt.customer.name,
      phone: attempt.customer.phone,
      email: attempt.customer.email,
      address: attempt.customer.address,
      city: attempt.customer.city,
      pincode: attempt.customer.pincode,
      notes: attempt.customer.notes,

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

    await orders.insertOne(order);

    await attempts.updateOne(
      { _id: attempt._id },
      {
        $set: {
          status: 'completed',
          razorpay_payment_id,
          completed_at: new Date().toISOString(),
        },
      }
    );

    sendOrderEmails(order).catch(error => {
      console.error('[email] Razorpay order email failed:', error);
    });

    console.log(
      '[Razorpay] verified and saved:',
      order.order_id,
      razorpay_payment_id
    );

    return json({
      ok: true,
      order_id: order.order_id,
    });
  } catch (error) {
    console.error('[Razorpay] verification failed:', error);

    // Allow a retry if saving the order failed after the attempt
    // was claimed. Do not reset an already completed attempt.
    if (db && attempt?._id) {
      await db.collection('payment_attempts').updateOne(
        {
          _id: attempt._id,
          status: 'processing',
        },
        {
          $set: {
            status: 'pending',
            last_error: error.message,
          },
          $unset: {
            processing_at: '',
          },
        }
      ).catch(updateError => {
        console.error('[Razorpay] attempt reset failed:', updateError);
      });
    }

    return json(
      { error: error.message || 'Payment verification failed' },
      500
    );
  }
}
