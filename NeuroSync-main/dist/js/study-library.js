import { supabase } from './supabase.js';
import {
  escapeHtml,
  getSafeStoragePublicUrl,
  isSafeSupabaseUrl,
  normalizeClassGrade,
  normalizeSupabaseStorageUrl,
} from './utils.js';
import {
  buildFocusShieldUrl,
  openFlashcardsModal,
  openPreviewModal,
  openQuizModal,
} from './vault-interactive.js';
import { openPdfFocusReader } from './vault-focus-reader.js';

const CLASS_PATH_MAP = {
  'Class 9': '9th',
  'Class 10': '10th',
  'Class 11': '11th',
  'Class 12': '12th',
};

// Explorer State
let currentPath = []; // Navigation path stack (e.g. ['Mathematics', 'Algebra'])
let storageClass = '10th'; // Fallback base class directory
let userClassLevel = 'Class 10';
let dbFilesLookup = {}; // Lookup for approved database materials keyed by lowercase storage path
let dbMaterialsList = []; // All approved database records for active class
let progressMap = {}; // Per-user bookmark / revised / quiz score keyed by material_id
let currentUserId = null;
let progressTableAvailable = true;
let activeFilter = 'all'; // 'all' | 'pdf' | 'quiz' | 'flashcards' | 'bookmarked' | 'revised'
let viewMode = 'grid'; // 'grid' or 'list'
let rawItemsList = []; // Storage items in current directory (folders & files)

let studyLibraryListenersBound = false;

// Initialize study library functionality
export function initStudyLibrary() {
  // Bind global functions to window for legacy callers
  window.navigateInto = navigateInto;
  window.navigateUp = navigateUp;
  window.navigateToPathIndex = navigateToPathIndex;
  window.setTopology = setTopology;
  window.searchMaterials = searchMaterials;
  window.viewMaterial = viewMaterial;
  window.downloadMaterial = downloadMaterial;
  window.shareMaterial = shareMaterial;

  if (!studyLibraryListenersBound) {
    studyLibraryListenersBound = true;
    document.getElementById('search-input')?.addEventListener('keyup', searchMaterials);
    document.getElementById('view-toggle-grid')?.addEventListener('click', () => setTopology('grid'));
    document.getElementById('view-toggle-list')?.addEventListener('click', () => setTopology('list'));
    document.getElementById('back-button')?.addEventListener('click', navigateUp);
    document.querySelectorAll('[data-vault-filter]').forEach((btn) => {
      btn.addEventListener('click', () => setVaultFilter(btn.dataset.vaultFilter || 'all'));
    });
  }

  loadStudyMaterials();
}

export function setVaultFilter(filter) {
  activeFilter = filter || 'all';
  document.querySelectorAll('[data-vault-filter]').forEach((btn) => {
    const isActive = (btn.dataset.vaultFilter || 'all') === activeFilter;
    btn.classList.toggle('bg-accent', isActive);
    btn.classList.toggle('text-slate-950', isActive);
    btn.classList.toggle('border-accent', isActive);
    btn.classList.toggle('bg-transparent', !isActive);
    btn.classList.toggle('text-primary', !isActive);
    btn.classList.toggle('border-primary', !isActive);
  });
  renderExplorerItems();
}

function updateProgressStatsUI() {
  const values = Object.values(progressMap);
  const bookmarkedCount = values.filter((p) => p?.is_bookmarked).length;
  const revisedCount = values.filter((p) => p?.is_revised).length;
  const bmEl = document.getElementById('vault-bookmarked-stat');
  const revEl = document.getElementById('vault-revised-stat');
  if (bmEl) bmEl.textContent = `BOOKMARKED: ${bookmarkedCount}`;
  if (revEl) revEl.textContent = `REVISED: ${revisedCount}`;
}

async function loadUserMaterialProgress(userId) {
  progressMap = {};
  if (!userId) {
    updateProgressStatsUI();
    return;
  }
  try {
    const { data, error } = await supabase
      .from('user_material_progress')
      .select('material_id, is_bookmarked, is_revised, last_quiz_score, revised_at')
      .eq('user_id', userId);
    if (error) {
      progressTableAvailable = false;
      console.warn('user_material_progress unavailable:', error.message);
      updateProgressStatsUI();
      return;
    }
    progressTableAvailable = true;
    (data || []).forEach((row) => {
      progressMap[row.material_id] = row;
    });
  } catch (err) {
    progressTableAvailable = false;
    console.warn('Error loading progress map:', err);
  }
  updateProgressStatsUI();
}

async function upsertMaterialProgress(materialId, patch) {
  if (!currentUserId) {
    showNotification('Sign in required to save bookmarks & revision progress.', 'error');
    return null;
  }
  if (!materialId) {
    showNotification('Progress tracking requires a registered database module.', 'error');
    return null;
  }

  const existing = progressMap[materialId] || {
    user_id: currentUserId,
    material_id: materialId,
    is_bookmarked: false,
    is_revised: false,
    last_quiz_score: null,
  };
  const nextRecord = {
    ...existing,
    ...patch,
    user_id: currentUserId,
    material_id: materialId,
    updated_at: new Date().toISOString(),
  };

  progressMap[materialId] = nextRecord;
  updateProgressStatsUI();

  if (!progressTableAvailable) {
    showNotification('Saved for this session (apply vault_versatility.sql to persist).', 'success');
    return nextRecord;
  }

  try {
    const { error } = await supabase
      .from('user_material_progress')
      .upsert(nextRecord, { onConflict: 'user_id,material_id' });
    if (error) {
      console.warn('Failed to persist material progress:', error.message);
      showNotification('Could not save progress to database.', 'error');
      return null;
    }
  } catch (err) {
    console.warn('Progress upsert error:', err);
    return null;
  }
  return nextRecord;
}

