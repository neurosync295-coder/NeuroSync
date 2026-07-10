import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm";

const supabaseUrl = 'https://wpluzesjitwmklpwvqlv.supabase.co';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndwbHV6ZXNqaXR3bWtscHd2cWx2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI3MTU4NTQsImV4cCI6MjA4ODI5MTg1NH0.eTiaHms5sKjd1SM136xtzJn7_6JmnAJg5elbs9PvQ2c';

export const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
    }
});

// Setup global Capacitor Deep Link and Browser listeners
if (window.Capacitor && window.Capacitor.Plugins) {
    const { App, Browser } = window.Capacitor.Plugins;

    if (App && Browser) {
        App.addListener('appUrlOpen', async (data) => {
            try {
                const urlStr = data.url;
                if (!urlStr) return;

                // We expect a URL like com.neurosync.app://auth-callback#access_token=...&refresh_token=...
                // To parse it easily in standard URL API, replace custom scheme with http temporarily
                let parsedUrl;
                if (urlStr.startsWith('com.neurosync.app://')) {
                    parsedUrl = new URL(urlStr.replace('com.neurosync.app://', 'http://'));
                } else {
                    parsedUrl = new URL(urlStr);
                }

                const hash = parsedUrl.hash.substring(1);
                const params = new URLSearchParams(hash);
                const access_token = params.get('access_token');
                const refresh_token = params.get('refresh_token');

                if (access_token && refresh_token) {
                    const { error } = await supabase.auth.setSession({
                        access_token,
                        refresh_token
                    });

                    if (!error) {
                        // Close the system browser tab
                        await Browser.close().catch(() => {});
                        // Redirect to the dashboard
                        window.location.href = '/html/dashboard.html';
                    } else {
                        console.error('Supabase setSession error:', error);
                    }
                }
            } catch (err) {
                console.error('Error handling deep link:', err);
            }
        });
    }
}
