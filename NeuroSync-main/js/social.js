import { supabase } from './supabase.js';
import { checkRateLimit, checkServerRateLimit } from '/js/rate-limiter.js';
import { validate, validateFile, firstError, getFriendlyErrorMessage } from '/js/input-validator.js';
import { escapeHtml, isSafeProfilePhotoUrl, isSafeSupabaseUrl, showBrutalistToast, syncServerClock, getServerNowMs } from '/js/utils.js';
import { ALL_BADGES, getBadgeIconByType } from '/js/rewards.js';
import { registerRealtimeChannel } from '/js/auth-guard.js';
import {
  initializeMyKeys,
  getOrCreateConversationKey,
  encryptMessage,
  decryptMessage,
  encryptFile,
  decryptFile,
  incrementConversationIV,
  uint8ArrayToBase64,
  base64ToUint8Array
} from '/js/crypto.js';

// Social Sync state variables
let myProfile = null;
let activeChatFriendId = null;
let activeChatFriendProfile = null;
let activeFriendFocusStatus = null;
let currentActiveTab = null;
let chatSubscription = null;
let focusStatusSubscription = null;
let focusUnlockTimer = null;
let notificationsSubscription = null;
let selectedFile = null;
let chatHistoryPage = 0;
let friendFocusStatusMap = new Map();
const CHAT_PAGE_SIZE = 50;
const CHAT_MAX_FILE_BYTES = 5 * 1024 * 1024;
const VALID_BADGE_TYPES = new Set(ALL_BADGES.map(b => b.type));
const isSafeImageUrl = isSafeProfilePhotoUrl;

let leaderboardCache = { data: null, timestamp: 0 };
const LEADERBOARD_TTL_MS = 60000;
let chatFriendsCache = { friends: null, profiles: null, timestamp: 0 };
const CHAT_FRIENDS_TTL_MS = 30000;

function invalidateSocialCaches() {
  leaderboardCache = { data: null, timestamp: 0 };
  chatFriendsCache = { friends: null, profiles: null, timestamp: 0 };
}

function isSafeChatFileRef(ref) {
  if (!ref || typeof ref !== 'string') return false;
  if (ref.startsWith('http://') || ref.startsWith('https://')) {
    return isSafeImageUrl(ref);
  }
  return /^[a-zA-Z0-9_\-./]+$/.test(ref) && !ref.includes('..') && !ref.includes(':');
}

function setChatControlsEnabled(enabled) {
  ['chat-text-input', 'chat-send-btn', 'chat-attachment-btn', 'chat-emoji-btn'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.disabled = !enabled;
      el.classList.toggle('opacity-50', !enabled);
      el.classList.toggle('cursor-not-allowed', !enabled);
    }
  });
}

function isFocusShieldActive(statusRow) {
  if (!statusRow || !statusRow.is_active) return false;
  const nowMs = getServerNowMs();
  if (statusRow.is_paused) {
    const updatedMs = new Date(statusRow.updated_at || 0).getTime();
    return Number.isFinite(updatedMs) && (nowMs - updatedMs) < 24 * 60 * 60 * 1000;
  }
  const endMs = new Date(statusRow.planned_end_at || 0).getTime();
  return Number.isFinite(endMs) && endMs > nowMs;
}

function formatFocusEndTimeHHMM(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function updateSidebarFocusPill(friendId, statusRow) {
  const btn = document.querySelector(`#chat-friends-list button[data-friend-id="${friendId}"]`);
  if (!btn) return;
  const existingPill = btn.querySelector('.focus-shield-pill');
  if (existingPill) existingPill.remove();

  if (!isFocusShieldActive(statusRow)) return;

  const pill = document.createElement('span');
  pill.className = 'focus-shield-pill text-[8px] font-mono uppercase px-1.5 py-0.5 border border-amber-500/40 bg-amber-500/10 text-amber-300 shrink-0';
  pill.textContent = statusRow.is_paused
    ? 'Focus · Paused'
    : `Focus · ${formatFocusEndTimeHHMM(statusRow.planned_end_at)}`;
  btn.appendChild(pill);
}

function applyActiveFriendFocusShield(friendProfile, statusRow) {
  if (focusUnlockTimer) {
    clearTimeout(focusUnlockTimer);
    focusUnlockTimer = null;
  }

  const banner = document.getElementById('chat-focus-shield-banner');
  const titleEl = document.getElementById('chat-focus-shield-title');
  const untilEl = document.getElementById('chat-focus-shield-until');
  const goalEl = document.getElementById('chat-focus-shield-goal');
  const chatInput = document.getElementById('chat-text-input');
  const emojiPicker = document.getElementById('chat-emoji-picker');

  const active = isFocusShieldActive(statusRow);
  activeFriendFocusStatus = active ? statusRow : null;

  if (activeChatFriendId) {
    if (active) {
      friendFocusStatusMap.set(activeChatFriendId, statusRow);
    } else {
      friendFocusStatusMap.delete(activeChatFriendId);
    }
    updateSidebarFocusPill(activeChatFriendId, active ? statusRow : null);
  }

  if (!active) {
    if (banner) banner.classList.add('hidden');
    setChatControlsEnabled(Boolean(activeChatFriendId));
    if (chatInput) chatInput.placeholder = 'Type a message...';
    return;
  }

  const friendName = (friendProfile?.first_name || friendProfile?.username || 'Your friend').trim();
  const isPaused = Boolean(statusRow.is_paused);
  const endHHMM = formatFocusEndTimeHHMM(statusRow.planned_end_at);

  if (titleEl) {
    titleEl.textContent = isPaused
      ? `${friendName} is in a Focus Session (Paused)`
      : `${friendName} is on Focus Timer`;
  }
  if (untilEl) {
    untilEl.textContent = isPaused ? 'Paused · Locked' : `Until ${endHHMM}`;
  }
  if (goalEl) {
    goalEl.textContent = statusRow.goal || 'Deep Focus';
  }
  if (banner) banner.classList.remove('hidden');
  if (emojiPicker) emojiPicker.classList.add('hidden');

  setChatControlsEnabled(false);
  if (chatInput) {
    chatInput.value = '';
    chatInput.placeholder = isPaused
      ? `${friendName}'s focus timer is paused — messaging locked`
      : `${friendName} is focusing until ${endHHMM}`;
  }

  if (!isPaused && statusRow.planned_end_at) {
    const msRemaining = new Date(statusRow.planned_end_at).getTime() - getServerNowMs();
    if (msRemaining > 0 && msRemaining <= 24 * 60 * 60 * 1000) {
      focusUnlockTimer = setTimeout(() => {
        applyActiveFriendFocusShield(friendProfile, null);
      }, msRemaining + 500);
    }
  }
}

async function fetchFriendFocusStatus(friendId) {
  if (!friendId) return null;
  try {
    const { data, error } = await supabase
      .from('user_focus_status')
      .select('user_id, goal, is_active, is_paused, planned_end_at, remaining_seconds, updated_at')
      .eq('user_id', friendId)
      .maybeSingle();
    if (error) throw error;
    return data || null;
  } catch (err) {
    console.warn('Focus status lookup skipped:', err?.message || err);
    return null;
  }
}

async function verifyChatAttachmentSignature(file) {
  try {
    const buf = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (file.type === 'application/pdf') {
      return buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46; // %PDF
    }
    if (file.type === 'image/png') {
      return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
    }
    if (file.type === 'image/jpeg') {
      return buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
    }
    if (file.type === 'image/gif') {
      return buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38;
    }
    if (file.type === 'image/webp') {
      return (
        buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
        buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
      );
    }
    return false;
  } catch {
    return false;
  }
}

// Tab mapping
const TABS = {
  search: { btn: 'tab-search', content: 'content-search', load: loadSearchTab },
  friends: { btn: 'tab-friends', content: 'content-friends', load: loadFriendsTab },
  chat: { btn: 'tab-chat', content: 'content-chat', load: loadChatTab },
  challenges: { btn: 'tab-challenges', content: 'content-challenges', load: loadChallengesTab }
};

// Creates an avatar <div> using DOM API — uses <img> instead of CSS url(...) to prevent style injection.
// sizeClass e.g. 'size-10', 'size-12', 'size-8'
function createAvatarDiv(photoUrl, sizeClass) {
  const div = document.createElement('div');
  div.className = `${sizeClass} border border-primary rounded-none overflow-hidden`;

  if (isSafeImageUrl(photoUrl)) {
    const img = document.createElement('img');
    img.src = photoUrl;
    img.alt = 'User Avatar';
    img.className = 'w-full h-full object-cover';
    div.appendChild(img);
  } else {
    div.classList.add('flex', 'items-center', 'justify-center', 'text-accent');
    div.innerHTML = '<span class="material-symbols-outlined text-md">person</span>';
  }

  return div;
}

function withTimeout(promise, ms, label = 'Request') {
  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timerId));
}

async function getSessionResilient() {
  const cachedUser = window.__neurosync_auth?.session?.user;
  if (cachedUser) return window.__neurosync_auth.session;

  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { data, error } = await withTimeout(supabase.auth.getSession(), 4000, 'Session check');
      if (error) throw error;
      return data?.session || null;
    } catch (err) {
      lastErr = err;
      const msg = err?.message || '';
      const isTransient = msg.includes('Lock') || msg.includes('timed out') || msg.includes('NetworkError') || msg.includes('fetch');
      if (!isTransient || attempt === 2) break;
      await new Promise(r => setTimeout(r, 250 * (attempt + 1)));
    }
  }

  if (window.__neurosync_auth?.session) return window.__neurosync_auth.session;
  if (lastErr) throw lastErr;
  return null;
}

function hideSocialLoading(loadingOverlay) {
  if (!loadingOverlay || loadingOverlay.dataset.hiddenDone === 'true') return;
  loadingOverlay.dataset.hiddenDone = 'true';
  loadingOverlay.classList.add('opacity-0');
  setTimeout(() => loadingOverlay.classList.add('hidden'), 300);
}

function resolveEndedChallengesInBackground() {
  withTimeout(supabase.rpc('check_and_resolve_challenges'), 6000, 'Challenge resolution')
    .then(({ data, error }) => {
      if (error) {
        console.warn('Challenge resolution error:', error.message || error);
        return;
      }
      if (data?.resolved_count > 0 && currentActiveTab === 'challenges') {
        loadChallengesTab();
      }
    })
    .catch(e => console.warn('Challenge resolution background warning:', e?.message || e));
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initSocialPage(), { once: true });
} else {
  initSocialPage();
}