// Load database metadata and initial root path
export async function loadStudyMaterials() {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    currentUserId = user?.id || null;

    // Default to class 10 if not found in profile
    let userClass = "Class 10";
    if (user) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('class_grade')
        .eq('id', user.id)
        .single();
      if (profile?.class_grade) {
        const normalized = normalizeClassGrade(profile.class_grade);
        if (CLASS_PATH_MAP[normalized]) {
          userClass = normalized;
        }
      }
    }
    userClassLevel = userClass;
    storageClass = CLASS_PATH_MAP[userClass] || '10th';

    // Fetch all approved database records for the user's class level to build lookup map
    const classVariants = [userClass];
    if (CLASS_PATH_MAP[userClass]) {
      classVariants.push(CLASS_PATH_MAP[userClass]);
    }
    const { data: dbFiles } = await supabase
      .from('study_materials')
      .select('*')
      .eq('status', 'approved')
      .in('class_level', classVariants)
      .order('created_at', { ascending: false });

    dbMaterialsList = dbFiles || [];
    dbFilesLookup = {};
    dbMaterialsList.forEach(f => {
      if (f.file_path) {
        dbFilesLookup[f.file_path.toLowerCase()] = f;
      }
    });

    await loadUserMaterialProgress(currentUserId);

    // Load topology view preference from localStorage if set
    const savedTopology = localStorage.getItem('ns-library-topology');
    if (savedTopology === 'list') {
      setTopology('list', false);
    }

    // Render root path
    await fetchAndRenderCurrentPath();

  } catch (error) {
    console.error('Error loading study materials:', error);
    showNotification('Neural Library Sync Failed.', 'error');
  }
}

// Fetch items from Supabase Storage and render them
async function fetchAndRenderCurrentPath() {
  const container = document.getElementById('materials-container');
  if (!container) return;

  // 1. Add transition class (fade & slide out)
  container.classList.add('opacity-0', 'translate-y-4');

  // Wait for fade-out animation to complete
  await new Promise(resolve => setTimeout(resolve, 200));

  try {
    const fullPath = [storageClass, ...currentPath].join('/');

    // List folders & files at the current path
    const { data: storageItems, error: storageErr } = await supabase.storage
      .from('study-materials')
      .list(fullPath, { limit: 100 });

    if (storageErr) throw storageErr;

    // Filter out hidden files
    rawItemsList = (storageItems || []).filter(item => item.name !== '.keep' && item.name !== '.emptyFolderPlaceholder');

    // Render components
    renderBreadcrumbs();
    renderBackControl();
    renderExplorerItems();

  } catch (error) {
    console.error('Error fetching directory items:', error);
    showNotification('Error loading folder contents.', 'error');
  } finally {
    // 2. Remove transition class (fade & slide back in)
    container.classList.remove('opacity-0', 'translate-y-4');
  }
}

// Render breadcrumbs navigation
function renderBreadcrumbs() {
  const breadcrumbsContainer = document.getElementById('breadcrumbs-container');
  if (!breadcrumbsContainer) return;

  breadcrumbsContainer.innerHTML = '';

  // Root link
  const rootLink = document.createElement('button');
  rootLink.className = 'hover:text-accent font-black transition-colors border-0 bg-transparent cursor-pointer';
  rootLink.textContent = `VAULT_INDEX // ${userClassLevel.toUpperCase()}`;
  rootLink.onclick = () => navigateToPathIndex(-1);
  breadcrumbsContainer.appendChild(rootLink);

  // Subfolder links
  currentPath.forEach((folder, idx) => {
    const separator = document.createElement('span');
    separator.className = 'text-primary/30 mx-2 select-none';
    separator.textContent = '//';
    breadcrumbsContainer.appendChild(separator);

    const folderLink = document.createElement('button');
    folderLink.className = 'hover:text-accent font-black transition-colors border-0 bg-transparent cursor-pointer';
    folderLink.textContent = folder.toUpperCase();
    folderLink.onclick = () => navigateToPathIndex(idx);
    breadcrumbsContainer.appendChild(folderLink);
  });
}

// Render back button control
function renderBackControl() {
  const backBtn = document.getElementById('back-button');
  if (!backBtn) return;

  if (currentPath.length > 0) {
    backBtn.disabled = false;
    backBtn.classList.remove('opacity-30', 'pointer-events-none');
  } else {
    backBtn.disabled = true;
    backBtn.classList.add('opacity-30', 'pointer-events-none');
  }
}

function matchesSearchText(text, query) {
  if (!query) return true;
  return String(text || '').toLowerCase().includes(query);
}

function getActiveSubjectFromPath() {
  for (let i = currentPath.length - 1; i >= 0; i -= 1) {
    const seg = currentPath[i];
    if (seg && seg.toLowerCase() !== 'notes' && !/question|formula|practice|pyq|exemplar|case|mind|syllabus|practical/i.test(seg)) {
      return seg;
    }
  }
  return '';
}

function buildDbMaterialCallbacks(material, onOpenPrimary) {
  const materialId = material?.id || null;
  return {
    onOpenPrimary,
    onToggleBookmark: async () => {
      if (!materialId) {
        showNotification('Bookmarking requires a registered database module.', 'error');
        return null;
      }
      const current = Boolean(progressMap[materialId]?.is_bookmarked);
      const saved = await upsertMaterialProgress(materialId, { is_bookmarked: !current });
      if (!saved) return current;
      if (activeFilter === 'bookmarked') renderExplorerItems();
      return saved.is_bookmarked;
    },
    onToggleRevised: async () => {
      if (!materialId) {
        showNotification('Revision tracking requires a registered database module.', 'error');
        return null;
      }
      const current = Boolean(progressMap[materialId]?.is_revised);
      const saved = await upsertMaterialProgress(materialId, {
        is_revised: !current,
        revised_at: !current ? new Date().toISOString() : null,
      });
      if (!saved) return current;
      if (activeFilter === 'revised') renderExplorerItems();
      return saved.is_revised;
    },
    onMarkRevised: async () => {
      if (!materialId) return;
      await upsertMaterialProgress(materialId, {
        is_revised: true,
        revised_at: new Date().toISOString(),
      });
    },
    onQuizComplete: async (scorePct) => {
      if (!materialId) return;
      const prev = progressMap[materialId]?.last_quiz_score;
      const best = typeof prev === 'number' ? Math.max(prev, scorePct) : scorePct;
      await upsertMaterialProgress(materialId, { last_quiz_score: best });
    },
  };
}

