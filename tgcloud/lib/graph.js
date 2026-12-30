/**
 * graph.js — Self-Organizing Knowledge Graph & Auto-Superseding Memory Engine
 * Manages Entities, Relations (1-2 hop graph), Projects, Topic-Keyed Notes, and User Profile Facts.
 */
import { db } from 'sdk';
import { eq, and, or, like, desc } from 'sdk/db';
import {
  entities,
  relations,
  projects,
  archiveNotes,
  userProfile,
} from '../schema.js';
import { normalizePersianText, normalizeTopicKey } from './persian.js';

const GENERIC_ROLES = ['فرد', 'شخص', 'person', 'آدم', 'مخاطب', 'نامشخص'];

/**
 * Find or create an entity (Person, Company, Org) and enrich its dossier over time
 */
export async function findOrCreateEntity(
  userId,
  name,
  role = null,
  traits = null,
  aliases = null,
  type = 'person'
) {
  if (!name) return null;
  const cleanName = normalizePersianText(name);
  if (!cleanName || cleanName === 'من' || cleanName === 'کاربر') return null;

  const allUserEntities = await db
    .select()
    .from(entities)
    .where(eq(entities.userId, userId))
    .all();

  const existing = (allUserEntities || []).find((e) => {
    const eName = normalizePersianText(e.name);
    if (eName === cleanName) return true;
    if (e.aliases) {
      const aliasList = e.aliases.split(',').map((a) => normalizePersianText(a));
      if (aliasList.includes(cleanName)) return true;
    }
    return false;
  });

  const validRole =
    role && !GENERIC_ROLES.includes(normalizePersianText(role)) ? role.trim() : null;

  if (existing) {
    const updates = { lastInteractedAt: new Date() };
    if (validRole) {
      updates.role = validRole;
      updates.summary = `نقش/نسبت: ${validRole}`;
    }
    if (traits && traits.trim()) {
      const curTraits = existing.traits || '';
      if (!normalizePersianText(curTraits).includes(normalizePersianText(traits))) {
        updates.traits = curTraits ? `${curTraits} | ${traits.trim()}` : traits.trim();
      }
    }
    if (aliases && aliases.trim()) {
      const curAliases = existing.aliases ? existing.aliases.split(',').map((s) => s.trim()) : [existing.name];
      for (const al of aliases.split(',')) {
        const trimmed = al.trim();
        if (trimmed && !curAliases.includes(trimmed)) curAliases.push(trimmed);
      }
      updates.aliases = curAliases.join(', ');
    }

    await db.update(entities).set(updates).where(eq(entities.id, existing.id)).run();
    return { ...existing, ...updates };
  }

  const [created] = await db
    .insert(entities)
    .values({
      userId,
      name: name.trim(),
      aliases: aliases ? `${name.trim()}, ${aliases.trim()}` : name.trim(),
      type: type || 'person',
      role: validRole,
      traits: traits ? traits.trim() : null,
      summary: validRole ? `نقش/نسبت: ${validRole}` : null,
      lastInteractedAt: new Date(),
    })
    .returning()
    .run();

  return created;
}

/**
 * Links two entities (or an entity and the user) in the Knowledge Graph (`relations` table)
 * e.g., ("محمد", "علی", "برادر") or ("سارا", "من", "دخترخاله")
 */
