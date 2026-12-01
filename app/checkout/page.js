
'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Lock,
  ChevronRight,
  Loader2,
  Smartphone,
  QrCode,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import { useCart } from '@/lib/cart-context';
import { useAuth } from '@/lib/auth-context';
import { toast } from 'sonner';

export default function CheckoutPage() {
  const { items, subtotal, clear, hydrated } = useCart();
  const { user } = useAuth();
  const router = useRouter();

  const delivery = subtotal > 999 ? 0 : 60;
  const total = subtotal + delivery;

  const [loading, setLoading] = useState(false);
  const [upiOption, setUpiOption] = useState('QR');

  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    city: '',
    pincode: '',
    notes: '',
    payment_method: 'COD',
  });

  const upd = (k, v) => setForm(s => ({ ...s, [k]: v }));

  useEffect(() => {
    if (user) {
      setForm(s => ({
        ...s,
        name: s.name || user.name,
        email: s.email || user.email,
        phone: s.phone || user.phone || '',
      }));
    }
  }, [user]);

  const validate = () => {
    const errors = [];

    if (!form.name || form.name.trim().length < 2)
      errors.push('Please enter your full name');

    if (!/^[6-9]\d{9}$/.test(form.phone.replace(/\s/g, '')))
      errors.push('Enter a valid 10-digit Indian phone number');

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email))
      errors.push('Enter a valid email address');

    if (!form.address || form.address.trim().length < 10)
      errors.push('Address must be at least 10 characters');

    if (!form.city || form.city.trim().length < 2)
      errors.push('Please enter your city');

    if (!/^\d{6}$/.test(form.pincode))
      errors.push('Pincode must be exactly 6 digits');

    return errors;
  };

  const submit = async (e) => {
    e.preventDefault();

    if (items.length === 0) {
      toast.error('Your cart is empty');
      return;
    }

    const errors = validate();

    if (errors.length) {
      errors.forEach(err => toast.error(err));
      return;
    }

    // Demo UPI is not connected to a real payment gateway.
    if (form.payment_method === 'UPI_DEMO') {
      toast.info(
        'This is a payment demo. Real UPI payments will be enabled with Razorpay.'
      );
      return;
    }

    if (loading) return;

    setLoading(true);

    try {
      // Existing COD flow
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          items,
          subtotal,
          delivery,
          total,
        }),
      });

      const data = await res.json();

      if (data.ok) {
        clear();
        router.push(`/order-success?id=${data.order_id}`);
      } else {
        toast.error(data.error || 'Failed to place order');
      }
    } catch (err) {
      toast.error('Network error');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleAppDemo = (app) => {
    toast.info(
      `${app} payment demo selected. Actual app redirection will be enabled later.`
    );
  };

  const qrPayload = [
    'AVANI ORGANICS - DEMO PAYMENT ONLY',
    `Amount: INR ${total}`,
    'This QR is not a real UPI payment QR.',
    'Do not use it to make a payment.',
  ].join('\n');

  const qrUrl =
    `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(qrPayload)}`;

  if (!hydrated)
    return <div className="py-32 text-center text-moss">Loading...</div>;

  if (items.length === 0) {
    return (
      <div className="container py-32 text-center">
        <h1 className="font-display text-3xl text-forest">
          Your cart is empty
        </h1>
        <Link
          href="/shop"
          className="inline-block mt-6 text-olive underline"
        >
          Browse shop
        </Link>
      </div>
    );
  }

  return (
    <div className="container py-12">
      <h1 className="font-display text-4xl md:text-5xl text-forest">
        Checkout
      </h1>

      <form
        onSubmit={submit}
        className="grid lg:grid-cols-[1fr_380px] gap-8 mt-8"
      >
        <div className="space-y-6">

          {/* DELIVERY DETAILS */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white border border-beige rounded-2xl p-6"
          >
            <div className="font-display text-2xl text-forest mb-5">
              1. Delivery Details
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              {[
                ['name', 'Full Name *', 'text', true],
                ['phone', 'Phone *', 'tel', true],
                ['email', 'Email *', 'email', true],
                ['pincode', 'Pincode *', 'text', true],
              ].map(([k, l, t, req]) => (
                <div key={k}>
                  <label className="text-xs text-moss uppercase tracking-wider">
                    {l}
                  </label>
                  <input
                    value={form[k]}
                    onChange={e => upd(k, e.target.value)}
                    required={req}
                    type={t}
                    className="w-full mt-1 px-4 py-2.5 rounded-xl border border-beige focus:outline-none focus:border-olive bg-cream"
                  />
                </div>
              ))}

              <div className="md:col-span-2">
                <label className="text-xs text-moss uppercase tracking-wider">
                  Address *
                </label>
                <textarea
                  value={form.address}
                  onChange={e => upd('address', e.target.value)}
                  required
                  rows={2}
                  className="w-full mt-1 px-4 py-2.5 rounded-xl border border-beige focus:outline-none focus:border-olive bg-cream"
                />
              </div>

              <div>
                <label className="text-xs text-moss uppercase tracking-wider">
                  City *
                </label>
                <input
                  value={form.city}
                  onChange={e => upd('city', e.target.value)}
                  required
                  className="w-full mt-1 px-4 py-2.5 rounded-xl border border-beige focus:outline-none focus:border-olive bg-cream"
                />
              </div>

              <div>
                <label className="text-xs text-moss uppercase tracking-wider">
                  Delivery Notes
                </label>
                <input
                  value={form.notes}
                  onChange={e => upd('notes', e.target.value)}
                  placeholder="Optional"
                  className="w-full mt-1 px-4 py-2.5 rounded-xl border border-beige focus:outline-none focus:border-olive bg-cream"
                />
              </div>
            </div>
          </motion.div>

          {/* PAYMENT METHOD */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="bg-white border border-beige rounded-2xl p-6"
          >
            <div className="font-display text-2xl text-forest mb-5">
              2. Payment Method
            </div>

            <div className="grid md:grid-cols-2 gap-3">
              {[
                {
                  k: 'COD',
                  l: 'Cash on Delivery',
                  d: 'Pay when you receive',
                },
                {
                  k: 'UPI_DEMO',
                  l: 'Pay Online',
                  d: 'UPI payment demonstration',
                },
              ].map(m => (
                <label
                  key={m.k}
                  className={`block cursor-pointer rounded-xl border-2 p-4 transition ${
                    form.payment_method === m.k
                      ? 'border-forest bg-cream'
                      : 'border-beige hover:border-olive'
                  }`}
                >
                  <input
                    type="radio"
                    name="pm"
                    checked={form.payment_method === m.k}
                    onChange={() => upd('payment_method', m.k)}
                    className="sr-only"
                  />

                  <div className="font-semibold text-forest">
                    {m.l}
                  </div>
                  <div className="text-xs text-moss mt-0.5">
                    {m.d}
                  </div>
                </label>
              ))}
            </div>

            {/* UPI DEMO OPTIONS */}
            {form.payment_method === 'UPI_DEMO' && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="mt-6 border-t border-beige pt-5"
              >
                <div className="font-semibold text-forest mb-3">
                  Choose how you want to pay
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setUpiOption('QR')}
                    className={`rounded-xl border-2 p-4 text-left transition ${
                      upiOption === 'QR'
                        ? 'border-forest bg-cream'
                        : 'border-beige hover:border-olive'
                    }`}
                  >
                    <QrCode className="w-6 h-6 text-forest mb-2" />
                    <div className="font-semibold text-sm text-forest">
                      Scan QR Code
                    </div>
                    <div className="text-xs text-moss mt-1">
                      Scan using another phone
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setUpiOption('APP')}
                    className={`rounded-xl border-2 p-4 text-left transition ${
                      upiOption === 'APP'
                        ? 'border-forest bg-cream'
                        : 'border-beige hover:border-olive'
                    }`}
                  >
                    <Smartphone className="w-6 h-6 text-forest mb-2" />
                    <div className="font-semibold text-sm text-forest">
                      Open UPI App
                    </div>
                    <div className="text-xs text-moss mt-1">
                      Choose your payment app
                    </div>
                  </button>
                </div>

                {/* QR CODE DEMO */}
                {upiOption === 'QR' && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="mt-5 rounded-xl bg-cream p-5 text-center"
                  >
                    <div className="font-semibold text-forest">
                      Scan to see the demo payment
                    </div>

                    <div className="text-sm text-moss mt-1">
                      Amount: ₹{total}
                    </div>

                    <div className="flex justify-center my-4">
                      <div className="bg-white rounded-xl p-3 shadow-sm">
                        <img
                          src={qrUrl}
                          alt="Demo QR code - not for payment"
                          width="200"
                          height="200"
                          className="w-[200px] h-[200px]"
                        />
                      </div>
                    </div>

                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-olive">
                      <CheckCircle2 className="w-4 h-4" />
                      Dynamic demo QR generated
                    </div>

                    <p className="text-xs text-moss mt-2">
                      This is a demonstration QR only. It cannot process
                      or confirm a real payment.
                    </p>
                  </motion.div>
                )}

                {/* UPI APP DEMO */}
                {upiOption === 'APP' && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="mt-5 rounded-xl bg-cream p-5"
                  >
                    <div className="font-semibold text-forest mb-1">
                      Select your UPI app
                    </div>

                    <p className="text-xs text-moss mb-4">
                      Choose an app to preview the payment experience.
                    </p>

                    <div className="grid grid-cols-3 gap-2">
                      {['PhonePe', 'Google Pay', 'Paytm'].map(app => (
                        <button
                          key={app}
                          type="button"
                          onClick={() => handleAppDemo(app)}
                          className="bg-white border border-beige rounded-xl py-3 px-2 text-sm font-semibold text-forest hover:border-olive transition"
                        >
                          {app}
                          <ExternalLink className="w-3 h-3 mx-auto mt-2" />
                        </button>
                      ))}
                    </div>

                    <p className="text-xs text-moss mt-4">
                      Actual app redirection will be enabled when payment
                      gateway integration is added.
                    </p>
                  </motion.div>
                )}

                <div className="mt-4 rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
                  Demo mode: No money will be collected. Real UPI
                  payments and verification will be integrated later.
                </div>
              </motion.div>
            )}

            <div className="flex items-center gap-2 text-xs text-moss mt-4">
              <Lock className="w-3 h-3" />
              Your payment information is secured
            </div>
          </motion.div>
        </div>

        {/* ORDER SUMMARY */}
        <aside className="bg-white border border-beige rounded-2xl p-6 h-fit sticky top-28">
          <div className="font-display text-2xl text-forest mb-5">
            Order Summary
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {items.map(i => (
              <div key={i.id} className="flex gap-3 text-sm">
                <img
                  src={i.image}
                  alt={i.name}
                  className="w-12 h-12 rounded-lg object-cover"
                />

                <div className="flex-1">
                  <div className="font-medium text-forest line-clamp-1">
                    {i.name}
                  </div>
                  <div className="text-xs text-moss">
                    {i.weight} × {i.qty}
                  </div>
                </div>

                <div className="font-semibold">
                  ₹{i.price * i.qty}
                </div>
              </div>
            ))}
          </div>

          <div className="h-px bg-beige my-4" />

          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-moss">Subtotal</span>
              <span>₹{subtotal}</span>
            </div>

            <div className="flex justify-between">
              <span className="text-moss">Delivery</span>
              <span>
                {delivery === 0 ? (
                  <span className="text-olive">FREE</span>
                ) : (
                  `₹${delivery}`
                )}
              </span>
            </div>
          </div>

          <div className="h-px bg-beige my-4" />

          <div className="flex justify-between items-end mb-5">
            <span className="text-moss">Total</span>
            <span className="font-display text-3xl text-forest">
              ₹{total}
            </span>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-gold text-forestDark font-bold rounded-full py-3.5 hover:bg-cream transition flex items-center justify-center gap-2 btn-glow disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Placing order...
              </>
            ) : (
              <>
                {form.payment_method === 'UPI_DEMO'
                  ? 'Continue Demo'
                  : 'Place Order'}
                <ChevronRight className="w-4 h-4" />
              </>
            )}
          </button>
        </aside>
      </form>
    </div>
  );
}
