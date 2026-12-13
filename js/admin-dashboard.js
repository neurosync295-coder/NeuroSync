import { supabase } from './supabase.js';
import { validate, firstError, getFriendlyErrorMessage } from '/js/input-validator.js';
import { escapeHtml, isSafeSupabaseUrl, normalizeClassGrade, normalizeSupabaseStorageUrl, debounce, showBrutalistToast, CLASS_PATH_MAP, reorganizeMaterialStorage, resolveVaultFolder, FOLDER_TO_MATERIAL_TYPE } from '/js/utils.js';
import { registerRealtimeChannel } from '/js/auth-guard.js';

// Safe error formatter with fallback so error paths can never crash (#68)
function safeErrorMessage(err, fallback = 'Action Failed.') {
    try {
        const fn = typeof getFriendlyErrorMessage === 'function'
            ? getFriendlyErrorMessage
            : (window.getFriendlyErrorMessage || ((e, fb) => fb || e?.message || 'Error'));
        return fn(err, fallback);
    } catch {
        return fallback;
    }
}

// Non-blocking toast notification for admin dashboard (#43)
function showAdminToast(message, type = 'info') {
    showBrutalistToast(message, type, 4500);
}

// UUID v4 format guard — rejects anything that isn't a standard Supabase UUID
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function isValidUuid(id) {
    return typeof id === 'string' && UUID_RE.test(id);
}

const MATERIALS_PAGE_SIZE = 50;
const CATEGORY_NAME_RE = /^[a-zA-Z0-9\s\-&()]{2,50}$/;

// --- Global State ---
let pendingMaterials = [];
let allFeedbacks = [];
let activeTab = 'materials';
let currentProcessingId = null;
let currentAdminId = null;
let materialsPage = 0;
let materialsTotalCount = 0;
let adminRealtimeChannel = null;
let pendingCategoryTarget = null;

// --- Initialization ---
document.addEventListener('DOMContentLoaded', async () => {
    // 1. Verify Supabase session (#7)
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        window.location.href = 'admin-login.html';
        return;
    }

    // 2. Verify admin role in database (#7)
    const { data: profile, error } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', session.user.id)
        .single();

    if (error || profile?.role !== 'Admin') {
        window.location.href = 'admin-login.html?error=unauthorized';
        return;
    }

    currentAdminId = session.user.id;
    // 3. Only then proceed
    loadMaterials(0);
    loadFeedbacks();
    setupFilters();
    setupPaginationControls();
    setupInlineCategoryControls();
    setupTableListeners();
    setupUiActionListeners();
    setupRealtime();
});

function setupUiActionListeners() {
    document.getElementById('admin-logout-btn')?.addEventListener('click', () => window.adminLogout());
    document.getElementById('tab-materials')?.addEventListener('click', () => window.switchTab('materials'));
    document.getElementById('tab-feedback')?.addEventListener('click', () => window.switchTab('feedback'));

    document.querySelectorAll('[data-close-modal="approval"]').forEach(el => {
        el.addEventListener('click', () => window.closeModal());
    });
    document.querySelectorAll('[data-close-modal="rejection"]').forEach(el => {
        el.addEventListener('click', () => window.closeRejectionModal());
    });
    document.querySelectorAll('[data-close-modal="edit"]').forEach(el => {
        el.addEventListener('click', () => window.closeEditModal());
    });
    document.querySelectorAll('[data-close-modal="review"]').forEach(el => {
        el.addEventListener('click', () => closeReviewWorkspace());
    });
    document.querySelectorAll('[data-prompt-new]').forEach(el => {
        el.addEventListener('click', () => window.promptNew(el.dataset.promptNew));
    });
    setupReviewWorkspaceListeners();
}

// Logout handler (#1)
window.adminLogout = async () => {
    try {
        await supabase.auth.signOut();
    } finally {
        window.location.href = 'admin-login.html';
    }
};

// --- Real-time Updates (#43, #73) ---
function setupRealtime() {
    if (adminRealtimeChannel) {
        supabase.removeChannel(adminRealtimeChannel);
        adminRealtimeChannel = null;
    }
    adminRealtimeChannel = supabase
        .channel('admin-ops')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'study_materials' }, (payload) => {
            console.log('New Material Received:', payload.new);
            showAdminToast(`NEW SUBMISSION: ${payload.new?.title || 'Untitled'}`, 'info');
            loadMaterials(0);
        })
        .subscribe();
    registerRealtimeChannel(adminRealtimeChannel);
}

