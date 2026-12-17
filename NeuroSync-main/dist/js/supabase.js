import { createClient } from "./vendor/supabase-js.js";

// Public anon fallback allows static previews to boot if gitignored js/config.js is absent.
// Security is enforced by Supabase Row-Level Security (RLS); never place service_role keys here.
const FALLBACK_SUPABASE_URL = "https://wpluzesjitwmklpwvqlv.supabase.co";
const FALLBACK_SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndwbHV6ZXNqaXR3bWtscHd2cWx2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI3MTU4NTQsImV4cCI6MjA4ODI5MTg1NH0.eTiaHms5sKjd1SM136xtzJn7_6JmnAJg5elbs9PvQ2c";

let supabaseUrl = FALLBACK_SUPABASE_URL;
let supabaseAnonKey = FALLBACK_SUPABASE_ANON_KEY;

try {
    const cfg = await import("./config.js");
    if (cfg?.SUPABASE_URL) supabaseUrl = cfg.SUPABASE_URL;
    if (cfg?.SUPABASE_ANON_KEY) supabaseAnonKey = cfg.SUPABASE_ANON_KEY;
} catch {
    console.warn("[Supabase] ./config.js unavailable; using public anon fallback config.");
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
    }
});
