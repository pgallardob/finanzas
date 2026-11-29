import { PostgresDatabase } from '../scr/config/database.js';
import { previewReviewData, seedReviewData } from './review-data-fixture.js';

const database = new PostgresDatabase(process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL);
try {
  const result = process.argv.includes('--apply') ? await seedReviewData(database) : await previewReviewData(database);
  console.log(JSON.stringify({ applied: process.argv.includes('--apply'), ...result }, null, 2));
  if (!process.argv.includes('--apply')) console.log('Read-only preview. Use --apply only for explicitly authorized review data.');
} catch (error: any) {
  if (typeof error.message === 'string' && /^(Review fixture conflict:|Review fixtures require)/.test(error.message)) console.error(error.message);
  else console.error('Review fixture creation failed. The transaction did not overwrite existing records.', { code: error.code ?? error.name });
  process.exitCode = 1;
} finally { await database.close(); }
