/**
 * NeuroSync Storage Initialization Script
 * ---------------------------------------
 * This script creates the actual folder hierarchy in your Supabase Storage bucket
 * by uploading a small ".keep" file to every class/subject/type path.
 * 
 * This allows you to navigate through the "folders" directly in the Supabase Dashboard.
 */

// Load environment variables from .env file
require('dotenv').config();

const { createClient } = require('@supabase/supabase-js');

// --- CONFIGURATION ---
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://wpluzesjitwmklpwvqlv.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET_NAME = 'study-materials';

if (!SUPABASE_SERVICE_ROLE_KEY || SUPABASE_SERVICE_ROLE_KEY === 'YOUR_SERVICE_ROLE_KEY') {
    console.error('ERROR: SUPABASE_SERVICE_ROLE_KEY is not defined in the environment or .env file.');
    process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const CLASS_PATH_MAP = {
    'Class 9': '9th',
    'Class 10': '10th',
    'Class 11': '11th',
    'Class 12': '12th'
};

const CLASSES = ['Class 9', 'Class 10', 'Class 11', 'Class 12'];

const SUBJECTS_9_10 = ['Mathematics', 'Science', 'Social Science', 'English', 'Hindi', 'Information Technology'];
const SUBJECTS_11_12 = [
    'Physics', 'Chemistry', 'Mathematics', 'Biology', 'Computer Science', 'English',
    'Accountancy', 'Business Studies', 'Economics',
    'History', 'Geography', 'Political Science'
];

async function initFolders() {
    console.log("NeuroSync Storage Initialization: STARTING...");

    for (const classLevel of CLASSES) {
        const storageRoot = CLASS_PATH_MAP[classLevel];
        const subjects = (classLevel === 'Class 9' || classLevel === 'Class 10') ? SUBJECTS_9_10 : SUBJECTS_11_12;

        for (const subject of subjects) {
            const paths = [
                `${storageRoot}/Notes/${subject}/.emptyFolderPlaceholder`,
                `${storageRoot}/Notes/${subject}/Chapter Wise Questions/.emptyFolderPlaceholder`
            ];
            for (const folderPath of paths) {
                console.log(`[SYNC] Ensuring: ${folderPath}`);
                const { error } = await supabase.storage
                    .from(BUCKET_NAME)
                    .upload(folderPath, '', {
                        contentType: 'application/pdf',
                        upsert: true
                    });

                if (error) {
                    console.error(`[ERROR] Failed at ${folderPath}:`, error.message);
                }
            }
        }

        for (const topFolder of ['Formula Sheets', 'Practice Paper', "Pyq's"]) {
            const folderPath = `${storageRoot}/${topFolder}/.emptyFolderPlaceholder`;
            const { error } = await supabase.storage
                .from(BUCKET_NAME)
                .upload(folderPath, '', {
                    contentType: 'application/pdf',
                    upsert: true
                });
            if (error) {
                console.error(`[ERROR] Failed at ${folderPath}:`, error.message);
            }
        }
    }

    console.log("NeuroSync Storage Initialization: COMPLETED.");
}

initFolders();