// --- Delegated Table Event Listeners ---
function setupTableListeners() {
    document.getElementById('materials-tbody').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;

        const action = btn.dataset.action;
        const id     = btn.dataset.id;
        const url    = btn.dataset.url;
        const title  = btn.dataset.title;

        if (id && !isValidUuid(id)) {
            console.error('Invalid material ID intercepted:', id);
            return;
        }

        switch (action) {
            case 'review':   openReviewWorkspace(id); break;
            case 'preview':  previewMaterial(url); break;
            case 'download': downloadMaterial(url, title); break;
            case 'edit':     showEditModal(id); break;
            case 'approve':  showApprovalModal(id); break;
            case 'reject':   showRejectionModal(id); break;
        }
    });

    document.getElementById('feedback-tbody').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;

        const action = btn.dataset.action;
        const id     = btn.dataset.id;

        if (id && !isValidUuid(id)) {
            console.error('Invalid feedback ID intercepted:', id);
            return;
        }

        if (action === 'resolve') resolveFeedback(id);
    });
}

// --- Navigation ---
window.switchTab = (tab) => {
    activeTab = tab;
    document.querySelectorAll('.tab-btn').forEach(b => {
        b.classList.remove('text-orange-500', 'border-orange-500', 'bg-orange-500/5');
        b.classList.add('text-zinc-500', 'border-transparent');
    });
    const activeBtn = document.getElementById(`tab-${tab}`);
    if (activeBtn) {
        activeBtn.classList.remove('text-zinc-500', 'border-transparent');
        activeBtn.classList.add('text-orange-500', 'border-orange-500', 'bg-orange-500/5');
    }

    document.getElementById('section-materials').classList.add('hidden');
    document.getElementById('section-feedback').classList.add('hidden');
    document.getElementById(`section-${tab}`).classList.remove('hidden');
};

// --- Data Fetching (Paginated #71) ---
async function loadMaterials(page = materialsPage) {
    materialsPage = Math.max(0, page);
    const tbody = document.getElementById('materials-tbody');
    tbody.innerHTML = '<tr><td colspan="7" class="text-center font-mono opacity-50 py-10">RETRIEVING_DATA...</td></tr>';

    const from = materialsPage * MATERIALS_PAGE_SIZE;
    const { data, error, count } = await supabase
        .from('study_materials')
        .select('*', { count: 'estimated' })
        .order('created_at', { ascending: false })
        .range(from, from + MATERIALS_PAGE_SIZE - 1);

    if (error) {
        console.error('Supabase Error:', error);
        tbody.innerHTML = '<tr><td colspan="7" class="text-center text-red-500 py-10">ERROR: DATA_FETCH_FAILED</td></tr>';
        return;
    }

    pendingMaterials = data || [];
    materialsTotalCount = count || pendingMaterials.length;
    updatePaginationControls();
    renderMaterials();
}

function setupPaginationControls() {
    document.getElementById('materials-prev-btn')?.addEventListener('click', () => {
        if (materialsPage > 0) loadMaterials(materialsPage - 1);
    });
    document.getElementById('materials-next-btn')?.addEventListener('click', () => {
        if ((materialsPage + 1) * MATERIALS_PAGE_SIZE < materialsTotalCount) {
            loadMaterials(materialsPage + 1);
        }
    });
}

function updatePaginationControls() {
    const infoEl = document.getElementById('materials-page-info');
    const prevBtn = document.getElementById('materials-prev-btn');
    const nextBtn = document.getElementById('materials-next-btn');
    const totalPages = Math.max(1, Math.ceil(materialsTotalCount / MATERIALS_PAGE_SIZE));

    if (infoEl) infoEl.textContent = `PAGE ${materialsPage + 1} / ${totalPages} (${materialsTotalCount} ITEMS)`;
    if (prevBtn) prevBtn.disabled = materialsPage === 0;
    if (nextBtn) nextBtn.disabled = (materialsPage + 1) * MATERIALS_PAGE_SIZE >= materialsTotalCount;
}

async function loadFeedbacks() {
    const { data, error } = await supabase
        .from('feedback')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

    if (!error) {
        allFeedbacks = data || [];
        renderFeedbacks();
    }
}

