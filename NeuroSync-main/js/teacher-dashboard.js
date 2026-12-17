import { supabase } from '/js/supabase.js';
import {
    escapeHtml,
    isSafeSupabaseUrl,
    normalizeClassGrade,
    CLASS_PATH_MAP,
    reorganizeMaterialStorage,
    showToast
} from '/js/utils.js';

let userProfile = null;
let pendingMaterialsCache = [];

document.addEventListener('DOMContentLoaded', async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        window.location.href = '/html/auth.html';
        return;
    }

    const authorized = await loadAndVerifyTeacherProfile(session.user);
    if (!authorized) {
        showToast('Access denied. Teacher role required.', 'error');
        setTimeout(() => { window.location.href = '/html/dashboard.html'; }, 1500);
        return;
    }

    document.getElementById('teacher-main')?.classList.remove('hidden');
    setupTeacherListeners();
    await Promise.all([
        loadPendingMaterials(),
        loadApprovedMaterials(),
        loadTeacherStats()
    ]);
});

supabase.auth.onAuthStateChange((event, session) => {
    if (!session && event === 'SIGNED_OUT') {
        window.location.href = '/html/auth.html';
    }
});

async function loadAndVerifyTeacherProfile(user) {
    try {
        const { data, error } = await supabase
            .from('profiles')
            .select('first_name, role')
            .eq('id', user.id)
            .single();

        if (error || !data) return false;
        if (data.role !== 'Teacher' && data.role !== 'Admin') return false;

        userProfile = data;
        const welcomeMsg = document.getElementById('welcome-message');
        if (welcomeMsg) {
            const displayName = data.first_name || user.email?.split('@')[0] || 'Teacher';
            welcomeMsg.textContent = `Welcome, ${displayName}!`;
        }
        return true;
    } catch (error) {
        console.error('Error loading teacher profile:', error);
        return false;
    }
}

function setupTeacherListeners() {
    document.querySelectorAll('[data-nav]').forEach(btn => {
        btn.addEventListener('click', () => {
            window.location.href = btn.dataset.nav;
        });
    });

    document.getElementById('refresh-pending-btn')?.addEventListener('click', () => {
        loadPendingMaterials();
        loadApprovedMaterials();
        loadTeacherStats();
    });

    document.getElementById('pending-materials')?.addEventListener('click', async (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.dataset.action;
        const materialId = btn.dataset.id;
        if (!materialId) return;

        if (action === 'approve') {
            btn.disabled = true;
            await approveMaterial(materialId);
            btn.disabled = false;
        } else if (action === 'open-reject') {
            const box = document.getElementById(`reject-box-${materialId}`);
            box?.classList.remove('hidden');
            box?.querySelector('input')?.focus();
        } else if (action === 'cancel-reject') {
            document.getElementById(`reject-box-${materialId}`)?.classList.add('hidden');
        } else if (action === 'confirm-reject') {
            const input = document.getElementById(`reject-reason-${materialId}`);
            const reason = input?.value.trim() || '';
            if (!reason) {
                showToast('Please enter a reason for rejection.', 'error');
                return;
            }
            await rejectMaterial(materialId, reason);
        }
    });

    document.getElementById('approved-materials')?.addEventListener('click', async (e) => {
        const btn = e.target.closest('button[data-action="revoke"]');
        if (!btn) return;
        const materialId = btn.dataset.id;
        if (!materialId) return;

        if (btn.dataset.confirmed !== 'true') {
            btn.dataset.confirmed = 'true';
            btn.textContent = 'Confirm Revoke?';
            setTimeout(() => {
                if (btn.isConnected) {
                    btn.dataset.confirmed = 'false';
                    btn.textContent = 'Revoke';
                }
            }, 3000);
            return;
        }
        await revokeApproval(materialId);
    });
}

async function loadPendingMaterials() {
    const container = document.getElementById('pending-materials');
    if (!container) return;

    if (userProfile?.role !== 'Admin') {
        container.innerHTML = `
            <div class="text-center py-8 border border-primary/40 rounded-lg p-6">
                <span class="material-symbols-outlined text-4xl text-accent mb-3">shield_person</span>
                <p class="text-primary font-bold mb-1">Admin-Only Vault Verification</p>
                <p class="text-xs text-secondary">Student PDF contributions are audited by Gemini AI and verified by Administrators.</p>
            </div>
        `;
        return;
    }

    try {
        const { data: materials, error } = await supabase
            .from('study_materials')
            .select('*')
            .eq('status', 'pending')
            .order('created_at', { ascending: false });

        if (error) throw error;
        pendingMaterialsCache = materials || [];

        container.innerHTML = '';

        if (pendingMaterialsCache.length === 0) {
            container.innerHTML = `
                <div class="text-center py-8">
                    <span class="material-symbols-outlined text-4xl text-secondary mb-4">check_circle</span>
                    <p class="text-secondary">No pending materials to review.</p>
                </div>
            `;
            return;
        }

        pendingMaterialsCache.forEach(material => {
            container.appendChild(createPendingMaterialCard(material));
        });
    } catch (error) {
        console.error('Error loading pending materials:', error);
    }
}

