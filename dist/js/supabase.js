import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "/js/config.js";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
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