// --- Rendering ---
function renderMaterials() {
    const tbody = document.getElementById('materials-tbody');
    const searchTerm = (document.getElementById('search-materials').value || '').toLowerCase();
    const statusFilter = document.getElementById('filter-status').value;

    const filtered = pendingMaterials.filter(m => {
        const matchesSearch = (m.title || '').toLowerCase().includes(searchTerm) || (m.uploader_name || '').toLowerCase().includes(searchTerm);
        const matchesStatus = statusFilter === 'all' || m.status === statusFilter;
        return matchesSearch && matchesStatus;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center font-mono opacity-30 py-10">NO_MATCHING_RECORDS</td></tr>';
        return;
    }

    tbody.innerHTML = filtered.map(m => {
        const aiVerdict = (m.ai_verdict || '').toLowerCase();
        const aiConf = Number.isFinite(m.ai_confidence) ? ` ${m.ai_confidence}%` : '';
        const aiBadgeCls = aiVerdict === 'pass'
            ? 'bg-green-500/10 text-green-400 border-green-500/30'
            : aiVerdict === 'decline'
                ? 'bg-red-500/10 text-red-400 border-red-500/30'
                : aiVerdict === 'needs_review'
                    ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                    : 'bg-zinc-800/80 text-zinc-400 border-zinc-700';
        const aiLabel = aiVerdict ? `${aiVerdict.replace('_', ' ').toUpperCase()}${aiConf}` : 'UNSCANNED';

        return `
        <tr class="hover:bg-white/[0.02]">
            <td class="px-4 py-4 text-sm border-b border-zinc-800/50">
                <div class="font-bold text-white">${escapeHtml(m.subject) || 'UNTITLED_SUB'}</div>
                <div class="text-[11px] text-zinc-500 font-mono">${escapeHtml(m.title)}</div>
            </td>
            <td class="px-4 py-4 text-sm border-b border-zinc-800/50">
                <div class="text-[11px] text-zinc-300 font-bold">${escapeHtml(m.uploader_name) || 'GUEST_USER'}</div>
                <div class="text-[9px] text-zinc-600 font-mono">${escapeHtml(m.uploader_email) || 'SECURE_CHANNEL'}</div>
            </td>
            <td class="px-4 py-4 border-b border-zinc-800/50 text-zinc-500 font-mono text-[10px]">${new Date(m.created_at).toLocaleDateString()}</td>
            <td class="px-4 py-4 border-b border-zinc-800/50">
                <div class="flex flex-wrap gap-1">
                    <span class="px-2 py-0.5 rounded-none text-[9px] font-black uppercase tracking-tighter bg-zinc-800 text-zinc-400">${escapeHtml(m.class_level) || 'N/A'}</span>
                    <span class="px-2 py-0.5 rounded-none text-[9px] font-black uppercase tracking-tighter bg-zinc-800 text-zinc-400">${escapeHtml(m.target_folder || m.material_type || 'Notes')}</span>
                </div>
            </td>
            <td class="px-4 py-4 border-b border-zinc-800/50">
                <span class="px-2 py-0.5 border text-[9px] font-mono uppercase tracking-tighter ${aiBadgeCls}">${escapeHtml(aiLabel)}</span>
            </td>
            <td class="px-4 py-4 border-b border-zinc-800/50">
                <span class="px-2 py-0.5 rounded-none text-[9px] font-black uppercase tracking-tighter ${
                    m.status === 'approved' ? 'bg-green-500/10 text-green-500 border border-green-500/20' :
                    m.status === 'rejected' ? 'bg-red-500/10 text-red-500 border border-red-500/20' :
                    'bg-yellow-500/10 text-yellow-500 border border-yellow-500/20'
                }">${escapeHtml(m.status) || 'pending'}</span>
            </td>
            <td class="px-4 py-4 border-b border-zinc-800/50 text-right">
                <div class="flex justify-end gap-2">
                    <button data-action="review" data-id="${escapeHtml(m.id)}"
                        class="px-3 py-1.5 border border-orange-500/60 bg-orange-500/10 hover:bg-orange-500 text-orange-400 hover:text-black text-[10px] font-mono font-bold uppercase tracking-wider transition-colors" title="Open Split-Screen Review Workspace">
                        Review
                    </button>
                    <button data-action="preview" data-url="${escapeHtml(m.file_url)}"
                        class="p-2 border border-zinc-800 hover:border-blue-500 text-zinc-500 hover:text-blue-500 transition-colors" title="Open PDF in New Tab">
                        <span class="material-symbols-outlined text-sm">visibility</span>
                    </button>
                    <button data-action="edit" data-id="${escapeHtml(m.id)}"
                        class="p-2 border border-zinc-800 hover:border-zinc-400 text-zinc-500 hover:text-white transition-colors" title="Quick Edit Metadata">
                        <span class="material-symbols-outlined text-sm">edit_note</span>
                    </button>
                </div>
            </td>
        </tr>
    `;
    }).join('');
}

function renderFeedbacks() {
    const tbody = document.getElementById('feedback-tbody');
    tbody.innerHTML = allFeedbacks.map(f => `
        <tr class="hover:bg-white/[0.02]">
            <td class="px-4 py-4 text-sm border-b border-zinc-800/50 font-bold text-white">${escapeHtml(f.user_name) || 'Anonymous'}</td>
            <td class="px-4 py-4 border-b border-zinc-800/50 text-[11px] text-zinc-500 font-mono">${escapeHtml(f.user_email) || 'N/A'}</td>
            <td class="px-4 py-4 border-b border-zinc-800/50 text-zinc-300 text-xs">${escapeHtml(f.message)}</td>
            <td class="px-4 py-4 border-b border-zinc-800/50 text-zinc-600 font-mono text-[10px]">${new Date(f.created_at).toLocaleDateString()}</td>
            <td class="px-4 py-4 border-b border-zinc-800/50">
                <span class="px-2 py-0.5 rounded-none text-[9px] font-black uppercase tracking-tighter ${
                    f.status === 'resolved' ? 'bg-green-500/10 text-green-500 border border-green-500/20' : 'bg-yellow-500/10 text-yellow-500 border border-yellow-500/20'
                }">${escapeHtml(f.status) || 'pending'}</span>
            </td>
            <td class="px-4 py-4 border-b border-zinc-800/50 text-right">
                ${f.status !== 'resolved' ? `
                    <button data-action="resolve" data-id="${escapeHtml(f.id)}"
                        class="p-2 border border-zinc-800 hover:border-green-500 text-zinc-500 hover:text-green-500 transition-colors" title="Mark as Resolved">
                        <span class="material-symbols-outlined text-sm">check_circle</span>
                    </button>
                ` : '<span class="text-[9px] text-zinc-600 font-mono uppercase tracking-tighter">RESOLVED</span>'}
            </td>
        </tr>
    `).join('');
}

// --- Material Actions (module-scoped) ---
async function resolveFeedback(id) {
    const feedback = allFeedbacks.find(f => f.id === id);
    if (!feedback) return;

    try {
        const { error: updateError } = await supabase
            .from('feedback')
            .update({ status: 'resolved' })
            .eq('id', id);

        if (updateError) throw updateError;

        if (feedback.user_id) {
            await supabase.from('notifications').insert([{
                user_id: feedback.user_id,
                message: `Your feedback regarding "${(feedback.message || '').substring(0, 20)}..." has been resolved by the admin.`,
                type: 'feedback_resolved',
                data: { feedback_id: id }
            }]);
        }

        showAdminToast('Feedback marked as RESOLVED. User notified.', 'success');
        loadFeedbacks();
    } catch (err) {
        console.error(err);
        showAdminToast(safeErrorMessage(err, 'Action Failed.'), 'error');
    }
}

function previewMaterial(url) {
    const safeUrl = normalizeSupabaseStorageUrl(url);
    if (!isSafeSupabaseUrl(safeUrl)) {
        showAdminToast('Blocked unsafe material preview URL.', 'error');
        return;
    }
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
}

function downloadMaterial(url, filename) {
    const safeUrl = normalizeSupabaseStorageUrl(url);
    if (!isSafeSupabaseUrl(safeUrl)) {
        showAdminToast('Blocked unsafe material download URL.', 'error');
        return;
    }
    const a = document.createElement('a');
    a.href = safeUrl;
    a.download = filename || 'document.pdf';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

function showEditModal(id) {
    currentProcessingId = id;
    const m = pendingMaterials.find(m => m.id === id);
    if (!m) return;

    document.getElementById('edit-material-id').textContent = `ID: ${m.id}`;
    document.getElementById('edit-title').value = m.title || '';
    document.getElementById('edit-description').value = m.description || '';
    document.getElementById('edit-class').value = normalizeClassGrade(m.class_level || '');
    document.getElementById('edit-subject').value = m.subject || '';
    document.getElementById('edit-type').value = m.material_type || 'Notes';

    document.getElementById('edit-modal').classList.add('active');
}

window.closeEditModal = () => {
    document.getElementById('edit-modal').classList.remove('active');
};

document.getElementById('edit-metadata-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentProcessingId) return;

    const updates = {
        title: document.getElementById('edit-title').value.trim(),
        description: document.getElementById('edit-description').value.trim(),
        class_level: normalizeClassGrade(document.getElementById('edit-class').value),
        subject: document.getElementById('edit-subject').value.trim(),
        material_type: document.getElementById('edit-type').value
    };

    const vResult = validate('ADMIN_EDIT', {
        title: updates.title,
        description: updates.description,
        classLevel: updates.class_level,
        subject: updates.subject,
        materialType: updates.material_type,
    });
    if (!vResult.valid) {
        showAdminToast(firstError(vResult), 'error');
        return;
    }

    try {
        const { error } = await supabase
            .from('study_materials')
            .update(updates)
            .eq('id', currentProcessingId);

        if (error) throw error;

        closeEditModal();
        loadMaterials();
        showAdminToast('Registry Updated Successfully.', 'success');
    } catch (err) {
        console.error(err);
        showAdminToast(safeErrorMessage(err, 'Update Failed.'), 'error');
    }
});

function showApprovalModal(id) {
    currentProcessingId = id;
    const m = pendingMaterials.find(m => m.id === id);
    if (!m) return;

    const valClass = normalizeClassGrade(m.class_level || '');

    const classSelect = document.getElementById('modal-class');
    classSelect.innerHTML = `<option value="Class 9">Class 9</option>
                             <option value="Class 10">Class 10</option>
                             <option value="Class 11">Class 11</option>
                             <option value="Class 12">Class 12</option>`;
    if (valClass && CLASS_PATH_MAP[valClass]) {
        classSelect.value = valClass;
    }

    const subSelect = document.getElementById('modal-subject');
    subSelect.innerHTML = `<option value="Mathematics">Mathematics</option>
                           <option value="Science">Science</option>
                           <option value="English">English</option>
                           <option value="Hindi">Hindi</option>`;
    if (m.subject) {
        const existingOpt = Array.from(subSelect.options).find(o => o.value === m.subject);
        if (existingOpt) {
            existingOpt.selected = true;
        } else {
            const defaultSubOpt = document.createElement('option');
            defaultSubOpt.value = m.subject;
            defaultSubOpt.textContent = m.subject;
            defaultSubOpt.selected = true;
            subSelect.prepend(defaultSubOpt);
        }
    }

    document.getElementById('inline-category-panel')?.classList.add('hidden');
    document.getElementById('approval-modal').classList.add('active');
}

window.closeModal = () => {
    document.getElementById('inline-category-panel')?.classList.add('hidden');
    document.getElementById('approval-modal').classList.remove('active');
};

async function reorganizeStorage(material, classLevel, subject, type) {
    return reorganizeMaterialStorage(material, classLevel, subject, type);
}

// Handle Approval Form
document.getElementById('approval-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentProcessingId) return;

    const classLevel = normalizeClassGrade(document.getElementById('modal-class').value);
    const subject = document.getElementById('modal-subject').value.trim();
    const type = document.getElementById('modal-type').value.trim();

    const material = pendingMaterials.find(m => m.id === currentProcessingId);
    if (!material) return;

    try {
        const { newPath, publicUrl, vaultFolder, materialType } = await reorganizeStorage(material, classLevel, subject, type);
        const nowIso = new Date().toISOString();

        const { error: updateError } = await supabase
            .from('study_materials')
            .update({
                status: 'approved',
                approval_status: 'approved',
                approved_at: nowIso,
                reviewed_by: currentAdminId,
                reviewed_at: nowIso,
                rejection_reason: null,
                class_level: classLevel,
                subject: subject,
                material_type: materialType,
                target_folder: vaultFolder,
                file_path: newPath,
                file_url: publicUrl
            })
            .eq('id', currentProcessingId);

        if (updateError) throw updateError;

        const notificationMsg = `Your submitted PDF "${material.title}" has been approved and added to the Study Library.`;
        const { error: notifError } = await supabase.from('notifications').insert([{
            user_id: material.uploader_id,
            message: notificationMsg,
            type: 'approval',
            data: { material_id: material.id }
        }]);

        if (notifError) console.warn('[Notifications] Approval alert failed:', notifError);

        try {
            const { error: xpError } = await supabase.rpc('admin_award_points', {
                target_user_id: material.uploader_id,
                xp_amount: 10
            });
            if (xpError) throw xpError;
        } catch (rErr) {
            console.warn('[Rewards] XP sync failed:', rErr);
        }

        closeModal();
        loadMaterials();
        showAdminToast('Material SYNCED to Hive. User notified.', 'success');
    } catch (err) {
        console.error(err);
        showAdminToast(safeErrorMessage(err, 'Approval Workflow Failure.'), 'error');
    }
});