async function loadApprovedMaterials() {
    try {
        const { data: materials, error } = await supabase
            .from('study_materials')
            .select('*')
            .eq('status', 'approved')
            .order('created_at', { ascending: false })
            .limit(10);

        if (error) throw error;

        const container = document.getElementById('approved-materials');
        if (!container) return;
        container.innerHTML = '';

        (materials || []).forEach(material => {
            container.appendChild(createApprovedMaterialCard(material));
        });
    } catch (error) {
        console.error('Error loading approved materials:', error);
    }
}

async function loadTeacherStats() {
    try {
        const isAdmin = userProfile?.role === 'Admin';
        const [{ count: pendingCount }, { count: approvedCount }, { count: studentCount }] = await Promise.all([
            isAdmin
                ? supabase.from('study_materials').select('*', { count: 'exact', head: true }).eq('status', 'pending')
                : Promise.resolve({ count: 0 }),
            supabase.from('study_materials').select('*', { count: 'exact', head: true }).eq('status', 'approved'),
            supabase.from('public_profiles').select('*', { count: 'exact', head: true }).eq('role', 'Student')
        ]);

        const pCount = document.getElementById('pending-count');
        const aCount = document.getElementById('approved-count');
        const sCount = document.getElementById('total-students');

        if (pCount) pCount.textContent = pendingCount || 0;
        if (aCount) aCount.textContent = approvedCount || 0;
        if (sCount) sCount.textContent = studentCount || 0;
    } catch (error) {
        console.error('Error loading teacher stats:', error);
    }
}

function createPendingMaterialCard(material) {
    const card = document.createElement('div');
    card.className = 'bg-secondary/50 backdrop-blur-sm border border-primary rounded-xl p-6 mb-4';

    const uploadDate = material.created_at ? new Date(material.created_at).toLocaleDateString() : 'Unknown';
    const fileType = material.material_type || material.file_type || 'Document';
    const fileIcon = getFileIcon(fileType || material.subject);
    const safeId = escapeHtml(material.id);
    const previewHtml = isSafeSupabaseUrl(material.file_url)
        ? `<a href="${escapeHtml(material.file_url)}" target="_blank" rel="noopener noreferrer" class="flex-1 translucent-button py-2 rounded-lg text-sm font-medium hover:scale-105 transition-transform flex items-center justify-center">
                <span class="material-symbols-outlined text-sm mr-1">visibility</span>
                Preview
           </a>`
        : `<span class="flex-1 opacity-50 py-2 rounded-lg text-sm font-medium flex items-center justify-center border border-primary">No Preview</span>`;

    card.innerHTML = `
        <div class="flex items-start justify-between mb-4">
            <div class="flex items-center gap-3">
                <span class="text-3xl">${fileIcon}</span>
                <div>
                    <h3 class="text-xl font-bold text-primary">${escapeHtml(material.title || 'Untitled')}</h3>
                    <p class="text-sm text-secondary">${escapeHtml(material.subject || 'General')} • ${escapeHtml(material.class_level || 'Unassigned')} • ${escapeHtml(fileType)}</p>
                </div>
            </div>
            <span class="px-2 py-1 bg-yellow-500/20 text-yellow-400 rounded-full text-xs font-medium">Pending</span>
        </div>

        <p class="text-muted mb-4">${escapeHtml(material.description || 'No description available.')}</p>

        <div class="flex items-center justify-between text-sm text-secondary mb-4">
            <span>Uploader: ${escapeHtml(material.uploader_name || 'Student')}</span>
            <span>${escapeHtml(uploadDate)}</span>
        </div>

        <div class="flex gap-3">
            ${previewHtml}
            <button type="button" data-action="approve" data-id="${safeId}" class="flex-1 bg-green-500 hover:bg-green-600 text-white py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-center">
                <span class="material-symbols-outlined text-sm mr-1">check</span>
                Approve
            </button>
            <button type="button" data-action="open-reject" data-id="${safeId}" class="flex-1 bg-red-500 hover:bg-red-600 text-white py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-center">
                <span class="material-symbols-outlined text-sm mr-1">close</span>
                Reject
            </button>
        </div>

        <div id="reject-box-${safeId}" class="hidden mt-4 pt-3 border-t border-primary/50 space-y-2">
            <input type="text" id="reject-reason-${safeId}" maxlength="250" placeholder="Reason for rejection..."
                class="w-full px-3 py-2 rounded-lg bg-primary/60 border border-primary text-sm text-primary outline-none focus:border-red-400" />
            <div class="flex gap-2 justify-end">
                <button type="button" data-action="cancel-reject" data-id="${safeId}" class="px-3 py-1.5 text-xs rounded border border-primary text-secondary hover:text-primary">Cancel</button>
                <button type="button" data-action="confirm-reject" data-id="${safeId}" class="px-3 py-1.5 text-xs rounded bg-red-600 text-white hover:bg-red-500">Confirm Reject</button>
            </div>
        </div>
    `;

    return card;
}