export async function linkEntityRelation(userId, sourceName, targetName, relation, notes = null) {
  if (!sourceName || !relation) return null;
  const cleanSrc = sourceName.trim();
  const cleanTgt = (targetName || 'من').trim();
  const cleanRel = relation.trim();

  const isTargetUser = cleanTgt === 'من' || cleanTgt === 'کاربر' || cleanTgt === 'خودم';
  const roleLabel = isTargetUser ? cleanRel : `${cleanRel} ${cleanTgt}`;

  const srcEntity = await findOrCreateEntity(userId, cleanSrc, roleLabel);
  if (!srcEntity) return null;

  let tgtEntity = null;
  if (!isTargetUser) {
    tgtEntity = await findOrCreateEntity(userId, cleanTgt);
  }

  try {
    // Check if an active relation between these two already exists
    const existingRels = await db
      .select()
      .from(relations)
      .where(
        and(
          eq(relations.userId, userId),
          eq(relations.sourceEntityId, srcEntity.id),
          eq(relations.status, 'active')
        )
      )
      .all();

    const sameTarget = (existingRels || []).find(
      (r) => normalizePersianText(r.targetName) === normalizePersianText(cleanTgt)
    );

    if (sameTarget) {
      if (normalizePersianText(sameTarget.relation) === normalizePersianText(cleanRel)) {
        return sameTarget;
      }
      // Supersede old relation
      await db
        .update(relations)
        .set({ status: 'superseded' })
        .where(eq(relations.id, sameTarget.id))
        .run();
    }

    const [created] = await db
      .insert(relations)
      .values({
        userId,
        sourceEntityId: srcEntity.id,
        targetEntityId: tgtEntity ? tgtEntity.id : null,
        sourceName: srcEntity.name,
        targetName: tgtEntity ? tgtEntity.name : 'کاربر',
        relation: cleanRel,
        status: 'active',
        notes: notes || null,
      })
      .returning()
      .run();

    return created;
  } catch {
    // Graceful fallback if relations table not yet migrated
    return null;
  }
}

/**
 * Find or create a project
 */
export async function findOrCreateProject(userId, name, entityId = null, description = null) {
  if (!name) return null;
  const cleanName = name.trim();

  const existing = await db
    .select()
    .from(projects)
    .where(and(eq(projects.userId, userId), eq(projects.name, cleanName)))
    .get();

  if (existing) {
    const updates = {};
    if (entityId && !existing.entityId) updates.entityId = entityId;
    if (description && !existing.description) updates.description = description;
    if (Object.keys(updates).length > 0) {
      await db.update(projects).set(updates).where(eq(projects.id, existing.id)).run();
    }
    return { ...existing, ...updates };
  }

  const [created] = await db
    .insert(projects)
    .values({
      userId,
      name: cleanName,
      entityId: entityId || null,
      description: description || null,
      status: 'active',
    })
    .returning()
    .run();

  return created;
}

/**
 * Automatically derives a canonical topicKey for stateful notes (e.g., physical object locations, passwords, ideas)
 * so updates to the same object automatically supersede older notes!
 */
export function deriveNoteTopicKey(title = '', content = '', explicitTopicKey = null) {
  if (explicitTopicKey) {
    return normalizeTopicKey(explicitTopicKey);
  }
  const combined = normalizePersianText(`${title} ${content}`);

  // Common stateful physical objects & credentials
  const trackedSubjects = [
    'پاسپورت',
    'گذرنامه',
    'شناسنامه',
    'کارت ملی',
    'سوییچ',
    'کلید',
    'مدارک',
    'سند',
    'رمز',
    'پسورد',
    'وایفای',
    'گاوصندوق',
    'عینک',
    'شارژر',
    'هدفون',
    'ایرپاد',
    'کارت بانکی',
    'دفترچه',
  ];

  for (const subj of trackedSubjects) {
    const normSubj = normalizePersianText(subj);
    if (combined.includes(normSubj)) {
      return normalizeTopicKey(`وضعیت_${normSubj}`);
    }
  }

  if (title && title.trim().length <= 35) {
    return normalizeTopicKey(title);
  }
  return null;
}

/**
 * Upserts or supersedes an archive note with automatic topicKey conflict resolution
 */
