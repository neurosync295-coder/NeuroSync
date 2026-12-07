import { supabase } from '/js/supabase.js';
import { checkAuthRateLimit, recordAttempt, resetOnSuccess, checkServerRateLimit } from '/js/rate-limiter.js';
import { validate, firstError } from '/js/input-validator.js';

const form = document.getElementById('admin-login-form');
const errorMsg = document.getElementById('error-msg');
const submitBtn = document.getElementById('submit-btn');

const urlParams = new URLSearchParams(window.location.search);
const errorFlag = urlParams.get('error');
if (errorFlag === 'unauthorized') {
    showError('Access Denied: Insufficient Permissions');
} else if (errorFlag === 'profile_error') {
    showError('Access Denied: Profile Verification Failed');
}

form?.addEventListener('submit', async (e) => {
    e.preventDefault();

    const email = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;

    const vResult = validate('AUTH_LOGIN', { email, password });
    if (!vResult.valid) {
        showError(firstError(vResult) || 'Access Denied: Invalid Input Format');
        return;
    }

    const rlCheck = checkAuthRateLimit(email);
    if (!rlCheck.allowed) {
        showError(rlCheck.message);
        return;
    }

    const srvCheck = await checkServerRateLimit('auth', email);
    if (!srvCheck.allowed) {
        showError(srvCheck.message);
        return;
    }

    setLoading(true);

    try {
        const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
            email,
            password
        });

        if (signInError || !signInData.session) {
            recordAttempt('AUTH', email, true);
            showError('Access Denied: Invalid Credentials');
            return;
        }

        const { data: profile, error: profileError } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', signInData.session.user.id)
            .single();

        if (profileError || !profile || profile.role !== 'Admin') {
            await supabase.auth.signOut();
            recordAttempt('AUTH', email, true);
            showError('Access Denied: Admin Role Required');
            return;
        }

        resetOnSuccess('AUTH', email);
        window.location.href = 'admin-dashboard.html';
    } finally {
        setLoading(false);
    }
});

function showError(message) {
    if (!errorMsg) return;
    errorMsg.textContent = message;
    errorMsg.style.opacity = '1';
    setTimeout(() => { errorMsg.style.opacity = '0'; }, 4000);
}

function setLoading(isLoading) {
    if (!submitBtn) return;
    submitBtn.disabled = isLoading;
    submitBtn.textContent = isLoading ? 'Verifying...' : 'Execute_Login';
}