function createApprovedMaterialCard(material) {
    const card = document.createElement('div');
    card.className = 'bg-secondary/50 backdrop-blur-sm border border-primary rounded-xl p-4 mb-3';

    const uploadDate = material.created_at ? new Date(material.created_at).toLocaleDateString() : 'Unknown';
    const fileType = material.material_type || material.file_type || material.subject;
    const fileIcon = getFileIcon(fileType);

    card.innerHTML = `
        <div class="flex items-center gap-3 mb-2">
            <span class="text-2xl">${fileIcon}</span>
            <div class="flex-1">
                <h4 class="font-bold text-primary">${escapeHtml(material.title || 'Untitled')}</h4>
                <p class="text-sm text-secondary">${escapeHtml(material.subject || 'General')} • ${escapeHtml(material.class_level || 'Unassigned')}</p>
            </div>
            <span class="px-2 py-1 bg-green-500/20 text-green-400 rounded-full text-xs font-medium">Approved</span>
        </div>
        <div class="flex items-center justify-between text-xs text-secondary">
            <span>${escapeHtml(uploadDate)}</span>
            ${userProfile?.role === 'Admin'
                ? `<button type="button" data-action="revoke" data-id="${escapeHtml(material.id)}" class="text-red-400 hover:text-red-300 transition-colors">Revoke</button>`
                : '<span class="text-green-400/70 font-mono uppercase">Verified</span>'}
        </div>
    `;

    return card;
}

function getFileIcon(type) {
    const icons = {
        'Notes': '📝',
        'PYQ': '📋',
        'Practice Paper': '📋',
        'Video': '🎥',
        'QuestionBank': '📚',
        'PDF': '📄',
        'Presentation': '📊'
    };
    return icons[type] || '📄';
}

async function approveMaterial(materialId) {
    const material = pendingMaterialsCache.find(m => m.id === materialId);
    if (!material) return;

    try {
        const canonicalClass = normalizeClassGrade(material.class_level || 'Class 10');
        if (!CLASS_PATH_MAP[canonicalClass]) {
            showToast('Invalid class level on submission; use Admin Dashboard to reassign.', 'error');
            return;
        }

        const subject = (material.subject || 'General').trim();
        const materialType = (material.material_type || 'Notes').trim();

        let updatePayload = {
            status: 'approved',
            class_level: canonicalClass,
            subject,
            material_type: materialType
        };

        if (material.file_path) {
            const { newPath, publicUrl } = await reorganizeMaterialStorage(material, canonicalClass, subject, materialType);
            updatePayload.file_path = newPath;
            updatePayload.file_url = publicUrl;
        }

        const { error: updateError } = await supabase
            .from('study_materials')
            .update(updatePayload)
            .eq('id', materialId);

        if (updateError) throw updateError;

        if (material.uploader_id) {
            await supabase.from('notifications').insert([{
                user_id: material.uploader_id,
                message: `Your submitted material "${material.title}" has been approved and added to the Study Library.`,
                type: 'approval',
                data: { material_id: material.id }
            }]);

            const { error: xpError } = await supabase.rpc('admin_award_points', {
                target_user_id: material.uploader_id,
                xp_amount: 10
            });
            if (xpError) console.warn('[Teacher] XP award failed:', xpError);
        }

        showToast('Material approved and synced to library!', 'success');
        await Promise.all([loadPendingMaterials(), loadApprovedMaterials(), loadTeacherStats()]);
    } catch (error) {
        console.error('Error approving material:', error);
        showToast(error.message || 'Error approving material.', 'error');
    }
}

async function rejectMaterial(materialId, reason) {
    const material = pendingMaterialsCache.find(m => m.id === materialId);

    try {
        const { error } = await supabase
            .from('study_materials')
            .update({ status: 'rejected' })
            .eq('id', materialId);

        if (error) throw error;

        if (material?.uploader_id) {
            await supabase.from('notifications').insert([{
                user_id: material.uploader_id,
                message: `Your submitted material "${material.title}" was rejected: ${reason}`,
                type: 'rejection'
            }]);
        }

        showToast('Material rejected.', 'info');
        await Promise.all([loadPendingMaterials(), loadTeacherStats()]);
    } catch (error) {
        console.error('Error rejecting material:', error);
        showToast('Error rejecting material.', 'error');
    }
}

async function revokeApproval(materialId) {
    try {
        const { error } = await supabase
            .from('study_materials')
            .update({ status: 'pending' })
            .eq('id', materialId);

        if (error) throw error;

        showToast('Approval revoked.', 'info');
        await Promise.all([loadPendingMaterials(), loadApprovedMaterials(), loadTeacherStats()]);
    } catch (error) {
        console.error('Error revoking approval:', error);
        showToast('Error revoking approval.', 'error');
    }
}