// Rejection Logic (#69 — always close modal in finally)
function showRejectionModal(id) {
    currentProcessingId = id;
    document.getElementById('rejection-modal').classList.add('active');
}

window.closeRejectionModal = () => {
    document.getElementById('rejection-modal').classList.remove('active');
};

document.getElementById('confirm-reject-btn').addEventListener('click', async () => {
    if (!currentProcessingId) return;

    const material = pendingMaterials.find(m => m.id === currentProcessingId);
    if (!material) {
        closeRejectionModal();
        return;
    }

    try {
        const { error: updateError } = await supabase
            .from('study_materials')
            .update({ status: 'rejected' })
            .eq('id', currentProcessingId);

        if (updateError) throw updateError;

        const notificationMsg = `Your submitted PDF "${material.title}" has been rejected by the admin.`;
        const { error: notifError } = await supabase.from('notifications').insert([{
            user_id: material.uploader_id,
            message: notificationMsg,
            type: 'rejection'
        }]);

        if (notifError) console.warn('[Notifications] Rejection alert failed:', notifError);

        loadMaterials();
        showAdminToast('Material REJECTED. User notified.', 'info');
    } catch (err) {
        console.error(err);
        showAdminToast(safeErrorMessage(err, 'Rejection Failed.'), 'error');
    } finally {
        closeRejectionModal();
    }
});