async function initSocialPage() {
  syncServerClock();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncServerClock(true);
  });
  const loadingOverlay = document.getElementById('social-loading');
  try {
    // 1. Check user authentication (resilient to multi-script Lock contention)
    const session = await getSessionResilient();
    const user = session?.user;
    if (!user) {
      window.location.href = '/html/auth.html';
      return;
    }

    // 2. Fetch my profile (bounded timeout; handle missing profile gracefully)
    const { data: profile, error } = await withTimeout(
      supabase
        .from('profiles')
        .select('id, uid, username, first_name, last_name, photo_url, role, class_grade')
        .eq('id', user.id)
        .maybeSingle(),
      6000,
      'Profile load'
    );

    if (error) throw error;
    if (!profile) {
      myProfile = {
        id: user.id,
        uid: '------',
        username: null,
        first_name: user.user_metadata?.first_name || '',
        last_name: user.user_metadata?.last_name || '',
        photo_url: user.user_metadata?.avatar_url || user.user_metadata?.picture || null,
        role: 'Student',
      };
    } else {
      myProfile = profile;
    }

    // Display my UID
    const myUidDisplay = document.getElementById('my-uid-display');
    if (myUidDisplay) myUidDisplay.textContent = myProfile.uid || '------';

    // 3. Initialize E2E encryption keys
    try {
      await initializeMyKeys();
      console.log('[Crypto] E2E keys initialized');
    } catch (cryptoErr) {
      console.error('[Crypto] Key initialization failed:', cryptoErr);
    }

    // 4. Setup UI listeners, realtime subscription, and default tab immediately
    setupTabListeners();
    setupActionListeners();
    setupRealtimeNotifications(user.id);
    switchTab('search');

    // 4. Reveal Hive UI right away; resolve expired challenges in the background
    hideSocialLoading(loadingOverlay);
    resolveEndedChallengesInBackground();
  } catch (err) {
    console.error('Error initializing Social Sync:', err);
    hideSocialLoading(loadingOverlay);
    const errBanner = document.createElement('div');
    errBanner.className = 'm-6 p-6 border border-red-500/60 bg-black text-red-400 font-mono text-xs uppercase tracking-widest flex flex-wrap items-center justify-between gap-4';
    const msgSpan = document.createElement('span');
    msgSpan.textContent = getFriendlyErrorMessage(err, 'Failed to initialize Social Sync.');
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'border border-red-400 px-3 py-1 text-[10px] font-bold uppercase tracking-widest hover:bg-red-500/20';
    retryBtn.textContent = 'Retry';
    retryBtn.addEventListener('click', () => window.location.reload());
    errBanner.append(msgSpan, retryBtn);
    const mainEl = document.querySelector('main') || document.body;
    mainEl.prepend(errBanner);
  }
}

// ============ TAB TAPPING AND NAVIGATION ============
function setupTabListeners() {
  Object.keys(TABS).forEach(tabKey => {
    const tab = TABS[tabKey];
    const btn = document.getElementById(tab.btn);
    if (btn) {
      btn.addEventListener('click', () => {
        switchTab(tabKey);
      });
    }
  });
}

function switchTab(activeTabKey) {
  if (currentActiveTab === activeTabKey) return;
  currentActiveTab = activeTabKey;

  // Clear previous chat subscription and pending attachment when leaving chat tab
  if (activeTabKey !== 'chat') {
    if (chatSubscription) {
      supabase.removeChannel(chatSubscription);
      chatSubscription = null;
    }
    activeChatFriendId = null;
    selectedFile = null;
    const preview = document.getElementById('chat-attachment-preview');
    const fileInput = document.getElementById('chat-file-input');
    if (preview) preview.classList.add('hidden');
    if (fileInput) fileInput.value = '';
    setChatControlsEnabled(false);
  }

  Object.keys(TABS).forEach(tabKey => {
    const tab = TABS[tabKey];
    const btn = document.getElementById(tab.btn);
    const content = document.getElementById(tab.content);

    if (tabKey === activeTabKey) {
      if (btn) btn.classList.add('tab-active');
      if (content) content.classList.remove('hidden');
      tab.load();
    } else {
      if (btn) btn.classList.remove('tab-active');
      if (content) content.classList.add('hidden');
    }
  });

  // Refresh navbar notification counts (#84)
  updateTabBadges().catch(err => console.warn('Badge update error:', err));
}

async function updateTabBadges() {
  if (!myProfile) return;

  const [reqRes, msgRes, challengeRes] = await Promise.all([
    supabase
      .from('friendships')
      .select('id', { count: 'exact', head: true })
      .eq('receiver_id', myProfile.id)
      .eq('status', 'pending'),
    supabase
      .from('chat_messages')
      .select('id', { count: 'exact', head: true })
      .eq('receiver_id', myProfile.id)
      .eq('is_read', false),
    supabase
      .from('challenges')
      .select('id', { count: 'exact', head: true })
      .or(`competitor_id.eq.${myProfile.id},creator_id.eq.${myProfile.id}`)
      .eq('status', 'pending')
  ]);

  const setBadge = (id, count) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (count > 0) {
      el.textContent = count;
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  };

  setBadge('friends-badge', reqRes.count || 0);
  setBadge('chat-badge', msgRes.count || 0);
  setBadge('challenges-badge', challengeRes.count || 0);
}

// ============ REALTIME UPDATES LISTENER ============
function cleanupRealtimeSubscriptions() {
  if (notificationsSubscription) {
    supabase.removeChannel(notificationsSubscription);
    notificationsSubscription = null;
  }
  if (chatSubscription) {
    supabase.removeChannel(chatSubscription);
    chatSubscription = null;
  }
}

window.addEventListener('beforeunload', cleanupRealtimeSubscriptions);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    if (chatSubscription) {
      supabase.removeChannel(chatSubscription);
      chatSubscription = null;
    }
  } else if (document.visibilityState === 'visible' && activeChatFriendId && currentActiveTab === 'chat' && !chatSubscription) {
    setupChatRealtimeSubscription(activeChatFriendId);
  }
});

function setupRealtimeNotifications(myId) {
  if (notificationsSubscription) {
    supabase.removeChannel(notificationsSubscription);
  }

  notificationsSubscription = supabase
    .channel('public:social-notifs')
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'friendships',
      filter: `receiver_id=eq.${myId}`
    }, () => {
      invalidateSocialCaches();
      updateTabBadges().catch(err => console.warn('Badge update error:', err));
      if (document.getElementById('content-friends')?.classList.contains('hidden') === false) {
        loadFriendsTab();
      }
    })
    .on('postgres_changes', {
      event: 'INSERT',
      schema: 'public',
      table: 'chat_messages',
      filter: `receiver_id=eq.${myId}`
    }, (payload) => {
      updateTabBadges().catch(err => console.warn('Badge update error:', err));
      if (activeChatFriendId === payload.new.sender_id) {
        appendChatBubble(payload.new, true);
        supabase.rpc('mark_chat_messages_read', { p_friend_id: payload.new.sender_id }).then();
      }
    })
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'challenges',
      filter: `competitor_id=eq.${myId}`
    }, () => {
      updateTabBadges().catch(err => console.warn('Badge update error:', err));
      if (document.getElementById('content-challenges')?.classList.contains('hidden') === false) {
        loadChallengesTab();
      }
    })
    .subscribe();
  registerRealtimeChannel(notificationsSubscription);
}


// ============ TAB 1: SEARCH & LEADERBOARD LOGIC ============
async function loadSearchTab() {
  loadLeaderboard();
}

function setupActionListeners() {
  // User search form
  const searchBtn = document.getElementById('user-search-btn');
  const searchInput = document.getElementById('user-search-input');

  if (searchBtn && searchInput) {
    const triggerSearch = () => {
      const val = searchInput.value.trim();
      if (val) searchUsers(val);
    };
    searchBtn.addEventListener('click', triggerSearch);
    searchInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') triggerSearch();
    });
  }

  // Disable chat inputs until a friend thread is active (#77)
  setChatControlsEnabled(false);

  // Chat message send
  const sendBtn = document.getElementById('chat-send-btn');
  const chatInput = document.getElementById('chat-text-input');
  if (sendBtn && chatInput) {
    const triggerSend = () => {
      const text = chatInput.value.trim();
      if (text || selectedFile) transmitChatMessage(text);
    };
    sendBtn.addEventListener('click', triggerSend);
    chatInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') triggerSend();
    });
  }

  // File Upload listener
  const fileBtn = document.getElementById('chat-attachment-btn');
  const fileInput = document.getElementById('chat-file-input');
  if (fileBtn && fileInput) {
    fileBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        handleFileSelect(e.target.files[0]);
      }
    });
  }

  const cancelFileBtn = document.getElementById('chat-cancel-attachment');
  if (cancelFileBtn) {
    cancelFileBtn.addEventListener('click', () => {
      selectedFile = null;
      document.getElementById('chat-attachment-preview')?.classList.add('hidden');
      if (fileInput) fileInput.value = '';
    });
  }

  // Emoji picker quick toggle
  const emojiBtn = document.getElementById('chat-emoji-btn');
  const emojiPicker = document.getElementById('chat-emoji-picker');
  if (emojiBtn && emojiPicker) {
    emojiBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      emojiPicker.classList.toggle('hidden');
    });

    emojiPicker.addEventListener('click', (e) => e.stopPropagation());

    document.addEventListener('click', () => {
      emojiPicker.classList.add('hidden');
    });

    emojiPicker.querySelectorAll('.emoji-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        if (chatInput && !chatInput.disabled) {
          chatInput.value += btn.textContent;
          chatInput.focus();
        }
      });
    });
  }

  // Create Challenge form
  const challengeForm = document.getElementById('challenge-create-form');
  if (challengeForm) {
    challengeForm.addEventListener('submit', (e) => {
      e.preventDefault();
      createNewChallenge();
    });
  }
}

