import 'fake-indexeddb/auto';

if (!process.env.PGTEST_URL) {
  throw new Error('Database tests need a test cluster. Run them with `npm run test:db`.');
}
