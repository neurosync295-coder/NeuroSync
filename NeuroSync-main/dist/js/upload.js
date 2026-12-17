import { supabase } from './supabase.js';
import { checkRateLimit, checkServerRateLimit } from '/js/rate-limiter.js';
import { validate, validateFile, firstError, getFriendlyErrorMessage, MAX_PDF_SIZE_BYTES } from '/js/input-validator.js';
import { escapeHtml, FOLDER_TO_MATERIAL_TYPE, getSafeStoragePublicUrl, normalizeClassGrade } from '/js/utils.js';

export function initUploadPage() {
    const form = document.getElementById('upload-form');
    const fileInput = document.getElementById('file-upload');
    const dropzoneUi = document.getElementById('dropzone-ui');
    const fileSelectedUi = document.getElementById('file-selected-ui');
    const fileNameDisplay = document.getElementById('fileNameDisplay') || document.getElementById('file-name-display');
    const fileSizeDisplay = document.getElementById('fileSizeDisplay') || document.getElementById('file-size-display');
    const removeFileBtn = document.getElementById('remove-file-btn');

    const submitBtn = document.getElementById('submit-btn');
    const progressContainer = document.getElementById('progress-container');
    const progressBar = document.getElementById('progress-bar');
    const progressPercent = document.getElementById('progress-percent');
    const statusText = document.getElementById('status-text');

    const successScreen = document.getElementById('success-screen');
    const uploadAnotherBtn = document.getElementById('upload-another-btn');

    let selectedFile = null;

    const classSelect = document.getElementById('class_level');
    const streamSelect = document.getElementById('stream');
    const streamContainer = document.getElementById('stream-container');
    const subjectSelect = document.getElementById('subject');
    const subjectContainer = document.getElementById('subject-container');

    const subjectsMap = {
        'Class 9': ['Mathematics', 'Science', 'Social Science', 'English', 'Hindi', 'Information Technology', 'Computer Science', 'Other'],
        'Class 10': ['Mathematics', 'Science', 'Social Science', 'English', 'Hindi', 'Information Technology', 'Computer Science', 'Other'],
        'PCM': ['English', 'Physics', 'Mathematics', 'Maths', 'Chemistry', 'Computer Science', 'Hindi', 'Physical Education', 'Other'],
        'PCB': ['English', 'Physics', 'Chemistry', 'Biology', 'Computer Science', 'Hindi', 'Physical Education', 'Botany', 'Zoology', 'Other'],
        'Commerce': ['Accountancy', 'Business Studies', 'Economics', 'English', 'Applied Mathematics', 'Entrepreneurship', 'Informatics Practices', 'Legal Studies', 'Physical Education', 'Other'],
        'Arts': ['History', 'Political Science', 'Geography', 'Sociology', 'Psychology', 'Economics', 'English', 'Legal Studies', 'Home Science', 'Fine Arts', 'Mass Media Studies', 'Other']
    };

    function updateDropdowns() {
        const classVal = classSelect.value;
        const isClass11or12 = classVal === 'Class 11' || classVal === 'Class 12';

        if (isClass11or12) {
            streamContainer.classList.remove('hidden');
            streamSelect.required = true;
            subjectContainer.classList.remove('col-span-2', 'md:col-span-2');
            subjectContainer.classList.add('col-span-1', 'md:col-span-1');

            const streamVal = streamSelect.value;
            if (streamVal && subjectsMap[streamVal]) {
                populateSubjects(subjectsMap[streamVal]);
            } else {
                populateSubjects([]);
            }
        } else {
            streamContainer.classList.add('hidden');
            streamSelect.required = false;
            streamSelect.value = '';
            subjectContainer.classList.remove('col-span-1', 'md:col-span-1');
            subjectContainer.classList.add('col-span-2', 'md:col-span-2');

            if (classVal && subjectsMap[classVal]) {
                populateSubjects(subjectsMap[classVal]);
            } else {
                populateSubjects([]);
            }
        }
    }

    function populateSubjects(subjects) {
        subjectSelect.innerHTML = '<option value="" class="bg-secondary text-primary" disabled selected>Select Subject</option>';
        subjects.forEach(sub => {
            const opt = document.createElement('option');
            opt.value = sub;
            opt.className = 'bg-secondary text-primary';
            opt.textContent = sub;
            subjectSelect.appendChild(opt);
        });
    }

    if (classSelect && streamSelect && subjectSelect) {
        classSelect.addEventListener('change', updateDropdowns);
        streamSelect.addEventListener('change', updateDropdowns);
    }

    function updateProgress(percent, status) {
        if (progressContainer) progressContainer.classList.remove('hidden');
        if (progressBar) progressBar.style.width = `${percent}%`;
        if (progressPercent) progressPercent.textContent = `${percent}%`;
        if (statusText) statusText.textContent = status;
    }

    // --- Drag and Drop Handlers ---
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        dropzoneUi.addEventListener(eventName, preventDefaults, false);
    });

    function preventDefaults(e) { e.preventDefault(); e.stopPropagation(); }

    ['dragenter', 'dragover'].forEach(eventName => { dropzoneUi.addEventListener(eventName, () => dropzoneUi.classList.add('border-accent', 'bg-accent/5'), false); });
    ['dragleave', 'drop'].forEach(eventName => { dropzoneUi.addEventListener(eventName, () => dropzoneUi.classList.remove('border-accent', 'bg-accent/5'), false); });

    dropzoneUi.addEventListener('drop', (e) => handleFiles(e.dataTransfer.files), false);
    fileInput.addEventListener('change', function () { handleFiles(this.files); });

    async function handleFiles(files) {
        if (files.length === 0) return;
        const file = files[0];
        if (file.type !== 'application/pdf') { alert('Error: PDF ONLY.'); return; }
        if (file.size > MAX_PDF_SIZE_BYTES) {
            alert(`Error: File must be under ${MAX_PDF_SIZE_BYTES / (1024 * 1024)}MB.`);
            return;
        }
        try {
            const hdr = new Uint8Array(await file.slice(0, 5).arrayBuffer());
            const isPdf = hdr.length >= 5 && hdr[0] === 0x25 && hdr[1] === 0x50 && hdr[2] === 0x44 && hdr[3] === 0x46 && hdr[4] === 0x2D;
            if (!isPdf) {
                alert('Error: File does not appear to be a valid PDF document.');
                return;
            }
        } catch {
            alert('Error: Could not read selected PDF.');
            return;
        }

        selectedFile = file;
        dropzoneUi.classList.add('hidden');
        fileSelectedUi.classList.remove('hidden');
        fileNameDisplay.textContent = file.name;
        fileSizeDisplay.textContent = (file.size / 1024).toFixed(1) + ' KB';
    }

    removeFileBtn.addEventListener('click', () => {
        selectedFile = null;
        fileInput.value = '';
        fileSelectedUi.classList.add('hidden');
        dropzoneUi.classList.remove('hidden');
    });

    // --- Form Submission ---
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!selectedFile) return;

        // 0. Session Check before rate limiting (fixes undefined user ReferenceError)
        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;
        if (!user) {
            statusText.textContent = 'Connection Lost. Please re-authenticate.';
            statusText.classList.remove('hidden');
            return;
        }

        // Rate limit check (Client UX layer with autoRecord #50)
        const rlCheck = checkRateLimit('AUTHENTICATED', user.id, true);
        if (!rlCheck.allowed) {
            statusText.textContent = rlCheck.message;
            statusText.classList.remove('hidden');
            return;
        }

        // Server-side rate limit check (authoritative)
        const srvCheck = await checkServerRateLimit('upload', user.id);
        if (!srvCheck.allowed) {
            statusText.textContent = srvCheck.message;
            statusText.classList.remove('hidden');
            return;
        }

        const formData = {
            title: document.getElementById('title').value,
            chapter: document.getElementById('chapter').value,
            classLevel: normalizeClassGrade(document.getElementById('class_level').value),
            subject: document.getElementById('subject').value,
            description: document.getElementById('description').value,
            credit: document.getElementById('credit').value
        };

        // Strict schema validation
        const vResult = validate('UPLOAD', formData);
        if (!vResult.valid) {
            statusText.textContent = firstError(vResult);
            statusText.classList.remove('hidden');
            return;
        }

        // File validation using single MAX_PDF_SIZE_BYTES constant (#40)
        const fileCheck = validateFile(selectedFile, {
            allowedTypes: ['application/pdf'],
            maxSizeBytes: MAX_PDF_SIZE_BYTES,
        });
        if (!fileCheck.valid) {
            statusText.textContent = fileCheck.error;
            statusText.classList.remove('hidden');
            return;
        }

        // Extract and validate extension before sanitizing base name (#21, #41)
        const originalName = selectedFile.name;
        const lastDotIndex = originalName.lastIndexOf('.');
        const baseName = lastDotIndex > 0 ? originalName.substring(0, lastDotIndex) : originalName;
        const fileExt = lastDotIndex > 0 ? originalName.substring(lastDotIndex + 1).toLowerCase() : '';
        if (fileExt !== 'pdf') {
            statusText.textContent = 'Only PDF files are accepted.';
            statusText.classList.remove('hidden');
            return;
        }
        const safeBaseName = baseName.replace(/[^a-z0-9]/gi, '_').substring(0, 50) || 'material';

        submitBtn.disabled = true;
        submitBtn.querySelector('span').textContent = 'Executing...';
        updateProgress(5, 'Initializing Handshake...');

        try {
            updateProgress(20, 'Authenticating Profile...');

            const { data: profile } = await supabase.from('profiles').select('first_name, last_name').eq('id', user.id).single();
            const uploaderName = profile ? `${profile.first_name || ''} ${profile.last_name || ''}`.trim() : user.email.split('@')[0];

            // 2. Storage Upload (no double extension #21)
            updateProgress(40, 'Transmitting PDF to Secure Hive...');
            const fileName = `${user.id}/${Date.now()}_${safeBaseName}.${fileExt}`;

            const { error: uploadError } = await supabase.storage
                .from('study-materials')
                .upload(fileName, selectedFile);

            if (uploadError) throw new Error(`Storage Breach: ${uploadError.message}`);

            const targetFolder = document.getElementById('target_folder')?.value || 'Notes';
            const mappedMaterialType = FOLDER_TO_MATERIAL_TYPE[targetFolder] || 'Notes';

            // 3. Metadata Sync
            updateProgress(65, 'Synchronizing Metadata...');

            const publicUrl = getSafeStoragePublicUrl('study-materials', fileName);

            const { data: insertedRow, error: dbError } = await supabase
                .from('study_materials')
                .insert([{
                    title: formData.title,
                    chapter_name: formData.chapter,
                    class_level: formData.classLevel,
                    subject: formData.subject,
                    material_type: mappedMaterialType,
                    target_folder: targetFolder,
                    description: formData.description,
                    credit_author: formData.credit,
                    file_path: fileName,
                    file_url: publicUrl,
                    file_size_bytes: selectedFile.size,
                    file_type: selectedFile.type,
                    uploader_id: user.id,
                    uploader_email: user.email,
                    uploader_name: uploaderName
                }])
                .select('id')
                .single();

            if (dbError) {
                await supabase.storage.from('study-materials').remove([fileName]);
                throw new Error(`Database Rejection: ${dbError.message} (Code: ${dbError.code})`);
            }

            // 4. Gemini AI Multimodal Verification Gate (3-way routing)
            updateProgress(85, 'Running Gemini AI Accuracy & Metadata Check...');
            let reviewResult = {
                decision: 'pending',
                ai_verdict: 'needs_review',
                ai_confidence: null,
                ai_summary: 'Queued for Admin verification.',
                ai_report: { flagged_issues: [] },
                target_folder: targetFolder
            };

            try {
                const { data: fnData, error: fnErr } = await supabase.functions.invoke('review-material', {
                    body: { materialId: insertedRow.id, mode: 'submit' }
                });
                if (!fnErr && fnData?.success) {
                    reviewResult = fnData;
                } else if (fnErr) {
                    console.warn('[AI Review] Edge function unavailable, queued for Admin:', fnErr.message || fnErr);
                }
            } catch (aiErr) {
                console.warn('[AI Review] Falling back to Admin queue:', aiErr);
            }

            if (reviewResult.decision === 'approved') {
                import('./rewards.js').then(m => m.checkAndAwardBadges(user.id)).catch(err => console.error(err));
            }

            updateProgress(100, 'Verification Complete.');
            renderVerificationResult(reviewResult);
            loadMySubmissions(user.id);
            setTimeout(() => {
                form.classList.add('hidden');
                successScreen.classList.remove('hidden');
            }, 350);

        } catch (err) {
            console.error(err);
            alert(getFriendlyErrorMessage(err, 'Upload failed. Please try again.'));
            submitBtn.disabled = false;
            const btnSpan = submitBtn.querySelector('span');
            btnSpan.innerHTML = '';
            const icon = document.createElement('span');
            icon.className = 'material-symbols-outlined';
            icon.textContent = 'publish';
            btnSpan.appendChild(icon);
            btnSpan.appendChild(document.createTextNode(' Execute Upload'));
            if (progressContainer) progressContainer.classList.add('hidden');
        }
    });

    // Setup "Upload Another" button
    uploadAnotherBtn.addEventListener('click', () => {
        form.reset();

        selectedFile = null;
        fileInput.value = '';
        fileSelectedUi.classList.add('hidden');
        dropzoneUi.classList.remove('hidden');

        submitBtn.disabled = false;
        submitBtn.classList.remove('opacity-50', 'cursor-not-allowed');
        const btnSpan = submitBtn.querySelector('span');
        btnSpan.innerHTML = '';
        const icon = document.createElement('span');
        icon.className = 'material-symbols-outlined';
        icon.textContent = 'publish';
        btnSpan.appendChild(icon);
        btnSpan.appendChild(document.createTextNode(' Execute Upload'));
        if (progressContainer) progressContainer.classList.add('hidden');

        successScreen.classList.add('hidden');
        form.classList.remove('hidden');
    });

    function renderVerificationResult(res) {
        const iconEl = document.getElementById('result-icon');
        const badgeEl = document.getElementById('result-badge');
        const titleEl = document.getElementById('result-title');
        const msgEl = document.getElementById('result-message');
        const issuesEl = document.getElementById('result-issues');
        if (!iconEl || !badgeEl || !titleEl || !msgEl || !issuesEl) return;

        issuesEl.innerHTML = '';
        issuesEl.classList.add('hidden');
        const confText = Number.isFinite(res?.ai_confidence) ? ` (${res.ai_confidence}%)` : '';
        const issues = res?.ai_report?.flagged_issues || (res?.reason ? [res.reason] : []);

        if (res?.decision === 'approved') {
            successScreen.className = 'max-w-xl mx-auto border-2 border-green-500/70 p-8 bg-green-500/10 backdrop-blur-sm mt-8 lg:mt-0 relative overflow-hidden';
            iconEl.textContent = 'verified';
            iconEl.className = 'material-symbols-outlined text-5xl text-green-400';
            badgeEl.textContent = `PUBLISHED${confText}`;
            badgeEl.className = 'px-3 py-1 border border-green-500/50 text-green-300 text-[10px] font-mono uppercase tracking-widest font-bold';
            titleEl.textContent = 'Published to Public Vault';
            msgEl.textContent = `Gemini verified your PDF accuracy and metadata. Added to "${res.target_folder || 'Vault'}" and +10 XP awarded! ${res.ai_summary || ''}`.trim();
        } else if (res?.decision === 'rejected') {
            successScreen.className = 'max-w-xl mx-auto border-2 border-red-500/70 p-8 bg-red-500/10 backdrop-blur-sm mt-8 lg:mt-0 relative overflow-hidden';
            iconEl.textContent = 'gpp_bad';
            iconEl.className = 'material-symbols-outlined text-5xl text-red-400';
            badgeEl.textContent = `DECLINED${confText}`;
            badgeEl.className = 'px-3 py-1 border border-red-500/50 text-red-300 text-[10px] font-mono uppercase tracking-widest font-bold';
            titleEl.textContent = 'Submission Declined';
            msgEl.textContent = res.ai_summary || 'Your upload did not pass the accuracy or metadata verification check.';
            if (issues.length > 0) {
                issues.forEach(item => {
                    const li = document.createElement('li');
                    li.textContent = `• ${item}`;
                    issuesEl.appendChild(li);
                });
                issuesEl.classList.remove('hidden');
            }
        } else {
            successScreen.className = 'max-w-xl mx-auto border-2 border-amber-500/70 p-8 bg-amber-500/10 backdrop-blur-sm mt-8 lg:mt-0 relative overflow-hidden';
            iconEl.textContent = 'pending_actions';
            iconEl.className = 'material-symbols-outlined text-5xl text-amber-400';
            badgeEl.textContent = `ADMIN REVIEW${confText}`;
            badgeEl.className = 'px-3 py-1 border border-amber-500/50 text-amber-300 text-[10px] font-mono uppercase tracking-widest font-bold';
            titleEl.textContent = 'Queued for Admin Verification';
            msgEl.textContent = `Your PDF has been sent to an Admin for final review before publishing. ${res?.ai_summary || ''}`.trim();
            if (issues.length > 0) {
                issues.forEach(item => {
                    const li = document.createElement('li');
                    li.textContent = `• Flagged note: ${item}`;
                    issuesEl.appendChild(li);
                });
                issuesEl.classList.remove('hidden');
            }
        }
    }

    async function loadMySubmissions(explicitUserId = null) {
        const listEl = document.getElementById('my-submissions-list');
        if (!listEl) return;

        let uid = explicitUserId;
        if (!uid) {
            const { data: { session } } = await supabase.auth.getSession();
            uid = session?.user?.id;
        }
        if (!uid) return;

        try {
            const { data, error } = await supabase
                .from('study_materials')
                .select('id, title, class_level, subject, target_folder, material_type, status, ai_verdict, ai_confidence, ai_summary, rejection_reason, created_at')
                .eq('uploader_id', uid)
                .order('created_at', { ascending: false })
                .limit(12);

            if (error) throw error;
            if (!data || data.length === 0) {
                listEl.innerHTML = '<div class="col-span-full text-xs font-mono text-secondary opacity-60">No submissions yet. Upload your first verified study PDF above!</div>';
                return;
            }

            listEl.innerHTML = data.map(row => {
                const st = row.status || 'pending';
                const statusBadge = st === 'approved'
                    ? 'border-green-500/50 text-green-300 bg-green-500/10'
                    : st === 'rejected'
                        ? 'border-red-500/50 text-red-300 bg-red-500/10'
                        : 'border-amber-500/50 text-amber-300 bg-amber-500/10';
                const statusText = st === 'approved' ? 'PUBLISHED' : st === 'rejected' ? 'DECLINED' : 'PENDING ADMIN';
                const conf = Number.isFinite(row.ai_confidence) ? ` · AI ${row.ai_confidence}%` : '';
                const note = st === 'rejected' && row.rejection_reason
                    ? `<p class="text-[11px] font-mono text-red-300 mt-2">Reason: ${escapeHtml(row.rejection_reason)}</p>`
                    : (row.ai_summary ? `<p class="text-[11px] text-secondary mt-2">${escapeHtml(row.ai_summary)}</p>` : '');

                return `
                  <div class="border border-primary/50 bg-secondary/40 p-4 flex flex-col justify-between">
                    <div>
                      <div class="flex items-start justify-between gap-2 mb-1">
                        <h4 class="text-sm font-bold text-primary truncate" title="${escapeHtml(row.title)}">${escapeHtml(row.title)}</h4>
                        <span class="px-2 py-0.5 border text-[9px] font-mono uppercase shrink-0 ${statusBadge}">${statusText}${conf}</span>
                      </div>
                      <p class="text-[10px] font-mono text-secondary uppercase">${escapeHtml(row.class_level || '')} // ${escapeHtml(row.subject || '')} // ${escapeHtml(row.target_folder || row.material_type || 'Notes')}</p>
                      ${note}
                    </div>
                    <div class="text-[9px] font-mono text-secondary/60 mt-3">${new Date(row.created_at).toLocaleString()}</div>
                  </div>
                `;
            }).join('');
        } catch (err) {
            console.warn('Could not load submissions:', err);
        }
    }

    document.getElementById('refresh-submissions-btn')?.addEventListener('click', () => loadMySubmissions());
    loadMySubmissions();
}
