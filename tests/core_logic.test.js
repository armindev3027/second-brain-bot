import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Register in-memory virtual 'sdk' and 'sdk/db' modules for local Node.js unit testing
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'sdk') {
      return { url: 'virtual:sdk', shortCircuit: true };
    }
    if (specifier === 'sdk/db') {
      return { url: 'virtual:sdk-db', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'virtual:sdk-db') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
          const col = (name) => ({
            name,
            primaryKey: () => col(name),
            notNull: () => col(name),
            default: () => col(name),
            unique: () => col(name),
          });
          export const table = (name, cols) => ({ _name: name, ...cols });
          export const integer = col;
          export const text = col;
          export const real = col;
          export const index = () => ({ on: () => ({}) });
          export const uniqueIndex = () => ({ on: () => ({}) });
          export const sql = () => ({});
          export const eq = (a, b) => ({ op: 'eq', a, b });
          export const and = (...args) => ({ op: 'and', args });
          export const or = (...args) => ({ op: 'or', args });
          export const like = (a, b) => ({ op: 'like', a, b });
          export const desc = (a) => ({ op: 'desc', a });
          export const lte = (a, b) => ({ op: 'lte', a, b });
        `,
      };
    }
    if (url === 'virtual:sdk') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
          export const mockStore = {
            accounts: [],
            financials: [],
            entities: [],
            relations: [],
            projects: [],
            archive_notes: [],
            user_profile: [],
            actions: [],
            settings: [],
          };
          let idSeq = 1;
          function chain(tableObj) {
            const tblName = tableObj?._name || 'unknown';
            const c = {
              _val: null,
              from: (t) => chain(t),
              where: () => c,
              orderBy: () => c,
              limit: () => c,
              offset: () => c,
              set: (v) => { c._set = v; return c; },
              values: (v) => { c._val = v; return c; },
              onConflictDoNothing: () => c,
              onConflictDoUpdate: () => c,
              returning: () => ({
                run: async () => {
                  const row = { id: idSeq++, ...(c._val || {}) };
                  if (mockStore[tblName]) mockStore[tblName].push(row);
                  return [row];
                }
              }),
              all: async () => mockStore[tblName] || [],
              get: async () => (mockStore[tblName] || [])[0] || null,
              run: async () => {
                if (c._val && mockStore[tblName]) {
                  mockStore[tblName].push({ id: idSeq++, ...c._val });
                }
                if (c._set && mockStore[tblName] && mockStore[tblName][0]) {
                  Object.assign(mockStore[tblName][0], c._set);
                }
                return { rowsAffected: 1 };
              },
            };
            return c;
          }
          export const db = {
            select: () => chain(),
            insert: (t) => chain(t),
            update: (t) => chain(t),
            delete: (t) => ({
              where: () => ({
                run: async () => {
                  if (mockStore[t?._name]) mockStore[t._name] = [];
                  return { rowsAffected: 1 };
                }
              })
            }),
            $count: async (t) => (mockStore[t?._name] || []).length,
          };
          export const api = {
            sendMessage: async (p) => ({ message_id: 1, ...p }),
            editMessageText: async (p) => ({ message_id: 1, ...p }),
          };
          export const fetch = async () => ({ ok: true, json: async () => ({}) });
          export class InputFile {}
          export class EndpointError extends Error {
            constructor(desc, params) {
              super(desc);
              this.description = desc;
              this.parameters = params;
            }
          }
        `,
      };
    }
    return nextLoad(url, context);
  },
});

test('Bank name normalization & garbage rejection in finance.js', async () => {
  const { normalizeAccountName } = await import('../tgcloud/lib/finance.js');

  assert.equal(normalizeAccountName('بانک سامان من'), 'سامان');
  assert.equal(normalizeAccountName('کارت بلو بانک'), 'بلو');
  assert.equal(normalizeAccountName('حساب خاورمیانه'), 'خاورمیانه');
  assert.equal(normalizeAccountName('مغز دوم'), null);
  assert.equal(normalizeAccountName('متفرقه'), null);
});

test('Double-entry financial transfer & rollback in finance.js', async () => {
  const { mockStore } = await import('sdk');
  const { executeTransfer, undoOrDeleteFinancial } = await import('../tgcloud/lib/finance.js');

  mockStore.accounts = [];
  mockStore.financials = [];

  const res = await executeTransfer(101, 101, {
    fromAccount: 'بانک سامان',
    toAccount: 'بلو بانک',
    amount: 500000,
  });

  // Verify transfer is recorded with type: 'transfer' (NOT 'expense')
  assert.equal(res.transaction.type, 'transfer');
  assert.equal(res.transaction.accountName, 'سامان');
  assert.equal(res.transaction.toAccountName, 'بلو');
  assert.equal(res.transaction.amount, 500000);

  // Undo/Delete transaction
  const undone = await undoOrDeleteFinancial(101, res.transaction.id);
  assert.equal(undone.id, res.transaction.id);
  assert.equal(mockStore.financials.length, 0);
});