// --- Inline Category Addition (#9 — replaces browser prompt()) ---
function setupInlineCategoryControls() {
    const panel = document.getElementById('inline-category-panel');
    const input = document.getElementById('inline-category-input');
    const errEl = document.getElementById('inline-category-error');
    const saveBtn = document.getElementById('inline-category-save');
    const cancelBtn = document.getElementById('inline-category-cancel');

    if (!panel || !input || !saveBtn || !cancelBtn) return;

    cancelBtn.addEventListener('click', () => {
        panel.classList.add('hidden');
        errEl.classList.add('hidden');
        input.value = '';
        pendingCategoryTarget = null;
    });

    saveBtn.addEventListener('click', () => {
        if (!pendingCategoryTarget) return;
        const raw = input.value.trim();

        if (!CATEGORY_NAME_RE.test(raw)) {
            errEl.textContent = 'Category name must be 2-50 characters using letters, numbers, spaces, hyphens, and brackets only.';
            errEl.classList.remove('hidden');
            return;
        }

        let finalValue = raw;
        if (pendingCategoryTarget === 'class') {
            finalValue = normalizeClassGrade(raw);
            if (!CLASS_PATH_MAP[finalValue]) {
                errEl.textContent = 'Class must be Class 9, Class 10, Class 11, or Class 12.';
                errEl.classList.remove('hidden');
                return;
            }
        }

        const select = document.getElementById(`modal-${pendingCategoryTarget}`);
        if (select) {
            const existing = Array.from(select.options).find(o => o.value === finalValue);
            if (existing) {
                existing.selected = true;
            } else {
                const opt = document.createElement('option');
                opt.value = finalValue;
                opt.textContent = finalValue;
                opt.selected = true;
                select.appendChild(opt);
            }
        }

        panel.classList.add('hidden');
        errEl.classList.add('hidden');
        input.value = '';
        pendingCategoryTarget = null;
    });
}