async function searchUsers(query) {
  const container = document.getElementById('search-results-container');
  const section = document.getElementById('search-results-section');
  if (!container || !section) return;

  // Validate search query
  const vResult = validate('SEARCH_QUERY', { query });
  if (!vResult.valid) {
    container.innerHTML = `<div class="text-xs font-mono text-red-500 py-2 uppercase">${escapeHtml(firstError(vResult))}</div>`;
    section.classList.remove('hidden');
    return;
  }

  const safeQuery = query.trim();

  try {
    // Search username or uid excluding self (#58, #2 public_profiles)
    const { data: results, error } = await supabase
      .from('public_profiles')
      .select('id, first_name, last_name, username, uid, photo_url, role')
      .neq('id', myProfile.id)
      .or(`username.ilike.%${safeQuery}%,uid.eq.${safeQuery.toUpperCase()}`)
      .limit(5);

    if (error) throw error;

    if (!results || results.length === 0) {
      container.innerHTML = '<div class="text-xs font-mono text-red-500 py-2 uppercase">No matching nodes registered in Sector.</div>';
      return;
    }

    container.innerHTML = '';

    // Check friendships relationship status for all search results
    const userIds = results.map(r => r.id);
    const { data: friendships } = await supabase
      .from('friendships')
      .select('id, sender_id, receiver_id, status')
      .or(`sender_id.in.(${userIds.join(',')}),receiver_id.in.(${userIds.join(',')})`);

    for (const userNode of results) {
      const rel = friendships?.find(f =>
        (f.sender_id === myProfile.id && f.receiver_id === userNode.id) ||
        (f.sender_id === userNode.id && f.receiver_id === myProfile.id)
      );

      const div = document.createElement('div');
      div.className = 'flex items-center justify-between p-3 bg-black/40 border border-primary hover:border-accent/40 transition-colors';

      const avatarEl = createAvatarDiv(userNode.photo_url, 'size-10');
      const infoWrapper = document.createElement('div');
      infoWrapper.className = 'flex items-center gap-3';
      infoWrapper.appendChild(avatarEl);

      const textDiv = document.createElement('div');
      const nameH4 = document.createElement('h4');
      nameH4.className = 'text-sm font-bold text-primary';
      nameH4.textContent = `${userNode.first_name || ''} ${userNode.last_name || ''}`.trim() || 'User';
      const metaP = document.createElement('p');
      metaP.className = 'text-[9px] text-zinc-500 font-mono uppercase tracking-tighter';
      metaP.textContent = `@${userNode.username || 'user'} // UID: ${userNode.uid || '------'}`;
      textDiv.appendChild(nameH4);
      textDiv.appendChild(metaP);
      infoWrapper.appendChild(textDiv);

      const actionWrapper = document.createElement('div');
      if (!rel || rel.status === 'rejected') {
        const btn = document.createElement('button');
        btn.className = 'border border-accent text-accent hover:bg-accent hover:text-black py-1.5 px-4 text-[10px] uppercase font-bold tracking-widest transition-all';
        btn.textContent = rel?.status === 'rejected' ? 'Resend Sync Request' : 'Send Sync Request';
        btn.addEventListener('click', () => window.sendRequestDirect(userNode.id));
        actionWrapper.appendChild(btn);
      } else if (rel.status === 'pending') {
        if (rel.sender_id === myProfile.id) {
          const span = document.createElement('span');
          span.className = 'text-[9px] uppercase tracking-wider text-secondary border border-primary px-3 py-1 font-mono';
          span.textContent = 'Request Pending';
          actionWrapper.appendChild(span);
        } else {
          const btn = document.createElement('button');
          btn.className = 'bg-green-600 border border-green-600 text-white hover:bg-green-700 py-1.5 px-4 text-[10px] uppercase font-bold tracking-widest transition-all';
          btn.textContent = 'Accept Connection';
          btn.addEventListener('click', () => window.acceptRequestDirect(rel.id, userNode.id));
          actionWrapper.appendChild(btn);
        }
      } else if (rel.status === 'accepted') {
        const span = document.createElement('span');
        span.className = 'text-[9px] uppercase tracking-wider text-green-500 border border-green-500/30 bg-green-500/5 px-3 py-1 font-mono';
        span.textContent = 'Linked Node';
        actionWrapper.appendChild(span);
      }

      div.appendChild(infoWrapper);
      div.appendChild(actionWrapper);
      container.appendChild(div);
    }

    if (container.children.length === 0) {
      container.innerHTML = '<div class="text-xs font-mono text-secondary py-2 uppercase">No external nodes matching query.</div>';
    }
  } catch (error) {
    console.error('Search error:', error);
    container.innerHTML = '<div class="text-xs font-mono text-red-500 py-2 uppercase">Search temporarily unavailable. Please try again.</div>';
  }
}

async function loadLeaderboard() {
  const container = document.getElementById('leaderboard-container');
  if (!container) return;

  const now = Date.now();
  let leaderboardData = null;

  if (leaderboardCache.data && (now - leaderboardCache.timestamp) < LEADERBOARD_TTL_MS) {
    leaderboardData = leaderboardCache.data;
  } else {
    container.innerHTML = '<div class="text-xs font-mono text-muted uppercase">Downloading Leaderboard telemetry...</div>';
  }

  try {
    if (!leaderboardData) {
      const { data: rewards, error } = await supabase
        .from('rewards')
        .select('total_points, avatar_level, user_id')
        .order('total_points', { ascending: false })
        .limit(10);

      if (error) throw error;

      if (!rewards || rewards.length === 0) {
        container.innerHTML = '<div class="text-xs text-secondary italic">No active nodes registered.</div>';
        return;
      }

      const userIds = rewards.map(r => r.user_id);
      const [profRes, badgeRes, friendRes] = await Promise.all([
        supabase
          .from('public_profiles')
          .select('id, first_name, last_name, photo_url, username, role, uid')
          .in('id', userIds),
        supabase
          .from('badges')
          .select('user_id, type')
          .in('user_id', userIds)
          .eq('is_featured', true),
        supabase
          .from('friendships')
          .select('id, sender_id, receiver_id, status')
          .or(`sender_id.eq.${myProfile.id},receiver_id.eq.${myProfile.id}`)
      ]);

      if (profRes.error) throw profRes.error;
      leaderboardData = {
        rewards,
        profiles: profRes.data,
        badges: badgeRes.data,
        friendships: friendRes.data
      };
      leaderboardCache = { data: leaderboardData, timestamp: Date.now() };
    }

    const { rewards, profiles, badges, friendships } = leaderboardData;
    container.innerHTML = '';

    rewards.forEach((item, index) => {
      const p = profiles?.find(prof => prof.id === item.user_id) || {
        first_name: 'Unknown',
        last_name: 'User',
        photo_url: null,
        username: 'user',
        role: 'Student',
        uid: '------'
      };
      const isMe = item.user_id === myProfile.id;

      const rel = friendships?.find(f =>
        (f.sender_id === myProfile.id && f.receiver_id === item.user_id) ||
        (f.sender_id === item.user_id && f.receiver_id === myProfile.id)
      );

      // Authoritative badge lookup from rewards.js (#45, #74)
      const userBadges = badges?.filter(b => b.user_id === item.user_id && VALID_BADGE_TYPES.has(b.type)) || [];
      const badgeEmojis = userBadges.map(b => getBadgeIconByType(b.type)).join(' ');

      const rankBadge = index === 0 ? '👑' : index === 1 ? '🥈' : index === 2 ? '🥉' : `#${index + 1}`;

      const card = document.createElement('div');
      card.className = `flex items-center justify-between p-4 border transition-all ${isMe ? 'bg-accent/5 border-accent shadow-[0_0_15px_rgba(249,115,22,0.1)]' : 'bg-secondary/15 border-primary hover:border-primary-hover'
        }`;

      const avatarEl = createAvatarDiv(p.photo_url, 'size-10');

      const leftWrapper = document.createElement('div');
      leftWrapper.className = 'flex items-center gap-4';

      const rankEl = document.createElement('div');
      rankEl.className = 'text-xs font-mono font-black text-secondary w-6';
      rankEl.textContent = rankBadge;

      const infoDiv = document.createElement('div');
      const nameH4 = document.createElement('h4');
      nameH4.className = 'text-sm font-bold text-primary flex items-center gap-2';
      nameH4.textContent = `${p.first_name || ''} ${p.last_name || ''}`.trim() || 'User';

      if (badgeEmojis) {
        const badgeSpan = document.createElement('span');
        badgeSpan.className = 'text-xs';
        badgeSpan.textContent = badgeEmojis;
        nameH4.appendChild(badgeSpan);
      }

      const metaP = document.createElement('p');
      metaP.className = 'text-[9px] text-zinc-500 font-mono uppercase tracking-tighter';
      metaP.textContent = `@${p.username || 'user'} // ${p.role || 'Student'} // Level ${item.avatar_level || 1} [${item.total_points || 0} XP]`;

      infoDiv.appendChild(nameH4);
      infoDiv.appendChild(metaP);

      leftWrapper.appendChild(rankEl);
      leftWrapper.appendChild(avatarEl);
      leftWrapper.appendChild(infoDiv);

      const rightWrapper = document.createElement('div');
      if (isMe) {
        const youBadge = document.createElement('span');
        youBadge.className = 'text-[9px] uppercase tracking-wider text-accent border border-accent/40 bg-accent/5 px-3 py-1 font-mono';
        youBadge.textContent = 'You';
        rightWrapper.appendChild(youBadge);
      } else if (!rel || rel.status === 'rejected') {
        const actionBtn = document.createElement('button');
        actionBtn.className = 'border border-accent text-accent hover:bg-accent hover:text-black py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all';
        actionBtn.textContent = rel?.status === 'rejected' ? 'Resend' : 'Connect';
        const targetUserId = item.user_id;
        actionBtn.onclick = () => window.sendRequestDirect(targetUserId);
        rightWrapper.appendChild(actionBtn);
      } else if (rel.status === 'pending') {
        const pendingBadge = document.createElement('span');
        pendingBadge.className = 'text-[8px] uppercase font-mono text-muted';
        pendingBadge.textContent = rel.sender_id === myProfile.id ? 'Sent' : 'Pending';
        rightWrapper.appendChild(pendingBadge);
      } else if (rel.status === 'accepted') {
        const linkedBadge = document.createElement('span');
        linkedBadge.className = 'text-[8px] uppercase font-mono text-green-500';
        linkedBadge.textContent = 'Linked';
        rightWrapper.appendChild(linkedBadge);
      }

      card.appendChild(leftWrapper);
      card.appendChild(rightWrapper);
      container.appendChild(card);
    });
  } catch (error) {
    console.error('Leaderboard load error:', error);
    container.innerHTML = '<div class="text-xs text-red-500 uppercase tracking-widest font-mono">Failed to download leaderboard.</div>';
  }
}

// Window globally exposed functions
window.sendRequestDirect = async (receiverId) => {
  const rlCheck = checkRateLimit('AUTHENTICATED', myProfile?.id, true);
  if (!rlCheck.allowed) {
    showBrutalistToast(rlCheck.message, 'error');
    return;
  }

  // Server-side rate limit check (authoritative)
  const srvCheck = await checkServerRateLimit('social', myProfile?.id);
  if (!srvCheck.allowed) {
    showBrutalistToast(srvCheck.message, 'error');
    return;
  }

  try {
    const { data: existingRel } = await supabase
      .from('friendships')
      .select('id, status')
      .or(`and(sender_id.eq.${myProfile.id},receiver_id.eq.${receiverId}),and(sender_id.eq.${receiverId},receiver_id.eq.${myProfile.id})`)
      .maybeSingle();

    if (existingRel) {
      if (existingRel.status === 'pending' || existingRel.status === 'accepted') {
        showBrutalistToast('A connection or pending request already exists.', 'info');
        return;
      }
      // Remove stale rejected record cleanly and insert fresh row (#22)
      const { error: delErr } = await supabase
        .from('friendships')
        .delete()
        .eq('id', existingRel.id);
      if (delErr) throw delErr;
    }

    const { error: insertErr } = await supabase
      .from('friendships')
      .insert({
        sender_id: myProfile.id,
        receiver_id: receiverId,
        status: 'pending'
      });

    if (insertErr) throw insertErr;

    await supabase.from('notifications').insert({
      user_id: receiverId,
      message: `${myProfile.first_name} ${myProfile.last_name} (@${myProfile.username}) has sent you a friend request.`,
      type: 'friend_request',
      data: { sender_id: myProfile.id }
    });

    invalidateSocialCaches();
    showBrutalistToast('Friend request transmitted successfully.', 'success');

    const searchInput = document.getElementById('user-search-input');
    if (searchInput && searchInput.value.trim()) {
      searchUsers(searchInput.value.trim());
    } else {
      loadLeaderboard();
    }
  } catch (err) {
    console.error('Send request error:', err);
    showBrutalistToast(getFriendlyErrorMessage(err, 'Failed to transmit request.'), 'error');
  }
};


