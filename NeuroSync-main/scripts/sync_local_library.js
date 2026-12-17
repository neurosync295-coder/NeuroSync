/**
 * NeuroSync Bulk Study Material Syncer
 * ------------------------------------
 * This script automates the process of uploading local folders to Supabase.
 * 
 * EXPECTED FOLDER STRUCTURE:
 * [Base Path] / [Class Level] / [Subject] / [Material Type] / [PDF Files]
 * Example: C:/MyStudyData / Class 10 / Mathematics / Notes / geometry.pdf
 */

// Load environment variables from .env file
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');
const mime = require('mime-types');

// --- CONFIGURATION ---
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://wpluzesjitwmklpwvqlv.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const LOCAL_BASE_PATH = process.env.LOCAL_STUDY_BASE_PATH || 'C:/Path/To/Your/Study/Folders';
const ADMIN_USER_ID = process.env.ADMIN_USER_ID || '05c09f85-3893-4932-aace-93c4ab29bf2c';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'shivjisingh1259@gmail.com';

const STORAGE_TO_CLASS = {
    '9th': 'Class 9',
    '10th': 'Class 10',
    '11th': 'Class 11',
    '12th': 'Class 12',
    'Class 9': 'Class 9',
    'Class 10': 'Class 10',
    'Class 11': 'Class 11',
    'Class 12': 'Class 12'
};

if (!SUPABASE_SERVICE_ROLE_KEY || SUPABASE_SERVICE_ROLE_KEY === 'YOUR_SERVICE_ROLE_KEY') {
    console.error('ERROR: SUPABASE_SERVICE_ROLE_KEY is not defined in the environment or .env file.');
    process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

async function syncDirectory(dirPath) {
    const items = fs.readdirSync(dirPath);

    for (const item of items) {
        const fullPath = path.join(dirPath, item);
        const stat = fs.statSync(fullPath);

        if (stat.isDirectory()) {
            await syncDirectory(fullPath);
        } else if (item.toLowerCase().endsWith('.pdf')) {
            await processPdf(fullPath);
        }
    }
}

async function processPdf(filePath) {
    // Relative path from base: "10th/Notes/Science/Physics/file.pdf"
    const relativePath = path.relative(LOCAL_BASE_PATH, filePath).replace(/\\/g, '/');
    const pathParts = relativePath.split('/');

    if (pathParts.length < 3) {
        console.warn(`[SKIP] Path too shallow: ${relativePath}. Expected: 10th/Folder/.../File.pdf`);
        return;
    }

    const rawClass = pathParts[0];
    const classLevel = STORAGE_TO_CLASS[rawClass] || rawClass;
    const materialType = pathParts[1];
    const subject = pathParts.length >= 4 ? pathParts[2] : materialType;
    const fileName = pathParts[pathParts.length - 1];
    const title = path.parse(fileName).name.replace(/_/g, ' ');

    console.log(`[START] Processing: ${relativePath}`);

    try {
        // 1. Upload to Storage ('study-materials')
        const fileBuffer = fs.readFileSync(filePath);
        const { error: uploadError } = await supabase.storage
            .from('study-materials')
            .upload(relativePath, fileBuffer, {
                contentType: 'application/pdf',
                upsert: true
            });

        if (uploadError) throw uploadError;

        // 2. Get Public URL
        const { data: { publicUrl } } = supabase.storage
            .from('study-materials')
            .getPublicUrl(relativePath);

        // 3. Register in Database (update by file_path if exists, else insert)
        const payload = {
            title,
            class_level: classLevel,
            subject,
            material_type: materialType,
            file_path: relativePath,
            file_url: publicUrl,
            uploader_id: ADMIN_USER_ID,
            uploader_email: ADMIN_EMAIL,
            uploader_name: 'NeuroSync Vault',
            status: 'approved',
            approval_status: 'approved',
            file_size_bytes: fileBuffer.length
        };

        const { data: existing } = await supabase
            .from('study_materials')
            .select('id')
            .eq('file_path', relativePath)
            .maybeSingle();

        const { error: dbError } = existing?.id
            ? await supabase.from('study_materials').update(payload).eq('id', existing.id)
            : await supabase.from('study_materials').insert([payload]);

        if (dbError) throw dbError;

        console.log(`[SUCCESS] Synced: ${title} (${classLevel} > ${subject})`);

    } catch (err) {
        console.error(`[ERROR] Failed to sync ${relativePath}:`, err.message);
    }
}

// Start Sync
console.log("NeuroSync Bulk Sync Protocol: INITIALIZING...");
syncDirectory(LOCAL_BASE_PATH).then(() => {
    console.log("NeuroSync Bulk Sync Protocol: COMPLETED.");
});
