// endpoints/cron.js — Scheduled Reminders & Recurring Tasks Processor
import { api, db } from 'sdk';
import { eq, and, lte, sql } from 'sdk/db';
import { actions } from '../schema.js';
import { formatPersianDate, toPersianDigits, getCurrentContext, unixSecondsToTehran } from '../lib/persian.js';
import { escapeHtml, sendSafeMessage } from '../lib/telegram.js';
import { getOwnerId, getSetting, setSetting } from '../lib/config.js';
import { generateDailyBriefing, consolidateJevMemory } from '../lib/archivist.js';

export default async function (input, ctx) {
  const now = Math.floor(Date.now() / 1000);

  // Find all due unnotified, uncompleted reminders
  const dueActions = await db
    .select()
    .from(actions)
    .where(
      and(
        eq(actions.isNotified, 0),
        eq(actions.isCompleted, 0),
        sql`${actions.dueTimestamp} IS NOT NULL`,
        lte(actions.dueTimestamp, now)
      )
    )
    .limit(25)
    .all();

  let sentCount = 0;

  for (const item of dueActions) {
    try {
      let reminderText = `⏰ <b>یادآوری مغز دوم:</b>\n\n📌 <b>${escapeHtml(item.title)}</b>`;
      if (item.dueAt) {
        reminderText += `\n📅 موعد: ${escapeHtml(toPersianDigits(item.dueAt))}`;
      }
      if (item.notes) {
        reminderText += `\n📝 جزییات: ${escapeHtml(item.notes)}`;
      }

      const keyboard = {
        inline_keyboard: [
          [
            { text: '✅ انجام شد', callback_data: `act:done:${item.id}:1:active` },
            { text: '💤 تعویق ۱۵ دقیقه', callback_data: `act:snooze:${item.id}:15` },
            { text: '💤 ۱ ساعت', callback_data: `act:snooze:${item.id}:60` },
          ],
        ],
      };

      await sendSafeMessage(api, {
        chat_id: item.chatId,
        text: reminderText,
        reply_markup: keyboard,
      });

      // Handle recurring reminders or mark as notified
      if (item.recurrence === 'daily') {
        const nextTs = (item.dueTimestamp || now) + 86400;
        await db
          .update(actions)
          .set({ dueTimestamp: nextTs, dueAt: formatPersianDate(nextTs), isNotified: 0 })
          .where(eq(actions.id, item.id))
          .run();
      } else if (item.recurrence === 'weekly') {
        const nextTs = (item.dueTimestamp || now) + 7 * 86400;
        await db
          .update(actions)
          .set({ dueTimestamp: nextTs, dueAt: formatPersianDate(nextTs), isNotified: 0 })
          .where(eq(actions.id, item.id))
          .run();
      } else if (item.recurrence === 'monthly') {
        const nextTs = (item.dueTimestamp || now) + 30 * 86400;
        await db
          .update(actions)
          .set({ dueTimestamp: nextTs, dueAt: formatPersianDate(nextTs), isNotified: 0 })
          .where(eq(actions.id, item.id))
          .run();
      } else {
        await db
          .update(actions)
          .set({ isNotified: 1 })
          .where(eq(actions.id, item.id))
          .run();
      }

      sentCount++;
    } catch (err) {
      console.error(`Failed to send reminder #${item.id}:`, err);
    }
  }

  let botUsername = null;
  try {
    const me = await api.getMe();
    botUsername = me?.username || null;
  } catch {
    // ignore
  }

  // Morning Daily Briefing & Jev Memory Consolidation (Runs once per day at briefing_hour Tehran time)
  let briefingSent = false;
  try {
    const ownerId = await getOwnerId();
    if (ownerId) {
      const tehranNow = unixSecondsToTehran(now);
      const dateCtx = getCurrentContext();
      const targetHour = parseInt((await getSetting('briefing_hour')) || '8', 10);
      const lastBriefingDate = await getSetting('last_briefing_date');

      if (
        (tehranNow.hour === targetHour || input?.forceBriefing === true) &&
        (lastBriefingDate !== dateCtx.jalaliSlash || input?.forceBriefing === true)
      ) {
        const city = (await getSetting('default_city')) || 'تهران';
        const briefingText = await generateDailyBriefing(Number(ownerId), city);
        await sendSafeMessage(api, {
          chat_id: Number(ownerId),
          text: briefingText,
        });
        await setSetting('last_briefing_date', dateCtx.jalaliSlash);
        briefingSent = true;
      } else {
        // Periodic background Jev memory consolidation for owner
        await consolidateJevMemory(Number(ownerId));
      }
    }
  } catch (briefErr) {
    console.warn('Morning briefing / consolidation warning:', briefErr.message);
  }

  return {
    ok: true,
    botUsername,
    dueFound: dueActions.length,
    sentCount,
    briefingSent,
    timestamp: now,
  };
}
