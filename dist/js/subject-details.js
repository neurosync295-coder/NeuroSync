import { supabase } from './supabase.js';

// Materials structure will be loaded dynamically from JSON files
let materialsStructure = {};

// Initialize subject details functionality
export async function initSubjectDetails() {
  const urlParams = new URLSearchParams(window.location.search);
  const subject = urlParams.get('subject');
  const userClass = urlParams.get('class') || "Class 10";

  if (!subject) {
    showNotification('No subject specified.', 'error');
    return;
  }

  const titleEl = document.getElementById('subject-title');
  if (titleEl) {
    titleEl.innerHTML = '';
    const subjectText = document.createTextNode(subject + ' ');
    const br = document.createElement('br');
    const archivesSpan = document.createElement('span');
    archivesSpan.className = 'not-italic text-primary';
    archivesSpan.textContent = ' Archives.';

    titleEl.appendChild(subjectText);
    titleEl.appendChild(br);
    titleEl.appendChild(archivesSpan);
  }

  // Update vector ID for flavor
  const vectorEl = document.getElementById('vector-id');
  if (vectorEl) {
    vectorEl.textContent = `0x${Math.floor(Math.random() * 0xFFF).toString(16).toUpperCase().padStart(3, '0')}`;
  }

  // Wait for auth session to be ready
  const { data: { session } } = await supabase.auth.getSession();

  loadSubjectDetails(subject, userClass, session?.user);
}

