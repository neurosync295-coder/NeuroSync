import { supabase } from './supabase.js';
import { checkRateLimit, checkServerRateLimit } from '/js/rate-limiter.js';
import { validate, validateFile, firstError, getFriendlyErrorMessage, MAX_PDF_SIZE_BYTES } from '/js/input-validator.js';
import { normalizeClassGrade } from '/js/utils.js';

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
        'Class 9': ['Mathematics', 'Science', 'Social Science', 'English', 'Hindi', 'Computer Science', 'Other'],
        'Class 10': ['Mathematics', 'Science', 'Social Science', 'English', 'Hindi', 'Computer Science', 'Other'],
        'PCM': ['English', 'Physics', 'Maths', 'Chemistry', 'Computer Science', 'Hindi', 'Physical Education', 'Other'],
        'PCB': ['English', 'Physics', 'Chemistry', 'Computer Science', 'Hindi', 'Physical Education', 'Botany', 'Zoology', 'Other'],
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

    function handleFiles(files) {
        if (files.length === 0) return;
        const file = files[0];
        if (file.type !== 'application/pdf') { alert('Error: PDF ONLY.'); return; }
        if (file.size > MAX_PDF_SIZE_BYTES) {
            alert(`Error: File must be under ${MAX_PDF_SIZE_BYTES / (1024 * 1024)}MB.`);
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

            // 3. Metadata Sync
            updateProgress(75, 'Synchronizing Metadata...');

            const { data: { publicUrl } } = supabase.storage.from('study-materials').getPublicUrl(fileName);

            const { error: dbError } = await supabase
                .from('study_materials')
                .insert([{
                    title: formData.title,
                    chapter_name: formData.chapter,
                    class_level: formData.classLevel,
                    subject: formData.subject,
                    description: formData.description,
                    credit_author: formData.credit,
                    file_path: fileName,
                    file_url: publicUrl,
                    file_size_bytes: selectedFile.size,
                    file_type: selectedFile.type,
                    uploader_id: user.id,
                    uploader_email: user.email,
                    uploader_name: uploaderName
                }]);

            if (dbError) {
                await supabase.storage.from('study-materials').remove([fileName]);
                throw new Error(`Database Rejection: ${dbError.message} (Code: ${dbError.code})`);
            }

            // 4. Rewards
            updateProgress(90, 'Registering submission...');

            import('./rewards.js').then(m => m.checkAndAwardBadges(user.id)).catch(err => console.error(err));
            console.log('[Upload] Material submitted. Reward pending admin validation.');

            updateProgress(100, 'Protocol Success.');
            setTimeout(() => {
                form.classList.add('hidden');
                successScreen.classList.remove('hidden');
            }, 500);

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
}