function openMaterialPrimaryAction(model) {
  const row = model.dbRow;
  const rType = model.resourceType;
  const callbacks = buildDbMaterialCallbacks(row, () => openMaterialPrimaryAction(model));

  if (rType === 'quiz') {
    openQuizModal(row, callbacks);
    return;
  }
  if (rType === 'flashcards') {
    openFlashcardsModal(row, callbacks);
    return;
  }
  viewMaterial(model.publicUrl, model.title);
}

function buildStorageFileModel(file) {
  const fileExt = file.name.split('.').pop().toUpperCase();
  const filePath = [storageClass, ...currentPath, file.name].join('/');
  const matchedDbRow = dbFilesLookup[filePath.toLowerCase()] || null;
  const publicUrl = getSafeStoragePublicUrl('study-materials', filePath);

  const resourceType = (matchedDbRow?.resource_type || 'pdf').toLowerCase();
  return {
    isDbRegistered: Boolean(matchedDbRow),
    dbRow: matchedDbRow,
    fileId: matchedDbRow ? matchedDbRow.id : 'storage-' + Math.random().toString(36).substr(2, 9),
    resourceType,
    badgeLabel: resourceType === 'pdf' ? fileExt : resourceType.toUpperCase(),
    title: matchedDbRow ? matchedDbRow.title : file.name.replace(/\.pdf$/i, '').replace(/_/g, ' ').replace(/%20/g, ' '),
    description: matchedDbRow?.ai_summary || matchedDbRow?.description || 'Verified NeuroSync study notes module.',
    uploaderName: matchedDbRow?.uploader_name || (matchedDbRow ? 'NeuroSync Vault' : 'System Upload'),
    subject: matchedDbRow?.subject || getActiveSubjectFromPath() || '',
    publicUrl,
  };
}

function buildDbRowModel(row) {
  const resourceType = (row.resource_type || 'pdf').toLowerCase();
  let publicUrl = row.file_url ? normalizeSupabaseStorageUrl(row.file_url) : '';
  if (!publicUrl && row.file_path && !row.file_path.startsWith('interactive/')) {
    publicUrl = getSafeStoragePublicUrl('study-materials', row.file_path);
  }
  if (!publicUrl) {
    publicUrl = `${window.location.origin}/html/study-library.html`;
  }
  return {
    isDbRegistered: true,
    dbRow: row,
    fileId: row.id,
    resourceType,
    badgeLabel: resourceType.toUpperCase(),
    title: row.title || 'Untitled Module',
    description: row.ai_summary || row.description || 'NeuroSync interactive study module.',
    uploaderName: row.uploader_name || 'NeuroSync Vault',
    subject: row.subject || '',
    publicUrl,
  };
}

// Render folder and file items based on current view mode & activeFilter
function renderExplorerItems() {
  const container = document.getElementById('materials-container');
  if (!container) return;

  container.innerHTML = '';

  if (viewMode === 'list') {
    container.className = 'flex flex-col gap-6 w-full col-span-full';
  } else {
    container.className = 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-y-24 gap-x-12';
  }

  const searchQuery = (document.getElementById('search-input')?.value || '').toLowerCase().trim();
  const activeSubject = getActiveSubjectFromPath().toLowerCase();

  // Mode 1: Filtered database views (Quizzes, Flashcards, Bookmarked, Revised)
  if (['quiz', 'flashcards', 'bookmarked', 'revised'].includes(activeFilter)) {
    const filteredDb = dbMaterialsList.filter((row) => {
      const rType = (row.resource_type || 'pdf').toLowerCase();
      if (activeFilter === 'quiz' && rType !== 'quiz') return false;
      if (activeFilter === 'flashcards' && rType !== 'flashcards') return false;
      if (activeFilter === 'bookmarked' && !progressMap[row.id]?.is_bookmarked) return false;
      if (activeFilter === 'revised' && !progressMap[row.id]?.is_revised) return false;
      if (activeSubject && (activeFilter === 'quiz' || activeFilter === 'flashcards')) {
        if (String(row.subject || '').toLowerCase() !== activeSubject) return false;
      }
      if (!searchQuery) return true;
      return (
        matchesSearchText(row.title, searchQuery) ||
        matchesSearchText(row.subject, searchQuery) ||
        matchesSearchText(row.ai_summary, searchQuery) ||
        matchesSearchText((row.tags || []).join(' '), searchQuery)
      );
    });

    if (filteredDb.length === 0) {
      renderEmptyState(
        container,
        activeFilter === 'bookmarked' ? 'No_Bookmarks.' :
        activeFilter === 'revised' ? 'None_Revised.' :
        `No_${activeFilter.toUpperCase()}_Yet.`,
        activeFilter === 'bookmarked' || activeFilter === 'revised'
          ? 'BOOKMARK OR MARK MODULES REVISED TO TRACK THEM HERE'
          : 'RUN SEED_INTERACTIVE_VAULT OR CHECK ANOTHER SUBJECT'
      );
      return;
    }

    filteredDb.forEach((row, idx) => {
      const model = buildDbRowModel(row);
      container.appendChild(viewMode === 'list' ? createMaterialListItem(model, idx) : createMaterialGridCard(model, idx));
    });
    return;
  }

  // Mode 2: Standard folder/PDF explorer + matching interactive decks
  const itemsToRender = rawItemsList.filter(item => {
    if (!searchQuery) return true;
    const cleanName = item.name.replace(/\.pdf$/i, '').replace(/_/g, ' ').toLowerCase();
    return cleanName.includes(searchQuery) || item.name.toLowerCase().includes(searchQuery);
  });

  const folders = itemsToRender.filter(item => item.id === null);
  const files = itemsToRender.filter(item => item.id !== null);

  const matchingInteractive = activeFilter === 'all'
    ? dbMaterialsList.filter((row) => {
        const rType = (row.resource_type || 'pdf').toLowerCase();
        if (rType === 'pdf') return false;
        if (activeSubject && String(row.subject || '').toLowerCase() !== activeSubject) return false;
        if (!searchQuery) return true;
        return matchesSearchText(row.title, searchQuery) || matchesSearchText(row.subject, searchQuery);
      })
    : [];

  if (folders.length === 0 && files.length === 0 && matchingInteractive.length === 0) {
    renderEmptyState(container, 'Directory_Empty.', 'NO_ITEMS_FOUND');
    return;
  }

  folders.forEach((folder, idx) => {
    container.appendChild(viewMode === 'list' ? createFolderListItem(folder, idx) : createFolderGridCard(folder, idx));
  });

  files.forEach((file, idx) => {
    const model = buildStorageFileModel(file);
    container.appendChild(viewMode === 'list' ? createMaterialListItem(model, idx) : createMaterialGridCard(model, idx));
  });

  matchingInteractive.forEach((row, idx) => {
    const model = buildDbRowModel(row);
    const offsetIdx = files.length + idx;
    container.appendChild(viewMode === 'list' ? createMaterialListItem(model, offsetIdx) : createMaterialGridCard(model, offsetIdx));
  });
}

