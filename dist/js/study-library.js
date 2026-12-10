import { supabase } from './supabase.js';
import { escapeHtml, isSafeSupabaseUrl, normalizeClassGrade } from './utils.js';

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
  }

  loadStudyMaterials();
}

// Load database metadata and initial root path
export async function loadStudyMaterials() {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;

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
      .in('class_level', classVariants);

    dbFilesLookup = {};
    (dbFiles || []).forEach(f => {
      if (f.file_path) {
        dbFilesLookup[f.file_path.toLowerCase()] = f;
      }
    });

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

// Render folder and file items based on current view mode
function renderExplorerItems() {
  const container = document.getElementById('materials-container');
  if (!container) return;

  container.innerHTML = '';

  // Update layout classes on the container based on viewMode
  if (viewMode === 'list') {
    container.className = 'flex flex-col gap-6 w-full col-span-full';
  } else {
    container.className = 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-y-24 gap-x-12';
  }

  // Filter elements matching search query in real-time
  const searchQuery = (document.getElementById('search-input')?.value || '').toLowerCase().trim();
  const itemsToRender = rawItemsList.filter(item => {
    if (!searchQuery) return true;
    const cleanName = item.name.replace(/\.pdf$/i, '').replace(/_/g, ' ').toLowerCase();
    return cleanName.includes(searchQuery) || item.name.toLowerCase().includes(searchQuery);
  });

  if (itemsToRender.length === 0) {
    const errorDiv = document.createElement('div');
    errorDiv.className = 'col-span-full border-4 border-primary p-20 text-left bg-secondary';

    const h3 = document.createElement('h3');
    h3.className = 'text-6xl serif-display italic text-primary mb-6';
    h3.textContent = 'Directory_Empty.';

    const p = document.createElement('p');
    p.className = 'text-[10px] text-accent font-black uppercase tracking-[0.4em]';
    p.textContent = 'NO_ITEMS_FOUND';

    errorDiv.appendChild(h3);
    errorDiv.appendChild(p);
    container.appendChild(errorDiv);
    return;
  }

  // Separate folders and files
  const folders = itemsToRender.filter(item => item.id === null);
  const files = itemsToRender.filter(item => item.id !== null);

  // Render Folders first
  folders.forEach((folder, idx) => {
    if (viewMode === 'list') {
      container.appendChild(createFolderListItem(folder, idx));
    } else {
      container.appendChild(createFolderGridCard(folder, idx));
    }
  });

  // Render Files next
  files.forEach((file, idx) => {
    if (viewMode === 'list') {
      container.appendChild(createFileListItem(file, idx));
    } else {
      container.appendChild(createFileGridCard(file, idx));
    }
  });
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

// File Card UI creator (Grid View)
function createFileGridCard(file, idx) {
  const fileExt = file.name.split('.').pop().toUpperCase();
  const filePath = [storageClass, ...currentPath, file.name].join('/');
  const matchedDbRow = dbFilesLookup[filePath.toLowerCase()];

  const fileId = matchedDbRow ? matchedDbRow.id : 'storage-' + Math.random().toString(36).substr(2, 9);
  const title = matchedDbRow ? matchedDbRow.title : file.name.replace(/\.pdf$/i, '').replace(/_/g, ' ').replace(/%20/g, ' ');
  const description = matchedDbRow ? (matchedDbRow.description || 'Manually uploaded study notes module.') : 'Manually uploaded study notes module.';
  const uploaderName = matchedDbRow ? (matchedDbRow.uploader_name || 'Student') : 'System Upload';

  const { data: { publicUrl } } = supabase.storage
    .from('study-materials')
    .getPublicUrl(filePath);

  const card = document.createElement('div');
  const isAlt = idx % 2 === 1;

  card.className = `file-card group relative p-10 border-2 transition-all duration-300 flex flex-col justify-between h-full min-h-[340px] cursor-default transform hover:-translate-y-1
                    ${isAlt ? 'bg-accent text-slate-950 border-accent' : 'bg-secondary text-primary border-primary'}`;

  const safeTitle = escapeHtml(title);
  card.innerHTML = `
    <div class="relative z-10 h-full flex flex-col justify-between">
      <div>
        <div class="flex items-center justify-between mb-8">
           <span class="text-[9px] font-black px-3 py-1 border-2 ${isAlt ? 'border-slate-950 text-slate-950' : 'border-accent text-accent'} uppercase tracking-widest">${escapeHtml(fileExt)}</span>
           <span class="text-[9px] font-bold font-mono uppercase tracking-tighter ${isAlt ? 'text-slate-950/40' : 'text-secondary'}">0x${idx.toString(16).toUpperCase()}</span>
        </div>
        
        <div>
          <h5 class="text-3xl lg:text-4xl serif-display italic leading-tight mb-4 group-hover:underline decoration-accent decoration-3 transition-all truncate" 
              title="${safeTitle}"
              style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${safeTitle}</h5>
          <div class="flex items-center gap-2 mb-8">
            <span class="text-[40px] grayscale contrast-125">${getFileIcon(fileExt.toLowerCase())}</span>
          </div>
          <p class="text-[10px] leading-relaxed uppercase opacity-80 mb-6">${escapeHtml(description)}</p>
          <div class="text-[8px] font-mono tracking-wider opacity-60">UPLOADER: ${escapeHtml(String(uploaderName).toUpperCase())}</div>
        </div>
      </div>

      <div class="mt-8 pt-8 border-t-2 ${isAlt ? 'border-slate-950/10' : 'border-primary/10'} flex flex-col gap-4">
        <div class="flex gap-2">
          <button type="button" data-action="inspect"
                  class="bg-primary text-primary px-3 py-3 flex-1 text-[9px] font-black uppercase tracking-widest hover:bg-accent hover:text-slate-950 hover:border-accent transition-all ${isAlt ? 'border border-slate-950/20' : 'border border-primary/20'} cursor-pointer">
            INSPECT
          </button>
          <button type="button" data-action="share"
                  class="bg-primary text-primary px-3 py-3 border border-primary/20 hover:border-accent hover:bg-accent hover:text-slate-950 text-[9px] font-black uppercase tracking-widest transition-all cursor-pointer" title="Share Notes">
            SHARE
          </button>
          <button type="button" data-action="like"
                  class="px-3 py-3 border-2 ${isAlt ? 'border-slate-950 text-slate-950 hover:bg-slate-950 hover:text-accent' : 'border-primary text-primary hover:bg-accent hover:text-slate-950 hover:border-accent'} text-[9px] font-black uppercase flex items-center justify-center gap-1 transition-all like-btn cursor-pointer">
            <span class="material-symbols-outlined text-sm">favorite</span>
            <span class="like-count">...</span>
          </button>
        </div>
        <button type="button" data-action="download"
                class="w-full bg-accent text-slate-950 py-3 text-[9px] font-black uppercase tracking-widest hover:bg-secondary hover:text-accent border-2 border-accent transition-all cursor-pointer">
          SYNCHRONIZE_DATA
        </button>
      </div>
    </div>
  `;

  card.querySelector('[data-action="inspect"]').addEventListener('click', () => viewMaterial(publicUrl, title));
  card.querySelector('[data-action="share"]').addEventListener('click', () => shareMaterial(publicUrl, title, !!matchedDbRow));
  card.querySelector('[data-action="download"]').addEventListener('click', () => downloadMaterial(publicUrl, title));
  const likeBtn = card.querySelector('[data-action="like"]');
  initLikeButton(fileId, !!matchedDbRow, likeBtn);

  return card;
}

// File UI creator (List View)
function createFileListItem(file, idx) {
  const fileExt = file.name.split('.').pop().toUpperCase();
  const filePath = [storageClass, ...currentPath, file.name].join('/');
  const matchedDbRow = dbFilesLookup[filePath.toLowerCase()];

  const fileId = matchedDbRow ? matchedDbRow.id : 'storage-' + Math.random().toString(36).substr(2, 9);
  const title = matchedDbRow ? matchedDbRow.title : file.name.replace(/\.pdf$/i, '').replace(/_/g, ' ').replace(/%20/g, ' ');
  const uploaderName = matchedDbRow ? (matchedDbRow.uploader_name || 'Student') : 'System Upload';

  const { data: { publicUrl } } = supabase.storage
    .from('study-materials')
    .getPublicUrl(filePath);

  const item = document.createElement('div');
  item.className = 'flex flex-col lg:flex-row items-start lg:items-center justify-between p-6 border-2 border-primary bg-secondary hover:border-accent hover:bg-accent/5 transition-all w-full gap-6 duration-300 transform hover:-translate-y-0.5';

  const safeTitle = escapeHtml(title);
  item.innerHTML = `
    <div class="flex items-center gap-6 flex-1 w-full">
        <span class="text-4xl select-none">${getFileIcon(fileExt.toLowerCase())}</span>
        <div class="truncate flex-1">
            <h4 class="text-2xl font-black font-mono tracking-wide truncate" title="${safeTitle}">${escapeHtml(String(title).toUpperCase())}</h4>
            <p class="text-[10px] text-secondary">UPLOADER: ${escapeHtml(String(uploaderName).toUpperCase())} // FORMAT: ${escapeHtml(fileExt)}</p>
        </div>
    </div>
    <div class="flex flex-wrap items-center gap-4 w-full lg:w-auto justify-start lg:justify-end">
        <button type="button" data-action="inspect"
                class="px-4 py-2 border border-primary/20 hover:border-accent hover:bg-accent hover:text-slate-950 text-[9px] font-black uppercase transition-all cursor-pointer">
            INSPECT
        </button>
        <button type="button" data-action="share"
                class="px-4 py-2 border border-primary/20 hover:border-accent hover:bg-accent hover:text-slate-950 text-[9px] font-black uppercase transition-all cursor-pointer">
            SHARE
        </button>
        <button type="button" data-action="like"
                class="px-3 py-2 border border-primary/20 hover:border-accent hover:bg-accent hover:text-slate-950 text-[9px] font-black uppercase flex items-center gap-1 transition-all like-btn cursor-pointer">
            <span class="material-symbols-outlined text-sm">favorite</span>
            <span class="like-count">...</span>
        </button>
        <button type="button" data-action="download"
                class="px-4 py-2 bg-accent text-slate-950 hover:bg-secondary hover:text-accent border border-accent text-[9px] font-black uppercase transition-all cursor-pointer">
            DOWNLOAD
        </button>
    </div>
  `;

  item.querySelector('[data-action="inspect"]').addEventListener('click', () => viewMaterial(publicUrl, title));
  item.querySelector('[data-action="share"]').addEventListener('click', () => shareMaterial(publicUrl, title, !!matchedDbRow));
  item.querySelector('[data-action="download"]').addEventListener('click', () => downloadMaterial(publicUrl, title));
  const likeBtn = item.querySelector('[data-action="like"]');
  initLikeButton(fileId, !!matchedDbRow, likeBtn);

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
    'pdf': '📄', 'doc': '📝', 'docx': '📝', 'ppt': '📊', 'pptx': '📊',
    'xls': '📈', 'xlsx': '📈', 'jpg': '🖼️', 'png': '🖼️', 'txt': '📝'
  };
  return icons[fileType] || '📄';
}

// View material logic with URL validation and server-side telemetry (#7, #27, #31)
export function viewMaterial(fileUrl, fileName) {
  if (!isSafeSupabaseUrl(fileUrl)) {
    showNotification('Blocked unsafe external resource URL.', 'error');
    return;
  }

  const link = document.createElement('a');
  link.href = fileUrl;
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
  if (!isSafeSupabaseUrl(fileUrl)) {
    showNotification('Blocked unsafe download URL.', 'error');
    return;
  }

  const link = document.createElement('a');
  link.href = fileUrl;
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
