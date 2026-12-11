import { supabase } from './supabase.js';

// Escape untrusted text before inserting into HTML
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

// Allowed Supabase project host (pinned to prevent arbitrary *.supabase.co URLs)
export const ALLOWED_SUPABASE_HOST = 'wpluzesjitwmklpwvqlv.supabase.co';

// RFC-3986 encode each path segment of a Supabase Storage URL (notably `'`, `(`, `)`, spaces)
export function normalizeSupabaseStorageUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (/[\x00-\x1F\x7F\\<>"]/.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.hostname !== ALLOWED_SUPABASE_HOST) {
      return trimmed;
    }
    parsed.pathname = parsed.pathname
      .split('/')
      .map((seg) => {
        if (!seg) return '';
        let decoded = seg;
        try {
          decoded = decodeURIComponent(seg);
        } catch {
          decoded = seg;
        }
        return encodeURIComponent(decoded).replace(
          /[!'()*]/g,
          (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
        );
      })
      .join('/');
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

export function getSafeStoragePublicUrl(bucket, filePath) {
  const { data } = supabase.storage.from(bucket).getPublicUrl(filePath);
  return normalizeSupabaseStorageUrl(data?.publicUrl || '');
}

// Validate that an external image/file URL uses https, belongs to this Supabase project, and contains no CSS/URI injection chars
export function isSafeSupabaseUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (/[\s'"()\\<>\x00-\x1F\x7F]/.test(url)) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
    return parsed.hostname === ALLOWED_SUPABASE_HOST;
  } catch {
    return false;
  }
}

// Validate profile photo URLs: pinned Supabase storage OR Google OAuth avatar CDN
export function isSafeProfilePhotoUrl(url) {
  if (isSafeSupabaseUrl(url)) return true;
  if (!url || typeof url !== 'string') return false;
  if (/[\s'"()\\<>\x00-\x1F\x7F]/.test(url)) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
    return /^[a-z0-9-]+\.googleusercontent\.com$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

// Canonicalize class/grade values (e.g., "10th", "10", "Class 10") -> "Class 10"
export function normalizeClassGrade(raw) {
  if (!raw) return '';
  const str = String(raw).trim();
  const stripped = str.replace(/\s+/g, '').replace(/class/i, '').replace(/[^0-9]/g, '');
  const num = parseInt(stripped, 10);
  if (isNaN(num) || num < 1 || num > 12) return str;
  return `Class ${num}`;
}

// Canonical class storage folder whitelist (#42)
export const CLASS_PATH_MAP = {
  'Class 9': '9th',
  'Class 10': '10th',
  'Class 11': '11th',
  'Class 12': '12th'
};

export function getClassStoragePath(classLevel) {
  const canonical = normalizeClassGrade(classLevel);
  const mapped = CLASS_PATH_MAP[canonical];
  if (!mapped) {
    throw new Error(`Invalid class level for storage: ${classLevel}`);
  }
  return mapped;
}

export const VAULT_FOLDERS = [
  'Notes',
  'Chapter Wise Questions',
  'Formula Sheets',
  'Practice Paper',
  "Pyq's",
  'NCERT Exemplar & HOTS',
  'Case Study & Assertion-Reasoning',
  'Mind Maps & One-Shot Revision',
  'Syllabus & Exam Blueprint',
  'Practicals & Map Work'
];

export const FOLDER_TO_MATERIAL_TYPE = {
  'Notes': 'Notes',
  'Chapter Wise Questions': 'Question Paper',
  'Formula Sheets': 'Reference',
  'Practice Paper': 'Practice Paper',
  "Pyq's": 'PYQ',
  'NCERT Exemplar & HOTS': 'Reference',
  'Case Study & Assertion-Reasoning': 'Question Paper',
  'Mind Maps & One-Shot Revision': 'Notes',
  'Syllabus & Exam Blueprint': 'Reference',
  'Practicals & Map Work': 'Reference'
};

export function resolveVaultFolder(folderOrType) {
  const raw = String(folderOrType || '').trim();
  if (VAULT_FOLDERS.includes(raw)) return raw;
  if (/pyq/i.test(raw)) return "Pyq's";
  if (/practice/i.test(raw)) return 'Practice Paper';
  if (/formula/i.test(raw)) return 'Formula Sheets';
  if (/chapter|question/i.test(raw)) return 'Chapter Wise Questions';
  if (/exemplar|hots/i.test(raw)) return 'NCERT Exemplar & HOTS';
  if (/case|assertion/i.test(raw)) return 'Case Study & Assertion-Reasoning';
  if (/mind|one-shot|revision/i.test(raw)) return 'Mind Maps & One-Shot Revision';
  if (/syllabus|blueprint/i.test(raw)) return 'Syllabus & Exam Blueprint';
  if (/practical|map|lab/i.test(raw)) return 'Practicals & Map Work';
  return 'Notes';
}

// Reorganize study-materials object into canonical Vault folder path on approval
export async function reorganizeMaterialStorage(material, classLevel, subject, typeOrFolder) {
  const oldPath = material?.file_path;
  if (!oldPath) {
    throw new Error('REGISTRY_ERROR: No file_path found in the database for this record.');
  }

  const fileExt = (oldPath.split('.').pop() || 'pdf').toLowerCase();
  const safeTitle = (material.title || 'material').replace(/[^a-z0-9]/gi, '_').substring(0, 60) || 'material';
  const uniqueSuffix = Date.now().toString().slice(-6);
  const storageClass = getClassStoragePath(classLevel);
  const safeSubject = (subject || 'General').replace(/[^a-z0-9\s\-&()]/gi, '_').trim() || 'General';
  const vaultFolder = resolveVaultFolder(typeOrFolder);

  let newPath;
  if (vaultFolder === 'Notes') {
    newPath = `${storageClass}/Notes/${safeSubject}/${safeTitle}_${uniqueSuffix}.${fileExt}`;
  } else if (vaultFolder === 'Chapter Wise Questions') {
    newPath = `${storageClass}/Notes/${safeSubject}/Chapter Wise Questions/${safeTitle}_${uniqueSuffix}.${fileExt}`;
  } else {
    newPath = `${storageClass}/${vaultFolder}/${safeTitle}_${uniqueSuffix}.${fileExt}`;
  }

  if (oldPath === newPath) {
    const publicUrl = getSafeStoragePublicUrl('study-materials', newPath);
    return { newPath, publicUrl, vaultFolder, materialType: FOLDER_TO_MATERIAL_TYPE[vaultFolder] || 'Notes' };
  }

  const { data: files, error: listError } = await supabase.storage
    .from('study-materials')
    .list(oldPath.split('/').slice(0, -1).join('/'), {
      search: oldPath.split('/').pop()
    });

  if (listError || !files || files.length === 0) {
    throw new Error(`SOURCE_OBJECT_MISSING: The file at '${oldPath}' was not found in the 'study-materials' bucket.`);
  }

  const { error: copyError } = await supabase.storage
    .from('study-materials')
    .copy(oldPath, newPath);

  if (copyError) {
    if (copyError.message.includes('row-level security')) {
      throw new Error('STORAGE_RLS_VIOLATION: Permission denied on study-materials bucket.');
    }
    throw new Error(`Storage Copy Failed: ${copyError.message}`);
  }

  const { error: removeError } = await supabase.storage.from('study-materials').remove([oldPath]);
  if (removeError) console.warn('CLEANUP_WARNING: Moved file successfully but failed to delete original.', removeError);

  const publicUrl = getSafeStoragePublicUrl('study-materials', newPath);
  return {
    newPath,
    publicUrl,
    vaultFolder,
    materialType: FOLDER_TO_MATERIAL_TYPE[vaultFolder] || 'Notes'
  };
}

// Brutalist non-blocking toast matching NeuroSync design system
export function showBrutalistToast(message, type = 'success', duration = 3500) {
  const palette = type === 'error'
    ? 'border-red-500/60 bg-black text-red-400'
    : type === 'info'
      ? 'border-blue-500/60 bg-black text-blue-400'
      : 'border-green-500/60 bg-black text-green-400';

  const toast = document.createElement('div');
  toast.className = `fixed bottom-6 left-1/2 -translate-x-1/2 z-[9999] px-6 py-3 border font-mono text-xs uppercase tracking-widest shadow-lg ${palette}`;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), duration);
}

// Get current user data from Supabase
export async function getUserData() {
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) return null;

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    if (error) throw error;
    return data;
  } catch (error) {
    console.error('Error getting user data:', error);
    return null;
  }
}

// Show toast notification
export function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `fixed top-4 right-4 p-4 rounded-lg shadow-lg z-50 text-white ${type === 'success' ? 'bg-green-500' :
    type === 'error' ? 'bg-red-500' :
      type === 'warning' ? 'bg-yellow-500' : 'bg-blue-500'
    }`;
  toast.textContent = message;
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3000);
}