// ============ TAB 2: FRIENDS & REQUESTS LOGIC ============
async function loadFriendsTab() {
  loadIncomingRequests();
  loadFriendsList();
}

async function loadIncomingRequests() {
  const container = document.getElementById('requests-container');
  const countLabel = document.getElementById('requests-count');
  if (!container) return;

  container.innerHTML = '<div class="text-xs font-mono text-muted uppercase col-span-full">Syncing requests...</div>';

  try {
    const { data: requests, error } = await supabase
      .from('friendships')
      .select('id, sender_id, created_at')
      .eq('receiver_id', myProfile.id)
      .eq('status', 'pending');

    if (error) throw error;

    const count = requests?.length || 0;
    if (countLabel) countLabel.textContent = `${count} PENDING`;

    if (count === 0) {
      container.innerHTML = '<div class="text-xs text-secondary border border-dashed border-primary p-6 text-center col-span-full uppercase font-mono tracking-widest">No Incoming Relays Pending</div>';
      return;
    }

    const senderIds = requests.map(r => r.sender_id);
    const { data: profiles, error: profErr } = await supabase
      .from('public_profiles')
      .select('id, first_name, last_name, photo_url, username, uid, role')
      .in('id', senderIds);

    if (profErr) throw profErr;

    container.innerHTML = '';
    requests.forEach(req => {
      const p = profiles?.find(prof => prof.id === req.sender_id) || {
        first_name: 'Unknown',
        last_name: 'User',
        photo_url: null,
        username: 'user',
        uid: '------',
        role: 'Student'
      };
      const div = document.createElement('div');
      div.className = 'border border-primary bg-secondary/20 p-4 flex justify-between items-center';

      // Avatar built via DOM — no photo_url injected into innerHTML style attribute
      const avatarEl = createAvatarDiv(p.photo_url, 'size-12');
      // Override the person icon size for size-12 context
      const iconSpan = avatarEl.querySelector('.material-symbols-outlined');
      if (iconSpan) iconSpan.className = 'material-symbols-outlined text-lg';

      const leftWrapper = document.createElement('div');
      leftWrapper.className = 'flex items-center gap-3';
      leftWrapper.appendChild(avatarEl);

      const textDiv = document.createElement('div');
      const nameH4 = document.createElement('h4');
      nameH4.className = 'text-sm font-bold text-primary';
      nameH4.textContent = `${p.first_name || ''} ${p.last_name || ''}`.trim() || 'User';
      const metaP = document.createElement('p');
      metaP.className = 'text-[9px] text-zinc-500 font-mono uppercase tracking-tighter';
      metaP.textContent = `@${p.username || 'user'} // UID: ${p.uid || '------'}`;
      textDiv.appendChild(nameH4);
      textDiv.appendChild(metaP);
      leftWrapper.appendChild(textDiv);

      const actionsDiv = document.createElement('div');
      actionsDiv.className = 'flex gap-2';
      const acceptBtn = document.createElement('button');
      acceptBtn.className = 'bg-green-600 hover:bg-green-700 text-white py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all';
      acceptBtn.textContent = 'Accept';
      acceptBtn.addEventListener('click', () => window.acceptRequestDirect(req.id, req.sender_id));
      const rejectBtn = document.createElement('button');
      rejectBtn.className = 'bg-red-600 hover:bg-red-700 text-white py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all';
      rejectBtn.textContent = 'Reject';
      rejectBtn.addEventListener('click', () => window.rejectRequestDirect(req.id, req.sender_id));
      actionsDiv.appendChild(acceptBtn);
      actionsDiv.appendChild(rejectBtn);

      div.appendChild(leftWrapper);
      div.appendChild(actionsDiv);
      container.appendChild(div);
    });
  } catch (err) {
    console.error('Error loading incoming requests:', err);
    container.innerHTML = '<div class="text-xs text-red-500 col-span-full uppercase font-mono">Telemetry sync failed.</div>';
  }
}

async function loadFriendsList() {
  const container = document.getElementById('friends-container');
  const countLabel = document.getElementById('friends-count');
  if (!container) return;

  container.innerHTML = '<div class="text-xs font-mono text-muted uppercase col-span-full">Querying friends network...</div>';

  try {
    const { data: friends, error } = await supabase
      .from('friendships')
      .select('id, sender_id, receiver_id')
      .eq('status', 'accepted')
      .or(`sender_id.eq.${myProfile.id},receiver_id.eq.${myProfile.id}`);

    if (error) throw error;

    const count = friends?.length || 0;
    if (countLabel) countLabel.textContent = `${count} NODES CONNECTED`;

    if (count === 0) {
      container.innerHTML = '<div class="text-xs text-secondary border border-dashed border-primary p-12 text-center col-span-full uppercase font-mono tracking-widest">Friend network empty. Search above to link nodes!</div>';
      return;
    }

    // Collect opponent profiles
    const opponentIds = friends.map(f => f.sender_id === myProfile.id ? f.receiver_id : f.sender_id);
    const { data: profiles, error: profErr } = await supabase
      .from('public_profiles')
      .select('id, first_name, last_name, photo_url, username, uid, role')
      .in('id', opponentIds);

    if (profErr) throw profErr;

    // Collect opponent levels
    const { data: rewards } = await supabase
      .from('rewards')
      .select('user_id, avatar_level, total_points')
      .in('user_id', opponentIds);

    container.innerHTML = '';
    friends.forEach(f => {
      const oppId = f.sender_id === myProfile.id ? f.receiver_id : f.sender_id;
      const p = profiles?.find(prof => prof.id === oppId);
      const r = rewards?.find(rew => rew.user_id === oppId) || { avatar_level: 1, total_points: 0 };

      if (!p) return;

      const div = document.createElement('div');
      div.className = 'border border-primary bg-secondary/15 p-4 flex justify-between items-center hover:border-accent/30 transition-colors';

      // Avatar built via DOM — no photo_url injected into innerHTML style attribute
      const avatarEl = createAvatarDiv(p.photo_url, 'size-12');
      const iconSpan = avatarEl.querySelector('.material-symbols-outlined');
      if (iconSpan) iconSpan.className = 'material-symbols-outlined text-lg';

      const leftWrapper = document.createElement('div');
      leftWrapper.className = 'flex items-center gap-3';
      leftWrapper.appendChild(avatarEl);

      const textDiv = document.createElement('div');
      const nameH4 = document.createElement('h4');
      nameH4.className = 'text-sm font-bold text-primary';
      nameH4.textContent = `${p.first_name || ''} ${p.last_name || ''}`.trim() || 'User';
      const metaP = document.createElement('p');
      metaP.className = 'text-[9px] text-zinc-500 font-mono uppercase tracking-tighter';
      metaP.textContent = `@${p.username || 'user'} // Level ${r.avatar_level || 1} [${r.total_points || 0} XP]`;
      textDiv.appendChild(nameH4);
      textDiv.appendChild(metaP);
      leftWrapper.appendChild(textDiv);

      const actionsDiv = document.createElement('div');
      actionsDiv.className = 'flex gap-2';
      const chatBtn = document.createElement('button');
      chatBtn.className = 'border border-accent text-accent hover:bg-accent hover:text-black py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all';
      chatBtn.textContent = 'Chat';
      chatBtn.addEventListener('click', () => window.quickChatDirect(oppId));
      const chalBtn = document.createElement('button');
      chalBtn.className = 'border border-accent text-accent hover:bg-accent hover:text-black py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all';
      chalBtn.textContent = 'Challenge';
      chalBtn.addEventListener('click', () => window.quickChallengeDirect(oppId));
      const unfriendBtn = document.createElement('button');
      unfriendBtn.className = 'border border-red-500/40 text-red-400 hover:bg-red-500 hover:text-white py-1 px-2 text-[9px] uppercase font-bold tracking-widest transition-all';
      unfriendBtn.title = 'Unfriend';
      unfriendBtn.innerHTML = '<span class="material-symbols-outlined text-xs leading-none">link_off</span>';
      unfriendBtn.addEventListener('click', () => window.unfriendDirect(f.id));
      actionsDiv.appendChild(chatBtn);
      actionsDiv.appendChild(chalBtn);
      actionsDiv.appendChild(unfriendBtn);

      div.appendChild(leftWrapper);
      div.appendChild(actionsDiv);
      container.appendChild(div);
    });
  } catch (err) {
    console.error('Friends list load error:', err);
    container.innerHTML = '<div class="text-xs text-red-500 col-span-full uppercase font-mono">Failed to load friends list.</div>';
  }
}

window.acceptRequestDirect = async (friendshipId, senderId) => {
  try {
    const { error } = await supabase
      .from('friendships')
      .update({ status: 'accepted', updated_at: new Date().toISOString() })
      .eq('id', friendshipId);

    if (error) throw error;

    await supabase.from('notifications').insert({
      user_id: senderId,
      message: `${myProfile.first_name} ${myProfile.last_name} accepted your friend request!`,
      type: 'approval'
    });

    invalidateSocialCaches();
    showBrutalistToast('Friend connection accepted.', 'success');
    loadFriendsTab();
  } catch (err) {
    console.error('Accept request error:', err);
    showBrutalistToast(getFriendlyErrorMessage(err, 'Failed to accept request.'), 'error');
  }
};

window.rejectRequestDirect = async (friendshipId, senderId) => {
  try {
    const { error } = await supabase
      .from('friendships')
      .update({ status: 'rejected', updated_at: new Date().toISOString() })
      .eq('id', friendshipId);

    if (error) throw error;

    invalidateSocialCaches();
    showBrutalistToast('Friend request declined.', 'info');
    loadFriendsTab();
  } catch (err) {
    console.error('Reject request error:', err);
    showBrutalistToast(getFriendlyErrorMessage(err, 'Failed to decline request.'), 'error');
  }
};

window.unfriendDirect = async (friendshipId) => {
  if (!confirm('Are you sure you want to unlink this node and remove them from your friends list?')) return;
  try {
    const { error } = await supabase
      .from('friendships')
      .delete()
      .eq('id', friendshipId);

    if (error) throw error;

    invalidateSocialCaches();
    showBrutalistToast('Node unlinked.', 'info');
    loadFriendsTab();
  } catch (err) {
    console.error('Unfriend error:', err);
    showBrutalistToast(getFriendlyErrorMessage(err, 'Failed to unlink node.'), 'error');
  }
};

window.quickChatDirect = (friendId) => {
  activeChatFriendId = friendId;
  switchTab('chat');
};

window.quickChallengeDirect = (friendId) => {
  switchTab('challenges');
  const select = document.getElementById('challenge-friend-select');
  if (select && Array.from(select.options).some(o => o.value === friendId)) {
    select.value = friendId;
    return;
  }

  // Wait for challenge friend options via MutationObserver (#57)
  const challengeSection = document.getElementById('content-challenges');
  if (!challengeSection) return;
  const observer = new MutationObserver(() => {
    const sel = document.getElementById('challenge-friend-select');
    if (sel && Array.from(sel.options).some(o => o.value === friendId)) {
      sel.value = friendId;
      observer.disconnect();
    }
  });
  observer.observe(challengeSection, { childList: true, subtree: true });
  setTimeout(() => observer.disconnect(), 3000);
};


