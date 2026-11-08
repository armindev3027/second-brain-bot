// endpoints/cron.js — Scheduled Reminders Processor
import { api, db } from 'sdk';
import { eq, and, lte, sql } from 'sdk/db';
import { actions } from '../schema.js';

export default async function (input, ctx) {
  const now = Math.floor(Date.now() / 1000);

  // Find all due unnotified reminders
  const dueActions = await db
    .select()
    .from(actions)
    .where(
      and(
        eq(actions.isNotified, 0),
        sql`${actions.dueTimestamp} IS NOT NULL`,
        lte(actions.dueTimestamp, now)
      )
    )
    .limit(20)
    .all();

  let sentCount = 0;

  for (const item of dueActions) {
    try {
      let reminderText = `⏰ *یادآوری مغز دوم:*\n\n📌 *${item.title}*`;
      if (item.dueAt) {
        reminderText += `\n📅 موعد: ${item.dueAt}`;
      }
      if (item.notes) {
        reminderText += `\n📝 جزییات: ${item.notes}`;
      }

      await api.sendMessage({
        chat_id: item.chatId,
        text: reminderText,
        parse_mode: 'Markdown',
      });

      // Mark as notified
      await db
        .update(actions)
        .set({ isNotified: 1 })
        .where(eq(actions.id, item.id))
        .run();

      sentCount++;
    } catch (err) {
      console.error(`Failed to send reminder #${item.id}:`, err);
    }
  }

  return {
    ok: true,
    dueFound: dueActions.length,
    sentCount,
    timestamp: now,
  };
}
