
'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Lock,
  ChevronRight,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import { useCart } from '@/lib/cart-context';
import { useAuth } from '@/lib/auth-context';
import { toast } from 'sonner';

function loadRazorpayScript() {
  return new Promise(resolve => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';

    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);

    document.body.appendChild(script);
  });
}

export default function CheckoutPage() {
  const { items, subtotal, clear, hydrated } = useCart();
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  const delivery = subtotal > 999 || subtotal === 0 ? 0 : 60;
  const total = subtotal + delivery;

  const [loading, setLoading] = useState(false);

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

  const upd = (key, value) => {
    setForm(current => ({
      ...current,
      [key]: value,
    }));
  };

  useEffect(() => {
    if (user) {
      setForm(current => ({
        ...current,
        name: current.name || user.name || '',
        email: current.email || user.email || '',
        phone: current.phone || user.phone || '',
      }));
    }
  }, [user]);

  useEffect(() => {
  if (!authLoading && !user) {
    router.replace('/login?next=/checkout');
  }
}, [authLoading, user, router]);

  const validate = () => {
    const errors = [];

    if (!form.name || form.name.trim().length < 2) {
      errors.push('Please enter your full name');
    }

    if (!/^[6-9]\d{9}$/.test(form.phone.replace(/\s/g, ''))) {
      errors.push('Enter a valid 10-digit Indian phone number');
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      errors.push('Enter a valid email address');
    }

    if (!form.address || form.address.trim().length < 10) {
      errors.push('Address must be at least 10 characters');
    }

    if (!form.city || form.city.trim().length < 2) {
      errors.push('Please enter your city');
    }

    if (!/^\d{6}$/.test(form.pincode)) {
      errors.push('Pincode must be exactly 6 digits');
    }

    return errors;
  };

  const submit = async event => {
    event.preventDefault();

    if (loading) return;

    if (!user) {
      router.push('/login?next=/checkout');
      return;
    }

    if (!items.length) {
      toast.error('Your cart is empty');
      return;
    }

    const errors = validate();

    if (errors.length) {
      errors.forEach(error => toast.error(error));
      return;
    }

    setLoading(true);

    try {
      // CASH ON DELIVERY
      if (form.payment_method === 'COD') {
        const response = await fetch('/api/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ...form,
            payment_method: 'COD',
            items,
            subtotal,
            delivery,
            total,
          }),
        });

        const data = await response.json();

        if (!response.ok || !data.ok) {
          throw new Error(data.error || 'Failed to place order');
        }

        clear();

        toast.success('Order placed successfully!');
        router.push(`/order-success?id=${data.order_id}`);
        return;
      }

      // RAZORPAY CHECKOUT
      const scriptLoaded = await loadRazorpayScript();

      if (!scriptLoaded) {
        throw new Error('Unable to load Razorpay. Please try again.');
      }

      // The server calculates the actual product prices and total.
      const orderResponse = await fetch('/api/razorpay/order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          customer: form,
          items: items.map(item => ({
            id: item.id,
            qty: item.qty,
          })),
        }),
      });

      const orderData = await orderResponse.json();

      if (!orderResponse.ok || !orderData.ok) {
        throw new Error(orderData.error || 'Could not start payment');
      }

      const paymentResult = await new Promise((resolve, reject) => {
        const options = {
          key: orderData.key_id,
          amount: orderData.amount,
          currency: orderData.currency,
          name: 'AVANI Organic',
          description: 'Order payment',
          order_id: orderData.order_id,

          prefill: {
            name: form.name,
            email: form.email,
            contact: form.phone,
          },

          notes: {
            address: form.address,
          },

          theme: {
            color: '#40543B',
          },

          handler: async response => {
            try {
              const verifyResponse = await fetch('/api/razorpay/verify', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                }),
              });

              const verifyData = await verifyResponse.json();

              if (!verifyResponse.ok || !verifyData.ok) {
                throw new Error(
                  verifyData.error || 'Payment verification failed'
                );
              }

              resolve(verifyData);
            } catch (error) {
              reject(error);
            }
          },

          modal: {
            ondismiss: () => resolve(null),
          },
        };

        const razorpay = new window.Razorpay(options);

        razorpay.on('payment.failed', response => {
          reject(
            new Error(
              response.error?.description || 'Payment failed. Please try again.'
            )
          );
        });

        razorpay.open();
      });

      if (!paymentResult) {
        toast.info('Payment window closed. No order was placed.');
        return;
      }

      clear();

      toast.success('Payment successful! Your order is confirmed.');
      router.push(`/order-success?id=${paymentResult.order_id}`);
    } catch (error) {
      console.error('[checkout] error:', error);
      toast.error(error.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (authLoading || !user) {
  return (
    <div className="min-h-screen flex items-center justify-center text-moss">
      Checking your account...
    </div>
  );
}

  if (!hydrated) {
    return (
      <div className="py-32 text-center text-moss">
        Loading...
      </div>
    );
  }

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
        className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-5 sm:gap-8 mt-6 sm:mt-8"
      >
        <div className="space-y-6">
          {/* DELIVERY DETAILS */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="min-w-0 bg-white border border-beige rounded-2xl p-4 sm:p-6"
          >
            <div className="font-display text-2xl text-forest mb-5">
              1. Delivery Details
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              {[
                ['name', 'Full Name *', 'text'],
                ['phone', 'Phone *', 'tel'],
                ['email', 'Email *', 'email'],
                ['pincode', 'Pincode *', 'text'],
              ].map(([key, label, type]) => (
                <div key={key}>
                  <label className="text-xs text-moss uppercase tracking-wider">
                    {label}
                  </label>

                  <input
                    value={form[key]}
                    onChange={event => upd(key, event.target.value)}
                    required
                    type={type}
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
                  onChange={event => upd('address', event.target.value)}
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
                  onChange={event => upd('city', event.target.value)}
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
                  onChange={event => upd('notes', event.target.value)}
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
            className="min-w-0 bg-white border border-beige rounded-2xl p-4 sm:p-6"
          >
            <div className="font-display text-2xl text-forest mb-5">
              2. Payment Method
            </div>

            <div className="grid md:grid-cols-2 gap-3">
              {[
                {
                  key: 'COD',
                  label: 'Cash on Delivery',
                  description: 'Pay when you receive',
                },
                {
                  key: 'RAZORPAY',
                  label: 'Pay Online',
                  description: 'UPI, cards, net banking and more',
                },
              ].map(method => (
                <label
                  key={method.key}
                  className={`block cursor-pointer rounded-xl border-2 p-4 transition ${
                    form.payment_method === method.key
                      ? 'border-forest bg-cream'
                      : 'border-beige hover:border-olive'
                  }`}
                >
                  <input
                    type="radio"
                    name="payment_method"
                    checked={form.payment_method === method.key}
                    onChange={() => upd('payment_method', method.key)}
                    className="sr-only"
                  />

                  <div className="font-semibold text-forest">
                    {method.label}
                  </div>

                  <div className="text-xs text-moss mt-0.5">
                    {method.description}
                  </div>
                </label>
              ))}
            </div>

            {form.payment_method === 'RAZORPAY' && (
              <div className="mt-5 rounded-xl bg-cream p-5">
                <div className="flex items-center gap-2 font-semibold text-forest">
                  <CheckCircle2 className="w-5 h-5 text-olive" />
                  Secure online payment
                </div>

                <p className="text-sm text-moss mt-2">
                  You will be redirected to Razorpay's secure checkout to
                  complete your payment.
                </p>

                <p className="text-xs text-moss mt-2">
                  Your order is confirmed only after payment verification.
                </p>
              </div>
            )}

            <div className="flex items-center gap-2 text-xs text-moss mt-4">
              <Lock className="w-3 h-3" />
              Your payment information is secured by Razorpay
            </div>
          </motion.div>
        </div>

        {/* ORDER SUMMARY */}
        <aside className="min-w-0 bg-white border border-beige rounded-2xl p-4 sm:p-6 h-fit lg:sticky lg:top-28">
          <div className="font-display text-2xl text-forest mb-5">
            Order Summary
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {items.map(item => (
              <div key={item.id} className="flex gap-3 text-sm">
                <img
                  src={item.image}
                  alt={item.name}
                  className="w-12 h-12 rounded-lg object-cover"
                />

                <div className="flex-1">
                  <div className="font-medium text-forest line-clamp-1">
                    {item.name}
                  </div>

                  <div className="text-xs text-moss">
                    {item.weight} × {item.qty}
                  </div>
                </div>

                <div className="font-semibold">
                  ₹{item.price * item.qty}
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
                {form.payment_method === 'RAZORPAY'
                  ? 'Processing payment...'
                  : 'Placing order...'}
              </>
            ) : (
              <>
                {form.payment_method === 'RAZORPAY'
                  ? 'Pay Now'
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
