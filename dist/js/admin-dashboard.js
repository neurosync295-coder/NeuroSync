import { supabase } from './supabase.js';
import { validate, firstError, getFriendlyErrorMessage } from '/js/input-validator.js';
import { escapeHtml, normalizeClassGrade, debounce, showBrutalistToast } from '/js/utils.js';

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

// Canonical class storage folder whitelist (#42)
const CLASS_PATH_MAP = {
    'Class 9': '9th',
    'Class 10': '10th',
    'Class 11': '11th',
    'Class 12': '12th'
};

function getClassStoragePath(classLevel) {
    const canonical = normalizeClassGrade(classLevel);
    const mapped = CLASS_PATH_MAP[canonical];
    if (!mapped) {
        throw new Error(`Invalid class level for storage: ${classLevel}`);
    }
    return mapped;
}

const MATERIALS_PAGE_SIZE = 50;
const CATEGORY_NAME_RE = /^[a-zA-Z0-9\s\-&()]{2,50}$/;

// --- Global State ---
let pendingMaterials = [];
let allFeedbacks = [];
let activeTab = 'materials';
let currentProcessingId = null;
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

    // 3. Only then proceed
    loadMaterials(0);
    loadFeedbacks();
    setupFilters();
    setupPaginationControls();
    setupInlineCategoryControls();
    setupTableListeners();
    setupRealtime();
});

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
    tbody.innerHTML = '<tr><td colspan="6" class="text-center font-mono opacity-50 py-10">RETRIEVING_DATA...</td></tr>';

    const from = materialsPage * MATERIALS_PAGE_SIZE;
    const { data, error, count } = await supabase
        .from('study_materials')
        .select('*', { count: 'estimated' })
        .order('created_at', { ascending: false })
        .range(from, from + MATERIALS_PAGE_SIZE - 1);

    if (error) {
        console.error('Supabase Error:', error);
        tbody.innerHTML = '<tr><td colspan="6" class="text-center text-red-500 py-10">ERROR: DATA_FETCH_FAILED</td></tr>';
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
        tbody.innerHTML = '<tr><td colspan="6" class="text-center font-mono opacity-30 py-10">NO_MATCHING_RECORDS</td></tr>';
        return;
    }

    tbody.innerHTML = filtered.map(m => `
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
                    <span class="px-2 py-0.5 rounded-none text-[9px] font-black uppercase tracking-tighter bg-zinc-800 text-zinc-400">${escapeHtml(m.file_type?.split('/')[1]?.toUpperCase()) || 'RAW'}</span>
                </div>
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
                    <button data-action="preview" data-url="${escapeHtml(m.file_url)}"
                        class="p-2 border border-zinc-800 hover:border-blue-500 text-zinc-500 hover:text-blue-500 transition-colors" title="Preview PDF">
                        <span class="material-symbols-outlined text-sm">visibility</span>
                    </button>
                    <button data-action="download" data-url="${escapeHtml(m.file_url)}" data-title="${escapeHtml(m.title)}"
                        class="p-2 border border-zinc-800 hover:border-zinc-400 text-zinc-500 hover:text-white transition-colors" title="Download PDF">
                        <span class="material-symbols-outlined text-sm">download</span>
                    </button>
                    <button data-action="edit" data-id="${escapeHtml(m.id)}"
                        class="p-2 border border-zinc-800 hover:border-zinc-400 text-zinc-500 hover:text-white transition-colors" title="Edit Metadata">
                        <span class="material-symbols-outlined text-sm">edit_note</span>
                    </button>
                    ${(!m.status || m.status === 'pending') ? `
                        <button data-action="approve" data-id="${escapeHtml(m.id)}"
                            class="p-2 border border-zinc-800 hover:border-green-500 text-zinc-500 hover:text-green-500 transition-colors" title="Approve & Categorize">
                            <span class="material-symbols-outlined text-sm">check</span>
                        </button>
                        <button data-action="reject" data-id="${escapeHtml(m.id)}"
                            class="p-2 border border-zinc-800 hover:border-red-500 text-zinc-500 hover:text-red-500 transition-colors" title="Reject">
                            <span class="material-symbols-outlined text-sm">close</span>
                        </button>
                    ` : `
                        <button data-action="approve" data-id="${escapeHtml(m.id)}"
                            class="p-2 border border-zinc-800 hover:border-orange-500 text-zinc-500 hover:text-orange-500 transition-colors" title="Edit Category">
                            <span class="material-symbols-outlined text-sm">edit</span>
                        </button>
                    `}
                </div>
            </td>
        </tr>
    `).join('');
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
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
}

function downloadMaterial(url, filename) {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'document.pdf';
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
    const oldPath = material.file_path;

    if (!oldPath) {
        throw new Error('REGISTRY_ERROR: No file_path found in the database for this record.');
    }

    const fileExt = (oldPath.split('.').pop() || 'pdf').toLowerCase();
    const safeTitle = (material.title || 'material').replace(/[^a-z0-9]/gi, '_').substring(0, 60);
    const uniqueSuffix = Date.now().toString().slice(-6);
    const storageClass = getClassStoragePath(classLevel); // Canonical whitelist (#42)
    const safeSubject = subject.replace(/[^a-z0-9\s\-&()]/gi, '_');
    const safeType = type.replace(/[^a-z0-9\s\-&()]/gi, '_');
    const newPath = `${storageClass}/${safeSubject}/${safeType}/${safeTitle}_${uniqueSuffix}.${fileExt}`;

    const { data: files, error: listError } = await supabase.storage
        .from('study-materials')
        .list(oldPath.split('/').slice(0, -1).join('/'), {
            search: oldPath.split('/').pop()
        });

    if (listError || !files || files.length === 0) {
        throw new Error(`SOURCE_OBJECT_MISSING: The file at '${oldPath}' was not found in the 'study-materials' bucket.`);
    }

    const { error: moveError } = await supabase.storage
        .from('study-materials')
        .copy(oldPath, newPath);

    if (moveError) {
        if (moveError.message.includes('row-level security')) {
            throw new Error('STORAGE_RLS_VIOLATION: Permission denied on study-materials bucket.');
        }
        throw new Error(`Storage Copy Failed: ${moveError.message}`);
    }

    const { error: removeError } = await supabase.storage.from('study-materials').remove([oldPath]);
    if (removeError) console.warn('CLEANUP_WARNING: Moved file successfully but failed to delete original.', removeError);

    const { data: { publicUrl } } = supabase.storage.from('study-materials').getPublicUrl(newPath);

    return { newPath, publicUrl };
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
        const { newPath, publicUrl } = await reorganizeStorage(material, classLevel, subject, type);

        const { error: updateError } = await supabase
            .from('study_materials')
            .update({
                status: 'approved',
                class_level: classLevel,
                subject: subject,
                material_type: type,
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
            const { updateRewards } = await import('./rewards.js');
            await updateRewards(material.uploader_id, 10);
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
