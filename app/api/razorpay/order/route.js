
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';

import { getDb, getCurrentUser } from '@/lib/auth';
import { getProductById } from '@/lib/products';

import {
  createRzpOrder,
  RAZORPAY_ENABLED,
  RAZORPAY_KEY_ID,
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
// CUSTOMER VALIDATION
// ============================================================

function validateCustomer(customer) {
  if (
    !customer ||
    typeof customer !== 'object' ||
    Array.isArray(customer)
  ) {
    return {
      error: 'Invalid customer details',
    };
  }

  const fields = [
    'name',
    'phone',
    'email',
    'address',
    'city',
    'pincode',
  ];

  for (const field of fields) {
    if (
      typeof customer[field] !== 'string' ||
      !customer[field].trim()
    ) {
      return {
        error: `Please provide ${field}`,
      };
    }
  }

  const name = customer.name.trim();
  const phone = customer.phone.replace(/\s/g, '');
  const email = customer.email.trim().toLowerCase();
  const address = customer.address.trim();
  const city = customer.city.trim();
  const pincode = customer.pincode.trim();
  const notes = typeof customer.notes === 'string'
    ? customer.notes.trim()
    : '';

  if (name.length < 2 || name.length > 100) {
    return { error: 'Invalid customer name' };
  }

  if (!/^[6-9]\d{9}$/.test(phone)) {
    return { error: 'Invalid phone number' };
  }

  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return { error: 'Invalid email address' };
  }

  if (address.length < 5 || address.length > 500) {
    return { error: 'Invalid delivery address' };
  }

  if (city.length < 2 || city.length > 100) {
    return { error: 'Invalid city' };
  }

  if (!/^\d{6}$/.test(pincode)) {
    return { error: 'Invalid pincode' };
  }

  if (notes.length > 500) {
    return { error: 'Delivery notes are too long' };
  }

  return {
    customer: {
      name,
      phone,
      email,
      address,
      city,
      pincode,
      notes,
    },
  };
}

// ============================================================
// PRODUCT VALIDATION
// ============================================================

function validateItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      error: 'Your cart is empty',
    };
  }

  if (items.length > 50) {
    return {
      error: 'Too many different products in one order',
    };
  }

  const verifiedItems = [];
  const seenIds = new Set();

  for (const item of items) {
    if (
      !item ||
      typeof item !== 'object' ||
      typeof item.id !== 'string' ||
      !item.id.trim() ||
      !Number.isInteger(item.qty) ||
      item.qty < 1 ||
      item.qty > 100
    ) {
      return {
        error: 'Invalid product quantity or ID',
      };
    }

    const productId = item.id.trim();

    if (seenIds.has(productId)) {
      return {
        error: 'Duplicate products found in your cart',
      };
    }

    seenIds.add(productId);

    // Always retrieve product information from the server catalogue.
    const product = getProductById(productId);

    if (
      !product ||
      typeof product.price !== 'number' ||
      !Number.isFinite(product.price) ||
      product.price <= 0
    ) {
      return {
        error: 'A product in your cart is unavailable',
      };
    }

    const pricePaise = Math.round(product.price * 100);

    if (!Number.isSafeInteger(pricePaise) || pricePaise <= 0) {
      return {
        error: 'Invalid product price',
      };
    }

    verifiedItems.push({
      id: product.id,
      name: product.name,
      weight: product.weight,
      category: product.category,
      price: pricePaise / 100,
      qty: item.qty,
    });
  }

  return {
    items: verifiedItems,
  };
}

// ============================================================
// CREATE RAZORPAY ORDER
// ============================================================

export async function POST(request) {
  try {
    // --------------------------------------------------------
    // 1. Check payment configuration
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
        { error: 'Please log in to continue' },
        401
      );
    }

    // --------------------------------------------------------
    // 3. Parse request body
    // --------------------------------------------------------

    let body;

    try {
      body = await request.json();
    } catch {
      return json(
        { error: 'Invalid request data' },
        400
      );
    }

    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body)
    ) {
      return json(
        { error: 'Invalid checkout details' },
        400
      );
    }

    // --------------------------------------------------------
    // 4. Validate customer
    // --------------------------------------------------------

    const customerResult = validateCustomer(body.customer);

    if (customerResult.error) {
      return json(
        { error: customerResult.error },
        400
      );
    }

    const customer = customerResult.customer;

    // --------------------------------------------------------
    // 5. Validate products using server catalogue
    // --------------------------------------------------------

    const itemsResult = validateItems(body.items);

    if (itemsResult.error) {
      return json(
        { error: itemsResult.error },
        400
      );
    }

    const verifiedItems = itemsResult.items;

    // --------------------------------------------------------
    // 6. Calculate payment amount in paise
    // --------------------------------------------------------

    const subtotalPaise = verifiedItems.reduce(
      (sum, item) =>
        sum + Math.round(item.price * 100) * item.qty,
      0
    );

    if (
      !Number.isSafeInteger(subtotalPaise) ||
      subtotalPaise <= 0
    ) {
      return json(
        { error: 'Invalid order amount' },
        400
      );
    }

    // Free delivery for orders above ₹999.
    const deliveryPaise = subtotalPaise > 99900
      ? 0
      : 6000;

    const totalPaise = subtotalPaise + deliveryPaise;

    if (
      !Number.isSafeInteger(totalPaise) ||
      totalPaise <= 0
    ) {
      return json(
        { error: 'Invalid payment amount' },
        400
      );
    }

    const subtotal = subtotalPaise / 100;
    const delivery = deliveryPaise / 100;
    const total = totalPaise / 100;

    // --------------------------------------------------------
    // 7. Generate internal order ID and receipt
    // --------------------------------------------------------

    const orderId = `AVN-${randomUUID()
      .replace(/-/g, '')
      .slice(0, 20)
      .toUpperCase()}`;

    const receipt = `avn_${randomUUID().replace(/-/g, '').slice(0, 20)}`;

    // --------------------------------------------------------
    // 8. Create Razorpay order
    // --------------------------------------------------------

    const rzpOrder = await createRzpOrder({
      amountInr: total,
      receipt,
      notes: {
        source: 'avani-checkout',
        order_id: orderId,
        user_id: user.user_id,
      },
    });

    if (
      !rzpOrder ||
      !rzpOrder.id ||
      rzpOrder.amount !== totalPaise ||
      rzpOrder.currency !== 'INR'
    ) {
      throw new Error(
        'Razorpay returned an invalid order response.'
      );
    }

    // --------------------------------------------------------
    // 9. Save payment attempt
    // --------------------------------------------------------

    const db = await getDb();

    await db.collection('payment_attempts').insertOne({
      _id: randomUUID(),

      order_id: orderId,
      razorpay_order_id: rzpOrder.id,

      user_id: user.user_id,

      customer,

      items: verifiedItems,

      subtotal,
      delivery,
      discount: 0,
      total,

      status: 'pending',

      created_at: new Date().toISOString(),
    });

    // --------------------------------------------------------
    // 10. Return payment details to checkout
    // --------------------------------------------------------

    return json({
      ok: true,
      key_id: RAZORPAY_KEY_ID,
      order_id: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
    });

  } catch (error) {
    console.error(
      '[Razorpay] Order creation failed:',
      error
    );

    return json(
      { error: 'Could not create payment order. Please try again.' },
      500
    );
  }
}
