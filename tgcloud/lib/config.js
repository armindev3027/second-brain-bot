/**
 * config.js — Configuration loader and manager
 */
import { db } from 'sdk';
import { eq } from 'sdk/db';
import { settings } from '../schema.js';

export const DEFAULT_CONFIG = {
  gemini_api_key: '',
  openrouter_api_key: '',
  ai_provider: 'gemini', // 'auto', 'gemini', 'openrouter'
  gemini_model: 'gemini-3-flash-preview',
  openrouter_model: 'deepseek/deepseek-chat',
  owner_id: '', // Telegram User ID / Chat ID of owner. If empty, the first user to message claims ownership.
  allowed_users: '', // Comma-separated list of additional allowed User IDs (e.g. '12345678,87654321')
};

/**
 * Get a setting by key from the database, or fallback to default
 */
export async function getSetting(key) {
  try {
    const row = await db.select().from(settings).where(eq(settings.key, key)).get();
    if (row && row.value) {
      return row.value;
    }
  } catch (err) {
    console.error('Error reading setting:', key, err);
  }
  return DEFAULT_CONFIG[key] || '';
}

/**
 * Save or update a setting in the database
 */
export async function setSetting(key, value) {
  await db
    .insert(settings)
    .values({ key, value: String(value) })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: String(value) },
    })
    .run();
}

/**
 * Get the current owner ID (from DB or DEFAULT_CONFIG)
 */
export async function getOwnerId() {
  const dbOwner = await getSetting('owner_id');
  if (dbOwner && String(dbOwner).trim()) return String(dbOwner).trim();
  return String(DEFAULT_CONFIG.owner_id || '').trim();
}

/**
 * Check if a user is authorized to interact with this Second Brain bot
 */
export async function isUserAuthorized(userId) {
  const uIdStr = String(userId).trim();
  const ownerId = await getOwnerId();

  // If no owner is registered yet, the first user is granted access and can claim ownership
  if (!ownerId) {
    return { authorized: true, isOwner: true, unconfigured: true };
  }

  if (ownerId === uIdStr) {
    return { authorized: true, isOwner: true, unconfigured: false };
  }

  // Check additional allowed users
  const allowed = (await getSetting('allowed_users')) || DEFAULT_CONFIG.allowed_users || '';
  const allowedList = String(allowed).split(',').map((s) => s.trim()).filter(Boolean);
  if (allowedList.includes(uIdStr)) {
    return { authorized: true, isOwner: false, unconfigured: false };
  }

  return { authorized: false, isOwner: false, unconfigured: false };
}