// Format date for display
export function formatDate(date) {
  if (!date) return 'N/A';
  const d = new Date(date);
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
}

// Format date and time
export function formatDateTime(date) {
  if (!date) return 'N/A';
  const d = new Date(date);
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

// Check if user is authenticated (Async recommended, but keeping sync wrapper)
export async function isAuthenticated() {
  const { data: { session } } = await supabase.auth.getSession();
  return session !== null;
}

// Redirect to auth page if not authenticated
export async function requireAuth() {
  if (!(await isAuthenticated())) {
    window.location.href = '/html/auth.html';
    return false;
  }
  return true;
}

// Get user display name
export function getUserDisplayName(userData) {
  if (!userData) return 'User';
  return `${userData.firstname || ''} ${userData.lastname || ''}`.trim() || userData.email?.split('@')[0] || 'User';
}

// Debounce function for search inputs
export function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

// Validate email format
export function isValidEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

// Capitalize first letter
export function capitalize(str) {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

// Get file extension
export function getFileExtension(filename) {
  return filename.split('.').pop().toLowerCase();
}

// Get file icon based on extension
export function getFileIcon(extension) {
  const icons = {
    'pdf': '📄',
    'doc': '📝',
    'docx': '📝',
    'ppt': '📊',
    'pptx': '📊',
    'xls': '📈',
    'xlsx': '📈',
    'jpg': '🖼️',
    'png': '🖼️',
    'txt': '📝',
    'mp3': '🎵',
    'mp4': '🎥'
  };
  return icons[extension] || '📄';
}

// Format file size
export function formatFileSize(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// Copy text to clipboard
export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('Copied to clipboard!', 'success');
  } catch (error) {
    console.error('Failed to copy:', error);
    showToast('Failed to copy to clipboard', 'error');
  }
}

// Smooth scroll to element
export function scrollToElement(selector) {
  const element = document.querySelector(selector);
  if (element) {
    element.scrollIntoView({ behavior: 'smooth' });
  }
}

// Toggle element visibility
export function toggleVisibility(selector) {
  const element = document.querySelector(selector);
  if (element) {
    element.style.display = element.style.display === 'none' ? 'block' : 'none';
  }
}

// Add loading spinner
export function showLoadingSpinner(containerSelector) {
  const container = document.querySelector(containerSelector);
  if (!container) return;

  const spinner = document.createElement('div');
  spinner.className = 'loading-spinner';

  const innerDiv = document.createElement('div');
  innerDiv.className = 'animate-spin rounded-full h-8 w-8 border-b-2 border-accent-primary mx-auto';

  const p = document.createElement('p');
  p.className = 'text-center text-secondary mt-2';
  p.textContent = 'Loading...';

  spinner.appendChild(innerDiv);
  spinner.appendChild(p);

  container.innerHTML = '';
  container.appendChild(spinner);
}

// Remove loading spinner
export function hideLoadingSpinner(containerSelector) {
  const container = document.querySelector(containerSelector);
  if (container) {
    container.innerHTML = '';
  }
}

// Enhanced error handling with retry mechanism
export async function withRetry(fn, maxRetries = 3, delay = 1000) {
  let lastError;

  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      console.warn(`Attempt ${i + 1} failed:`, error.message);

      if (i < maxRetries - 1) {
        await new Promise(resolve => setTimeout(resolve, delay * Math.pow(2, i)));
      }
    }
  }

  throw lastError;
}

