
import { NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';
import { createShadowfaxForwardOrder } from '@/lib/shadowfax';
import { createShadowfaxExcel } from '@/lib/shadowfaxExcel';

import {
  PRODUCTS,
  CATEGORIES,
  getProductById,
  getGroupedProducts,
  getVariants,
} from '@/lib/products';

import {
  getDb,
  hashPassword,
  comparePassword,
  signToken,
  setAuthCookie,
  clearAuthCookie,
  getCurrentUser,
  getCurrentAdmin,
  ensureSeedAdmin,
} from '@/lib/auth';

import {
  sendOrderEmails,
  sendWelcomeEmail,
  sendLoginAlertEmail,
  sendPasswordResetEmail,
} from '@/lib/email';

function json(data, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}

// Seed admin using the configured environment credentials.
ensureSeedAdmin().catch((error) => {
  console.error('[admin] seed initialization failed:', error);
});

// ============================================================
// HELPERS
// ============================================================

function sanitizeProduct(product) {
  if (Array.isArray(product)) {
    return product.map(sanitizeProduct);
  }

  if (!product || typeof product !== 'object') {
    return product;
  }

  const sanitized = {};

  for (const [key, value] of Object.entries(product)) {
    // Internal catalogue fields must not be exposed publicly.
    if (key === 'margin' || key === 'stock_quantity') {
      continue;
    }

    sanitized[key] = sanitizeProduct(value);
  }

  return sanitized;
}

function validEmail(email) {
  return (
    typeof email === 'string' &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  );
}

function validIndianPhone(phone) {
  return (
    typeof phone === 'string' &&
    /^[6-9]\d{9}$/.test(phone.replace(/\s/g, ''))
  );
}

function validPincode(pincode) {
  return (
    typeof pincode === 'string' &&
    /^[1-9]\d{5}$/.test(pincode.trim())
  );
}

// ============================================================
// GET
// ============================================================

async function GET(request, { params }) {
  const path = (params?.path || []).join('/');

  try {
    if (path === '' || path === 'health') {
      return json({
        ok: true,
        service: 'avani-organics',
      });
    }

    // --------------------------------------------------------
    // PUBLIC PRODUCTS
    // --------------------------------------------------------

    if (path === 'products') {
      const { searchParams } = new URL(request.url);

      const category = searchParams.get('category');
      const query = (searchParams.get('q') || '').toLowerCase();
      const sort = searchParams.get('sort') || 'featured';
      const grouped = searchParams.get('grouped') !== 'false';

      let list = grouped
        ? getGroupedProducts()
        : [...PRODUCTS];

      if (category && category !== 'all') {
        list = list.filter((product) => product.category === category);
      }

      if (query) {
        list = list.filter((product) =>
          product.name.toLowerCase().includes(query) ||
          product.category.toLowerCase().includes(query)
        );
      }

      if (sort === 'price-asc') {
        list.sort((a, b) => a.price - b.price);
      }

      if (sort === 'price-desc') {
        list.sort((a, b) => b.price - a.price);
      }

      if (sort === 'rating') {
        list.sort((a, b) => b.rating - a.rating);
      }

      return json({
        products: sanitizeProduct(list),
        total: list.length,
      });
    }

    if (path === 'categories') {
      return json({
        categories: CATEGORIES,
      });
    }

    if (path.startsWith('product/')) {
      const productId = path.split('/')[1];
      const product = getProductById(productId);

      if (!product) {
        return json({ error: 'Not found' }, 404);
      }

      const variants = getVariants(product.name);

      const similar = PRODUCTS.filter(
        (item) =>
          item.category === product.category &&
          item.name !== product.name
      ).slice(0, 8);

      const seenNames = new Set();
      const similarDedup = [];

      for (const item of similar) {
        if (!seenNames.has(item.name)) {
          seenNames.add(item.name);
          similarDedup.push(item);
        }
      }

      return json({
        product: sanitizeProduct(product),
        variants: sanitizeProduct(variants),
        similar: sanitizeProduct(similarDedup),
      });
    }

    // --------------------------------------------------------
    // ORDER LOOKUP
    // --------------------------------------------------------

    if (path.startsWith('order/')) {
      const orderId = decodeURIComponent(path.slice('order/'.length));

      if (!orderId) {
        return json({ error: 'Order ID required' }, 400);
      }

      const user = await getCurrentUser();
      const admin = await getCurrentAdmin();

      if (!user && !admin) {
        return json({ error: 'Unauthorized' }, 401);
      }

      const db = await getDb();

      const query = admin
        ? { order_id: orderId }
        : {
            order_id: orderId,
            user_id: user.user_id,
          };

      const order = await db.collection('orders').findOne(query);

      if (!order) {
        return json({ error: 'Not found' }, 404);
      }

      const { _id, ...rest } = order;

      return json({ order: rest });
    }

    // --------------------------------------------------------
    // USER AUTH
    // --------------------------------------------------------

    if (path === 'auth/me') {
      const user = await getCurrentUser();
      return json({ user });
    }

    if (path === 'auth/orders') {
      const user = await getCurrentUser();

      if (!user) {
        return json({ error: 'Unauthorized' }, 401);
      }

      const db = await getDb();

      const orders = await db.collection('orders')
        .find({ user_id: user.user_id })
        .sort({ created_at: -1 })
        .limit(100)
        .toArray();

      return json({
        orders: orders.map(({ _id, ...rest }) => rest),
      });
    }

    // --------------------------------------------------------
    // ADMIN AUTH
    // --------------------------------------------------------

    if (path === 'admin/me') {
      const admin = await getCurrentAdmin();
      return json({ admin });
    }

    // --------------------------------------------------------
    // SHADOWFAX XLSX EXPORT
    // --------------------------------------------------------

    if (path === 'admin/orders/export/shadowfax') {
      const admin = await getCurrentAdmin();

      if (!admin) {
        return json({ error: 'Unauthorized' }, 401);
      }

      const db = await getDb();

      const orders = await db.collection('orders')
        .find({
          status: { $nin: ['cancelled', 'canceled'] },
          $or: [
            { payment_method: 'COD' },
            { payment_status: 'paid' },
            { payment_status: 'cod' },
          ],
        })
        .sort({ created_at: -1 })
        .toArray();

      const buffer = await createShadowfaxExcel(orders);

      return new Response(buffer, {
        headers: {
          'Content-Type':
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition':
            'attachment; filename="avani-shadowfax-orders.xlsx"',
          'Cache-Control': 'no-store',
        },
      });
    }

    // --------------------------------------------------------
    // ADMIN ORDERS
    // --------------------------------------------------------

    if (path === 'admin/orders') {
      const admin = await getCurrentAdmin();

      if (!admin) {
        return json({ error: 'Unauthorized' }, 401);
      }

      const db = await getDb();

      const orders = await db.collection('orders')
        .find({})
        .sort({ created_at: -1 })
        .limit(500)
        .toArray();

      return json({
        orders: orders.map(({ _id, ...rest }) => rest),
      });
    }

    // --------------------------------------------------------
    // ADMIN USERS
    // --------------------------------------------------------

    if (path === 'admin/users') {
      const admin = await getCurrentAdmin();

      if (!admin) {
        return json({ error: 'Unauthorized' }, 401);
      }

      const db = await getDb();

      const users = await db.collection('users')
        .find({}, {
          projection: {
            password_hash: 0,
          },
        })
        .sort({ created_at: -1 })
        .limit(500)
        .toArray();

      return json({
        users: users.map(({ _id, ...rest }) => rest),
      });
    }

    // --------------------------------------------------------
    // ADMIN CSV EXPORT
    // --------------------------------------------------------

    if (path === 'admin/csv') {
      const admin = await getCurrentAdmin();

      if (!admin) {
        return new Response('Unauthorized', { status: 401 });
      }

      const db = await getDb();

      const orders = await db.collection('orders')
        .find({})
        .sort({ created_at: -1 })
        .toArray();

      const head =
        'order_id,date,customer_name,email,phone,address,city,pincode,product_name,variant,quantity,unit_price,line_total,payment_method,payment_status,razorpay_payment_id,order_status,order_total\n';

      const escapeCsv = (value) =>
        `"${(value ?? '').toString().replace(/"/g, '""')}"`;

      const rows = orders.flatMap((order) => {
        const address = (order.address || '').replace(/,/g, ' ');

        const items = order.items?.length
          ? order.items
          : [{ name: '-', weight: '-', qty: 0, price: 0 }];

        return items.map((item) =>
          [
            order.order_id,
            order.created_at,
            order.name,
            order.email,
            order.phone,
            address,
            order.city,
            order.pincode,
            item.name,
            item.weight,
            item.qty,
            item.price,
            (item.price || 0) * (item.qty || 0),
            order.payment_method,
            order.payment_status,
            order.razorpay_payment_id || '',
            order.status,
            order.total,
          ].map(escapeCsv).join(',')
        );
      }).join('\n');

      return new Response(head + rows, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition':
            'attachment; filename="avani-orders.csv"',
          'Cache-Control': 'no-store',
        },
      });
    }

    return json({ error: 'Not found' }, 404);

  } catch (error) {
    console.error('[API GET] Error:', error);

    return json(
      { error: 'Something went wrong. Please try again.' },
      500
    );
  }
}