function renderEmptyState(container, headingText, subText) {
  const errorDiv = document.createElement('div');
  errorDiv.className = 'col-span-full border-4 border-primary p-20 text-left bg-secondary';

  const h3 = document.createElement('h3');
  h3.className = 'text-6xl serif-display italic text-primary mb-6';
  h3.textContent = headingText;

  const p = document.createElement('p');
  p.className = 'text-[10px] text-accent font-black uppercase tracking-[0.4em]';
  p.textContent = subText;

  errorDiv.appendChild(h3);
  errorDiv.appendChild(p);
  container.appendChild(errorDiv);
}

// Folder Card UI creator (Grid View)
function createFolderGridCard(folder, idx) {
  const card = document.createElement('div');
  card.className = 'group relative flex flex-col cursor-pointer border-t-2 border-primary pt-12 transition-all hover:border-accent transform hover:-translate-y-1 duration-300';
  card.onclick = () => navigateInto(folder.name);

  const metaDiv = document.createElement('div');
  metaDiv.className = 'flex items-start justify-between mb-8';

  const archiveSpan = document.createElement('div');
  archiveSpan.className = 'text-[9px] font-black font-mono text-muted tracking-[0.4em]';
  archiveSpan.textContent = `0${idx + 1} // FOLDER`;

  const accessSpan = document.createElement('span');
  accessSpan.className = 'text-[10px] font-black text-accent italic uppercase tracking-widest group-hover:translate-x-4 transition-transform';
  accessSpan.textContent = 'OPEN_DIR';

  metaDiv.appendChild(archiveSpan);
  metaDiv.appendChild(accessSpan);

  const h3 = document.createElement('h3');
  h3.className = 'text-5xl lg:text-6xl serif-display leading-none text-primary italic group-hover:text-accent transition-colors mb-6 flex items-center gap-4';
  const folderIcon = document.createElement('span');
  folderIcon.className = 'material-symbols-outlined text-4xl group-hover:scale-110 transition-transform';
  folderIcon.textContent = 'folder';
  h3.appendChild(folderIcon);
  h3.appendChild(document.createTextNode(` ${folder.name || ''}`));

  const p = document.createElement('p');
  p.className = 'text-[10px] text-secondary leading-relaxed uppercase font-medium max-w-sm';
  p.textContent = `Navigate inside ${folder.name} sub-directory. Accessing nested archive modules.`;

  const progressDiv = document.createElement('div');
  progressDiv.className = 'mt-12 h-1 bg-secondary w-full overflow-hidden';
  const progressBar = document.createElement('div');
  progressBar.className = 'h-full bg-accent transform -translate-x-full group-hover:translate-x-0 transition-transform duration-700 ease-in-out';
  progressDiv.appendChild(progressBar);

  card.appendChild(metaDiv);
  card.appendChild(h3);
  card.appendChild(p);
  card.appendChild(progressDiv);

  return card;
}

// Folder UI creator (List View)
function createFolderListItem(folder, idx) {
  const item = document.createElement('div');
  item.className = 'flex flex-col md:flex-row items-center justify-between p-6 border-2 border-primary bg-secondary hover:border-accent hover:bg-accent/5 transition-all w-full gap-6 cursor-pointer duration-300 transform hover:-translate-y-0.5';
  item.addEventListener('click', () => navigateInto(folder.name));

  item.innerHTML = `
    <div class="flex items-center gap-6 flex-1 w-full">
        <span class="material-symbols-outlined text-4xl text-accent">folder</span>
        <div>
            <h4 class="text-2xl font-black font-mono tracking-wide">${escapeHtml(String(folder.name || '').toUpperCase())}</h4>
            <p class="text-[10px] text-secondary">ACCESS NESTED MODULES // FOLDER</p>
        </div>
    </div>
    <span class="text-[10px] font-black text-accent tracking-widest font-mono hidden md:block">0${idx + 1} // DIR_NODE</span>
  `;
  return item;
}

