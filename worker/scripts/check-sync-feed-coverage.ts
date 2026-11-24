import { neon } from "@neondatabase/serverless";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to check sync-feed coverage");
}

const sql = neon(databaseUrl);
await sql`SELECT korvin_assert_sync_feed_coverage()`;
console.log("Sync-feed trigger coverage is complete.");
