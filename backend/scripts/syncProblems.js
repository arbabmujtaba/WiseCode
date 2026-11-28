// Copies the problem bank from a source MongoDB (e.g. Atlas) into the local exam database.
// Idempotent: problems are upserted by _id, so it can be re-run at any time.
//
// Usage:
//   npm run exam:sync-problems -- --from "mongodb+srv://user:pass@cluster/wisecode" [--to "mongodb://mongo:27017/wisecode_exam"] [--dry-run]
// --to defaults to DB_CONNECT_STRING.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
};

const COLLECTION = 'problems';
const BATCH = 200;

(async () => {
  const from = arg('from') || process.env.SOURCE_DB_CONNECT_STRING;
  const to = arg('to') || process.env.DB_CONNECT_STRING;
  const dryRun = process.argv.includes('--dry-run');
  if (!from || !to) {
    console.error('Usage: npm run exam:sync-problems -- --from <source-uri> [--to <target-uri>] [--dry-run]');
    process.exit(2);
  }
  if (from === to) {
    console.error('Source and target are the same database.');
    process.exit(2);
  }

  const source = mongoose.createConnection(from, { serverSelectionTimeoutMS: 15000 });
  const target = mongoose.createConnection(to, { serverSelectionTimeoutMS: 15000 });
  try {
    await Promise.all([source.asPromise(), target.asPromise()]);
    const src = source.db.collection(COLLECTION);
    const dst = target.db.collection(COLLECTION);

    const total = await src.countDocuments();
    console.log(`Source has ${total} problem(s). Target before sync: ${await dst.countDocuments()}.`);

    let inserted = 0;
    let updated = 0;
    let unchanged = 0;
    let ops = [];
    const flush = async () => {
      if (!ops.length || dryRun) return (ops = []);
      const r = await dst.bulkWrite(ops, { ordered: false });
      inserted += r.upsertedCount;
      updated += r.modifiedCount;
      unchanged += r.matchedCount - r.modifiedCount;
      ops = [];
    };

    for await (const doc of src.find({})) {
      ops.push({ replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true } });
      if (ops.length >= BATCH) await flush();
    }
    await flush();

    if (dryRun) console.log(`Dry run: ${total} problem(s) would be upserted.`);
    else console.log(`Done: ${inserted} inserted, ${updated} updated, ${unchanged} unchanged. Target now: ${await dst.countDocuments()}.`);
  } catch (err) {
    console.error('Sync failed:', err.message);
    process.exitCode = 1;
  } finally {
    await Promise.allSettled([source.close(), target.close()]);
  }
})();