function attachMaterialActions(rootEl, model, isAlt) {
  const row = model.dbRow;
  const prog = row ? (progressMap[row.id] || {}) : {};
  const callbacks = buildDbMaterialCallbacks(row, () => openMaterialPrimaryAction(model));
  if (model.resourceType === 'pdf') {
    callbacks.onOpenFocusReader = () =>
      openPdfFocusReader(
        {
          id: row?.id || null,
          title: model.title,
          subject: model.subject,
          fileUrl: model.publicUrl,
        },
        {
          isRevised: Boolean(row ? progressMap[row.id]?.is_revised : false),
          onToggleRevised: row ? callbacks.onToggleRevised : null,
        }
      );
  }

  rootEl.querySelector('[data-action="inspect"]')?.addEventListener('click', () => openMaterialPrimaryAction(model));

  rootEl.querySelector('[data-action="focus"]')?.addEventListener('click', () => {
    callbacks.onOpenFocusReader?.();
  });

  rootEl.querySelector('[data-action="preview"]')?.addEventListener('click', () => {
    const previewRow = row || {
      id: null,
      title: model.title,
      class_level: userClassLevel,
      subject: model.subject,
      resource_type: model.resourceType,
      description: model.description,
      uploader_name: model.uploaderName,
    };
    openPreviewModal(previewRow, prog, callbacks);
  });

  const bookmarkBtn = rootEl.querySelector('[data-action="bookmark"]');
  if (bookmarkBtn) {
    bookmarkBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const next = await callbacks.onToggleBookmark();
      if (typeof next === 'boolean') {
        syncToggleButtonVisual(bookmarkBtn, next, isAlt, 'bookmark');
      }
    });
  }

  const reviseBtn = rootEl.querySelector('[data-action="revise"]');
  if (reviseBtn) {
    reviseBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const next = await callbacks.onToggleRevised();
      if (typeof next === 'boolean') {
        syncToggleButtonVisual(reviseBtn, next, isAlt, 'revise');
      }
    });
  }

  rootEl.querySelector('[data-action="share"]')?.addEventListener('click', () => {
    shareMaterial(model.publicUrl, model.title, model.isDbRegistered);
  });

  rootEl.querySelector('[data-action="download"]')?.addEventListener('click', () => {
    if (model.resourceType === 'quiz' || model.resourceType === 'flashcards') {
      openMaterialPrimaryAction(model);
    } else {
      downloadMaterial(model.publicUrl, model.title);
    }
  });

  const likeBtn = rootEl.querySelector('[data-action="like"]');
  initLikeButton(model.fileId, model.isDbRegistered, likeBtn);
}

function syncToggleButtonVisual(btn, isOn, isAlt, kind) {
  if (!btn) return;
  if (kind === 'bookmark') {
    btn.title = isOn ? 'Remove Bookmark' : 'Bookmark Material';
    btn.classList.toggle('bg-slate-950', isAlt && isOn);
    btn.classList.toggle('text-accent', isAlt && isOn);
    btn.classList.toggle('bg-accent', !isAlt && isOn);
    btn.classList.toggle('text-slate-950', !isAlt && isOn);
    btn.classList.toggle('border-accent', !isAlt && isOn);
  } else {
    btn.textContent = isOn ? 'REVISED ✓' : 'REVISE';
    btn.classList.toggle('bg-emerald-500', isOn);
    btn.classList.toggle('text-slate-950', isOn);
    btn.classList.toggle('border-emerald-500', isOn);
  }
}