// Error boundary for async operations
export async function safeAsync(fn, errorMessage = 'An error occurred') {
  try {
    return await fn();
  } catch (error) {
    console.error(errorMessage, error);
    showToast(errorMessage, 'error');
    return null;
  }
}

// Loading state manager
export class LoadingManager {
  constructor() {
    this.loadingStates = new Map();
  }

  setLoading(key, isLoading) {
    this.loadingStates.set(key, isLoading);
    this.updateUI();
  }

  isLoading(key) {
    return this.loadingStates.get(key) || false;
  }

  updateUI() {
    const loadingElements = document.querySelectorAll('[data-loading-key]');
    loadingElements.forEach(element => {
      const key = element.getAttribute('data-loading-key');
      const isLoading = this.isLoading(key);

      if (isLoading) {
        element.classList.add('loading');
        element.disabled = true;
      } else {
        element.classList.remove('loading');
        element.disabled = false;
      }
    });
  }
}

// Global loading manager instance
export const loadingManager = new LoadingManager();

// Enhanced notification system
export class NotificationManager {
  constructor() {
    this.notifications = [];
    this.container = this.createContainer();
  }

  createContainer() {
    const container = document.createElement('div');
    container.id = 'notification-container';
    container.className = 'fixed top-4 right-4 z-50 space-y-2';
    document.body.appendChild(container);
    return container;
  }