window.promptNew = (category) => {
    pendingCategoryTarget = category;
    const panel = document.getElementById('inline-category-panel');
    const label = document.getElementById('inline-category-label');
    const input = document.getElementById('inline-category-input');
    const errEl = document.getElementById('inline-category-error');

    if (!panel || !input) return;
    if (label) label.textContent = `Add New ${category}`;
    errEl?.classList.add('hidden');
    input.value = '';
    panel.classList.remove('hidden');
    input.focus();
};

function setupFilters() {
    const debouncedRender = debounce(renderMaterials, 300); // Debounced search (#72)
    document.getElementById('search-materials').addEventListener('input', debouncedRender);
    document.getElementById('filter-status').addEventListener('change', renderMaterials);
}

// --- Split-Screen PDF & Gemini AI Review Workspace ---
function closeReviewWorkspace() {
    const modal = document.getElementById('review-workspace-modal');
    const frame = document.getElementById('review-pdf-frame');
    if (modal) modal.classList.remove('active');
    if (frame) frame.src = 'about:blank';
    document.getElementById('review-decline-panel')?.classList.add('hidden');
}

function renderReviewAiReport(m) {
    const badgeEl = document.getElementById('review-ai-badge');
    const summaryEl = document.getElementById('review-ai-summary');
    const checksEl = document.getElementById('review-ai-checks');
    const issuesEl = document.getElementById('review-ai-issues');
    if (!badgeEl || !summaryEl || !checksEl || !issuesEl) return;

    const verdict = (m?.ai_verdict || '').toLowerCase();
    const conf = Number.isFinite(m?.ai_confidence) ? ` · ${m.ai_confidence}%` : '';

    if (verdict === 'pass') {
        badgeEl.textContent = `AI PASS${conf}`;
        badgeEl.className = 'px-2 py-0.5 border border-green-500/40 bg-green-500/10 text-green-300 text-[9px] font-mono uppercase font-bold';
    } else if (verdict === 'decline') {
        badgeEl.textContent = `AI DECLINE${conf}`;
        badgeEl.className = 'px-2 py-0.5 border border-red-500/40 bg-red-500/10 text-red-300 text-[9px] font-mono uppercase font-bold';
    } else if (verdict === 'needs_review') {
        badgeEl.textContent = `NEEDS REVIEW${conf}`;
        badgeEl.className = 'px-2 py-0.5 border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[9px] font-mono uppercase font-bold';
    } else {
        badgeEl.textContent = verdict ? verdict.toUpperCase() : 'UNSCANNED';
        badgeEl.className = 'px-2 py-0.5 border border-zinc-700 bg-zinc-800 text-zinc-400 text-[9px] font-mono uppercase font-bold';
    }

    summaryEl.textContent = m?.ai_summary || 'No Gemini audit recorded yet. Click "Run AI Audit" to verify PDF accuracy and metadata.';

    const report = m?.ai_report || {};
    const checkPairs = [
        ['Metadata Match', report.metadata_match],
        ['Factual Accuracy', report.factual_accuracy],
        ['Safe Content', report.safety_ok],
        ['Readable PDF', report.is_readable],
    ];
    checksEl.innerHTML = '';
    if (m?.ai_report) {
        checkPairs.forEach(([label, ok]) => {
            const span = document.createElement('span');
            span.className = ok === true
                ? 'px-2 py-0.5 border border-green-500/30 bg-green-500/10 text-green-300 text-[9px] font-mono'
                : 'px-2 py-0.5 border border-red-500/30 bg-red-500/10 text-red-300 text-[9px] font-mono';
            span.textContent = `${ok === true ? '✓' : '✕'} ${label}`;
            checksEl.appendChild(span);
        });
    }

    const issues = Array.isArray(report.flagged_issues) ? report.flagged_issues : [];
    issuesEl.innerHTML = '';
    if (issues.length > 0) {
        issues.forEach(issue => {
            const li = document.createElement('li');
            li.textContent = `• ${issue}`;
            issuesEl.appendChild(li);
        });
        issuesEl.classList.remove('hidden');
    } else {
        issuesEl.classList.add('hidden');
    }
}