// Unified Material Card UI creator (Grid View)
function createMaterialGridCard(model, idx) {
  const isInteractive = model.resourceType === 'quiz' || model.resourceType === 'flashcards';
  const isAlt = idx % 2 === 1 && !isInteractive;
  const prog = model.dbRow ? (progressMap[model.dbRow.id] || {}) : {};
  const isBookmarked = Boolean(prog.is_bookmarked);
  const isRevised = Boolean(prog.is_revised);
  const primaryLabel =
    model.resourceType === 'quiz' ? 'PLAY QUIZ' :
    model.resourceType === 'flashcards' ? 'STUDY DECK' : 'INSPECT';
  const secondaryLabel =
    model.resourceType === 'quiz' ? 'START_QUIZ_SESSION' :
    model.resourceType === 'flashcards' ? 'LAUNCH_FLASHCARDS' : 'SYNCHRONIZE_DATA';

  const card = document.createElement('div');
  card.className = `file-card group relative p-10 border-2 transition-all duration-300 flex flex-col justify-between h-full min-h-[360px] cursor-default transform hover:-translate-y-1
                    ${isAlt ? 'bg-accent text-slate-950 border-accent' : 'bg-secondary text-primary border-primary'}`;

  const safeTitle = escapeHtml(model.title);
  const scoreBadge = typeof prog.last_quiz_score === 'number'
    ? `<span class="text-[9px] font-black font-mono px-2 py-0.5 border ${isAlt ? 'border-slate-950 text-slate-950' : 'border-emerald-500 text-emerald-400'}">BEST: ${prog.last_quiz_score}%</span>`
    : '';

  card.innerHTML = `
    <div class="relative z-10 h-full flex flex-col justify-between">
      <div>
        <div class="flex items-center justify-between gap-2 mb-8">
           <div class="flex items-center gap-2 flex-wrap">
             <span class="text-[9px] font-black px-3 py-1 border-2 ${isAlt ? 'border-slate-950 text-slate-950' : 'border-accent text-accent'} uppercase tracking-widest">${escapeHtml(model.badgeLabel)}</span>
             ${scoreBadge}
           </div>
           <div class="flex items-center gap-1.5">
             <button type="button" data-action="bookmark" title="${isBookmarked ? 'Remove Bookmark' : 'Bookmark Material'}"
                     class="p-1.5 border ${isAlt ? 'border-slate-950/30' : 'border-primary'} ${isBookmarked ? (isAlt ? 'bg-slate-950 text-accent' : 'bg-accent text-slate-950 border-accent') : ''} transition-all cursor-pointer">
               <span class="material-symbols-outlined text-sm block">bookmark</span>
             </button>
             <span class="text-[9px] font-bold font-mono uppercase tracking-tighter ${isAlt ? 'text-slate-950/40' : 'text-secondary'}">0x${idx.toString(16).toUpperCase()}</span>
           </div>
        </div>
        
        <div>
          <h5 class="text-3xl lg:text-4xl serif-display italic leading-tight mb-4 group-hover:underline decoration-accent decoration-3 transition-all truncate" 
              title="${safeTitle}"
              style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${safeTitle}</h5>
          <div class="flex items-center gap-3 mb-6">
            <span class="text-[40px] grayscale contrast-125">${getFileIcon(model.resourceType)}</span>
            ${model.subject ? `<span class="text-[9px] font-mono uppercase tracking-widest px-2 py-1 border ${isAlt ? 'border-slate-950/30 text-slate-950' : 'border-primary text-secondary'}">${escapeHtml(model.subject)}</span>` : ''}
          </div>
          <p class="text-[10px] leading-relaxed uppercase opacity-80 mb-6 line-clamp-3">${escapeHtml(model.description)}</p>
          <div class="text-[8px] font-mono tracking-wider opacity-60">UPLOADER: ${escapeHtml(String(model.uploaderName).toUpperCase())}</div>
        </div>
      </div>

      <div class="mt-8 pt-6 border-t-2 ${isAlt ? 'border-slate-950/10' : 'border-primary/10'} flex flex-col gap-3">
        <div class="flex gap-2">
          <button type="button" data-action="inspect"
                  class="bg-primary text-primary px-3 py-3 flex-1 text-[9px] font-black uppercase tracking-widest hover:bg-accent hover:text-slate-950 hover:border-accent transition-all ${isAlt ? 'border border-slate-950/20' : 'border border-primary/20'} cursor-pointer">
            ${primaryLabel}
          </button>
          <button type="button" data-action="preview"
                  class="bg-primary text-primary px-3 py-3 border border-primary/20 hover:border-accent hover:bg-accent hover:text-slate-950 text-[9px] font-black uppercase tracking-widest transition-all cursor-pointer" title="AI Quick Preview">
            PREVIEW
          </button>
          <button type="button" data-action="like"
                  class="px-3 py-3 border-2 ${isAlt ? 'border-slate-950 text-slate-950 hover:bg-slate-950 hover:text-accent' : 'border-primary text-primary hover:bg-accent hover:text-slate-950 hover:border-accent'} text-[9px] font-black uppercase flex items-center justify-center gap-1 transition-all like-btn cursor-pointer">
            <span class="material-symbols-outlined text-sm">favorite</span>
            <span class="like-count">...</span>
          </button>
        </div>
        <div class="flex gap-2">
          <button type="button" data-action="revise"
                  class="px-3 py-2.5 border ${isRevised ? 'bg-emerald-500 text-slate-950 border-emerald-500' : (isAlt ? 'border-slate-950/40 text-slate-950 hover:bg-slate-950 hover:text-accent' : 'border-primary text-primary hover:border-emerald-500')} text-[9px] font-black uppercase tracking-widest transition-all cursor-pointer">
            ${isRevised ? 'REVISED ✓' : 'REVISE'}
          </button>
          ${model.resourceType === 'pdf' ? `
          <button type="button" data-action="focus"
                  class="px-3 py-2.5 border ${isAlt ? 'border-slate-950/40 text-slate-950 hover:bg-slate-950 hover:text-accent' : 'border-primary text-primary hover:border-accent hover:text-accent'} text-[9px] font-black uppercase tracking-widest transition-all text-center cursor-pointer">
            FOCUS
          </button>` : `
          <a href="${escapeHtml(buildFocusShieldUrl(model.title, model.subject))}"
             class="px-3 py-2.5 border ${isAlt ? 'border-slate-950/40 text-slate-950 hover:bg-slate-950 hover:text-accent' : 'border-primary text-primary hover:border-accent hover:text-accent'} text-[9px] font-black uppercase tracking-widest transition-all text-center">
            FOCUS
          </a>`}
          <button type="button" data-action="share"
                  class="px-3 py-2.5 border ${isAlt ? 'border-slate-950/40 text-slate-950 hover:bg-slate-950 hover:text-accent' : 'border-primary text-primary hover:border-accent'} text-[9px] font-black uppercase tracking-widest transition-all cursor-pointer flex-1">
            SHARE
          </button>
        </div>
        <button type="button" data-action="download"
                class="w-full bg-accent text-slate-950 py-3 text-[9px] font-black uppercase tracking-widest hover:bg-secondary hover:text-accent border-2 border-accent transition-all cursor-pointer">
          ${secondaryLabel}
        </button>
      </div>
    </div>
  `;

  attachMaterialActions(card, model, isAlt);
  return card;
}