  show(message, type = 'info', duration = 3000) {
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    const flexDiv = document.createElement('div');
    flexDiv.className = `flex items-center gap-3 p-4 rounded-lg shadow-lg text-white max-w-sm ${type === 'success' ? 'bg-green-500' :
      type === 'error' ? 'bg-red-500' :
        type === 'warning' ? 'bg-yellow-500' :
          type === 'info' ? 'bg-blue-500' : 'bg-gray-500'
      }`;

    const iconSpan = document.createElement('span');
    iconSpan.className = 'material-symbols-outlined text-xl';
    iconSpan.textContent = this.getIcon(type);

    const messageSpan = document.createElement('span');
    messageSpan.className = 'flex-1';
    messageSpan.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'text-white/70 hover:text-white';
    closeBtn.onclick = () => notification.remove();

    const closeIcon = document.createElement('span');
    closeIcon.className = 'material-symbols-outlined text-sm';
    closeIcon.textContent = 'close';

    closeBtn.appendChild(closeIcon);
    flexDiv.appendChild(iconSpan);
    flexDiv.appendChild(messageSpan);
    flexDiv.appendChild(closeBtn);

    notification.appendChild(flexDiv);

    this.container.appendChild(notification);
    this.notifications.push(notification);

    // Auto remove
    setTimeout(() => {
      this.remove(notification);
    }, duration);

    return notification;
  }

  remove(notification) {
    if (notification && notification.parentElement) {
      notification.remove();
      this.notifications = this.notifications.filter(n => n !== notification);
    }
  }

  getIcon(type) {
    const icons = {
      success: 'check_circle',
      error: 'error',
      warning: 'warning',
      info: 'info'
    };
    return icons[type] || 'info';
  }

  clear() {
    this.notifications.forEach(notification => this.remove(notification));
  }
}

// Global notification manager instance
export const notificationManager = new NotificationManager();

