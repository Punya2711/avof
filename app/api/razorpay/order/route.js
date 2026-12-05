
import { NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';

import { getDb, getCurrentUser } from '@/lib/auth';
import { getProductById } from '@/lib/products';
import {
  createRzpOrder,
  RAZORPAY_ENABLED,
  RAZORPAY_KEY_ID,
} from '@/lib/razorpay';

export const runtime = 'nodejs';

function json(data, status = 200) {
  return NextResponse.json(data, { status });
}

export async function POST(request) {
  try {
    if (!RAZORPAY_ENABLED) {
      return json({ error: 'Razorpay is not configured' }, 503);
    }

    const user = await getCurrentUser();

    if (!user) {
      return json({ error: 'Please log in to continue' }, 401);
    }

    const body = await request.json();
    const { customer, items } = body;

    if (!customer || !Array.isArray(items) || items.length === 0) {
      return json({ error: 'Invalid checkout details' }, 400);
    }

    const requiredFields = [
      'name',
      'phone',
      'email',
      'address',
      'city',
      'pincode',
    ];

    for (const field of requiredFields) {
      if (
        typeof customer[field] !== 'string' ||
        !customer[field].trim()
      ) {
        return json({ error: `Please provide ${field}` }, 400);
      }
    }

    const phone = customer.phone.replace(/\s/g, '');
    const pincode = customer.pincode.trim();

    if (!/^[6-9]\d{9}$/.test(phone)) {
      return json({ error: 'Invalid phone number' }, 400);
    }

    if (!/^\d{6}$/.test(pincode)) {
      return json({ error: 'Invalid pincode' }, 400);
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email.trim())) {
      return json({ error: 'Invalid email address' }, 400);
    }

    if (items.length > 50) {
      return json({ error: 'Too many different products in one order' }, 400);
    }

    const verifiedItems = [];

    for (const item of items) {
      if (
        typeof item.id !== 'string' ||
        !Number.isInteger(Number(item.qty)) ||
        Number(item.qty) < 1 ||
        Number(item.qty) > 100
      ) {
        return json({ error: 'Invalid product quantity or ID' }, 400);
      }

      const product = getProductById(item.id);

      if (!product || !Number.isFinite(product.price) || product.price <= 0) {
        return json({ error: 'A product in your cart is unavailable' }, 400);
      }

      verifiedItems.push({
        id: product.id,
        name: product.name,
        weight: product.weight,
        category: product.category,
        price: product.price,
        qty: Number(item.qty),
      });
    }

    const subtotal = verifiedItems.reduce(
      (sum, item) => sum + item.price * item.qty,
      0
    );

    const delivery = subtotal > 999 ? 0 : 60;
    const total = subtotal + delivery;

    if (!Number.isSafeInteger(Math.round(total * 100)) || total <= 0) {
      return json({ error: 'Invalid payment amount' }, 400);
    }

    const orderId =
      'AVN-' +
      Date.now().toString(36).toUpperCase() +
      '-' +
      Math.random().toString(36).slice(2, 6).toUpperCase();

    const rzpOrder = await createRzpOrder({
      amountInr: total,
      receipt: `avn_${Date.now()}`,
      notes: {
        source: 'avani-checkout',
        order_id: orderId,
        user_id: user.user_id,
      },
    });

    const db = await getDb();

    await db.collection('payment_attempts').insertOne({
      _id: uuidv4(),
      order_id: orderId,
      razorpay_order_id: rzpOrder.id,
      user_id: user.user_id,

      customer: {
        name: customer.name.trim(),
        phone,
        email: customer.email.trim().toLowerCase(),
        address: customer.address.trim(),
        city: customer.city.trim(),
        pincode,
        notes: String(customer.notes || '').trim(),
      },

      items: verifiedItems,
      subtotal,
      delivery,
      discount: 0,
      total,

      status: 'pending',
      created_at: new Date().toISOString(),
    });

    return json({
      ok: true,
      key_id: RAZORPAY_KEY_ID,
      order_id: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
    });
  } catch (error) {
    console.error('[Razorpay] order creation failed:', error);

    return json(
      { error: error.message || 'Could not create payment order' },
      500
    );
  }
}