function openReviewWorkspace(id) {
    const m = pendingMaterials.find(item => item.id === id);
    if (!m) return;

    currentProcessingId = id;
    document.getElementById('review-header-title').textContent = m.title || 'Material Review';
    const sizeKB = m.file_size_bytes ? `${(m.file_size_bytes / 1024).toFixed(1)} KB` : 'Unknown size';
    document.getElementById('review-header-meta').textContent =
        `${m.uploader_name || 'Student'} (${m.uploader_email || 'N/A'}) // ${sizeKB} // ${m.file_path || 'No file'}`;

    const frame = document.getElementById('review-pdf-frame');
    const unavailable = document.getElementById('review-pdf-unavailable');
    const externalLink = document.getElementById('review-open-external');

    if (m.file_url && isSafeSupabaseUrl(m.file_url) && m.status !== 'rejected') {
        if (frame) frame.src = m.file_url;
        unavailable?.classList.add('hidden');
        if (externalLink) {
            externalLink.href = m.file_url;
            externalLink.classList.remove('hidden');
        }
    } else {
        if (frame) frame.src = 'about:blank';
        unavailable?.classList.remove('hidden');
        externalLink?.classList.add('hidden');
    }

    document.getElementById('review-title').value = m.title || '';
    document.getElementById('review-chapter').value = m.chapter_name || '';
    document.getElementById('review-description').value = m.description || '';
    document.getElementById('review-class').value = normalizeClassGrade(m.class_level || 'Class 10') || 'Class 10';
    document.getElementById('review-subject').value = m.subject || 'Mathematics';
    document.getElementById('review-folder').value = resolveVaultFolder(m.target_folder || m.ai_report?.recommended_folder || m.material_type);

    document.getElementById('review-verify-match').checked = false;
    document.getElementById('review-verify-accuracy').checked = false;
    document.getElementById('review-decline-panel')?.classList.add('hidden');
    document.getElementById('review-decline-note').value = '';

    renderReviewAiReport(m);
    document.getElementById('review-workspace-modal')?.classList.add('active');
}