// Enhanced form validation
export class FormValidator {
  constructor(form) {
    this.form = form;
    this.errors = new Map();
    this.rules = new Map();
  }

  addRule(fieldName, rule) {
    this.rules.set(fieldName, rule);
  }

  validate() {
    this.errors.clear();
    let isValid = true;

    for (const [fieldName, rule] of this.rules) {
      const field = this.form.querySelector(`[name="${fieldName}"]`);
      if (!field) continue;

      const error = rule(field.value, field);
      if (error) {
        this.errors.set(fieldName, error);
        this.showFieldError(field, error);
        isValid = false;
      } else {
        this.clearFieldError(field);
      }
    }

    return isValid;
  }

  showFieldError(field, error) {
    field.classList.add('error');

    let errorElement = field.parentElement.querySelector('.field-error');
    if (!errorElement) {
      errorElement = document.createElement('div');
      errorElement.className = 'field-error text-red-400 text-sm mt-1';
      field.parentElement.appendChild(errorElement);
    }
    errorElement.textContent = error;
  }

  clearFieldError(field) {
    field.classList.remove('error');
    const errorElement = field.parentElement.querySelector('.field-error');
    if (errorElement) {
      errorElement.remove();
    }
  }

  getErrors() {
    return this.errors;
  }
}

// Common validation rules
export const validationRules = {
  required: (value) => !value || value.trim() === '' ? 'This field is required' : null,

  email: (value) => {
    if (!value) return null;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return !emailRegex.test(value) ? 'Please enter a valid email address' : null;
  },

  minLength: (min) => (value) => {
    if (!value) return null;
    return value.length < min ? `Must be at least ${min} characters long` : null;
  },

  maxLength: (max) => (value) => {
    if (!value) return null;
    return value.length > max ? `Must be no more than ${max} characters long` : null;
  },

  password: (value) => {
    if (!value) return null;
    if (value.length < 8) return 'Password must be at least 8 characters long';
    if (!/(?=.*[a-z])/.test(value)) return 'Password must contain at least one lowercase letter';
    if (!/(?=.*[A-Z])/.test(value)) return 'Password must contain at least one uppercase letter';
    if (!/(?=.*\d)/.test(value)) return 'Password must contain at least one number';
    return null;
  },

  fileSize: (maxSizeMB) => (file) => {
    if (!file) return null;
    const maxSizeBytes = maxSizeMB * 1024 * 1024;
    return file.size > maxSizeBytes ? `File size must be less than ${maxSizeMB}MB` : null;
  },

  fileType: (allowedTypes) => (file) => {
    if (!file) return null;
    const extension = getFileExtension(file.name);
    return !allowedTypes.includes(extension) ? `File type must be one of: ${allowedTypes.join(', ')}` : null;
  }
};

// Network status monitoring
export class NetworkMonitor {
  constructor() {
    this.isOnline = navigator.onLine;
    this.listeners = [];
    this.setupEventListeners();
  }

  setupEventListeners() {
    window.addEventListener('online', () => {
      this.isOnline = true;
      this.notifyListeners('online');
      notificationManager.show('Connection restored', 'success');
    });

    window.addEventListener('offline', () => {
      this.isOnline = false;
      this.notifyListeners('offline');
      notificationManager.show('Connection lost', 'warning');
    });
  }

  addListener(callback) {
    this.listeners.push(callback);
  }

  removeListener(callback) {
    this.listeners = this.listeners.filter(listener => listener !== callback);
  }

  notifyListeners(status) {
    this.listeners.forEach(callback => callback(status));
  }
}

// Global network monitor instance
export const networkMonitor = new NetworkMonitor();

// Performance monitoring
export class PerformanceMonitor {
  constructor() {
    this.metrics = new Map();
  }

  startTiming(key) {
    this.metrics.set(key, { start: performance.now() });
  }