// ============ TAB 3: ENCRYPTED CHAT LOGIC ============
async function loadChatTab() {
  loadChatFriends();
}

async function loadChatFriends(skipAutoOpen = false) {
  const container = document.getElementById('chat-friends-list');
  if (!container) return;

  const now = Date.now();
  const hasCache = chatFriendsCache.friends && (now - chatFriendsCache.timestamp) < CHAT_FRIENDS_TTL_MS;
  if (!hasCache) {
    container.innerHTML = '<div class="text-xs font-mono text-muted p-2 uppercase">Syncing...</div>';
  }

  try {
    let friends = chatFriendsCache.friends;
    let profiles = chatFriendsCache.profiles;

    if (!hasCache) {
      const { data: friendRows, error } = await supabase
        .from('friendships')
        .select('id, sender_id, receiver_id')
        .eq('status', 'accepted')
        .or(`sender_id.eq.${myProfile.id},receiver_id.eq.${myProfile.id}`);

      if (error) throw error;

      if (!friendRows || friendRows.length === 0) {
        container.innerHTML = '<div class="text-xs text-secondary p-2 uppercase font-mono leading-relaxed">No linked nodes. Add friends first!</div>';
        return;
      }

      const oppIds = friendRows.map(f => f.sender_id === myProfile.id ? f.receiver_id : f.sender_id);
      const { data: profRows } = await supabase
        .from('public_profiles')
        .select('id, first_name, last_name, photo_url, username, role')
        .in('id', oppIds);

      friends = friendRows;
      profiles = profRows;
      chatFriendsCache = { friends, profiles, timestamp: Date.now() };
    }

    if (!friends || friends.length === 0) {
      container.innerHTML = '<div class="text-xs text-secondary p-2 uppercase font-mono leading-relaxed">No linked nodes. Add friends first!</div>';
      return;
    }

    const opponentIds = friends.map(f => f.sender_id === myProfile.id ? f.receiver_id : f.sender_id);

    const { data: unreadCounts } = await supabase
      .from('chat_messages')
      .select('sender_id')
      .eq('receiver_id', myProfile.id)
      .eq('is_read', false);

    friendFocusStatusMap.clear();
    try {
      const { data: focusRows } = await supabase
        .from('user_focus_status')
        .select('user_id, goal, is_active, is_paused, planned_end_at, remaining_seconds, updated_at')
        .in('user_id', opponentIds);
      (focusRows || []).forEach(row => {
        if (isFocusShieldActive(row)) {
          friendFocusStatusMap.set(row.user_id, row);
        }
      });
    } catch (focusErr) {
      console.warn('Friends focus status fetch skipped:', focusErr?.message || focusErr);
    }

    container.innerHTML = '';
    opponentIds.forEach(oppId => {
      const p = profiles?.find(prof => prof.id === oppId);
      if (!p) return;

      const unreadCount = unreadCounts?.filter(m => m.sender_id === oppId).length || 0;
      const focusRow = friendFocusStatusMap.get(oppId);
      const isSelected = activeChatFriendId === oppId;

      const btn = document.createElement('button');
      btn.dataset.friendId = oppId;
      btn.className = `w-full flex items-center justify-between gap-2 p-3 rounded-none text-left border border-transparent transition-all ${isSelected ? 'bg-accent/10 border-accent/30 text-primary' : 'hover:bg-white/5 text-secondary'
        }`;

      const avatarEl = createAvatarDiv(p.photo_url, 'size-8');
      const iconSpan = avatarEl.querySelector('.material-symbols-outlined');
      if (iconSpan) iconSpan.className = 'material-symbols-outlined text-sm';

      const infoWrapper = document.createElement('div');
      infoWrapper.className = 'flex items-center gap-3 min-w-0';
      infoWrapper.appendChild(avatarEl);

      const textDiv = document.createElement('div');
      textDiv.className = 'flex flex-col overflow-hidden max-w-[130px]';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'text-xs font-bold truncate';
      nameSpan.textContent = `${p.first_name || ''} ${p.last_name || ''}`.trim() || 'User';
      const userSpan = document.createElement('span');
      userSpan.className = 'text-[8px] font-mono text-zinc-500 uppercase tracking-tighter truncate';
      userSpan.textContent = `@${p.username || 'user'}`;
      textDiv.appendChild(nameSpan);
      textDiv.appendChild(userSpan);
      infoWrapper.appendChild(textDiv);

      btn.appendChild(infoWrapper);

      if (unreadCount > 0) {
        const badge = document.createElement('span');
        badge.className = 'unread-pill bg-red-600 text-white font-black text-[9px] px-1.5 py-0.5 animate-pulse';
        badge.textContent = unreadCount;
        btn.appendChild(badge);
      } else if (focusRow) {
        const pill = document.createElement('span');
        pill.className = 'focus-shield-pill text-[8px] font-mono uppercase px-1.5 py-0.5 border border-amber-500/40 bg-amber-500/10 text-amber-300 shrink-0';
        pill.textContent = focusRow.is_paused
          ? 'Focus · Paused'
          : `Focus · ${formatFocusEndTimeHHMM(focusRow.planned_end_at)}`;
        btn.appendChild(pill);
      }

      btn.onclick = () => {
        establishChatConnection(oppId, p);
      };

      container.appendChild(btn);
    });

    // Auto-open chat if activeChatFriendId is preset (#56 fallback if friend missing)
    if (activeChatFriendId && !skipAutoOpen) {
      const p = profiles?.find(prof => prof.id === activeChatFriendId);
      if (p) {
        establishChatConnection(activeChatFriendId, p);
      } else {
        activeChatFriendId = null;
        activeChatFriendProfile = null;
        applyActiveFriendFocusShield(null, null);
        const emptyState = document.getElementById('chat-empty-state');
        const activeView = document.getElementById('chat-active-view');
        if (emptyState) {
          emptyState.textContent = 'Selected friend node is unavailable. Choose a friend from the sidebar.';
          emptyState.classList.remove('hidden');
        }
        if (activeView) activeView.classList.add('hidden');
        setChatControlsEnabled(false);
      }
    }
  } catch (err) {
    console.error('Chat friends load error:', err);
    container.innerHTML = '<div class="text-xs text-red-500 p-2">Sync Error</div>';
  }
}

async function establishChatConnection(friendId, friendProfile) {
  activeChatFriendId = friendId;
  activeChatFriendProfile = friendProfile;

  // Initialize E2E encryption for this conversation
  try {
    const conv = await getOrCreateConversationKey(myProfile.id, friendId, supabase);
    window.activeConversationKey = conv.key;
    window.activeConversationIV = conv.iv;
    window.activeConversationId = conv.conversationId;
    console.log('[Crypto] Conversation key established for', friendId);
  } catch (cryptoErr) {
    console.error('[Crypto] Failed to establish conversation key:', cryptoErr);
    showBrutalistToast('Encryption setup failed. Chat may be unencrypted.', 'error');
  }

  // Highlight active button via data attribute without re-fetching friend list (#32)
  const buttons = document.querySelectorAll('#chat-friends-list button');
  buttons.forEach(btn => {
    const isTarget = btn.dataset.friendId === friendId;
    btn.classList.toggle('bg-accent/10', isTarget);
    btn.classList.toggle('border-accent/30', isTarget);
    btn.classList.toggle('text-primary', isTarget);
    btn.classList.toggle('hover:bg-white/5', !isTarget);
    btn.classList.toggle('text-secondary', !isTarget);
    if (isTarget) {
      btn.querySelector('.unread-pill')?.remove();
    }
  });

  // Apply cached focus status immediately while refreshing from Supabase
  applyActiveFriendFocusShield(friendProfile, friendFocusStatusMap.get(friendId) || null);

  const emptyState = document.getElementById('chat-empty-state');
  const activeView = document.getElementById('chat-active-view');
  if (emptyState) emptyState.classList.add('hidden');
  if (activeView) activeView.classList.remove('hidden');

  const nameHeader = document.getElementById('active-chat-name');
  const roleHeader = document.getElementById('active-chat-role-level');
  const avatarHeader = document.getElementById('active-chat-avatar');

  if (nameHeader) nameHeader.textContent = `${friendProfile.first_name || ''} ${friendProfile.last_name || ''}`.trim() || 'User';
  if (roleHeader) roleHeader.textContent = `@${friendProfile.username || 'user'} // ${friendProfile.role || 'Student'}`;

  if (avatarHeader) {
    avatarHeader.style.backgroundImage = 'none';
    avatarHeader.innerHTML = '';
    if (isSafeImageUrl(friendProfile.photo_url)) {
      const img = document.createElement('img');
      img.src = friendProfile.photo_url;
      img.alt = 'Chat Avatar';
      img.className = 'w-full h-full object-cover';
      avatarHeader.appendChild(img);
    } else {
      avatarHeader.textContent = friendProfile.first_name ? friendProfile.first_name[0] : 'U';
    }
  }

  const challengeBtn = document.getElementById('chat-start-challenge-btn');
  if (challengeBtn) {
    challengeBtn.onclick = () => window.quickChallengeDirect(friendId);
  }

  loadChatMessageHistory(friendId, false);
  setupChatRealtimeSubscription(friendId);
  setupFocusStatusRealtimeSubscription(friendId, friendProfile);

  const freshFocusStatus = await fetchFriendFocusStatus(friendId);
  if (activeChatFriendId === friendId) {
    applyActiveFriendFocusShield(friendProfile, freshFocusStatus);
  }
}