export async function upsertSmartNote(userId, data) {
  const {
    targetId,
    operation = 'create',
    topicKey: rawTopicKey,
    keywords: rawKeywords,
    title,
    content,
    entityId,
    projectId,
    category = 'general',
    photoFileId = null,
  } = data;

  if (operation === 'delete' && targetId) {
    await db
      .delete(archiveNotes)
      .where(and(eq(archiveNotes.userId, userId), eq(archiveNotes.id, Number(targetId))))
      .run();
    return { deletedId: Number(targetId) };
  }

  if (!content && !title) return null;

  const finalTitle = (title || content.slice(0, 35)).trim();
  const finalContent = (content || title).trim();
  const topicKey = deriveNoteTopicKey(finalTitle, finalContent, rawTopicKey);
  const keywords = rawKeywords
    ? normalizePersianText(rawKeywords)
    : normalizePersianText(`${finalTitle} ${topicKey || ''}`);

  // Find active notes that should be superseded (by targetId or matching topicKey)
  let notesToSupersede = [];
  try {
    const activeNotes = await db
      .select()
      .from(archiveNotes)
      .where(eq(archiveNotes.userId, userId))
      .all();

    notesToSupersede = (activeNotes || []).filter((n) => {
      if (n.status === 'superseded') return false;
      if (targetId && n.id === Number(targetId)) return true;
      if (topicKey && n.topicKey && normalizeTopicKey(n.topicKey) === topicKey) return true;
      if (
        topicKey &&
        deriveNoteTopicKey(n.title, n.content, n.topicKey) === topicKey
      ) {
        return true;
      }
      return false;
    });
  } catch {
    // Ignore if new columns not yet migrated
  }

  let created;
  try {
    [created] = await db
      .insert(archiveNotes)
      .values({
        userId,
        topicKey: topicKey || null,
        keywords: keywords || null,
        title: finalTitle,
        content: finalContent,
        entityId: entityId || null,
        projectId: projectId || null,
        category: category || 'general',
        status: 'active',
        photoFileId: photoFileId || null,
      })
      .returning()
      .run();

    // Mark superseded notes
    for (const oldNote of notesToSupersede) {
      if (oldNote.id !== created.id) {
        await db
          .update(archiveNotes)
          .set({ status: 'superseded', supersededBy: created.id })
          .where(eq(archiveNotes.id, oldNote.id))
          .run();
      }
    }
  } catch {
    // Fallback if schema hasn't migrated topic_key/status columns yet
    [created] = await db
      .insert(archiveNotes)
      .values({
        userId,
        title: finalTitle,
        content: finalContent,
        entityId: entityId || null,
        projectId: projectId || null,
        category: category || 'general',
      })
      .returning()
      .run();
  }

  return created;
}

/**
 * Upserts a user profile fact with automatic topicKey superseding
 */
export async function upsertSmartUserFact(userId, fact, category = 'general', rawTopicKey = null) {
  if (!fact || !fact.trim()) return null;
  const cleanFact = fact.trim();
  const topicKey = normalizeTopicKey(rawTopicKey || cleanFact.split(/[:\-،]/)[0]);

  try {
    const existingFacts = await db
      .select()
      .from(userProfile)
      .where(eq(userProfile.userId, userId))
      .all();

    // Exact duplicate check
    const exactDup = (existingFacts || []).find(
      (f) =>
        f.status !== 'superseded' &&
        normalizePersianText(f.fact) === normalizePersianText(cleanFact)
    );
    if (exactDup) return exactDup;

    const toSupersede = (existingFacts || []).filter(
      (f) =>
        f.status !== 'superseded' &&
        topicKey &&
        f.topicKey &&
        normalizeTopicKey(f.topicKey) === topicKey
    );

    const [created] = await db
      .insert(userProfile)
      .values({
        userId,
        topicKey: topicKey || null,
        fact: cleanFact,
        category: category || 'general',
        status: 'active',
      })
      .returning()
      .run();

    for (const oldF of toSupersede) {
      if (oldF.id !== created.id) {
        await db
          .update(userProfile)
          .set({ status: 'superseded', supersededBy: created.id })
          .where(eq(userProfile.id, oldF.id))
          .run();
      }
    }
    return created;
  } catch {
    const [created] = await db
      .insert(userProfile)
      .values({
        userId,
        fact: cleanFact,
        category: category || 'general',
      })
      .returning()
      .run();
    return created;
  }
}
