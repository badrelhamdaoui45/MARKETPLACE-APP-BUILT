/**
 * CLEANUP SCRIPT — Remove mock test photos uploaded by the Dev Test Harness.
 *
 * This script finds all photos whose title matches "mock_photo_*.png",
 * deletes them from:
 *   1. The `photos` DB table
 *   2. The `original-photos` storage bucket
 *   3. The `public-photos` storage bucket
 *
 * Run with:
 *   node scratch/cleanup_mock_uploads.js
 *
 * NOTE: Uses the ANON key — if storage delete policies block it, you may need
 * to use the SERVICE_ROLE key from your Supabase Dashboard > Settings > API.
 */

import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';

// Parse .env manually
const envContent = readFileSync('.env', 'utf8');
const env = {};
envContent.split('\n').forEach(line => {
    const parts = line.split('=');
    if (parts.length >= 2) {
        env[parts[0].trim()] = parts.slice(1).join('=').trim();
    }
});

// ⚠️  If the anon key lacks storage delete permissions, replace with your
//     SERVICE_ROLE key from Supabase Dashboard > Settings > API > service_role
const SUPABASE_URL = env.VITE_SUPABASE_URL;
const SUPABASE_KEY = env.VITE_SUPABASE_ANON_KEY;
// Uncomment and paste your service_role key here if needed:
// const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9....';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const PAGE_SIZE = 1000;

async function main() {
    console.log('=== Mock Upload Cleanup Script ===\n');
    console.log(`🔗 Supabase URL: ${SUPABASE_URL}\n`);

    // ── Step 1: Find all mock photos in DB ───────────────────────────────────
    console.log('🔍 Step 1: Fetching all mock_photo_*.png entries from DB...');

    let allMockPhotos = [];
    let page = 0;
    let hasMore = true;

    while (hasMore) {
        const { data, error } = await supabase
            .from('photos')
            .select('id, title, original_url, watermarked_url')
            .like('title', 'mock_photo_%.png')
            .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

        if (error) {
            console.error('❌ Failed to fetch mock photos:', error.message);
            process.exit(1);
        }

        if (!data || data.length === 0) {
            hasMore = false;
        } else {
            allMockPhotos.push(...data);
            if (data.length < PAGE_SIZE) hasMore = false;
            else page++;
        }
    }

    if (allMockPhotos.length === 0) {
        console.log('✅ No mock_photo_*.png records found in DB. Nothing to clean up!');
        return;
    }

    console.log(`📦 Found ${allMockPhotos.length.toLocaleString()} mock photos in the DB.\n`);

    // ── Step 2: Delete from original-photos storage bucket ───────────────────
    console.log('🗑️  Step 2: Deleting from original-photos bucket...');

    const originalPaths = allMockPhotos
        .map(p => p.original_url)
        .filter(Boolean);

    let deletedOriginal = 0;
    for (let i = 0; i < originalPaths.length; i += 100) {
        const batch = originalPaths.slice(i, i + 100);
        const { error } = await supabase.storage.from('original-photos').remove(batch);
        if (error) {
            console.warn(`  ⚠️  Batch ${Math.floor(i/100)+1} error (original-photos):`, error.message);
        } else {
            deletedOriginal += batch.length;
        }
        process.stdout.write(`  Progress: ${Math.min(i + 100, originalPaths.length)}/${originalPaths.length}\r`);
    }
    console.log(`\n  ✅ Deleted ${deletedOriginal.toLocaleString()} files from original-photos.\n`);

    // ── Step 3: Delete from public-photos storage bucket ─────────────────────
    console.log('🗑️  Step 3: Deleting from public-photos bucket...');

    // Extract storage paths from the public URL
    // URL format: https://<project>.supabase.co/storage/v1/object/public/public-photos/<path>
    const publicPaths = allMockPhotos
        .map(p => {
            if (!p.watermarked_url) return null;
            const marker = '/public-photos/';
            const idx = p.watermarked_url.indexOf(marker);
            return idx !== -1 ? p.watermarked_url.substring(idx + marker.length) : null;
        })
        .filter(Boolean);

    let deletedPublic = 0;
    for (let i = 0; i < publicPaths.length; i += 100) {
        const batch = publicPaths.slice(i, i + 100);
        const { error } = await supabase.storage.from('public-photos').remove(batch);
        if (error) {
            console.warn(`  ⚠️  Batch ${Math.floor(i/100)+1} error (public-photos):`, error.message);
        } else {
            deletedPublic += batch.length;
        }
        process.stdout.write(`  Progress: ${Math.min(i + 100, publicPaths.length)}/${publicPaths.length}\r`);
    }
    console.log(`\n  ✅ Deleted ${deletedPublic.toLocaleString()} files from public-photos.\n`);

    // ── Step 4: Delete DB rows ────────────────────────────────────────────────
    console.log('🗑️  Step 4: Deleting DB rows from photos table...');

    const ids = allMockPhotos.map(p => p.id);
    let deletedRows = 0;

    for (let i = 0; i < ids.length; i += 500) {
        const batch = ids.slice(i, i + 500);
        const { error } = await supabase
            .from('photos')
            .delete()
            .in('id', batch);

        if (error) {
            console.warn(`  ⚠️  DB batch ${Math.floor(i/500)+1} error:`, error.message);
        } else {
            deletedRows += batch.length;
        }
        process.stdout.write(`  Progress: ${Math.min(i + 500, ids.length)}/${ids.length}\r`);
    }
    console.log(`\n  ✅ Deleted ${deletedRows.toLocaleString()} rows from photos table.\n`);

    // ── Summary ───────────────────────────────────────────────────────────────
    console.log('=== Cleanup Complete ===');
    console.log(`  DB rows deleted:             ${deletedRows.toLocaleString()}`);
    console.log(`  original-photos files:       ${deletedOriginal.toLocaleString()}`);
    console.log(`  public-photos files:         ${deletedPublic.toLocaleString()}`);
}

main().catch(err => {
    console.error('\n❌ Fatal error:', err.message);
    process.exit(1);
});