async function loadChatMessageHistory(friendId, loadMore = false) {
  const container = document.getElementById('chat-messages-container');
  if (!container) return;

  if (!loadMore) {
    chatHistoryPage = 0;
    container.innerHTML = '<div class="text-xs font-mono text-muted text-center py-8 uppercase">Establishing decrypt handshake...</div>';
  }

  const from = chatHistoryPage * CHAT_PAGE_SIZE;

  try {
    // Ensure conversation key exists
    if (!window.activeConversationKey) {
      try {
        const conv = await getOrCreateConversationKey(myProfile.id, friendId, supabase);
        window.activeConversationKey = conv.key;
        window.activeConversationIV = conv.iv;
        window.activeConversationId = conv.conversationId;
      } catch (cryptoErr) {
        console.error('[Crypto] Failed to establish conversation key:', cryptoErr);
      }
    }

    const { data: messages, error } = await supabase
      .from('chat_messages')
      .select('id, sender_id, receiver_id, content, type, file_url, encrypted_file_key, conversation_id, is_read, created_at')
      .or(`and(sender_id.eq.${myProfile.id},receiver_id.eq.${friendId}),and(sender_id.eq.${friendId},receiver_id.eq.${myProfile.id})`)
      .order('created_at', { ascending: false })
      .range(from, from + CHAT_PAGE_SIZE - 1);

    if (error) throw error;

    // Await mark-as-read RPC BEFORE rendering (#5, #19, #95)
    const { error: markError } = await supabase
      .rpc('mark_chat_messages_read', { p_friend_id: friendId });

    if (markError) {
      console.warn('Failed to mark messages as read:', markError);
    } else {
      updateTabBadges().catch(err => console.warn('Badge update error:', err));
    }

    // Decrypt messages
    const decryptedMessages = await Promise.all((messages || []).map(async (msg) => {
      let decryptedContent = msg.content;
      if (window.activeConversationKey && msg.content) {
        try {
          decryptedContent = await decryptMessage(msg.content, window.activeConversationKey);
        } catch (decErr) {
          console.warn('[Crypto] Failed to decrypt message:', decErr);
          decryptedContent = '[Encrypted - decryption failed]';
        }
      }
      return { ...msg, content: decryptedContent };
    }));

    const ordered = [...decryptedMessages].reverse();

    if (!loadMore) {
      container.innerHTML = '';
      if (ordered.length === 0) {
        container.innerHTML = '<div class="text-xs font-mono text-secondary text-center py-12 uppercase opacity-40">// Connection secure. Feed is empty. //</div>';
        return;
      }
      ordered.forEach(msg => appendChatBubble(msg, msg.sender_id === friendId));
      container.scrollTop = container.scrollHeight;
    } else {
      const prevHeight = container.scrollHeight;
      document.getElementById('load-more-chat-btn')?.remove();
      const firstChild = container.firstChild;
      ordered.forEach(msg => appendChatBubble(msg, msg.sender_id === friendId, { insertBeforeNode: firstChild }));
      container.scrollTop = container.scrollHeight - prevHeight;
    }

    if ((messages || []).length === CHAT_PAGE_SIZE) {
      document.getElementById('load-more-chat-btn')?.remove();
      const loadMoreBtn = document.createElement('button');
      loadMoreBtn.id = 'load-more-chat-btn';
      loadMoreBtn.className = 'w-full py-2 mb-3 text-[10px] font-mono uppercase tracking-widest border border-primary/50 text-secondary hover:border-accent hover:text-accent transition-colors';
      loadMoreBtn.textContent = 'Load Earlier Messages';
      loadMoreBtn.addEventListener('click', () => {
        chatHistoryPage += 1;
        loadChatMessageHistory(friendId, true);
      });
      container.prepend(loadMoreBtn);
    }
  } catch (err) {
    console.error('Chat history load error:', err);
    if (!loadMore) {
      container.innerHTML = '<div class="text-xs text-red-500 text-center py-8 font-mono">Failed to load message log.</div>';
    } else {
      showBrutalistToast('Failed to load earlier messages.', 'error');
    }
  }
}

function appendChatBubble(msg, isIncoming, options = {}) {
  const container = document.getElementById('chat-messages-container');
  if (!container) return;

  if (container.querySelector('.opacity-40')) {
    container.innerHTML = '';
  }

  const date = new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const bubble = document.createElement('div');
  bubble.className = `flex flex-col max-w-[70%] space-y-1 ${isIncoming ? 'self-start mr-auto' : 'self-end ml-auto text-right'}`;

  let contentHTML = '';
  if (msg.type === 'text' || msg.type === 'emoji') {
    contentHTML = `<div class="px-4 py-3 border text-sm leading-relaxed rounded-none font-mono ${isIncoming
      ? 'bg-secondary/40 border-primary text-primary'
      : 'bg-accent/5 border-accent text-primary'
      }">${escapeHtml(msg.content)}</div>`;
  } else if (msg.type === 'image') {
    if (isSafeChatFileRef(msg.file_url)) {
      contentHTML = `
        <div class="border p-1 bg-black/40 ${isIncoming ? 'border-primary' : 'border-accent'}">
          <img id="chat-img-${escapeHtml(msg.id)}" src="/assets/Navbar_logo copy.png" class="max-w-[280px] max-h-[200px] object-cover filter brightness-75 hover:brightness-100 transition-all cursor-pointer" alt="Image attachment" />
        </div>
      `;
      loadPrivateChatMedia(msg.file_url, `chat-img-${msg.id}`);
    } else {
      contentHTML = '<div class="px-4 py-3 border border-red-500/40 text-xs font-mono text-red-400">Blocked unsafe attachment URL.</div>';
    }
  } else if (msg.type === 'pdf') {
    if (isSafeChatFileRef(msg.file_url)) {
      const safeName = escapeHtml(msg.content || 'Document.pdf');
      const cardId = `pdf-card-${escapeHtml(msg.id)}`;
      contentHTML = `
        <div class="px-4 py-3 border flex items-center gap-3 rounded-none font-mono text-left max-w-[280px] cursor-pointer hover:bg-accent/5 transition-all ${isIncoming ? 'bg-secondary/40 border-primary text-primary' : 'bg-accent/5 border-accent text-primary'
        }" id="${cardId}">
          <span class="material-symbols-outlined text-accent text-2xl">picture_as_pdf</span>
          <div class="overflow-hidden">
            <p class="text-xs font-bold truncate">${safeName}</p>
            <p class="text-[9px] text-accent font-bold uppercase tracking-widest mt-1">Download PDF</p>
          </div>
        </div>
      `;
      setTimeout(() => {
        const card = document.getElementById(`pdf-card-${msg.id}`);
        if (card) card.onclick = () => downloadPrivateChatPdf(msg.file_url, msg.content || 'Document.pdf');
      }, 50);
    } else {
      contentHTML = '<div class="px-4 py-3 border border-red-500/40 text-xs font-mono text-red-400">Blocked unsafe PDF attachment URL.</div>';
    }
  }

  bubble.innerHTML = `
    ${contentHTML}
    <span class="text-[8px] text-zinc-500 font-mono uppercase tracking-widest mt-1 block">${escapeHtml(date)}</span>
  `;

  if (options.insertBeforeNode && options.insertBeforeNode.parentNode === container) {
    container.insertBefore(bubble, options.insertBeforeNode);
  } else {
    container.appendChild(bubble);
    container.scrollTop = container.scrollHeight;
  }
}

// Fetch and decrypt private file from storage. Needs client-side download to bypass private link restrictions
async function loadPrivateChatMedia(storagePath, imageElementId) {
  try {
    const { data, error } = await supabase.storage
      .from('chat-attachments')
      .download(storagePath);

    if (error) throw error;

    const objUrl = URL.createObjectURL(data);
    const img = document.getElementById(imageElementId);
    if (img) {
      img.src = objUrl;
      img.onclick = () => window.open(objUrl, '_blank', 'noopener,noreferrer');
    }
  } catch (err) {
    console.error('Private media load failure:', err);
    const img = document.getElementById(imageElementId);
    if (img) {
      img.alt = 'Access Denied / Expired';
      img.style.opacity = '0.3';
    }
  }
}

async function downloadPrivateChatPdf(storagePath, filename) {
  try {
    const { data, error } = await supabase.storage
      .from('chat-attachments')
      .download(storagePath);

    if (error) throw error;

    const objUrl = URL.createObjectURL(data);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(objUrl);
  } catch (err) {
    console.error('Private PDF download failure:', err);
    showBrutalistToast('Failed to download private file attachment. Access policy restriction.', 'error');
  }
}

function setupChatRealtimeSubscription(friendId) {
  if (chatSubscription) {
    supabase.removeChannel(chatSubscription);
  }

  chatSubscription = supabase
    .channel(`public:chat:${friendId}`)
    .on('postgres_changes', {
      event: 'INSERT',
      schema: 'public',
      table: 'chat_messages',
      filter: `sender_id=eq.${friendId}`
    }, async (payload) => {
      if (activeChatFriendId === friendId) {
        let decryptedMsg = payload.new;
        if (window.activeConversationKey && payload.new.content) {
          try {
            decryptedMsg = {
              ...payload.new,
              content: await decryptMessage(payload.new.content, window.activeConversationKey)
            };
          } catch (decErr) {
            console.warn('[Crypto] Failed to decrypt real-time message:', decErr);
            decryptedMsg = { ...payload.new, content: '[Encrypted - decryption failed]' };
          }
        }
        appendChatBubble(decryptedMsg, true);
        supabase.rpc('mark_chat_messages_read', { p_friend_id: friendId }).then();
      }
    })
    .subscribe();
  registerRealtimeChannel(chatSubscription);
}

