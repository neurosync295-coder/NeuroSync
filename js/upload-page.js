import { supabase } from '/js/supabase.js';

supabase.auth.getSession().then(({ data: { session } }) => {
    if (session) {
        import('/js/upload.js').then(module => {
            module.initUploadPage();
        });
    }
});
