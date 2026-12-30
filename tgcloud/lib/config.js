/**
 * config.js — Global & Per-User Configuration, Access Control & Idempotency Guards
 */
import { db, EndpointError } from 'sdk';
import { eq, and, lte } from 'sdk/db';
import { settings, userSettings, processedUpdates } from '../schema.js';

export const DEFAULT_CONFIG = {
  gemini_api_key: '',
  openrouter_api_key: '',
  ai_provider: 'gemini', // 'gemini' | 'openrouter'
  gemini_model: 'gemini-3-flash-preview',
  openrouter_model: 'deepseek/deepseek-chat',
  owner_id: '', // Telegram User ID of owner. If empty, the first user to message claims ownership.
  allowed_users: '', // Comma-separated list of additional allowed User IDs
  mini_app_url: '', // Set after first deploy with: /set_miniapp https://app<APP_ID>.tgcloud.ai/
  default_city: 'تهران',
  briefing_hour: '8',
};

/**
 * Get a global setting by key from the database, or fallback to default
 */
export async function getSetting(key) {
  try {
    const row = await db.select().from(settings).where(eq(settings.key, key)).get();
    if (row && row.value !== undefined && row.value !== null && row.value !== '') {
      return row.value;
    }
  } catch (err) {
    console.error('Error reading setting:', key, err);
  }
  return DEFAULT_CONFIG[key] ?? '';
}

/**
 * Save or update a global setting in the database
 */
export async function setSetting(key, value) {
  await db
    .insert(settings)
    .values({ key, value: String(value ?? ''), updatedAt: new Date() })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: String(value ?? ''), updatedAt: new Date() },
    })
    .run();
}

/**
 * Get a per-user setting, falling back to global setting or DEFAULT_CONFIG
 */
export async function getUserSetting(userId, key) {
  if (userId) {
    try {
      const row = await db
        .select()
        .from(userSettings)
        .where(and(eq(userSettings.userId, Number(userId)), eq(userSettings.key, key)))
        .get();
      if (row && row.value !== undefined && row.value !== null && row.value !== '') {
        return row.value;
      }
    } catch {
      // Table might not be migrated yet; fall back gracefully
    }
  }
  return getSetting(key);
}

/**
 * Save or update a per-user setting
 */
export async function setUserSetting(userId, key, value) {
  const uid = Number(userId);
  if (!uid) return setSetting(key, value);
  try {
    const existing = await db
      .select()
      .from(userSettings)
      .where(and(eq(userSettings.userId, uid), eq(userSettings.key, key)))
      .get();

    if (existing) {
      await db
        .update(userSettings)
        .set({ value: String(value ?? ''), updatedAt: new Date() })
        .where(eq(userSettings.id, existing.id))
        .run();
    } else {
      await db
        .insert(userSettings)
        .values({
          userId: uid,
          key,
          value: String(value ?? ''),
          updatedAt: new Date(),
        })
        .run();
    }
  } catch {
    // Fallback to global setting if user_settings table is not yet migrated
    await setSetting(key, value);
  }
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
  if (!userId) return { authorized: false, isOwner: false, unconfigured: false };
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
  const allowedList = String(allowed)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedList.includes(uIdStr)) {
    return { authorized: true, isOwner: false, unconfigured: false };
  }

  return { authorized: false, isOwner: false, unconfigured: false };
}

/**
 * Endpoint Security Guard: Verifies that the caller from ctx.initData.user is authorized
 */
export async function assertAuthorizedEndpoint(ctx, requireOwner = false) {
  const callerId = ctx?.initData?.user?.id;
  if (!callerId) {
    throw new EndpointError('احراز هویت تلگرام یافت نشد.', { code: 'UNAUTHENTICATED' });
  }

  const auth = await isUserAuthorized(callerId);
  if (auth.unconfigured) {
    await setSetting('owner_id', String(callerId));
    return { userId: Number(callerId), isOwner: true };
  }

  if (!auth.authorized) {
    throw new EndpointError('شما دسترسی مجاز به این ربات شخصی را ندارید.', { code: 'FORBIDDEN' });
  }

  if (requireOwner && !auth.isOwner) {
    throw new EndpointError('این عملیات فقط مخصوص مالک ربات است.', { code: 'OWNER_ONLY' });
  }

  return { userId: Number(callerId), isOwner: auth.isOwner };
}

/**
 * Idempotency Guard: Returns true if this update_id was already processed,
 * or records it and returns false if it is new.
 */
export async function isDuplicateUpdate(updateId, userId = null) {
  if (!updateId) return false;
  const idNum = Number(updateId);
  if (isNaN(idNum) || idNum <= 0) return false;

  try {
    const existing = await db
      .select()
      .from(processedUpdates)
      .where(eq(processedUpdates.updateId, idNum))
      .get();

    if (existing) return true;

    await db
      .insert(processedUpdates)
      .values({ updateId: idNum, userId: userId ? Number(userId) : null })
      .onConflictDoNothing({ target: processedUpdates.updateId })
      .run();

    // Opportunistic cleanup of old update IDs older than 48 hours
    if (idNum % 25 === 0) {
      const cutoff = new Date(Date.now() - 48 * 3600 * 1000);
      await db.delete(processedUpdates).where(lte(processedUpdates.createdAt, cutoff)).run();
    }
  } catch {
    // Graceful fallback if table isn't migrated yet
  }
  return false;
}