  endTiming(key) {
    const metric = this.metrics.get(key);
    if (metric) {
      metric.end = performance.now();
      metric.duration = metric.end - metric.start;
      console.log(`${key}: ${metric.duration.toFixed(2)}ms`);
    }
  }

  getMetrics() {
    return this.metrics;
  }
}

// Global performance monitor instance
export const performanceMonitor = new PerformanceMonitor();

// Utility function to handle errors
export function handleError(error) {
  const message = error.message || 'An unexpected error occurred.';
  notificationManager.show(message, 'error');
  return message;
}

// Utility function for offline data handling
export function createOfflineHandler() {
  const offlineData = new Map();

  return {
    set(key, data) {
      offlineData.set(key, {
        data,
        timestamp: Date.now()
      });
      localStorage.setItem(`offline_${key}`, JSON.stringify({
        data,
        timestamp: Date.now()
      }));
    },

    get(key) {
      const cached = offlineData.get(key);
      if (cached) return cached.data;

      const stored = localStorage.getItem(`offline_${key}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        offlineData.set(key, parsed);
        return parsed.data;
      }

      return null;
    },

    clear(key) {
      offlineData.delete(key);
      localStorage.removeItem(`offline_${key}`);
    },

    clearAll() {
      offlineData.clear();
      Object.keys(localStorage).forEach(key => {
        if (key.startsWith('offline_')) {
          localStorage.removeItem(key);
        }
      });
    }
  };
}

// Global offline handler instance
export const offlineHandler = createOfflineHandler();

// ── Authoritative Server Clock Sync (Supabase RPC + HTTP Date fallback) ──
let syncedServerEpochMs = Date.now();
let syncedPerfMs = typeof performance !== 'undefined' ? performance.now() : 0;
let hasServerTimeSync = false;
let serverClockSyncPromise = null;

export function getServerNowMs() {
  const elapsed = typeof performance !== 'undefined'
    ? Math.max(0, performance.now() - syncedPerfMs)
    : 0;
  return syncedServerEpochMs + elapsed;
}

export function getServerNow() {
  return new Date(getServerNowMs());
}

export function isServerClockSynced() {
  return hasServerTimeSync;
}

export async function syncServerClock(force = false) {
  if (!force && serverClockSyncPromise) return serverClockSyncPromise;

  serverClockSyncPromise = (async () => {
    const hasPerf = typeof performance !== 'undefined';

    // 1. Primary: PostgreSQL now() via Supabase RPC (RTT midpoint compensation)
    try {
      const t0 = hasPerf ? performance.now() : Date.now();
      const { data, error } = await supabase.rpc('get_server_time');
      const t1 = hasPerf ? performance.now() : Date.now();
      if (!error && data) {
        const parsedMs = new Date(data).getTime();
        if (Number.isFinite(parsedMs)) {
          syncedServerEpochMs = parsedMs + Math.max(0, t1 - t0) / 2;
          syncedPerfMs = hasPerf ? t1 : 0;
          hasServerTimeSync = true;
          return true;
        }
      }
    } catch {
      // Fall back to same-origin HTTP Date header
    }

    // 2. Fallback: HTTP Date header from same-origin server
    try {
      const t0 = hasPerf ? performance.now() : Date.now();
      const res = await fetch(window.location.href, { method: 'HEAD', cache: 'no-store' });
      const t1 = hasPerf ? performance.now() : Date.now();
      const dateHeader = res.headers.get('date');
      if (dateHeader) {
        const parsedMs = new Date(dateHeader).getTime();
        if (Number.isFinite(parsedMs)) {
          syncedServerEpochMs = parsedMs + Math.max(0, t1 - t0) / 2;
          syncedPerfMs = hasPerf ? t1 : 0;
          hasServerTimeSync = true;
          return true;
        }
      }
    } catch {
      // Offline fallback retains monotonic local clock anchor
    }

    return false;
  })().finally(() => {
    serverClockSyncPromise = null;
  });

  return serverClockSyncPromise;
}