// Unified Material UI creator (List View)
function createMaterialListItem(model, idx) {
  const prog = model.dbRow ? (progressMap[model.dbRow.id] || {}) : {};
  const isBookmarked = Boolean(prog.is_bookmarked);
  const isRevised = Boolean(prog.is_revised);
  const primaryLabel =
    model.resourceType === 'quiz' ? 'PLAY QUIZ' :
    model.resourceType === 'flashcards' ? 'STUDY DECK' : 'INSPECT';

  const item = document.createElement('div');
  item.className = 'flex flex-col lg:flex-row items-start lg:items-center justify-between p-6 border-2 border-primary bg-secondary hover:border-accent hover:bg-accent/5 transition-all w-full gap-6 duration-300 transform hover:-translate-y-0.5';

  const safeTitle = escapeHtml(model.title);
  item.innerHTML = `
    <div class="flex items-center gap-6 flex-1 w-full min-w-0">
        <span class="text-4xl select-none">${getFileIcon(model.resourceType)}</span>
        <div class="truncate flex-1 min-w-0">
            <h4 class="text-2xl font-black font-mono tracking-wide truncate" title="${safeTitle}">${escapeHtml(String(model.title).toUpperCase())}</h4>
            <p class="text-[10px] text-secondary">UPLOADER: ${escapeHtml(String(model.uploaderName).toUpperCase())} // FORMAT: ${escapeHtml(model.badgeLabel)}${model.subject ? ` // ${escapeHtml(model.subject.toUpperCase())}` : ''}</p>
        </div>
    </div>
    <div class="flex flex-wrap items-center gap-2.5 w-full lg:w-auto justify-start lg:justify-end">
        <button type="button" data-action="inspect"
                class="px-4 py-2 border border-primary/20 hover:border-accent hover:bg-accent hover:text-slate-950 text-[9px] font-black uppercase transition-all cursor-pointer">
            ${primaryLabel}
        </button>
        <button type="button" data-action="preview"
                class="px-4 py-2 border border-primary/20 hover:border-accent hover:bg-accent hover:text-slate-950 text-[9px] font-black uppercase transition-all cursor-pointer">
            PREVIEW
        </button>
        <button type="button" data-action="bookmark" title="${isBookmarked ? 'Remove Bookmark' : 'Bookmark Material'}"
                class="px-3 py-2 border ${isBookmarked ? 'bg-accent text-slate-950 border-accent' : 'border-primary/20'} hover:border-accent text-[9px] font-black uppercase transition-all cursor-pointer">
            <span class="material-symbols-outlined text-sm block">bookmark</span>
        </button>
        <button type="button" data-action="revise"
                class="px-3 py-2 border ${isRevised ? 'bg-emerald-500 text-slate-950 border-emerald-500' : 'border-primary/20'} hover:border-emerald-500 text-[9px] font-black uppercase transition-all cursor-pointer">
            ${isRevised ? 'REVISED ✓' : 'REVISE'}
        </button>
        ${model.resourceType === 'pdf' ? `
        <button type="button" data-action="focus"
                class="px-3 py-2 border border-primary/20 hover:border-accent hover:text-accent text-[9px] font-black uppercase transition-all cursor-pointer">
            FOCUS
        </button>` : `
        <a href="${escapeHtml(buildFocusShieldUrl(model.title, model.subject))}"
           class="px-3 py-2 border border-primary/20 hover:border-accent hover:text-accent text-[9px] font-black uppercase transition-all">
            FOCUS
        </a>`}
        <button type="button" data-action="share"
                class="px-3 py-2 border border-primary/20 hover:border-accent hover:bg-accent hover:text-slate-950 text-[9px] font-black uppercase transition-all cursor-pointer">
            SHARE
        </button>
        <button type="button" data-action="like"
                class="px-3 py-2 border border-primary/20 hover:border-accent hover:bg-accent hover:text-slate-950 text-[9px] font-black uppercase flex items-center gap-1 transition-all like-btn cursor-pointer">
            <span class="material-symbols-outlined text-sm">favorite</span>
            <span class="like-count">...</span>
        </button>
        ${model.resourceType === 'pdf' ? `
        <button type="button" data-action="download"
                class="px-4 py-2 bg-accent text-slate-950 hover:bg-secondary hover:text-accent border border-accent text-[9px] font-black uppercase transition-all cursor-pointer">
            DOWNLOAD
        </button>` : ''}
    </div>
  `;

  attachMaterialActions(item, model, false);
  return item;
}

// Navigation functionality
export function navigateInto(folderName) {
  currentPath.push(folderName);
  fetchAndRenderCurrentPath();
}

export function navigateUp() {
  if (currentPath.length > 0) {
    currentPath.pop();
    fetchAndRenderCurrentPath();
  }
}

export function navigateToPathIndex(index) {
  if (index === -1) {
    currentPath = [];
  } else {
    currentPath = currentPath.slice(0, index + 1);
  }
  fetchAndRenderCurrentPath();
}

// Topology styling switcher
export function setTopology(mode, triggerRender = true) {
  viewMode = mode;
  localStorage.setItem('ns-library-topology', mode);

  const gridBtn = document.getElementById('view-toggle-grid');
  const listBtn = document.getElementById('view-toggle-list');

  if (gridBtn && listBtn) {
    if (mode === 'grid') {
      gridBtn.classList.add('bg-accent', 'text-slate-950', 'border-accent');
      gridBtn.classList.remove('bg-transparent', 'text-primary', 'border-primary');
      listBtn.classList.remove('bg-accent', 'text-slate-950', 'border-accent');
      listBtn.classList.add('bg-transparent', 'text-primary', 'border-primary');
    } else {
      listBtn.classList.add('bg-accent', 'text-slate-950', 'border-accent');
      listBtn.classList.remove('bg-transparent', 'text-primary', 'border-primary');
      gridBtn.classList.remove('bg-accent', 'text-slate-950', 'border-accent');
      gridBtn.classList.add('bg-transparent', 'text-primary', 'border-primary');
    }
  }

  if (triggerRender) {
    renderExplorerItems();
  }
}

// Search function filtering
export function searchMaterials() {
  renderExplorerItems();
}

// Dynamic likes setup receiving the exact button reference (#27)
async function initLikeButton(fileId, isRegistered, likeBtn) {
  if (!likeBtn) return;

  const countEl = likeBtn.querySelector('.like-count');

  if (!isRegistered) {
    if (countEl) countEl.textContent = '0';
    likeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      showNotification('Likes only available for registered database nodes.', 'error');
    });
    return;
  }

  try {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;

    const { getLikeCount, hasLiked, toggleLike } = await import('./likes.js');
    const { count } = await getLikeCount(fileId);
    if (countEl) countEl.textContent = count || 0;

    if (user) {
      const isLiked = await hasLiked(fileId, user.id);
      if (isLiked) {
        likeBtn.classList.add('bg-accent', 'text-slate-950', 'border-accent');
      }
    }

    likeBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!user) {
        showNotification('Identification required for node sync.', 'error');
        return;
      }

      likeBtn.disabled = true;
      try {
        const res = await toggleLike(fileId, user.id);
        if (res.busy) return;
        const { count: newCount } = await getLikeCount(fileId);
        if (countEl) countEl.textContent = newCount || 0;

        if (res.action === 'liked') {
          likeBtn.classList.add('bg-accent', 'text-slate-950', 'border-accent');
        } else if (res.action === 'unliked') {
          likeBtn.classList.remove('bg-accent', 'text-slate-950', 'border-accent');
        } else if (res.error) {
          showNotification(res.error, 'error');
        }
      } finally {
        likeBtn.disabled = false;
      }
    });
  } catch (err) {
    console.error('Error loading likes component:', err);
    if (countEl) countEl.textContent = '0';
  }
}

// File icon selector
function getFileIcon(fileType) {
  const icons = {
    'pdf': '📄', 'quiz': '⚡', 'flashcards': '🗂️', 'sheet': '📐', 'video': '🎬',
    'doc': '📝', 'docx': '📝', 'ppt': '📊', 'pptx': '📊',
    'xls': '📈', 'xlsx': '📈', 'jpg': '🖼️', 'png': '🖼️', 'txt': '📝'
  };
  return icons[fileType] || '📄';
}

// View material logic with URL validation and server-side telemetry (#7, #27, #31)
export function viewMaterial(fileUrl, fileName) {
  const safeUrl = normalizeSupabaseStorageUrl(fileUrl);
  if (!isSafeSupabaseUrl(safeUrl)) {
    showNotification('Blocked unsafe external resource URL.', 'error');
    return;
  }

  const link = document.createElement('a');
  link.href = safeUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  import('./supabase.js').then(async ({ supabase: supabaseClient }) => {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session?.user) return;
    const { data, error } = await supabaseClient.rpc('increment_vault_counter', { p_counter_type: 'view' });
    if (!error && data?.success && (data.views >= 10 || data.first_day_views >= 5)) {
      const { awardBadgeDirect } = await import('./rewards.js');
      if (data.views >= 10) await awardBadgeDirect(session.user.id, 'vault_visitor');
      if (data.first_day_views >= 5) await awardBadgeDirect(session.user.id, 'speedy_notes');
    }
  }).catch(() => { });
}

// Download material with URL validation and server-side telemetry (#7, #27, #31)
export function downloadMaterial(fileUrl, fileName) {
  const safeUrl = normalizeSupabaseStorageUrl(fileUrl);
  if (!isSafeSupabaseUrl(safeUrl)) {
    showNotification('Blocked unsafe download URL.', 'error');
    return;
  }

  const link = document.createElement('a');
  link.href = safeUrl;
  link.download = fileName || 'material.pdf';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  import('./supabase.js').then(async ({ supabase: supabaseClient }) => {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session?.user) return;
    const { data, error } = await supabaseClient.rpc('increment_vault_counter', { p_counter_type: 'download' });
    if (!error && data?.success && data.downloads >= 25) {
      const { awardBadgeDirect } = await import('./rewards.js');
      await awardBadgeDirect(session.user.id, 'vault_leecher');
    }
  }).catch(() => { });
}

// Share material with telemetry
export function shareMaterial(fileUrl, fileName, isRegistered) {
  navigator.clipboard.writeText(fileUrl).then(() => {
    if (isRegistered) {
      showNotification('Material link copied to clipboard!', 'success');
      import('./supabase.js').then(async ({ supabase: supabaseClient }) => {
        const { data: { session } } = await supabaseClient.auth.getSession();
        if (session?.user) {
          import('./rewards.js').then(({ awardBadgeDirect }) => {
            awardBadgeDirect(session.user.id, 'study_buddy');
          });
        }
      });
    } else {
      showNotification('Link copied! Likes/Rewards unavailable for system uploads.', 'success');
    }
  }).catch(err => {
    console.error('Clipboard copy failed:', err);
  });
}

// Show loading spinner
function showLoadingSpinner(containerSelector) {
  const container = document.querySelector(containerSelector);
  if (!container) return;

  const loadingDiv = document.createElement('div');
  loadingDiv.className = 'col-span-full py-32 flex flex-col items-start border-t-2 border-primary';

  const h = document.createElement('div');
  h.className = 'text-8xl serif-display italic text-primary animate-pulse mb-8';
  h.textContent = 'Loading Archive...';

  const barContainer = document.createElement('div');
  barContainer.className = 'w-full h-1 bg-secondary relative overflow-hidden';

  const bar = document.createElement('div');
  bar.className = 'absolute inset-y-0 h-full bg-accent animate-[loading-bar_2s_infinite]';

  barContainer.appendChild(bar);
  loadingDiv.appendChild(h);
  loadingDiv.appendChild(barContainer);

  const style = document.createElement('style');
  style.textContent = `
    @keyframes loading-bar {
        0% { left: -100%; width: 50%; }
        100% { left: 100%; width: 50%; }
    }
  `;
  loadingDiv.appendChild(style);

  container.innerHTML = '';
  container.appendChild(loadingDiv);
}

// Show notification
function showNotification(message, type) {
  const notification = document.createElement('div');
  notification.className = `fixed bottom-0 right-0 p-12 z-50 transform translate-x-full transition-all duration-700 bg-secondary border border-primary border-l-8 ${type === 'success' ? 'border-green-500' : 'border-accent'} text-primary shadow-2xl`;
  const flexDiv = document.createElement('div');
  flexDiv.className = 'flex flex-col gap-4';

  const typeSpan = document.createElement('span');
  typeSpan.className = 'text-[9px] font-black tracking-[0.4em] uppercase text-secondary italic';
  typeSpan.textContent = 'System_Broadcast';

  const msgDiv = document.createElement('div');
  msgDiv.className = 'text-3xl serif-display italic';
  msgDiv.textContent = message;

  flexDiv.appendChild(typeSpan);
  flexDiv.appendChild(msgDiv);
  notification.appendChild(flexDiv);

  document.body.appendChild(notification);
  setTimeout(() => notification.classList.remove('translate-x-full'), 100);

  setTimeout(() => {
    notification.classList.add('translate-x-full');
    setTimeout(() => notification.remove(), 700);
  }, 4000);
}