// Load and display subject details
export async function loadSubjectDetails(subject, userClass, user) {
  try {
    showLoadingSpinner('#files-container');

    const types = {};
    const storageClass = userClass.replace('Class ', '') + 'th';

    // 1. Try to list folders (material types) inside [storageClass]/[subject] in Storage
    try {
        const { data: storageTypes, error: typeErr } = await supabase.storage
            .from('study-materials')
            .list(`${storageClass}/${subject}`, { limit: 100 });
            
        if (!typeErr && storageTypes && storageTypes.length > 0) {
            // Fetch all approved files from DB for this subject and class level to merge metadata
            const classVariants = [userClass];
            if (userClass.startsWith('Class ')) {
                classVariants.push(userClass.replace('Class ', '') + 'th');
            }
            const { data: dbFiles } = await supabase
                .from('study_materials')
                .select('*')
                .eq('status', 'approved')
                .in('class_level', classVariants)
                .eq('subject', subject);
                
            const dbLookup = {};
            (dbFiles || []).forEach(f => {
                if (f.file_path) {
                    dbLookup[f.file_path.toLowerCase()] = f;
                    // Also lookup by just filename as fallback
                    const parts = f.file_path.split('/');
                    dbLookup[parts[parts.length - 1].toLowerCase()] = f;
                }
            });

            const directFiles = [];
            const subfolders = [];

            storageTypes.forEach(item => {
                if (item.name !== '.keep' && item.name !== '.emptyFolderPlaceholder') {
                    if (item.id === null) {
                        subfolders.push(item.name);
                    } else if (item.name.toLowerCase().endsWith('.pdf')) {
                        directFiles.push(item);
                    }
                }
            });

            // 1. Process files placed directly inside the subject folder
            if (directFiles.length > 0) {
                const defaultType = 'Notes';
                if (!types[defaultType]) types[defaultType] = [];
                
                for (const file of directFiles) {
                    const filePath = `${storageClass}/${subject}/${file.name}`;
                    const { data: { publicUrl } } = supabase.storage
                        .from('study-materials')
                        .getPublicUrl(filePath);
                        
                    const matchedDbRow = dbLookup[filePath.toLowerCase()] || dbLookup[file.name.toLowerCase()];
                    if (matchedDbRow) {
                        types[defaultType].push({
                            ...matchedDbRow,
                            file_url: publicUrl
                        });
                    } else {
                        types[defaultType].push({
                            id: 'storage-' + Math.random().toString(36).substr(2, 9),
                            title: file.name.replace(/\.pdf$/i, '').replace(/_/g, ' ').replace(/%20/g, ' '),
                            description: 'Manually uploaded study notes module.',
                            material_type: defaultType,
                            class_level: userClass,
                            subject: subject,
                            file_url: publicUrl,
                            file_path: filePath,
                            file_size_bytes: file.metadata?.size || 0,
                            credit_author: 'System Admin',
                            uploader_name: 'Admin',
                            uploader_email: 'admin@neurosync.com',
                            created_at: file.created_at || new Date().toISOString()
                        });
                    }
                }
            }

            // 2. Process folders inside the subject folder
            for (const folderName of subfolders) {
                const { data: filesInFolder, error: filesErr } = await supabase.storage
                    .from('study-materials')
                    .list(`${storageClass}/${subject}/${folderName}`, { limit: 100 });
                    
                if (!filesErr && filesInFolder && filesInFolder.length > 0) {
                    if (!types[folderName]) types[folderName] = [];
                    
                    for (const file of filesInFolder) {
                        if (file.id !== null && file.name !== '.keep' && file.name !== '.emptyFolderPlaceholder' && file.name.toLowerCase().endsWith('.pdf')) {
                            const filePath = `${storageClass}/${subject}/${folderName}/${file.name}`;
                            const { data: { publicUrl } } = supabase.storage
                                .from('study-materials')
                                .getPublicUrl(filePath);
                                
                            const matchedDbRow = dbLookup[filePath.toLowerCase()] || dbLookup[file.name.toLowerCase()];
                            if (matchedDbRow) {
                                types[folderName].push({
                                    ...matchedDbRow,
                                    file_url: publicUrl
                                });
                            } else {
                                types[folderName].push({
                                    id: 'storage-' + Math.random().toString(36).substr(2, 9),
                                    title: file.name.replace(/\.pdf$/i, '').replace(/_/g, ' ').replace(/%20/g, ' '),
                                    description: 'Manually uploaded study notes module.',
                                    material_type: folderName,
                                    class_level: userClass,
                                    subject: subject,
                                    file_url: publicUrl,
                                    file_path: filePath,
                                    file_size_bytes: file.metadata?.size || 0,
                                    credit_author: 'System Admin',
                                    uploader_name: 'Admin',
                                    uploader_email: 'admin@neurosync.com',
                                    created_at: file.created_at || new Date().toISOString()
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    materialsStructure[userClass] = { [subject]: types };
    displaySubjectFiles(subject, userClass, user);

  } catch (error) {
    console.error('Error loading subject details:', error);
    showNotification('Neural Archive Sync Failed.', 'error');
  }
}

// Display subject files
function displaySubjectFiles(subject, userClass, user) {
  const container = document.getElementById('files-container');
  if (!container) return;

  const classData = materialsStructure[userClass];
  if (!classData || !classData[subject]) {
    const errorDiv = document.createElement('div');
    errorDiv.className = 'col-span-full border-4 border-primary p-20 text-left bg-secondary';

    const h3 = document.createElement('h3');
    h3.className = 'text-6xl serif-display italic text-primary mb-6';
    h3.textContent = 'Archive_Empty.';

    const p = document.createElement('p');
    p.className = 'text-[10px] text-accent font-black uppercase tracking-[0.4em]';
    p.textContent = 'ERR_0x404 // SUBJECT_DATA_NOT_FOUND';

    errorDiv.appendChild(h3);
    errorDiv.appendChild(p);
    container.appendChild(errorDiv);
    return;
  }

  const subjectData = classData[subject];
  const subKeys = Object.keys(subjectData);
  let totalFiles = 0;
  let sectionsHTML = '';

  // Count total files and build sections
  container.innerHTML = '';
  subKeys.forEach((sub, subIdx) => {
    const subData = subjectData[sub];
    let subFileCount = 0;
    const sectionFiles = [];

    if (Array.isArray(subData)) {
      subFileCount = subData.length;
      totalFiles += subFileCount;
      subData.forEach((file, fileIdx) => {
        sectionFiles.push({ type: 'file', content: generateFileCard(file, userClass, subject, sub, null, fileIdx, user) });
      });
    } else {
      // Nested folders
      Object.keys(subData).forEach(subSub => {
        const subSubData = subData[subSub];
        if (Array.isArray(subSubData)) {
          subFileCount += subSubData.length;
          totalFiles += subSubData.length;
          sectionFiles.push({ type: 'header', text: `Sub_Vector // ${subSub}`, count: subSubData.length });
          subSubData.forEach((file, fileIdx) => {
            sectionFiles.push({ type: 'file', content: generateFileCard(file, userClass, subject, sub, subSub, fileIdx, user) });
          });
        }
      });
    }

    const sectionDiv = document.createElement('div');
    sectionDiv.className = 'folder-section group/folder';
    sectionDiv.setAttribute('data-folder', sub);

    const btn = document.createElement('button');
    btn.onclick = () => window.toggleFolder(btn);
    btn.className = 'w-full flex flex-col lg:flex-row items-end justify-between mb-12 gap-12 text-left hover:bg-[var(--accent-signal-dim)] p-4 -m-4 transition-all duration-300 border-0 bg-transparent cursor-pointer';

    btn.innerHTML = `
        <div class="flex-1">
            <div class="flex items-center gap-4 mb-6">
                <span class="text-[9px] font-black font-mono text-muted tracking-[0.4em]">FRAGMENT_0${subIdx + 1}</span>
                <span class="h-px w-12 bg-primary"></span>
                <span class="text-accent font-black tracking-[0.5em] uppercase text-[9px] italic">CHAPTER_ARCHIVE</span>
            </div>
            <div class="flex items-center gap-6">
                <span class="text-4xl serif-display text-accent transition-transform duration-300 group-[.is-open]/folder:rotate-45">+</span>
                <h4 class="text-5xl lg:text-6xl serif-display leading-none text-primary italic">${sub.replace(/</g, '&lt;')}</h4>
            </div>
        </div>
        <div class="text-right border-r border-primary pr-8">
            <div class="text-[9px] font-black uppercase tracking-widest text-muted mb-2">Logs_Count</div>
            <div class="text-xs font-bold font-mono text-primary tracking-widest uppercase">${subFileCount} NODES</div>
        </div>
    `;

    const grid = document.createElement('div');
    grid.className = 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-y-24 gap-x-12 file-grid hidden pt-12';

    sectionFiles.forEach(item => {
      if (item.type === 'file') {
        const temp = document.createElement('div');
        temp.innerHTML = item.content;
        grid.appendChild(temp.firstElementChild);
      } else {
        const header = document.createElement('div');
        header.className = 'col-span-full pt-12 mt-12 border-t border-primary flex items-center justify-between';
        header.innerHTML = `
            <span class="text-[10px] font-black tracking-[0.4em] text-muted uppercase font-mono italic"></span>
            <span class="h-px flex-1 mx-8 bg-secondary"></span>
            <span class="text-[9px] font-black text-accent font-mono tracking-widest"></span>
        `;
        header.querySelector('span:first-child').textContent = item.text;
        header.querySelector('span:last-child').textContent = `${item.count} FILES`;
        grid.appendChild(header);
      }
    });

    sectionDiv.appendChild(btn);
    sectionDiv.appendChild(grid);
    container.appendChild(sectionDiv);
  });

  // Update file count in header
  const countEl = document.getElementById('file-count');
  if (countEl) {
      countEl.textContent = `${totalFiles} NODES_SYNCED`;
  }

  // Search Logic
  setupSearch(container);

  // View Toggle Logic
  setupViewToggle(container);
}

// Toggle folder expansion
export function toggleFolder(headerBtn) {
  const section = headerBtn.closest('.folder-section');
  const grid = section.querySelector('.file-grid');
  const isOpen = section.classList.toggle('is-open');

  if (isOpen) {
    grid.classList.remove('hidden');
    grid.classList.add('grid');
  } else {
    grid.classList.add('hidden');
    grid.classList.remove('grid');
  }
}

function generateFileCard(file, userClass, subject, sub, subSub, index, user) {
  const fileExt = (file.file_path || '').split('.').pop().toUpperCase();
  const fileName = file.title || 'Untitled_Node';
  const fileId = file.id;
  const path = file.file_url || '';

  const isAlt = index % 2 === 1;
  const safeFileId = fileId.toString().replace(/\./g, '-');

  // Initialize likes
  initLikeButton(fileId, user);

  return `
    <div class="file-card group relative p-10 border-2 transition-all duration-300 flex flex-col justify-between h-full min-h-[340px] cursor-default
                ${isAlt ? 'bg-accent text-slate-950 border-accent' : 'bg-secondary text-primary border-primary'}">
      
      <div class="relative z-10 h-full flex flex-col">
        <div class="flex items-center justify-between mb-8">
           <span class="text-[9px] font-black px-3 py-1 border-2 ${isAlt ? 'border-slate-950 text-slate-950' : 'border-accent text-accent'} uppercase tracking-widest">${fileExt}</span>
           <span class="text-[9px] font-bold font-mono uppercase tracking-tighter ${isAlt ? 'text-slate-950/40' : 'text-secondary'}">0x${index.toString(16).toUpperCase()}</span>
        </div>
        
        <div class="flex-1">
          <h5 class="text-3xl lg:text-4xl serif-display italic leading-tight mb-4 group-hover:underline decoration-accent decoration-3 transition-all truncate" 
              title="${fileName.replace(/"/g, '&quot;')}"
              style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"
              data-text-filename="${fileName.replace(/"/g, '&quot;')}">${fileName.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</h5>
          <div class="flex items-center gap-2 mb-8">
            <span class="text-[40px] grayscale contrast-125">${getFileIcon(fileExt.toLowerCase())}</span>
          </div>
        </div>

        <div class="mt-8 pt-8 border-t-2 ${isAlt ? 'border-slate-950/10' : 'border-primary/10'} flex flex-col gap-4">
          <div class="flex gap-2">
            <button onclick="window.viewMaterial('${path.replace(/'/g, "\\'")}', '${fileName.replace(/'/g, "\\'")}')"
                    class="bg-primary text-primary px-4 py-3 flex-1 text-[9px] font-black uppercase tracking-widest hover:bg-accent hover:text-slate-950 hover:border-accent transition-all ${isAlt ? 'border border-slate-950/20' : 'border border-primary/20'} cursor-pointer">
              INSPECT
            </button>
            <button id="like-${safeFileId}" 
                    class="px-4 py-3 border-2 ${isAlt ? 'border-slate-950 text-slate-950 hover:bg-slate-950 hover:text-accent' : 'border-primary text-primary hover:bg-accent hover:text-slate-950 hover:border-accent'} text-[9px] font-black uppercase flex items-center justify-center gap-2 transition-all like-btn cursor-pointer"
                    data-file-id="${fileId}">
              <span class="material-symbols-outlined text-sm">favorite</span>
              <span class="like-count">...</span>
            </button>
          </div>
          <button onclick="window.downloadMaterial('${path.replace(/'/g, "\\'")}', '${fileName.replace(/'/g, "\\'")}')"
                  class="w-full bg-accent text-slate-950 py-3 text-[9px] font-black uppercase tracking-widest hover:bg-secondary hover:text-accent border-2 border-accent transition-all cursor-pointer">
            SYNCHRONIZE_DATA
          </button>
        </div>
      </div>
    </div>
  `;
}

function setupSearch(container) {
  const searchInput = document.getElementById('modal-search');
  if (!searchInput) return;

  searchInput.addEventListener('input', (e) => {
    const query = e.target.value.toLowerCase().trim();
    const folderSections = container.querySelectorAll('.folder-section');

    folderSections.forEach(section => {
      const fileCards = section.querySelectorAll('.file-card');
      const grid = section.querySelector('.file-grid');
      let hasVisibleFiles = false;

      fileCards.forEach(card => {
        const title = card.querySelector('h5')?.textContent.toLowerCase() || '';
        const isVisible = !query || title.includes(query);
        card.style.display = isVisible ? 'flex' : 'none';
        if (isVisible) hasVisibleFiles = true;
      });

      // Show section if it has matches, and auto-expand if searching
      section.style.display = hasVisibleFiles ? 'block' : 'none';
      if (query && hasVisibleFiles) {
        section.classList.add('is-open');
        grid.classList.remove('hidden');
        grid.classList.add('grid');
      } else if (!query) {
        // Keep as is or collapse? Usually collapse if no query and wasn't manually opened.
        // For now, let's leave manually opened ones open.
      }
    });
  });
}

function setupViewToggle(container) {
  const gridBtn = document.getElementById('view-toggle-grid');
  const listBtn = document.getElementById('view-toggle-list');

  if (!gridBtn || !listBtn) return;

  gridBtn.addEventListener('click', () => {
    const grids = container.querySelectorAll('.file-grid');
    grids.forEach(grid => {
      grid.classList.remove('lg:grid-cols-1');
      grid.classList.add('lg:grid-cols-3');
    });
    gridBtn.classList.add('bg-accent', 'text-slate-950', 'border-accent');
    gridBtn.classList.remove('bg-transparent', 'text-primary', 'border-primary');
    listBtn.classList.remove('bg-accent', 'text-slate-950', 'border-accent');
    listBtn.classList.add('bg-transparent', 'text-primary', 'border-primary');
  });

  listBtn.addEventListener('click', () => {
    const grids = container.querySelectorAll('.file-grid');
    grids.forEach(grid => {
      grid.classList.remove('lg:grid-cols-3');
      grid.classList.add('lg:grid-cols-1');
    });
    listBtn.classList.add('bg-accent', 'text-slate-950', 'border-accent');
    listBtn.classList.remove('bg-transparent', 'text-primary', 'border-primary');
    gridBtn.classList.remove('bg-accent', 'text-slate-950', 'border-accent');
    gridBtn.classList.add('bg-transparent', 'text-primary', 'border-primary');
  });
}

// Initialize like button functionality
async function initLikeButton(fileId, user) {
  setTimeout(async () => {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fileId);
    const safeId = fileId.replace(/\./g, '-');
    const likeBtn = document.getElementById(`like-${safeId}`);
    if (!likeBtn) return;

    const countEl = likeBtn.querySelector('.like-count');

    if (!isUuid) {
      if (countEl) countEl.textContent = '0';
      likeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        showNotification('Likes only available for registered database nodes.', 'error');
      });
      return;
    }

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

      const res = await toggleLike(fileId, user.id);
      const { count: newCount } = await getLikeCount(fileId);
      if (countEl) countEl.textContent = newCount || 0;

      if (res.action === 'liked') {
        likeBtn.classList.add('bg-accent', 'text-slate-950', 'border-accent');
      } else {
        likeBtn.classList.remove('bg-accent', 'text-slate-950', 'border-accent');
      }
    });
  }, 150);
}

// Get file icon based on type
function getFileIcon(fileType) {
  const icons = {
    'pdf': '📄', 'doc': '📝', 'docx': '📝', 'ppt': '📊', 'pptx': '📊',
    'xls': '📈', 'xlsx': '📈', 'jpg': '🖼️', 'png': '🖼️', 'txt': '📝'
  };
  return icons[fileType] || '📄';
}

// Show loading spinner
function showLoadingSpinner(containerSelector) {
  const container = document.querySelector(containerSelector);
  if (!container) return;
  const loadingDiv = document.createElement('div');
  loadingDiv.className = 'col-span-full py-32 flex flex-col items-start border-t-2 border-primary';

  const h = document.createElement('div');
  h.className = 'text-8xl serif-display italic text-primary animate-pulse mb-8';
  h.textContent = 'Synchronizing Archive...';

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

// Navigation functions
export function viewMaterial(fileUrl, fileName) {
  const link = document.createElement('a');
  link.href = fileUrl;
  link.target = '_blank';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function downloadMaterial(fileUrl, fileName) {
  const link = document.createElement('a');
  link.href = fileUrl;
  link.download = fileName;
  link.target = '_blank';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

window.viewMaterial = viewMaterial;
window.downloadMaterial = downloadMaterial;
window.initSubjectDetails = initSubjectDetails;
window.toggleFolder = toggleFolder;
