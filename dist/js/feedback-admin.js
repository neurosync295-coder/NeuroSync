import { supabase } from '/js/supabase.js';
import { escapeHtml, showToast } from '/js/utils.js';

let currentStatus = 'all';
const VALID_STATUSES = ['all', 'pending', 'reviewed', 'resolved'];

document.addEventListener('DOMContentLoaded', async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        window.location.href = '/html/admin-login.html';
        return;
    }

    const { data: profile, error } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', session.user.id)
        .single();

    if (error || profile?.role !== 'Admin') {
        window.location.href = '/html/admin-login.html?error=unauthorized';
        return;
    }

    document.getElementById('feedback-admin-main')?.classList.remove('hidden');
    setupFilterListeners();
    setupFeedbackActions();
    loadFeedbackData();
});

supabase.auth.onAuthStateChange((event, session) => {
    if (!session && event === 'SIGNED_OUT') {
        window.location.href = '/html/admin-login.html';
    }
});

function setupFilterListeners() {
    document.querySelectorAll('.status-btn[data-status]').forEach(btn => {
        btn.addEventListener('click', () => {
            const status = btn.dataset.status;
            if (!VALID_STATUSES.includes(status)) return;
            currentStatus = status;

            document.querySelectorAll('.status-btn').forEach(other => {
                other.classList.remove('bg-accent', 'text-primary');
                other.classList.add('text-muted');
            });
            btn.classList.add('bg-accent', 'text-primary');
            btn.classList.remove('text-muted');
            loadFeedbackData();
        });
    });
}

function setupFeedbackActions() {
    const container = document.getElementById('feedback-container');
    if (!container) return;

    container.addEventListener('click', async (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;

        const action = btn.dataset.action;
        const feedbackId = btn.dataset.id;
        if (!feedbackId) return;

        if (action === 'reviewed' || action === 'resolved') {
            await updateStatus(feedbackId, action);
        } else if (action === 'delete') {
            if (btn.dataset.confirmed !== 'true') {
                btn.dataset.confirmed = 'true';
                btn.textContent = 'Confirm Delete?';
                setTimeout(() => {
                    if (btn.isConnected) {
                        btn.dataset.confirmed = 'false';
                        btn.textContent = 'Delete';
                    }
                }, 3000);
                return;
            }
            await deleteRecord(feedbackId);
        }
    });
}

async function loadFeedbackData() {
    try {
        showLoadingSpinner('#feedback-container');

        let query = supabase
            .from('feedback')
            .select('*');

        if (currentStatus !== 'all') {
            query = query.eq('status', currentStatus);
        }

        const { data, error } = await query.order('created_at', { ascending: false });
        if (error) throw error;

        displayFeedbacks(data || []);
    } catch (error) {
        console.error('Error loading feedback:', error);
        showToast('Error loading feedback data', 'error');
    }
}

function displayFeedbacks(feedbacks) {
    const container = document.getElementById('feedback-container');
    if (!container) return;
    container.innerHTML = '';

    if (feedbacks.length === 0) {
        container.innerHTML = `
            <div class="text-center py-12">
                <span class="material-symbols-outlined text-6xl text-secondary mb-4">feedback</span>
                <h3 class="text-xl font-bold text-primary mb-2">No Feedback Found</h3>
                <p class="text-secondary">No feedback submissions match the current filter.</p>
            </div>
        `;
        return;
    }

    feedbacks.forEach(feedback => {
        container.appendChild(createFeedbackCard(feedback));
    });
}

function createFeedbackCard(feedback) {
    const card = document.createElement('div');
    card.className = 'bg-secondary/50 backdrop-blur-sm border border-primary rounded-xl p-6 mb-4';

    const date = feedback.created_at ? new Date(feedback.created_at).toLocaleDateString() : 'Unknown Date';
    const ratingVal = Math.max(0, Math.min(5, Number(feedback.rating) || 0));
    const stars = '★'.repeat(ratingVal) + '☆'.repeat(5 - ratingVal);
    const status = String(feedback.status || 'pending');
    const statusClass = status === 'pending'
        ? 'bg-yellow-500/20 text-yellow-400'
        : status === 'reviewed'
            ? 'bg-blue-500/20 text-blue-400'
            : status === 'resolved'
                ? 'bg-green-500/20 text-green-400'
                : 'bg-gray-500/20 text-gray-400';

    const safeId = escapeHtml(feedback.id);

    card.innerHTML = `
        <div class="flex items-start justify-between mb-4">
            <div class="flex-1">
                <h3 class="text-xl font-bold text-primary mb-2">${escapeHtml(feedback.feedback_type || feedback.category || 'General')}</h3>
                <div class="flex items-center gap-4 text-sm text-secondary mb-2">
                    <span>${escapeHtml(feedback.user_name || 'Anonymous')}</span>
                    <span>•</span>
                    <span>${escapeHtml(feedback.user_email || 'No email')}</span>
                    <span>•</span>
                    <span>${escapeHtml(feedback.user_class || 'No class')}</span>
                    <span>•</span>
                    <span>${escapeHtml(feedback.user_role || 'Student')}</span>
                </div>
                <p class="text-sm text-secondary">${escapeHtml(date)}</p>
            </div>
            <div class="flex flex-col items-end gap-2">
                <div class="text-yellow-400 text-lg">${stars}</div>
                <span class="px-2 py-1 rounded-full text-xs font-medium ${statusClass}">
                    ${escapeHtml(status)}
                </span>
            </div>
        </div>

        <div class="bg-tertiary/50 rounded-lg p-4 mb-4">
            <p class="text-white/80 whitespace-pre-wrap break-words">${escapeHtml(feedback.message || '')}</p>
        </div>

        <div class="flex gap-2">
            <button type="button" data-action="reviewed" data-id="${safeId}"
                    class="px-3 py-1 bg-blue-500 hover:bg-blue-600 text-white rounded-lg text-sm transition-colors">
                Mark Reviewed
            </button>
            <button type="button" data-action="resolved" data-id="${safeId}"
                    class="px-3 py-1 bg-green-500 hover:bg-green-600 text-white rounded-lg text-sm transition-colors">
                Mark Resolved
            </button>
            <button type="button" data-action="delete" data-id="${safeId}"
                    class="px-3 py-1 bg-red-500 hover:bg-red-600 text-white rounded-lg text-sm transition-colors">
                Delete
            </button>
        </div>
    `;

    return card;
}

async function updateStatus(feedbackId, status) {
    try {
        const { error } = await supabase
            .from('feedback')
            .update({ status })
            .eq('id', feedbackId);

        if (error) throw error;
        showToast(`Feedback marked as ${status}`, 'success');
        loadFeedbackData();
    } catch (error) {
        console.error('Error updating feedback status:', error);
        showToast('Error updating feedback status', 'error');
    }
}

async function deleteRecord(feedbackId) {
    try {
        const { error } = await supabase
            .from('feedback')
            .delete()
            .eq('id', feedbackId);

        if (error) throw error;
        showToast('Feedback deleted successfully', 'success');
        loadFeedbackData();
    } catch (error) {
        console.error('Error deleting feedback:', error);
        showToast('Error deleting feedback', 'error');
    }
}

function showLoadingSpinner(selector) {
    const container = document.querySelector(selector);
    if (!container) return;
    container.innerHTML = `
        <div class="flex items-center justify-center py-12">
            <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-accent"></div>
            <span class="ml-3 text-secondary">Loading...</span>
        </div>
    `;
}
