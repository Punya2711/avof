
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';

import {
  getDb,
  getCurrentUser,
} from '@/lib/auth';

import {
  RAZORPAY_ENABLED,
  fetchRzpPayment,
  refundRzpPayment,
} from '@/lib/razorpay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(data, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}

const CANCELLABLE_STATUSES = ['placed', 'confirmed'];

const BLOCKED_SHIPPING_STATUSES = [
  'creating',
  'created',
  'new',
  'picked_up',
  'in_transit',
  'out_for_delivery',
  'delivered',
];

function isShippingBlocked(order) {
  return (
    Boolean(order.shipping?.awb_number) ||
    BLOCKED_SHIPPING_STATUSES.includes(
      String(order.shipping?.status || '').toLowerCase()
    )
  );
}

export async function POST(request, { params }) {
  try {
    // --------------------------------------------------------
    // 1. AUTHENTICATION
    // --------------------------------------------------------

    const user = await getCurrentUser();

    if (!user) {
      return json({ error: 'Please log in first.' }, 401);
    }

    const orderId = String(params?.id || '').trim();

    if (!orderId || orderId.length > 100) {
      return json({ error: 'Invalid order ID.' }, 400);
    }

    // --------------------------------------------------------
    // 2. LOAD ORDER
    // --------------------------------------------------------

    const db = await getDb();
    const orders = db.collection('orders');

    const order = await orders.findOne({
      order_id: orderId,
      user_id: user.user_id,
    });

    if (!order) {
      return json({ error: 'Order not found.' }, 404);
    }

    // Already cancelled: return current cancellation state.
    if (order.status === 'cancelled') {
      return json({
        ok: true,
        alreadyCancelled: true,
        order: {
          order_id: order.order_id,
          status: order.status,
          payment_status: order.payment_status,
          cancellation: order.cancellation || null,
        },
      });
    }

    if (!CANCELLABLE_STATUSES.includes(order.status)) {
      return json({
        error: 'This order can no longer be cancelled.',
      }, 409);
    }

    if (isShippingBlocked(order)) {
      return json({
        error: 'This order has entered the shipping process and cannot be cancelled.',
      }, 409);
    }

    const paymentMethod = String(
      order.payment_method || ''
    ).toUpperCase();

    const now = new Date().toISOString();

    // --------------------------------------------------------
    // 3. COD CANCELLATION
    // --------------------------------------------------------

    if (paymentMethod === 'COD') {
      const result = await orders.updateOne(
        {
          order_id: orderId,
          user_id: user.user_id,
          status: { $in: CANCELLABLE_STATUSES },
          'shipping.awb_number': { $exists: false },
          'shipping.status': {
            $nin: BLOCKED_SHIPPING_STATUSES,
          },
          $or: [
            { 'cancellation.status': { $exists: false } },
            { 'cancellation.status': null },
          ],
        },
        {
          $set: {
            status: 'cancelled',
            cancellation: {
              status: 'completed',
              method: 'customer',
              requested_at: now,
              completed_at: now,
            },
            updated_at: now,
          },
        }
      );

      if (result.modifiedCount !== 1) {
        return json({
          error: 'The order changed or is already being processed. Refresh and try again.',
        }, 409);
      }

      return json({
        ok: true,
        message: 'Your COD order has been cancelled.',
        order: {
          order_id: orderId,
          status: 'cancelled',
          payment_status: order.payment_status,
          cancellation: {
            status: 'completed',
          },
        },
      });
    }

    // --------------------------------------------------------
    // 4. RAZORPAY VALIDATION
    // --------------------------------------------------------

    if (paymentMethod !== 'RAZORPAY') {
      return json({
        error: 'This payment method cannot be cancelled online.',
      }, 400);
    }

    if (
      order.payment_status !== 'paid' ||
      !order.razorpay_payment_id ||
      !order.razorpay_order_id
    ) {
      return json({
        error: 'Payment details could not be verified. Please contact support.',
      }, 409);
    }

    if (!RAZORPAY_ENABLED) {
      return json({
        error: 'Online refunds are temporarily unavailable. Please contact support.',
      }, 503);
    }

    // --------------------------------------------------------
    // 5. REFUND RETRY VALIDATION
    // --------------------------------------------------------

    const previousCancellation = order.cancellation || {};
    const previousCancellationStatus =
      previousCancellation.status;

    // Only a new cancellation or a previously flagged
    // ambiguous refund request can proceed.
    const isRetry =
      previousCancellationStatus === 'refund_review';

    if (
      previousCancellationStatus &&
      !isRetry
    ) {
      return json({
        error: 'This cancellation is already being processed. Please contact support if it remains pending.',
      }, 409);
    }

    // Reuse the original key on retries.
    // Never generate a new key for an existing refund request.
    const idempotencyKey =
      previousCancellation.refund_idempotency_key ||
      randomUUID();

    // --------------------------------------------------------
    // 6. ATOMICALLY CLAIM CANCELLATION
    // --------------------------------------------------------

    const cancellationStatusCondition = isRetry
      ? 'refund_review'
      : { $in: [null] };

    const claim = await orders.updateOne(
      {
        order_id: orderId,
        user_id: user.user_id,
        status: { $in: CANCELLABLE_STATUSES },
        payment_status: 'paid',
        'shipping.awb_number': { $exists: false },
        'shipping.status': {
          $nin: BLOCKED_SHIPPING_STATUSES,
        },
        'cancellation.status': cancellationStatusCondition,
      },
      {
        $set: {
          'cancellation.status': 'processing',
          'cancellation.method': 'customer',
          'cancellation.requested_at':
            previousCancellation.requested_at || now,
          'cancellation.refund_idempotency_key':
            idempotencyKey,
          updated_at: now,
        },
      }
    );

    if (claim.modifiedCount !== 1) {
      return json({
        error: 'This order is already being processed or can no longer be cancelled.',
      }, 409);
    }

    // --------------------------------------------------------
    // 7. VERIFY PAYMENT AND REQUEST REFUND
    // --------------------------------------------------------

    try {
      const payment = await fetchRzpPayment(
        order.razorpay_payment_id
      );

      const expectedAmount = Math.round(
        Number(order.total) * 100
      );

      if (
        !payment ||
        payment.status !== 'captured' ||
        payment.captured !== true ||
        payment.order_id !== order.razorpay_order_id ||
        payment.currency !== 'INR' ||
        !Number.isSafeInteger(expectedAmount) ||
        payment.amount !== expectedAmount
      ) {
        throw new Error(
          'Payment details did not match the saved order.'
        );
      }

      // The same payment ID, notes and idempotency key
      // are used whenever this request is safely retried.
      const refund = await refundRzpPayment(
        order.razorpay_payment_id,
        {
          idempotencyKey,
          notes: {
            order_id: order.order_id,
            reason: 'Customer cancellation',
          },
        }
      );

      if (!refund?.id) {
        throw new Error(
          'Razorpay did not return a refund reference.'
        );
      }

      const refundStatus = String(
        refund.status || 'pending'
      ).toLowerCase();

      const isProcessed = refundStatus === 'processed';
      const isFailed = refundStatus === 'failed';

      const cancellationStatus = isProcessed
        ? 'completed'
        : isFailed
          ? 'refund_failed'
          : 'refund_initiated';

      const paymentStatus = isProcessed
        ? 'refunded'
        : isFailed
          ? 'refund_failed'
          : 'refund_pending';

      const completedAt = new Date().toISOString();

      // ------------------------------------------------------
      // 8. SAVE REFUND RESULT
      // ------------------------------------------------------

      const saved = await orders.updateOne(
        {
          order_id: orderId,
          user_id: user.user_id,
          'cancellation.status': 'processing',
          'cancellation.refund_idempotency_key':
            idempotencyKey,
        },
        {
          $set: {
            status: 'cancelled',
            payment_status: paymentStatus,
            'cancellation.status': cancellationStatus,
            'cancellation.completed_at':
              isProcessed ? completedAt : null,
            'cancellation.refund_id': refund.id,
            'cancellation.refund_status': refundStatus,
            'cancellation.refund_amount': refund.amount,
            'cancellation.updated_at': completedAt,
            updated_at: completedAt,
          },
        }
      );

      if (saved.modifiedCount !== 1) {
        throw new Error(
          'Refund was received but its result could not be saved.'
        );
      }

      return json({
        ok: true,
        message: isProcessed
          ? 'Your order has been cancelled and the refund has been processed.'
          : isFailed
            ? 'Your order has been cancelled, but the refund needs attention. Please contact support.'
            : 'Your order has been cancelled. Your refund is being processed.',
        order: {
          order_id: orderId,
          status: 'cancelled',
          payment_status: paymentStatus,
          cancellation: {
            status: cancellationStatus,
            refund_status: refundStatus,
            refund_id: refund.id,
            refund_amount: refund.amount,
          },
        },
      });

    } catch (refundError) {
      console.error(
        '[order cancellation] Refund requires review:',
        refundError
      );

      // Keep the original idempotency key.
      // A retry must use the same key and same refund request.
      await orders.updateOne(
        {
          order_id: orderId,
          user_id: user.user_id,
          'cancellation.status': 'processing',
          'cancellation.refund_idempotency_key':
            idempotencyKey,
        },
        {
          $set: {
            'cancellation.status': 'refund_review',
            'cancellation.review_required_at':
              new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        }
      ).catch((dbError) => {
        console.error(
          '[order cancellation] Could not save refund review state:',
          dbError
        );
      });

      return json({
        error: 'We could not safely confirm the refund. Your request has been flagged for review. Please contact support.',
      }, 502);
    }

  } catch (error) {
    console.error(
      '[order cancellation] Error:',
      error
    );

    return json({
      error: 'Something went wrong while cancelling your order.',
    }, 500);
  }
}
