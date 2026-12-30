// endpoints/health.js — Secure Serverless Health & Owner Diagnostics Endpoint
import { db } from 'sdk';
import { eq } from 'sdk/db';
import {
  entities,
  projects,
  accounts,
  financials,
  actions,
  archiveNotes,
  conversations,
  userProfile,
  tokenUsage,
} from '../schema.js';
import { getCurrentContext } from '../lib/persian.js';
import { assertAuthorizedEndpoint } from '../lib/config.js';

export default async function (input, ctx) {
  // Enforce authentication: only authorized users (or owner) can inspect stats
  const auth = await assertAuthorizedEndpoint(ctx, false);
  const targetUserId = auth.userId;

  const [
    totalEntities,
    totalProjects,
    totalAccounts,
    totalFinancials,
    totalActions,
    totalNotes,
    totalConversations,
    totalProfile,
    totalTokensLogged,
  ] = await Promise.all([
    db.$count(entities, eq(entities.userId, targetUserId)),
    db.$count(projects, eq(projects.userId, targetUserId)),
    db.$count(accounts, eq(accounts.userId, targetUserId)),
    db.$count(financials, eq(financials.userId, targetUserId)),
    db.$count(actions, eq(actions.userId, targetUserId)),
    db.$count(archiveNotes, eq(archiveNotes.userId, targetUserId)),
    db.$count(conversations, eq(conversations.userId, targetUserId)),
    db.$count(userProfile, eq(userProfile.userId, targetUserId)),
    db.$count(tokenUsage, eq(tokenUsage.userId, targetUserId)),
  ]);

  const dateCtx = getCurrentContext();

  return {
    ok: true,
    version: '2.0.0',
    userId: targetUserId,
    isOwner: auth.isOwner,
    stats: {
      entities: totalEntities,
      projects: totalProjects,
      accounts: totalAccounts,
      financials: totalFinancials,
      actions: totalActions,
      notes: totalNotes,
      conversations: totalConversations,
      userProfile: totalProfile,
      tokenRecords: totalTokensLogged,
    },
    dateContext: dateCtx,
  };
}