function setupFocusStatusRealtimeSubscription(friendId, friendProfile) {
  if (focusStatusSubscription) {
    supabase.removeChannel(focusStatusSubscription);
  }

  focusStatusSubscription = supabase
    .channel(`public:focus_status:${friendId}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'user_focus_status',
      filter: `user_id=eq.${friendId}`
    }, (payload) => {
      if (activeChatFriendId !== friendId) return;
      const nextStatus = payload.eventType === 'DELETE' ? null : payload.new;
      applyActiveFriendFocusShield(friendProfile, nextStatus);
    })
    .subscribe();
  registerRealtimeChannel(focusStatusSubscription);
}

async function handleFileSelect(file) {
  const fileCheck = validateFile(file, {
    allowedTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'],
    maxSizeBytes: CHAT_MAX_FILE_BYTES,
  });
  if (!fileCheck.valid) {
    showBrutalistToast(fileCheck.error, 'error');
    return;
  }

  const validMagic = await verifyChatAttachmentSignature(file);
  if (!validMagic) {
    showBrutalistToast('File content does not match declared image/PDF signature.', 'error');
    return;
  }

  selectedFile = file;

  const preview = document.getElementById('chat-attachment-preview');
  const filenameEl = document.getElementById('attachment-filename');
  const sizeEl = document.getElementById('attachment-filesize');
  const iconEl = document.getElementById('attachment-icon');

  if (preview && filenameEl && sizeEl && iconEl) {
    filenameEl.textContent = file.name;
    sizeEl.textContent = `${(file.size / 1024).toFixed(1)} KB`;

    if (file.type === 'application/pdf') {
      iconEl.textContent = 'picture_as_pdf';
    } else {
      iconEl.textContent = 'image';
    }

    preview.classList.remove('hidden');
  }
}

async function transmitChatMessage(text) {
  const friendId = activeChatFriendId;
  const myId = myProfile.id;
  const chatInput = document.getElementById('chat-text-input');
  const preview = document.getElementById('chat-attachment-preview');

  if (!friendId) {
    showBrutalistToast('Select a friend node before sending a message.', 'info');
    return;
  }

  // Ensure conversation key exists
  if (!window.activeConversationKey) {
    try {
      const conv = await getOrCreateConversationKey(myId, friendId, supabase);
      window.activeConversationKey = conv.key;
      window.activeConversationIV = conv.iv;
      window.activeConversationId = conv.conversationId;
    } catch (cryptoErr) {
      console.error('[Crypto] Failed to establish conversation key:', cryptoErr);
      showBrutalistToast('Encryption setup failed. Cannot send message.', 'error');
      return;
    }
  }

  // Block send if friend's Focus Shield is active before uploading or inserting
  const liveShield = isFocusShieldActive(activeFriendFocusStatus)
    ? activeFriendFocusStatus
    : await fetchFriendFocusStatus(friendId);
  if (isFocusShieldActive(liveShield)) {
    applyActiveFriendFocusShield(activeChatFriendProfile, liveShield);
    const endLabel = liveShield.is_paused ? 'their paused focus session' : formatFocusEndTimeHHMM(liveShield.planned_end_at);
    showBrutalistToast(`Focus Shield active until ${endLabel}. Message not sent.`, 'info');
    return;
  }

  // Client + authoritative server rate limit on chat messages (R1)
  const rlCheck = checkRateLimit('AUTHENTICATED', myId, true);
  if (!rlCheck.allowed) {
    showBrutalistToast(rlCheck.message, 'error');
    return;
  }
  const srvCheck = await checkServerRateLimit('social', myId);
  if (!srvCheck.allowed) {
    showBrutalistToast(srvCheck.message, 'error');
    return;
  }

  if (chatInput) chatInput.disabled = true;

  try {
    let messageType = 'text';
    let fileUrl = null;
    let encryptedFileKey = null;
    let content = text;

    if (!selectedFile) {
      const vResult = validate('CHAT_MESSAGE', { content });
      if (!vResult.valid) {
        if (chatInput) chatInput.disabled = false;
        return;
      }
    }

    if (selectedFile) {
      const validMagic = await verifyChatAttachmentSignature(selectedFile);
      if (!validMagic) {
        throw new Error('Blocked attachment with mismatched binary signature.');
      }
      const lastDot = selectedFile.name.lastIndexOf('.');
      const baseRaw = lastDot > 0 ? selectedFile.name.slice(0, lastDot) : selectedFile.name;
      const extRaw = lastDot > 0 ? selectedFile.name.slice(lastDot + 1).toLowerCase() : (selectedFile.type === 'application/pdf' ? 'pdf' : 'bin');
      const safeBase = baseRaw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'file';
      const safeExt = extRaw.replace(/[^a-z0-9]/g, '') || 'bin';
      const folderPath = `${myId}_${friendId}`;
      const fileName = `${folderPath}/${Date.now()}_${safeBase}.${safeExt}`;

      // Encrypt file client-side before upload
      let encryptedFile;
      try {
        encryptedFile = await encryptFile(selectedFile, window.activeConversationKey);
        encryptedFileKey = encryptedFile.encryptedKey; // base64 string
      } catch (encErr) {
        console.error('[Crypto] File encryption failed:', encErr);
        throw new Error('File encryption failed. Cannot send attachment.');
      }

      const { data, error: uploadErr } = await supabase.storage
        .from('chat-attachments')
        .upload(fileName, new Blob([encryptedFile.ciphertext]), {
          cacheControl: '3600',
          upsert: true
        });

      if (uploadErr) throw uploadErr;

      fileUrl = data.path;
      messageType = selectedFile.type === 'application/pdf' ? 'pdf' : 'image';
      if (!content) {
        content = selectedFile.name;
      }
    }

    // Encrypt text content
    let encryptedContent = content;
    if (content && window.activeConversationKey) {
      try {
        encryptedContent = await encryptMessage(content, window.activeConversationKey);
      } catch (encErr) {
        console.error('[Crypto] Message encryption failed:', encErr);
        throw new Error('Message encryption failed. Cannot send.');
      }
    }

    const { data: newMsg, error: insertErr } = await supabase
      .from('chat_messages')
      .insert({
        sender_id: myId,
        receiver_id: friendId,
        content: encryptedContent,
        type: messageType,
        file_url: fileUrl,
        encrypted_file_key: encryptedFileKey,
        conversation_id: window.activeConversationId
      })
      .select()
      .single();

    if (insertErr) throw insertErr;

    await supabase.from('notifications').insert({
      user_id: friendId,
      message: `New message from ${myProfile.first_name}: ${messageType === 'text' ? content.substring(0, 30) : '[' + messageType + ' file]'}`,
      type: 'chat',
      data: { sender_id: myId }
    });

    selectedFile = null;
    if (preview) preview.classList.add('hidden');
    const fileInput = document.getElementById('chat-file-input');
    if (fileInput) fileInput.value = '';
    if (chatInput) {
      chatInput.value = '';
      chatInput.focus();
    }

    // For local display, show decrypted content
    const displayMsg = { ...newMsg, content: content };
    appendChatBubble(displayMsg, false);
  } catch (err) {
    console.error('Send message error:', err);
    if (/FOCUS_SHIELD_ACTIVE/i.test(err?.message || '')) {
      const latestStatus = await fetchFriendFocusStatus(friendId);
      if (activeChatFriendId === friendId) {
        applyActiveFriendFocusShield(activeChatFriendProfile, latestStatus);
      }
      showBrutalistToast('Focus Shield is active — message blocked.', 'info');
    } else {
      showBrutalistToast(getFriendlyErrorMessage(err, 'Failed to transmit message.'), 'error');
    }
  } finally {
    const shielded = isFocusShieldActive(activeFriendFocusStatus);
    if (chatInput) {
      chatInput.disabled = !activeChatFriendId || shielded;
      if (activeChatFriendId && !shielded) chatInput.focus();
    }
  }
}


// ============ TAB 4: FOCUS CHALLENGES LOGIC ============
async function loadChallengesTab() {
  loadChallengeFriendSelect();
  loadIncomingChallenges();
  loadActiveChallenges();
  loadChallengesHistory();
}

async function loadChallengeFriendSelect() {
  const select = document.getElementById('challenge-friend-select');
  if (!select) return;

  try {
    const { data: friends, error } = await supabase
      .from('friendships')
      .select('id, sender_id, receiver_id')
      .eq('status', 'accepted')
      .or(`sender_id.eq.${myProfile.id},receiver_id.eq.${myProfile.id}`);

    if (error) throw error;

    const opponentIds = friends?.map(f => f.sender_id === myProfile.id ? f.receiver_id : f.sender_id) || [];
    if (opponentIds.length === 0) {
      select.innerHTML = '<option value="" disabled selected>NO FRIENDS CONNECTED. ADD FRIENDS FIRST!</option>';
      return;
    }

    const { data: profiles } = await supabase
      .from('public_profiles')
      .select('id, first_name, last_name, username')
      .in('id', opponentIds);

    select.innerHTML = '<option value="" disabled selected>SELECT A FRIEND NODE...</option>';
    profiles?.forEach(p => {
      const option = document.createElement('option');
      option.value = p.id;
      option.className = 'bg-secondary text-primary';
      option.textContent = `${p.first_name || ''} ${p.last_name || ''} (@${p.username || 'user'})`;
      select.appendChild(option);
    });
  } catch (err) {
    console.error('Friend select loading error:', err);
  }
}

async function createNewChallenge() {
  const rlCheck = checkRateLimit('AUTHENTICATED', myProfile?.id, true);
  if (!rlCheck.allowed) {
    showBrutalistToast(rlCheck.message, 'error');
    return;
  }

  const friendSelect = document.getElementById('challenge-friend-select');
  const typeSelect = document.getElementById('challenge-type-select');
  const lengthSelect = document.getElementById('challenge-session-filter');
  const durationSelect = document.getElementById('challenge-duration-select');

  if (!friendSelect || !friendSelect.value) {
    showBrutalistToast('Please select a competitor friend node.', 'error');
    return;
  }

  const srvCheck = await checkServerRateLimit('social', myProfile?.id);
  if (!srvCheck.allowed) {
    showBrutalistToast(srvCheck.message, 'error');
    return;
  }

  const submitBtn = document.querySelector('#challenge-create-form button');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const { data, error } = await supabase
      .from('challenges')
      .insert({
        creator_id: myProfile.id,
        competitor_id: friendSelect.value,
        challenge_type: typeSelect.value,
        duration: durationSelect.value,
        session_length_filter: parseInt(lengthSelect.value, 10),
        status: 'pending'
      })
      .select()
      .single();

    if (error) throw error;

    // Send Alert Notification
    const challengeTypesNames = {
      highest_focus_time: 'Highest Focus Time',
      most_focus_sessions: 'Most Focus Sessions',
      longest_single_session: 'Longest Single Focus Session'
    };
    await supabase.from('notifications').insert({
      user_id: friendSelect.value,
      message: `${myProfile.first_name} ${myProfile.last_name} challenged you to a ${challengeTypesNames[typeSelect.value]} competition!`,
      type: 'challenge',
      data: { challenge_id: data.id }
    });

    showBrutalistToast('Challenge invitation transmitted safely to receiver node.', 'success');
    friendSelect.value = '';
    loadChallengesTab();
  } catch (err) {
    console.error('Challenge creation error:', err);
    showBrutalistToast(getFriendlyErrorMessage(err, 'Challenge transmission failed.'), 'error');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

async function loadIncomingChallenges() {
  const container = document.getElementById('pending-challenges-container');
  const countLabel = document.getElementById('pending-challenges-count');
  if (!container) return;

  container.innerHTML = '<div class="text-xs font-mono text-muted uppercase">Syncing requests...</div>';

  try {
    const { data: challenges, error } = await supabase
      .from('challenges')
      .select('*')
      .eq('competitor_id', myProfile.id)
      .eq('status', 'pending');

    if (error) throw error;

    const count = challenges?.length || 0;
    if (countLabel) countLabel.textContent = count;

    if (count === 0) {
      container.innerHTML = '<div class="text-xs text-secondary border border-dashed border-primary p-4 text-center uppercase font-mono tracking-widest">No Incoming Invitations</div>';
      return;
    }

    const creatorIds = challenges.map(c => c.creator_id);
    const { data: profiles, error: profErr } = await supabase
      .from('public_profiles')
      .select('id, first_name, last_name, username')
      .in('id', creatorIds);

    if (profErr) throw profErr;

    const typeNames = {
      highest_focus_time: 'Highest Focus Time',
      most_focus_sessions: 'Most Focus Sessions',
      longest_single_session: 'Longest Focus Session'
    };

    container.innerHTML = '';
    challenges.forEach(c => {
      const p = profiles?.find(prof => prof.id === c.creator_id) || {
        first_name: 'Unknown',
        last_name: 'User',
        username: 'user'
      };
      const durationNames = { '3days': '3 Days', '1week': '1 Week', '2weeks': '2 Weeks', '1month': '1 Month' };
      const filterText = c.session_length_filter > 0 ? `[sessions &ge; ${c.session_length_filter}m]` : '[any session length]';

      const pFirst = p.first_name || '';
      const pLast = p.last_name || '';
      const div = document.createElement('div');
      div.className = 'border border-primary bg-secondary/20 p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4';

      const leftCol = document.createElement('div');
      const h4 = document.createElement('h4');
      h4.className = 'text-xs font-bold text-primary uppercase';
      h4.textContent = `Challenge from ${pFirst} ${pLast}`.trim();

      const pGoal = document.createElement('p');
      pGoal.className = 'text-[10px] text-zinc-500 font-mono uppercase mt-1';
      pGoal.textContent = `Goal: ${typeNames[c.challenge_type] || 'Focus'} ${filterText} // Duration: ${durationNames[c.duration] || '7 Days'}`;

      leftCol.appendChild(h4);
      leftCol.appendChild(pGoal);

      const rightCol = document.createElement('div');
      rightCol.className = 'flex gap-2 self-end md:self-auto';

      const acceptBtn = document.createElement('button');
      acceptBtn.className = 'bg-green-600 hover:bg-green-700 text-white py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all';
      acceptBtn.textContent = 'Accept';
      acceptBtn.onclick = () => window.acceptChallengeDirect(c.id, c.creator_id);

      const rejectBtn = document.createElement('button');
      rejectBtn.className = 'bg-red-600 hover:bg-red-700 text-white py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all';
      rejectBtn.textContent = 'Reject';
      rejectBtn.onclick = () => window.rejectChallengeDirect(c.id, c.creator_id);

      rightCol.appendChild(acceptBtn);
      rightCol.appendChild(rejectBtn);

      div.appendChild(leftCol);
      div.appendChild(rightCol);
      container.appendChild(div);
    });
  } catch (err) {
    console.error('Incoming challenges load error:', err);
  }
}