test('Stateful topicKey derivation, hybrid tokens & multi-action AI normalization', async () => {
  const { deriveNoteTopicKey } = await import('../tgcloud/lib/graph.js');
  const { extractSearchTokens, buildSmartContext } = await import(
    '../tgcloud/lib/context_router.js'
  );
  const { normalizeStructuredOutput } = await import('../tgcloud/lib/gemini.js');

  // Both old and new passport notes map to the exact same canonical topicKey
  const key1 = deriveNoteTopicKey('مکان پاسپورت', 'پاسپورت رو گذاشتم توی گاوصندوق');
  const key2 = deriveNoteTopicKey('پاسپورت', 'پاسپورتم رو گذاشتم توی چمدون طوسی');
  assert.equal(key1, 'وضعیت_پاسپورت');
  assert.equal(key2, 'وضعیت_پاسپورت');

  const tokens = extractSearchTokens('پاسپورت‌ها و مدارک من الان کجا هست؟');
  assert.ok(tokens.includes('پاسپورت'));
  assert.ok(tokens.includes('مدارک'));

  // Test O(1) Smart Context Router budget
  const ctx = await buildSmartContext(101, 'پاسپورتم کجاست؟');
  assert.ok(typeof ctx.bankContextText === 'string');
  assert.ok(ctx.bankContextText.length <= 900);

  // Test multi-action & legacy single-object schema normalization
  const norm = normalizeStructuredOutput({
    reply: 'ثبت شد',
    financial: { type: 'expense', title: 'ناهار', amount: 500000 },
    actions: [{ title: 'تماس با علی' }, { title: 'خرید شیر' }],
  });
  assert.equal(norm.financials.length, 1);
  assert.equal(norm.financials[0].amount, 500000);
  assert.equal(norm.actions.length, 2);
});

test('Zero-Error Idempotent Backup Restore (prevents corrupt JSON and duplicate records)', async () => {
  const { mockStore } = await import('sdk');
  const { importUserBackupJson } = await import('../tgcloud/lib/archivist.js');

  mockStore.accounts = [];
  mockStore.financials = [];
  mockStore.actions = [];
  mockStore.archive_notes = [];
  mockStore.entities = [];
  mockStore.relations = [];
  mockStore.user_profile = [];

  // 1. Reject corrupt JSON without touching DB
  await assert.rejects(
    async () => importUserBackupJson(101, '{ bad json '),
    /معتبر نیست/
  );
  assert.equal(mockStore.financials.length, 0);

  // 2. First valid import
  const sampleBackup = {
    version: '2.0.0',
    data: {
      accounts: [{ name: 'سامان', balance: 5000000 }],
      entities: [{ id: 10, name: 'سارا', role: 'دخترخاله' }],
      financials: [
        { type: 'expense', title: 'خرید کتاب', amount: 250000, accountName: 'سامان' },
      ],
      actions: [{ title: 'تماس با دکتر', dueAt: 'فردا ساعت ۱۰', dueTimestamp: 1795400000 }],
      archiveNotes: [{ title: 'مکان پاسپورت', topicKey: 'وضعیت_پاسپورت', content: 'در چمدان طوسی' }],
      userProfile: [{ fact: 'علاقه به قهوه اسپرسو' }],
    },
  };

  const firstRun = await importUserBackupJson(101, JSON.stringify(sampleBackup));
  assert.equal(firstRun.ok, true);
  assert.equal(firstRun.counts.financials, 1);
  assert.equal(firstRun.counts.actions, 1);
  assert.equal(firstRun.counts.notes, 1);
  assert.equal(firstRun.counts.skippedDuplicates, 0);

  // 3. Second import of the EXACT SAME backup must skip all duplicates (0 new financials/actions/notes)
  const secondRun = await importUserBackupJson(101, sampleBackup);
  assert.equal(secondRun.ok, true);
  assert.equal(secondRun.counts.financials, 0);
  assert.equal(secondRun.counts.actions, 0);
  assert.equal(secondRun.counts.notes, 0);
  assert.equal(secondRun.counts.userProfile, 0);
  assert.ok(secondRun.counts.skippedDuplicates >= 4);
  assert.equal(mockStore.financials.length, 1);
});