// ============================================================
// POST
// ============================================================

async function POST(request, { params }) {
  const path = (params?.path || []).join('/');

  try {
    const body = await request.json().catch(() => ({}));

  if (path === 'auth/forgot-password') {
    const genericMessage =
      'If an account exists with that email, a password reset link has been sent.';

    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ ok: true, message: genericMessage });
    }

    const db = await getDb();
    const users = db.collection('users');
    const user = await users.findOne({ email });

    if (user) {
      const now = Date.now();
      const lastRequest = user.password_reset_requested_at
        ? new Date(user.password_reset_requested_at).getTime()
        : 0;

      // Allow only one reset email per minute per account.
      if (!lastRequest || now - lastRequest >= 60_000) {
        const token = crypto.randomBytes(32).toString('hex');

        const tokenHash = crypto
          .createHash('sha256')
          .update(token)
          .digest('hex');

        const expiresAt = new Date(now + 30 * 60 * 1000);

        await users.updateOne(
          { _id: user._id },
          {
            $set: {
              password_reset_token_hash: tokenHash,
              password_reset_expires_at: expiresAt,
              password_reset_requested_at: new Date(now),
            },
          }
        );

        const baseUrl = (
          process.env.NEXT_PUBLIC_BASE_URL || new URL(request.url).origin
        ).replace(/\/$/, '');

        const resetUrl =
          `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;

        await sendPasswordResetEmail(user, resetUrl);
      }
    }

    return NextResponse.json({ ok: true, message: genericMessage });
  }

  if (path === 'auth/reset-password') {
    const { token, password } = body;

    if (
      typeof token !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(token)
    ) {
      return NextResponse.json(
        { ok: false, message: 'Invalid or expired reset link.' },
        { status: 400 }
      );
    }

    if (
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128
    ) {
      return NextResponse.json(
        {
          ok: false,
          message: 'Password must be between 8 and 128 characters.',
        },
        { status: 400 }
      );
    }

    const tokenHash = crypto
      .createHash('sha256')
      .update(token)
      .digest('hex');

    const db = await getDb();
    const users = db.collection('users');

    const user = await users.findOne({
      password_reset_token_hash: tokenHash,
      password_reset_expires_at: { $gt: new Date() },
    });

    if (!user) {
      return NextResponse.json(
        {
          ok: false,
          message: 'This reset link is invalid or expired. Please request a new one.',
        },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(password);

    const result = await users.updateOne(
      {
        _id: user._id,
        password_reset_token_hash: tokenHash,
        password_reset_expires_at: { $gt: new Date() },
      },
      {
        $set: {
          password_hash: passwordHash,
          password_updated_at: new Date().toISOString(),
        },
        $unset: {
          password_reset_token_hash: '',
          password_reset_expires_at: '',
          password_reset_requested_at: '',
        },
      }
    );

    if (result.modifiedCount !== 1) {
      return NextResponse.json(
        {
          ok: false,
          message: 'This reset link is invalid or expired. Please request a new one.',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      message: 'Password updated successfully. Please log in.',
    });
  }


    // --------------------------------------------------------
    // USER SIGNUP
    // --------------------------------------------------------

    if (path === 'auth/signup') {
      const { name, email, password, phone } = body;

      if (
        typeof name !== 'string' ||
        typeof email !== 'string' ||
        typeof password !== 'string' ||
        !name.trim() ||
        !email.trim() ||
        !password
      ) {
        return json({
          error: 'Name, email and password are required',
        }, 400);
      }

      if (name.trim().length > 100) {
        return json({ error: 'Name is too long' }, 400);
      }

      if (!validEmail(email)) {
        return json({ error: 'Invalid email address' }, 400);
      }

      if (password.length < 8 || password.length > 128) {
        return json({
          error: 'Password must be between 8 and 128 characters',
        }, 400);
      }

      if (
        phone &&
        (typeof phone !== 'string' || phone.length > 20)
      ) {
        return json({ error: 'Invalid phone number' }, 400);
      }

      const db = await getDb();
      const lower = email.trim().toLowerCase();

      const exists = await db.collection('users').findOne({
        email: lower,
      });

      if (exists) {
        return json({ error: 'Email already registered' }, 409);
      }

      const userId = uuidv4();
      const passwordHash = await hashPassword(password);

      const user = {
        _id: uuidv4(),
        user_id: userId,
        name: name.trim(),
        email: lower,
        phone: phone || '',
        password_hash: passwordHash,
        created_at: new Date().toISOString(),
      };

      await db.collection('users').insertOne(user);

      const token = signToken({
        uid: userId,
        role: 'user',
      });

      setAuthCookie(token);

      sendWelcomeEmail(user).catch((error) => {
        console.error('[email] Welcome email failed:', error);
      });

      return json({
        ok: true,
        user: {
          user_id: userId,
          name: user.name,
          email: lower,
          phone: user.phone,
        },
      });
    }

    // --------------------------------------------------------
    // USER LOGIN
    // --------------------------------------------------------

    if (path === 'auth/login') {
      const { email, password } = body;

      if (
        typeof email !== 'string' ||
        typeof password !== 'string' ||
        !email.trim() ||
        !password
      ) {
        return json({
          error: 'Email and password required',
        }, 400);
      }

      const db = await getDb();

      const user = await db.collection('users').findOne({
        email: email.trim().toLowerCase(),
      });

      if (!user) {
        return json({ error: 'Invalid credentials' }, 401);
      }

      const validPassword = await comparePassword(
        password,
        user.password_hash
      );

      if (!validPassword) {
        return json({ error: 'Invalid credentials' }, 401);
      }

      const token = signToken({
        uid: user.user_id,
        role: 'user',
      });

      setAuthCookie(token);

      sendLoginAlertEmail(user).catch((error) => {
        console.error('[email] Login alert failed:', error);
      });

      return json({
        ok: true,
        user: {
          user_id: user.user_id,
          name: user.name,
          email: user.email,
          phone: user.phone || '',
        },
      });
    }

    // --------------------------------------------------------
    // USER LOGOUT
    // --------------------------------------------------------

    if (path === 'auth/logout') {
      clearAuthCookie('avani_token');
      return json({ ok: true });
    }

    // --------------------------------------------------------
    // ADMIN LOGIN
    // --------------------------------------------------------

    if (path === 'admin/login') {
      const { email, password } = body;

      if (
        typeof email !== 'string' ||
        typeof password !== 'string' ||
        !email.trim() ||
        !password
      ) {
        return json({
          error: 'Email and password required',
        }, 400);
      }

      const db = await getDb();

      const adminUser = await db.collection('admins').findOne({
        email: email.trim().toLowerCase(),
      });

      if (!adminUser) {
        return json({ error: 'Invalid credentials' }, 401);
      }

      const validPassword = await comparePassword(
        password,
        adminUser.password_hash
      );

      if (!validPassword) {
        return json({ error: 'Invalid credentials' }, 401);
      }

      const token = signToken({
        email: adminUser.email,
        role: 'admin',
      });

      setAuthCookie(token, 'avani_admin_token');

      return json({
        ok: true,
        admin: {
          email: adminUser.email,
        },
      });
    }

    // --------------------------------------------------------
    // ADMIN LOGOUT
    // --------------------------------------------------------

    if (path === 'admin/logout') {
      clearAuthCookie('avani_admin_token');
      return json({ ok: true });
    }

    // --------------------------------------------------------
    // ADMIN ORDER STATUS
    // --------------------------------------------------------

    if (
      path?.startsWith('admin/order/') &&
      path.endsWith('/status')
    ) {
      const admin = await getCurrentAdmin();

      if (!admin) {
        return json({ error: 'Unauthorized' }, 401);
      }

      if (
        typeof body.status !== 'string' ||
        !body.status.trim() ||
        body.status.length > 40
      ) {
        return json({ error: 'Invalid order status' }, 400);
      }

      const orderId = decodeURIComponent(
        path.split('/')[2] || ''
      );

      if (!orderId) {
        return json({ error: 'Order ID required' }, 400);
      }

      const db = await getDb();

      const result = await db.collection('orders').updateOne(
        { order_id: orderId },
        {
          $set: {
            status: body.status.trim(),
            updated_at: new Date().toISOString(),
          },
        }
      );

      if (!result.matchedCount) {
        return json({ error: 'Order not found' }, 404);
      }

      return json({ ok: true });
    }

    // --------------------------------------------------------
    // SHADOWFAX SHIPMENT CREATION
    // --------------------------------------------------------

    if (
      path.startsWith('admin/order/') &&
      path.endsWith('/shipment')
    ) {
      const admin = await getCurrentAdmin();

      if (!admin) {
        return json({ error: 'Unauthorized' }, 401);
      }

      const orderId = decodeURIComponent(
        path.split('/')[2] || ''
      );

      if (!orderId) {
        return json({ error: 'Order ID required' }, 400);
      }

      const db = await getDb();
      const orders = db.collection('orders');

      const order = await orders.findOne({
        order_id: orderId,
      });

      if (!order) {
        return json({ error: 'Order not found' }, 404);
      }

      if (order.shipping?.awb_number) {
        return json({
          error: 'Shipment already exists',
          awb_number: order.shipping.awb_number,
        }, 409);
      }

      const isCOD = order.payment_method === 'COD';
      const isPaid = order.payment_status === 'paid';

      if (!isCOD && !isPaid) {
        return json({
          error: 'Order payment is not confirmed',
        }, 400);
      }

      const requiredEnv = [
        'SHADOWFAX_PICKUP_NAME',
        'SHADOWFAX_PICKUP_CONTACT',
        'SHADOWFAX_PICKUP_ADDRESS',
        'SHADOWFAX_PICKUP_CITY',
        'SHADOWFAX_PICKUP_PINCODE',
      ];

      const missing = requiredEnv.filter(
        (key) => !process.env[key]
      );

      if (missing.length) {
        return json({
          error: `Missing Shadowfax configuration: ${missing.join(', ')}`,
        }, 500);
      }

      const pickupPincode = Number(
        process.env.SHADOWFAX_PICKUP_PINCODE
      );

      const customerPincode = Number(order.pincode);

      const customerPhone = String(order.phone || '')
        .replace(/\s/g, '');

      if (!/^[1-9]\d{5}$/.test(String(pickupPincode))) {
        return json({
          error: 'Invalid warehouse PIN code configuration',
        }, 500);
      }

      if (!/^[1-9]\d{5}$/.test(String(customerPincode))) {
        return json({
          error: 'Customer PIN code is invalid',
        }, 400);
      }

      if (!/^\+?\d{10,14}$/.test(customerPhone)) {
        return json({
          error: 'Customer phone number is invalid',
        }, 400);
      }

      if (!order.name || !order.address || !order.city) {
        return json({
          error: 'Customer name, address and city are required',
        }, 400);
      }

      if (!Array.isArray(order.items) || order.items.length === 0) {
        return json({
          error: 'Order has no products',
        }, 400);
      }

      const productValue =
        Number(order.subtotal || 0) -
        Number(order.discount || 0);

      if (!Number.isFinite(productValue) || productValue < 0) {
        return json({ error: 'Invalid product value' }, 400);
      }

      if (productValue >= 50000) {
        return json({
          error: 'Orders of ₹50,000 or more need an e-way bill and seller GSTIN before shipment creation.',
        }, 400);
      }

      const productDetails = order.items.map((item, index) => ({
        sku_name: `${item.name}${item.weight ? ` - ${item.weight}` : ''}`,
        sku_id: `${order.order_id}-${index + 1}`,
        price: Number(item.price),
        additional_details: {
          quantity: Number(item.qty),
        },
      }));

      if (
        productDetails.some((item) =>
          !item.sku_name ||
          !Number.isFinite(item.price) ||
          item.price < 0 ||
          !Number.isFinite(item.additional_details.quantity) ||
          item.additional_details.quantity < 1
        )
      ) {
        return json({
          error: 'One or more order items have invalid details',
        }, 400);
      }

      // Atomically reserve the order for shipment creation.
      const claim = await orders.updateOne(
        {
          order_id: orderId,
          'shipping.awb_number': { $exists: false },
          'shipping.status': { $nin: ['creating', 'created'] },
        },
        {
          $set: {
            shipping: {
              provider: 'shadowfax',
              status: 'creating',
              client_order_id: orderId,
              updated_at: new Date().toISOString(),
            },
          },
        }
      );

      if (!claim.modifiedCount) {
        return json({
          error: 'Shipment creation is already in progress or has already been attempted. Check the order before retrying.',
        }, 409);
      }

      const pickup = {
        pickup_type: 'warehouse',
        name: process.env.SHADOWFAX_PICKUP_NAME,
        contact: process.env.SHADOWFAX_PICKUP_CONTACT,
        address_line_1: process.env.SHADOWFAX_PICKUP_ADDRESS,
        city: process.env.SHADOWFAX_PICKUP_CITY,
        pincode: pickupPincode,
      };

      const payload = {
        order_type: 'warehouse',

        customer_details: {
          name: order.name,
          contact: customerPhone,
          address_line_1: order.address,
          city: order.city,
          pincode: customerPincode,
        },

        order_details: {
          client_order_id: orderId,
          product_value: productValue,
          total_amount: Number(order.total),
          payment_mode: isCOD ? 'cod' : 'prepaid',
          cod_amount: isCOD ? Number(order.total) : 0,
          order_service: 'Regular',
        },

        pickup_details: pickup,

        return_details: {
          return_type: 'origin',
          address_line_1: process.env.SHADOWFAX_PICKUP_ADDRESS,
          city: process.env.SHADOWFAX_PICKUP_CITY,
          pincode: pickupPincode,
          name: process.env.SHADOWFAX_PICKUP_NAME,
          contact: process.env.SHADOWFAX_PICKUP_CONTACT,
        },

        product_details: productDetails,
      };

      try {
        const shipment = await createShadowfaxForwardOrder(payload);

        if (!shipment?.awb_number) {
          throw new Error(
            'Shadowfax did not return an AWB number.'
          );
        }

        await orders.updateOne(
          { order_id: orderId },
          {
            $set: {
              'shipping.provider': 'shadowfax',
              'shipping.status': shipment.status || 'new',
              'shipping.awb_number': shipment.awb_number,
              'shipping.shadowfax_order_id': shipment.id,
              'shipping.client_order_id': orderId,
              'shipping.created_at': new Date().toISOString(),
              'shipping.updated_at': new Date().toISOString(),
            },
          }
        );

        return json({
          ok: true,
          message: 'Shadowfax shipment created',
          awb_number: shipment.awb_number,
          shipment,
        });

      } catch (error) {
        await orders.updateOne(
          { order_id: orderId },
          {
            $set: {
              'shipping.status': 'failed',
              'shipping.last_error': error.message,
              'shipping.updated_at': new Date().toISOString(),
            },
          }
        );

        console.error(
          '[Shadowfax] Shipment creation failed:',
          error
        );

        return json({
          error: 'Shadowfax shipment creation failed. Check the shipment status before retrying.',
        }, 502);
      }
    }

    // --------------------------------------------------------
    // COD ORDERS
    // --------------------------------------------------------

    if (path === 'orders') {
      const user = await getCurrentUser();

      if (!user) {
        return json({
          ok: false,
          error: 'Please log in to place an order',
        }, 401);
      }

      const {
        name,
        phone,
        email,
        address,
        city,
        pincode,
        notes,
        items,
        payment_method,
      } = body;

      // Only COD is supported through this endpoint.
      // Razorpay has dedicated order and verification routes.
      if (payment_method !== 'COD') {
        return json({
          ok: false,
          error: 'Invalid payment method',
        }, 400);
      }

      // Validate customer details.
      if (
        typeof name !== 'string' ||
        typeof phone !== 'string' ||
        typeof email !== 'string' ||
        typeof address !== 'string' ||
        typeof city !== 'string' ||
        typeof pincode !== 'string' ||
        !name.trim() ||
        !phone.trim() ||
        !email.trim() ||
        !address.trim() ||
        !city.trim() ||
        !pincode.trim()
      ) {
        return json({
          ok: false,
          error: 'Please provide all required delivery details',
        }, 400);
      }

      if (
        name.trim().length > 100 ||
        address.trim().length > 500 ||
        city.trim().length > 100
      ) {
        return json({
          ok: false,
          error: 'One or more delivery details are too long',
        }, 400);
      }

      if (!validIndianPhone(phone)) {
        return json({
          ok: false,
          error: 'Invalid phone number',
        }, 400);
      }

      if (!validEmail(email)) {
        return json({
          ok: false,
          error: 'Invalid email address',
        }, 400);
      }

      if (!validPincode(pincode)) {
        return json({
          ok: false,
          error: 'Invalid pincode',
        }, 400);
      }

      if (
        notes !== undefined &&
        (typeof notes !== 'string' || notes.length > 500)
      ) {
        return json({
          ok: false,
          error: 'Invalid order notes',
        }, 400);
      }

      if (!Array.isArray(items) || items.length === 0) {
        return json({
          ok: false,
          error: 'Your cart is empty',
        }, 400);
      }

      if (items.length > 50) {
        return json({
          ok: false,
          error: 'Too many different products in one order',
        }, 400);
      }

      // Rebuild the cart using server-side catalogue data.
      // Never trust prices or product names sent by the browser.
      const verifiedItems = [];
      const seenIds = new Set();

      for (const item of items) {
        if (
          !item ||
          typeof item.id !== 'string' ||
          !Number.isInteger(item.qty) ||
          item.qty < 1 ||
          item.qty > 100
        ) {
          return json({
            ok: false,
            error: 'Invalid product quantity or ID',
          }, 400);
        }

        if (seenIds.has(item.id)) {
          return json({
            ok: false,
            error: 'Duplicate products found in your cart',
          }, 400);
        }

        seenIds.add(item.id);

        const product = getProductById(item.id);

        if (
          !product ||
          !Number.isFinite(product.price) ||
          product.price <= 0
        ) {
          return json({
            ok: false,
            error: 'A product in your cart is unavailable',
          }, 400);
        }

        verifiedItems.push({
          id: product.id,
          name: product.name,
          weight: product.weight,
          category: product.category,
          price: product.price,
          qty: item.qty,
        });
      }

      // Calculate all amounts from trusted catalogue prices.
      const subtotalPaise = verifiedItems.reduce(
        (sum, item) =>
          sum + Math.round(item.price * 100) * item.qty,
        0
      );

      if (
        !Number.isSafeInteger(subtotalPaise) ||
        subtotalPaise <= 0
      ) {
        return json({
          ok: false,
          error: 'Invalid order amount',
        }, 400);
      }

      const deliveryPaise =
        subtotalPaise > 99900 ? 0 : 600;

      const totalPaise = subtotalPaise + deliveryPaise;

      const subtotal = subtotalPaise / 100;
      const delivery = deliveryPaise / 100;
      const total = totalPaise / 100;

      const orderId =
        'AVN-' +
        Date.now().toString(36).toUpperCase() +
        '-' +
        Math.random().toString(36).slice(2, 6).toUpperCase();

      const order = {
        _id: uuidv4(),
        order_id: orderId,

        user_id: user.user_id,

        name: name.trim(),
        phone: phone.replace(/\s/g, ''),
        email: email.trim().toLowerCase(),
        address: address.trim(),
        city: city.trim(),
        pincode: pincode.trim(),
        notes: (notes || '').trim(),

        items: verifiedItems,

        subtotal,
        delivery,
        discount: 0,
        total,

        payment_method: 'COD',
        payment_status: 'cod',
        status: 'placed',

        razorpay_order_id: null,
        razorpay_payment_id: null,

        created_at: new Date().toISOString(),
      };

      const db = await getDb();

      await db.collection('orders').insertOne(order);

      sendOrderEmails(order).catch((error) => {
        console.error(
          '[email] COD order email failed:',
          error
        );
      });

      console.log('[orders] COD order saved:', orderId);

      return json({
        ok: true,
        order_id: orderId,
        order,
      });
    }

    // --------------------------------------------------------
    // LEGACY RAZORPAY ROUTES REMOVED
    // --------------------------------------------------------
    // Use:
    // POST /api/razorpay/order
    // POST /api/razorpay/verify
    //
    // Those standalone routes validate the authenticated user,
    // server-side prices, payment capture and payment attempts.

    // --------------------------------------------------------
    // NEWSLETTER
    // --------------------------------------------------------

    if (path === 'newsletter') {
      if (
        typeof body.email !== 'string' ||
        !validEmail(body.email)
      ) {
        return json({
          error: 'Please provide a valid email address',
        }, 400);
      }

      const db = await getDb();

      const email = body.email.trim().toLowerCase();

      await db.collection('newsletter').updateOne(
        { email },
        {
          $setOnInsert: {
            _id: uuidv4(),
            email,
            created_at: new Date().toISOString(),
          },
        },
        { upsert: true }
      );

      return json({ ok: true });
    }

    return json({ error: 'Not found' }, 404);

  } catch (error) {
    console.error('[API POST] Error:', error);

    return json(
      {
        ok: false,
        error: 'Something went wrong. Please try again.',
      },
      500
    );
  }
}

export { GET, POST };