async function loadActiveChallenges() {
  const container = document.getElementById('active-challenges-container');
  const countLabel = document.getElementById('active-challenges-count');
  if (!container) return;

  container.innerHTML = '<div class="text-xs font-mono text-muted uppercase">Locating active contests...</div>';

  try {
    const { data: challenges, error } = await supabase
      .from('challenges')
      .select('*')
      .eq('status', 'active')
      .or(`creator_id.eq.${myProfile.id},competitor_id.eq.${myProfile.id}`);

    if (error) throw error;

    const count = challenges?.length || 0;
    if (countLabel) countLabel.textContent = `${count} ACTIVE`;

    if (count === 0) {
      container.innerHTML = '<div class="text-xs text-secondary border border-dashed border-primary p-6 text-center uppercase font-mono tracking-widest">No Active Contests. Start one above!</div>';
      return;
    }

    const userIds = Array.from(new Set(challenges.flatMap(c => [c.creator_id, c.competitor_id])));
    const { data: profiles, error: profErr } = await supabase
      .from('public_profiles')
      .select('id, first_name, last_name, username')
      .in('id', userIds);

    if (profErr) throw profErr;

    const typeNames = {
      highest_focus_time: 'Highest Focus Time',
      most_focus_sessions: 'Most Focus Sessions',
      longest_single_session: 'Longest Focus Session'
    };

    container.innerHTML = '';
    challenges.forEach(c => {
      const isCreator = c.creator_id === myProfile.id;
      const oppId = isCreator ? c.competitor_id : c.creator_id;
      const opp = profiles?.find(prof => prof.id === oppId) || {
        first_name: 'Unknown',
        last_name: 'User',
        username: 'user'
      };
      const myPoints = isCreator ? c.creator_points : c.competitor_points;
      const oppPoints = isCreator ? c.competitor_points : c.creator_points;

      // Calculate time remaining
      const end = new Date(c.end_date);
      const now = new Date();
      const diffMs = end - now;
      let timeLeftText = 'EXPIRED';
      if (diffMs > 0) {
        const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
        timeLeftText = days > 0 ? `${days}d ${hours}h left` : `${hours}h ${mins}m left`;
      }

      // Calculate percentage for progress bars
      const maxPts = Math.max(myPoints, oppPoints, 10);
      const myPercent = (myPoints / maxPts) * 100;
      const oppPercent = (oppPoints / maxPts) * 100;

      const div = document.createElement('div');
      div.className = 'border border-primary bg-secondary/15 p-5 relative overflow-hidden';
      div.innerHTML = `
        <!-- Header -->
        <div class="flex justify-between items-start mb-4 border-b border-primary/20 pb-2">
          <div>
            <h4 class="text-xs font-bold text-primary uppercase">VS ${escapeHtml(opp.first_name || '')} ${escapeHtml(opp.last_name || '')}</h4>
            <p class="text-[9px] text-zinc-500 font-mono uppercase mt-0.5">${typeNames[c.challenge_type]} // ${c.session_length_filter > 0 ? 'min ' + c.session_length_filter + 'm sessions' : 'any sessions'}</p>
          </div>
          <div class="text-right">
            <span class="text-[9px] font-mono text-accent font-bold px-2 py-0.5 border border-accent bg-accent/5">${timeLeftText}</span>
          </div>
        </div>

        <!-- Scores bars -->
        <div class="space-y-4">
          <!-- My Progress -->
          <div class="space-y-1">
            <div class="flex justify-between text-[9px] font-mono uppercase">
              <span class="text-primary font-bold">You</span>
              <span class="text-accent font-bold">${myPoints} Points</span>
            </div>
            <div class="w-full h-2 bg-primary/20 border border-primary/40 rounded-none overflow-hidden">
              <div class="bg-accent h-full rounded-none" style="width: ${myPercent}%"></div>
            </div>
          </div>
          
          <!-- Competitor Progress -->
          <div class="space-y-1">
            <div class="flex justify-between text-[9px] font-mono uppercase">
              <span class="text-secondary">${escapeHtml(opp.first_name || '')} ${escapeHtml(opp.last_name || '')}</span>
              <span class="text-secondary font-bold">${oppPoints} Points</span>
            </div>
            <div class="w-full h-2 bg-primary/20 border border-primary/40 rounded-none overflow-hidden">
              <div class="bg-zinc-600 h-full rounded-none" style="width: ${oppPercent}%"></div>
            </div>
          </div>
        </div>

        <!-- Cancel option -->
        <div class="mt-4 pt-2 border-t border-primary/10 flex justify-end">
          <button type="button" data-cancel-challenge="${escapeHtml(c.id)}" class="text-[8px] font-bold text-red-500 hover:text-white uppercase tracking-widest hover:underline">Cancel Challenge</button>
        </div>
      `;
      div.querySelector('[data-cancel-challenge]')?.addEventListener('click', () => {
        window.cancelChallengeDirect(c.id);
      });
      container.appendChild(div);
    });
  } catch (err) {
    console.error('Active challenges load error:', err);
  }
}

async function loadChallengesHistory() {
  const container = document.getElementById('history-challenges-container');
  if (!container) return;

  try {
    const { data: challenges, error } = await supabase
      .from('challenges')
      .select('*')
      .in('status', ['completed', 'canceled', 'rejected'])
      .or(`creator_id.eq.${myProfile.id},competitor_id.eq.${myProfile.id}`)
      .order('updated_at', { ascending: false })
      .limit(5);

    if (error) throw error;

    if (!challenges || challenges.length === 0) {
      container.innerHTML = '<div class="text-xs text-secondary/40 italic font-mono uppercase">// History database empty //</div>';
      return;
    }

    const userIds = Array.from(new Set(challenges.flatMap(c => [c.creator_id, c.competitor_id])));
    const { data: profiles, error: profErr } = await supabase
      .from('public_profiles')
      .select('id, first_name, last_name, username')
      .in('id', userIds);

    if (profErr) throw profErr;

    const typeNames = {
      highest_focus_time: 'Highest Focus Time',
      most_focus_sessions: 'Most Focus Sessions',
      longest_single_session: 'Longest Focus Session'
    };

    container.innerHTML = '';
    challenges.forEach(c => {
      const isCreator = c.creator_id === myProfile.id;
      const oppId = isCreator ? c.competitor_id : c.creator_id;
      const opp = profiles?.find(prof => prof.id === oppId) || {
        first_name: 'Unknown',
        last_name: 'User',
        username: 'user'
      };
      const myPoints = isCreator ? c.creator_points : c.competitor_points;
      const oppPoints = isCreator ? c.competitor_points : c.creator_points;

      let resultText = 'COMPLETED';
      let resultClass = 'text-zinc-400 border-zinc-400/40 bg-zinc-400/5';

      if (c.status === 'completed') {
        if (c.winner_id === myProfile.id) {
          resultText = 'WON (+100 XP)';
          resultClass = 'text-green-500 border-green-500/30 bg-green-500/5';
        } else if (c.winner_id === null) {
          resultText = 'DRAW';
          resultClass = 'text-yellow-500 border-yellow-500/30 bg-yellow-500/5';
        } else {
          resultText = 'LOST';
          resultClass = 'text-red-500 border-red-500/30 bg-red-500/5';
        }
      } else if (c.status === 'canceled') {
        resultText = 'CANCELED';
        resultClass = 'text-zinc-500 border-zinc-500/20 bg-zinc-500/5';
      } else if (c.status === 'rejected') {
        resultText = 'REJECTED';
        resultClass = 'text-red-600/60 border-red-600/10 bg-red-600/5';
      }

      const dateStr = new Date(c.updated_at).toLocaleDateString();

      const div = document.createElement('div');
      div.className = 'border border-primary bg-secondary/5 p-3 flex justify-between items-center text-xs';
      div.innerHTML = `
        <div>
          <span class="text-[9px] font-mono text-zinc-500 uppercase">${dateStr}</span>
          <h4 class="font-bold text-primary uppercase mt-0.5">VS ${escapeHtml(opp.first_name || '')} ${escapeHtml(opp.last_name || '')}</h4>
          <p class="text-[8px] text-zinc-500 font-mono uppercase mt-0.5">${typeNames[c.challenge_type]} // Score: ${myPoints} - ${oppPoints}</p>
        </div>
        <div>
          <span class="font-mono text-[9px] font-bold px-2.5 py-1 border ${resultClass}">${resultText}</span>
        </div>
      `;
      container.appendChild(div);
    });
  } catch (err) {
    console.error('History load error:', err);
  }
}

window.acceptChallengeDirect = async (challengeId, creatorId) => {
  try {
    const { error } = await supabase.rpc('accept_challenge', {
      p_challenge_id: challengeId
    });

    if (error) throw error;

    await supabase.from('notifications').insert({
      user_id: creatorId,
      message: `${myProfile.first_name} ${myProfile.last_name} accepted your challenge invitation! The competition has begun.`,
      type: 'challenge',
      data: { challenge_id: challengeId }
    });

    showBrutalistToast('Challenge accepted! The clock is ticking.', 'success');
    loadChallengesTab();
  } catch (err) {
    console.error('Accept challenge error:', err);
    showBrutalistToast(getFriendlyErrorMessage(err, 'Failed to accept challenge.'), 'error');
  }
};

window.rejectChallengeDirect = async (challengeId, creatorId) => {
  try {
    const { error } = await supabase.rpc('reject_challenge', {
      p_challenge_id: challengeId
    });

    if (error) throw error;

    await supabase.from('notifications').insert({
      user_id: creatorId,
      message: `${myProfile.first_name} ${myProfile.last_name} declined your challenge invite.`,
      type: 'challenge',
      data: { challenge_id: challengeId }
    });

    showBrutalistToast('Challenge request rejected.', 'info');
    loadChallengesTab();
  } catch (err) {
    console.error('Reject challenge error:', err);
    showBrutalistToast(getFriendlyErrorMessage(err, 'Failed to reject challenge.'), 'error');
  }
};

window.cancelChallengeDirect = async (challengeId) => {
  if (!confirm('Are you sure you want to cancel this active challenge? The progress will be lost.')) return;
  try {
    const { error } = await supabase.rpc('cancel_challenge', {
      p_challenge_id: challengeId
    });

    if (error) throw error;

    showBrutalistToast('Challenge canceled.', 'info');
    loadChallengesTab();
  } catch (err) {
    console.error('Cancel challenge error:', err);
    showBrutalistToast(getFriendlyErrorMessage(err, 'Failed to cancel challenge.'), 'error');
  }
};
