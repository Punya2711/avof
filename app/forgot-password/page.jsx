
'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Leaf, Mail, Loader2, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });

      const data = await response.json();

      if (!response.ok || !data.ok) {
        throw new Error(data.message || 'Something went wrong.');
      }

      setSubmitted(true);
    } catch (error) {
      toast.error(error.message || 'Unable to send reset link.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#faf9f6] px-4 py-12">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center justify-center gap-2">
          <Leaf className="h-7 w-7 text-green-700" />
          <span className="text-xl font-semibold text-gray-900">
            Avani Organics
          </span>
        </div>

        {!submitted ? (
          <>
            <h1 className="mb-2 text-center text-2xl font-semibold text-gray-900">
              Forgot your password?
            </h1>

            <p className="mb-7 text-center text-sm text-gray-500">
              Enter your registered email address and we'll send you a link
              to reset your password.
            </p>

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700">
                  Email address
                </label>

                <div className="flex items-center gap-3 rounded-lg border border-gray-200 px-3">
                  <Mail className="h-5 w-5 text-gray-400" />

                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full py-3 text-sm outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-green-800 py-3 text-sm font-medium text-white hover:bg-green-900 disabled:opacity-60"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {loading ? 'Sending...' : 'Send Reset Link'}
              </button>
            </form>
          </>
        ) : (
          <div className="py-5 text-center">
            <Mail className="mx-auto mb-4 h-10 w-10 text-green-700" />

            <h1 className="mb-3 text-xl font-semibold text-gray-900">
              Check your inbox
            </h1>

            <p className="text-sm leading-6 text-gray-500">
              If an account exists with that email, a password reset link
              has been sent. The link expires in 30 minutes.
            </p>
          </div>
        )}

        <Link
          href="/login"
          className="mt-7 flex items-center justify-center gap-2 text-sm text-green-800 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Login
        </Link>
      </div>
    </main>
  );
}