function setupReviewWorkspaceListeners() {
    const runAiBtn = document.getElementById('review-run-ai-btn');
    const decisionForm = document.getElementById('review-decision-form');
    const declineToggle = document.getElementById('review-decline-toggle-btn');
    const declineCancel = document.getElementById('review-decline-cancel-btn');
    const declineConfirm = document.getElementById('review-confirm-decline-btn');
    const declinePanel = document.getElementById('review-decline-panel');

    runAiBtn?.addEventListener('click', async () => {
        if (!currentProcessingId) return;
        runAiBtn.disabled = true;
        runAiBtn.textContent = 'Scanning PDF...';
        try {
            const { data, error } = await supabase.functions.invoke('review-material', {
                body: { materialId: currentProcessingId, mode: 'audit' }
            });
            if (error || !data?.success) {
                throw new Error(error?.message || data?.error || 'AI audit failed.');
            }
            const item = pendingMaterials.find(m => m.id === currentProcessingId);
            if (item) {
                item.ai_verdict = data.ai_verdict;
                item.ai_confidence = data.ai_confidence;
                item.ai_summary = data.ai_summary;
                item.ai_report = data.ai_report;
                if (data.ai_report?.recommended_folder) {
                    item.target_folder = data.ai_report.recommended_folder;
                    document.getElementById('review-folder').value = resolveVaultFolder(data.ai_report.recommended_folder);
                }
                renderReviewAiReport(item);
            }
            renderMaterials();
            showAdminToast('Gemini AI audit updated.', 'success');
        } catch (err) {
            showAdminToast(safeErrorMessage(err, 'Gemini AI audit failed.'), 'error');
        } finally {
            runAiBtn.disabled = false;
            runAiBtn.textContent = 'Run AI Audit';
        }
    });

    declineToggle?.addEventListener('click', () => {
        declinePanel?.classList.toggle('hidden');
    });
    declineCancel?.addEventListener('click', () => {
        declinePanel?.classList.add('hidden');
    });

    decisionForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!currentProcessingId) return;

        const matchChecked = document.getElementById('review-verify-match')?.checked;
        const accChecked = document.getElementById('review-verify-accuracy')?.checked;
        if (!matchChecked || !accChecked) {
            showAdminToast('Check both verification boxes before publishing to the Vault.', 'error');
            return;
        }

        const material = pendingMaterials.find(m => m.id === currentProcessingId);
        if (!material) return;

        const editedTitle = document.getElementById('review-title').value.trim();
        const editedChapter = document.getElementById('review-chapter').value.trim();
        const editedDesc = document.getElementById('review-description').value.trim();
        const classLevel = normalizeClassGrade(document.getElementById('review-class').value);
        const subject = document.getElementById('review-subject').value.trim();
        const targetFolder = resolveVaultFolder(document.getElementById('review-folder').value);

        if (!CATEGORY_NAME_RE.test(subject)) {
            showAdminToast('Subject must be 2-50 characters (letters, numbers, spaces, hyphens, brackets).', 'error');
            return;
        }

        const passBtn = document.getElementById('review-pass-btn');
        if (passBtn) passBtn.disabled = true;

        try {
            const materialForMove = { ...material, title: editedTitle || material.title };
            const { newPath, publicUrl, vaultFolder, materialType } = await reorganizeStorage(
                materialForMove,
                classLevel,
                subject,
                targetFolder
            );
            const nowIso = new Date().toISOString();

            const { error: updateErr } = await supabase
                .from('study_materials')
                .update({
                    title: editedTitle || material.title,
                    chapter_name: editedChapter || null,
                    description: editedDesc || null,
                    class_level: classLevel,
                    subject,
                    material_type: materialType,
                    target_folder: vaultFolder,
                    status: 'approved',
                    approval_status: 'approved',
                    approved_at: nowIso,
                    reviewed_by: currentAdminId,
                    reviewed_at: nowIso,
                    rejection_reason: null,
                    file_path: newPath,
                    file_url: publicUrl
                })
                .eq('id', currentProcessingId);

            if (updateErr) throw updateErr;

            await supabase.from('notifications').insert([{
                user_id: material.uploader_id,
                message: `Your submitted PDF "${editedTitle || material.title}" passed Admin verification and is now live in ${vaultFolder}.`,
                type: 'approval',
                data: { material_id: material.id }
            }]);

            if (material.status !== 'approved') {
                try {
                    await supabase.rpc('admin_award_points', {
                        target_user_id: material.uploader_id,
                        xp_amount: 10
                    });
                } catch (xpErr) {
                    console.warn('[Rewards] XP sync skipped:', xpErr);
                }
            }

            closeReviewWorkspace();
            loadMaterials();
            showAdminToast(`Published to ${classLevel} / ${vaultFolder}. Student notified.`, 'success');
        } catch (err) {
            showAdminToast(safeErrorMessage(err, 'Failed to publish material.'), 'error');
        } finally {
            if (passBtn) passBtn.disabled = false;
        }
    });

    declineConfirm?.addEventListener('click', async () => {
        if (!currentProcessingId) return;
        const material = pendingMaterials.find(m => m.id === currentProcessingId);
        if (!material) return;

        const preset = document.getElementById('review-decline-preset')?.value || '';
        const customNote = document.getElementById('review-decline-note')?.value.trim() || '';
        const reason = preset === 'Custom'
            ? (customNote || 'Declined by Admin moderation.')
            : (customNote ? `${preset} — ${customNote}` : preset);

        declineConfirm.disabled = true;
        try {
            const { error: updateErr } = await supabase
                .from('study_materials')
                .update({
                    status: 'rejected',
                    approval_status: 'rejected',
                    rejection_reason: reason.slice(0, 500),
                    reviewed_by: currentAdminId,
                    reviewed_at: new Date().toISOString()
                })
                .eq('id', currentProcessingId);

            if (updateErr) throw updateErr;

            if (material.file_path) {
                await supabase.storage.from('study-materials').remove([material.file_path]).catch(() => {});
            }

            await supabase.from('notifications').insert([{
                user_id: material.uploader_id,
                message: `Your PDF "${material.title}" was declined: ${reason.slice(0, 180)}`,
                type: 'rejection',
                data: { material_id: material.id }
            }]);

            closeReviewWorkspace();
            loadMaterials();
            showAdminToast('Material declined and temporary PDF removed.', 'info');
        } catch (err) {
            showAdminToast(safeErrorMessage(err, 'Failed to decline submission.'), 'error');
        } finally {
            declineConfirm.disabled = false;
        }
    });
}
