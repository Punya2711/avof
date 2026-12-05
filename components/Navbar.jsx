
'use client';

import Link from 'next/link';
import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShoppingCart,
  Search,
  Menu,
  X,
  Leaf,
  MapPin,
  LogOut,
  Package,
} from 'lucide-react';

import { useCart } from '@/lib/cart-context';
import { useAuth } from '@/lib/auth-context';

const LINKS = [
  { href: '/', label: 'Home' },
  { href: '/shop', label: 'Shop' },
  { href: '/shop?category=Traditional+Rice', label: 'Categories' },
  { href: '/about', label: 'About' },
  { href: '/#why', label: 'Why Avani' },
  { href: '/#contact', label: 'Contact' },
];

export default function Navbar() {
  const pathname = usePathname();

  const { count } = useCart();
  const { user, logout } = useAuth();

  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [userMenu, setUserMenu] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30);

    onScroll();
    window.addEventListener('scroll', onScroll);

    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Never show customer navigation inside the admin panel.
  if (pathname.startsWith('/admin')) {
    return null;
  }

  return (
    <>
      {/* Top announcement bar */}
      <div className="bg-forest text-cream text-xs py-2 px-4 text-center relative overflow-hidden">
        <div className="flex items-center justify-center gap-2 animate-pulse">
          <Leaf className="w-3 h-3" />
          <span>
            Free delivery on orders above ₹999 • 100% Organic • Direct from
            Karnataka farmers
          </span>
        </div>
      </div>

      {/* Main Navbar */}
      <motion.header
        initial={{ y: -80 }}
        animate={{ y: 0 }}
        className={`sticky top-0 z-50 transition-all duration-500 ${
          scrolled ? 'glass shadow-lg py-2' : 'bg-cream py-4'
        }`}
      >
        <div className="container flex items-center justify-between gap-6">

          {/* Logo */}
          <Link href="/" className="flex items-center group">
            <img
              src="/products/logo.png"
              alt="Avani Organics"
              className="h-12 w-auto object-contain transition-transform duration-300 group-hover:scale-105"
            />
          </Link>

          {/* Right side controls */}
          <div className="flex items-center gap-3">

            {/* Location */}
            <button className="hidden md:flex items-center gap-1 text-xs text-forest/70 hover:text-forest">
              <MapPin className="w-4 h-4" />
              <span>Hassan</span>
            </button>

            {/* Search */}
            <button className="w-9 h-9 rounded-full hover:bg-beige/60 flex items-center justify-center transition">
              <Search className="w-4 h-4" />
            </button>

            {/* Cart */}
            <Link
              href="/cart"
              className="relative w-9 h-9 rounded-full hover:bg-beige/60 flex items-center justify-center transition"
            >
              <ShoppingCart className="w-4 h-4" />

              {count > 0 && (
                <motion.span
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  className="absolute -top-1 -right-1 bg-terracotta text-cream text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center"
                >
                  {count}
                </motion.span>
              )}
            </Link>

            {/* Desktop User section */}
            <div className="hidden md:block relative">
              {user ? (
                <>
                  <button
                    onClick={() => setUserMenu((v) => !v)}
                    className="flex items-center gap-2 pl-1 pr-3 py-1 rounded-full hover:bg-beige/60 transition"
                  >
                    <span className="w-7 h-7 rounded-full bg-forest text-cream flex items-center justify-center text-xs font-bold">
                      {user.name?.[0]?.toUpperCase()}
                    </span>

                    <span className="text-xs font-medium text-forest hidden lg:block">
                      {user.name?.split(' ')[0]}
                    </span>
                  </button>

                  <AnimatePresence>
                    {userMenu && (
                      <motion.div
                        initial={{ opacity: 0, y: -5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -5 }}
                        className="absolute right-0 top-full mt-2 w-56 bg-white border border-beige rounded-2xl shadow-xl p-2 z-50"
                      >
                        <div className="px-3 py-2 border-b border-beige mb-1">
                          <div className="font-semibold text-forest text-sm">
                            {user.name}
                          </div>

                          <div className="text-xs text-moss truncate">
                            {user.email}
                          </div>
                        </div>

                        <Link
                          href="/account"
                          onClick={() => setUserMenu(false)}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-beige/60 text-sm text-forest"
                        >
                          <Package className="w-4 h-4" />
                          My orders
                        </Link>

                        <button
                          onClick={async () => {
                            setUserMenu(false);
                            await logout();
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-terracotta/10 text-sm text-terracotta"
                        >
                          <LogOut className="w-4 h-4" />
                          Logout
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </>
              ) : (
                <Link
                  href="/login"
                  className="text-xs font-semibold text-forest border border-forest/40 rounded-full px-3.5 py-1.5 hover:bg-forest hover:text-cream transition"
                >
                  Login
                </Link>
              )}
            </div>

            {/* Mobile menu button */}
            <button
              onClick={() => setOpen(true)}
              className="lg:hidden w-9 h-9 rounded-full hover:bg-beige/60 flex items-center justify-center"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </motion.header>

      {/* Mobile Navigation */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'tween' }}
            className="fixed inset-0 z-[60] bg-forest text-cream p-8 overflow-y-auto"
          >
            {/* Close button */}
            <button
              onClick={() => setOpen(false)}
              className="absolute top-6 right-6"
              aria-label="Close menu"
            >
              <X className="w-6 h-6" />
            </button>

            {/* Mobile links */}
            <div className="mt-16 flex flex-col gap-6">
              {LINKS.map((l) => (
                <Link
                  key={l.label}
                  href={l.href}
                  onClick={() => setOpen(false)}
                  className="font-display text-3xl hover:text-gold transition"
                >
                  {l.label}
                </Link>
              ))}

              {/* Mobile authentication */}
              <div className="border-t border-cream/20 pt-6 mt-2 flex flex-col gap-5">
                {user ? (
                  <>
                    <div className="text-sm text-cream/70">
                      Signed in as{' '}
                      <span className="text-gold">{user.name}</span>
                    </div>

                    <Link
                      href="/account"
                      onClick={() => setOpen(false)}
                      className="flex items-center gap-3 text-lg hover:text-gold"
                    >
                      <Package className="w-5 h-5" />
                      My Orders
                    </Link>

                    <button
                      onClick={async () => {
                        setOpen(false);
                        await logout();
                      }}
                      className="flex items-center gap-3 text-lg text-red-300 hover:text-red-200"
                    >
                      <LogOut className="w-5 h-5" />
                      Logout
                    </button>
                  </>
                ) : (
                  <>
                    <Link
                      href="/login"
                      onClick={() => setOpen(false)}
                      className="text-xl font-semibold text-gold"
                    >
                      Login →
                    </Link>

                    <Link
                      href="/signup"
                      onClick={() => setOpen(false)}
                      className="text-xl hover:text-gold"
                    >
                      Create an Account →
                    </Link>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
