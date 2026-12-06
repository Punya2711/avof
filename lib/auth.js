
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { cookies } from 'next/headers';
import { MongoClient } from 'mongodb';
import { v4 as uuidv4 } from 'uuid';

// ============================================================
// CONFIGURATION
// ============================================================

const DB_NAME = process.env.DB_NAME || 'avani_organics';

const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
  maxAge: COOKIE_MAX_AGE,
  secure: IS_PRODUCTION,
};

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error(
      'JWT_SECRET must be configured with at least 32 characters.'
    );
  }

  return secret;
}

// ============================================================
// DATABASE
// ============================================================

const MONGO_URI = process.env.MONGO_URL;

let dbPromise;

export async function getDb() {
  if (!MONGO_URI) {
    throw new Error('MONGO_URL is not configured.');
  }

  if (!dbPromise) {
    const client = new MongoClient(MONGO_URI);

    dbPromise = client
      .connect()
      .then((connectedClient) => connectedClient.db(DB_NAME))
      .catch((error) => {
        dbPromise = null;
        throw error;
      });
  }

  return dbPromise;
}

// ============================================================
// PASSWORD HELPERS
// ============================================================

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Password must contain at least 8 characters.');
  }

  return bcrypt.hash(password, 12);
}

export async function comparePassword(password, passwordHash) {
  if (
    typeof password !== 'string' ||
    typeof passwordHash !== 'string' ||
    !passwordHash
  ) {
    return false;
  }

  try {
    return await bcrypt.compare(password, passwordHash);
  } catch {
    return false;
  }
}

// ============================================================
// JWT HELPERS
// ============================================================

export function signToken(payload, expiresIn = '30d') {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid token payload.');
  }

  return jwt.sign(payload, getJwtSecret(), {
    expiresIn,
    algorithm: 'HS256',
  });
}

export function verifyToken(token) {
  if (typeof token !== 'string' || !token) {
    return null;
  }

  try {
    const payload = jwt.verify(token, getJwtSecret(), {
      algorithms: ['HS256'],
    });

    if (!payload || typeof payload !== 'object') {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

// ============================================================
// AUTH COOKIES
// ============================================================

export function setAuthCookie(token, key = 'avani_token') {
  if (!token || typeof token !== 'string') {
    throw new Error('Invalid authentication token.');
  }

  cookies().set(key, token, COOKIE_OPTIONS);
}

export function clearAuthCookie(key = 'avani_token') {
  cookies().set(key, '', {
    ...COOKIE_OPTIONS,
    maxAge: 0,
    expires: new Date(0),
  });
}

// ============================================================
// CURRENT USER
// ============================================================

export async function getCurrentUser() {
  try {
    const token = cookies().get('avani_token')?.value;

    if (!token) return null;

    const payload = verifyToken(token);

    if (!payload || payload.role !== 'user' || !payload.uid) {
      return null;
    }

    const db = await getDb();

    const user = await db.collection('users').findOne({
      user_id: payload.uid,
    });

    if (!user) return null;

    return {
      user_id: user.user_id,
      name: user.name,
      email: user.email,
      phone: user.phone || '',
      created_at: user.created_at,
    };
  } catch (error) {
    console.error('getCurrentUser error:', error.message);
    return null;
  }
}

// ============================================================
// CURRENT ADMIN
// ============================================================

export async function getCurrentAdmin() {
  try {
    const token = cookies().get('avani_admin_token')?.value;

    if (!token) return null;

    const payload = verifyToken(token);

    if (!payload || payload.role !== 'admin' || !payload.email) {
      return null;
    }

    const email = String(payload.email).trim().toLowerCase();

    const db = await getDb();

    // Confirm the admin still exists in the database.
    // A valid JWT alone is not sufficient.
    const admin = await db.collection('admins').findOne({
      email,
    });

    if (!admin) return null;

    return {
      email: admin.email,
    };
  } catch (error) {
    console.error('getCurrentAdmin error:', error.message);
    return null;
  }
}

// ============================================================
// INITIAL ADMIN SEEDING
// ============================================================

export async function ensureSeedAdmin() {
  const adminEmail = process.env.ADMIN_EMAIL
    ?.trim()
    .toLowerCase();

  const adminPassword = process.env.ADMIN_PASSWORD_PLAIN;

  // Never create an admin using hardcoded credentials.
  // If credentials are not configured, leave the database untouched.
  if (!adminEmail || !adminPassword) {
    console.warn(
      'Admin seeding skipped: ADMIN_EMAIL or ADMIN_PASSWORD_PLAIN is missing.'
    );

    return;
  }

  if (adminPassword.length < 8) {
    throw new Error(
      'ADMIN_PASSWORD_PLAIN must contain at least 8 characters.'
    );
  }

  const db = await getDb();

  const existingAdmin = await db.collection('admins').findOne({
    email: adminEmail,
  });

  if (existingAdmin) {
    return;
  }

  const password_hash = await hashPassword(adminPassword);

  try {
    await db.collection('admins').insertOne({
      _id: uuidv4(),
      email: adminEmail,
      password_hash,
      created_at: new Date().toISOString(),
    });
  } catch (error) {
    // Another instance may have seeded the same admin concurrently.
    const adminNowExists = await db.collection('admins').findOne({
      email: adminEmail,
    });

    if (!adminNowExists) {
      throw error;
    }
  }
}
