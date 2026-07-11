import { supabase } from './supabase.js';
import { checkRateLimit, recordAttempt } from '/js/rate-limiter.js';
import { validate, validateFile, firstError, getFriendlyErrorMessage } from '/js/input-validator.js';

// Social Sync state variables
let myProfile = null;
let activeChatFriendId = null;
let chatSubscription = null;
let notificationsSubscription = null;
let selectedFile = null;

// Tab mapping
const TABS = {
  search: { btn: 'tab-search', content: 'content-search', load: loadSearchTab },
  friends: { btn: 'tab-friends', content: 'content-friends', load: loadFriendsTab },
  chat: { btn: 'tab-chat', content: 'content-chat', load: loadChatTab },
  challenges: { btn: 'tab-challenges', content: 'content-challenges', load: loadChallengesTab }
};

document.addEventListener('DOMContentLoaded', () => {
  initSocialPage();
});

async function initSocialPage() {
  const loadingOverlay = document.getElementById('social-loading');
  try {
    // 1. Check user authentication
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      window.location.href = '/html/auth.html';
      return;
    }

    // 2. Fetch my profile
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    if (error) throw error;
    myProfile = profile;

    // Display my UID
    const myUidDisplay = document.getElementById('my-uid-display');
    if (myUidDisplay) myUidDisplay.textContent = myProfile.uid || '------';

    // 3. Resolve ended challenges first (clean up state)
    try {
      const { error: rpcError } = await supabase.rpc('check_and_resolve_challenges');
      if (rpcError) throw rpcError;
    } catch (e) {
      console.error('Challenge resolution error:', e);
    }

    // 4. Setup tabs toggle listeners
    setupTabListeners();

    // 5. Initialize search and forms event listeners
    setupActionListeners();

    // 6. Setup realtime subscription for updates (incoming requests, messages)
    setupRealtimeNotifications(user.id);

    // 7. Load default search tab
    switchTab('search');
    
    // Hide loading overlay
    if (loadingOverlay) {
      loadingOverlay.classList.add('opacity-0');
      setTimeout(() => loadingOverlay.classList.add('hidden'), 300);
    }
  } catch (err) {
    console.error('Error initializing Social Sync:', err);
    alert(getFriendlyErrorMessage(err, 'Failed to initialize Social Sync.'));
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
  // Clear previous chat subscription if leaving chat tab
  if (activeTabKey !== 'chat' && chatSubscription) {
    supabase.removeChannel(chatSubscription);
    chatSubscription = null;
    activeChatFriendId = null;
  }

  Object.keys(TABS).forEach(tabKey => {
    const tab = TABS[tabKey];
    const btn = document.getElementById(tab.btn);
    const content = document.getElementById(tab.content);

    if (tabKey === activeTabKey) {
      btn.classList.add('tab-active');
      content.classList.remove('hidden');
      tab.load();
    } else {
      btn.classList.remove('tab-active');
      content.classList.add('hidden');
    }
  });
  
  // Refresh navbar notification counts
  updateTabBadges();
}

async function updateTabBadges() {
  if (!myProfile) return;
  
  // Update Friends request count badge
  const { count: reqCount } = await supabase
    .from('friendships')
    .select('*', { count: 'exact', head: true })
    .eq('receiver_id', myProfile.id)
    .eq('status', 'pending');
    
  const friendsBadge = document.getElementById('friends-badge');
  if (friendsBadge) {
    if (reqCount > 0) {
      friendsBadge.textContent = reqCount;
      friendsBadge.classList.remove('hidden');
    } else {
      friendsBadge.classList.add('hidden');
    }
  }

  // Update Chat unread count badge
  const { count: msgCount } = await supabase
    .from('chat_messages')
    .select('*', { count: 'exact', head: true })
    .eq('receiver_id', myProfile.id)
    .eq('is_read', false);
    
  const chatBadge = document.getElementById('chat-badge');
  if (chatBadge) {
    if (msgCount > 0) {
      chatBadge.textContent = msgCount;
      chatBadge.classList.remove('hidden');
    } else {
      chatBadge.classList.add('hidden');
    }
  }

  // Update Challenge requests count badge
  const { count: challengeCount } = await supabase
    .from('challenges')
    .select('*', { count: 'exact', head: true })
    .eq('competitor_id', myProfile.id)
    .eq('status', 'pending');
    
  const challengesBadge = document.getElementById('challenges-badge');
  if (challengesBadge) {
    if (challengeCount > 0) {
      challengesBadge.textContent = challengeCount;
      challengesBadge.classList.remove('hidden');
    } else {
      challengesBadge.classList.add('hidden');
    }
  }
}

// ============ REALTIME UPDATES LISTENER ============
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
      updateTabBadges();
      if (document.getElementById('content-friends').classList.contains('hidden') === false) {
        loadFriendsTab();
      }
    })
    .on('postgres_changes', {
      event: 'INSERT',
      schema: 'public',
      table: 'chat_messages',
      filter: `receiver_id=eq.${myId}`
    }, (payload) => {
      updateTabBadges();
      // If we are looking at this specific thread, push the bubble
      if (activeChatFriendId === payload.new.sender_id) {
        appendChatBubble(payload.new, true);
        // Mark message as read
        supabase.from('chat_messages').update({ is_read: true }).eq('id', payload.new.id).then();
      }
    })
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'challenges',
      filter: `competitor_id=eq.${myId}`
    }, () => {
      updateTabBadges();
      if (document.getElementById('content-challenges').classList.contains('hidden') === false) {
        loadChallengesTab();
      }
    })
    .subscribe();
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
      const val = searchInput.value.trim().toUpperCase();
      if (val) searchUsers(val);
    };
    searchBtn.addEventListener('click', triggerSearch);
    searchInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') triggerSearch();
    });
  }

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
      document.getElementById('chat-attachment-preview').classList.add('hidden');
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
    
    document.addEventListener('click', () => {
      emojiPicker.classList.add('hidden');
    });

    emojiPicker.querySelectorAll('.emoji-opt').forEach(btn => {
      btn.addEventListener('click', (e) => {
        if (chatInput) {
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
    container.innerHTML = `<div class="text-xs font-mono text-red-500 py-2 uppercase">${firstError(vResult)}</div>`;
    section.classList.remove('hidden');
    return;
  }

  try {
    // Search username or uid
    const { data: results, error } = await supabase
      .from('profiles')
      .select('id, first_name, last_name, username, uid, photo_url, role')
      .or(`username.ilike.%${query}%,uid.eq.${query}`)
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
      .select('*')
      .or(`sender_id.in.(${userIds.join(',')}),receiver_id.in.(${userIds.join(',')})`);

    for (const userNode of results) {
      if (userNode.id === myProfile.id) continue; // Skip myself

      // Find friendship status
      const rel = friendships?.find(f => 
        (f.sender_id === myProfile.id && f.receiver_id === userNode.id) || 
        (f.sender_id === userNode.id && f.receiver_id === myProfile.id)
      );

      const div = document.createElement('div');
      div.className = 'flex items-center justify-between p-3 bg-black/40 border border-primary hover:border-accent/40 transition-colors';
      
      let actionBtnHTML = '';
      if (!rel) {
        actionBtnHTML = `<button onclick="window.sendRequestDirect('${userNode.id}')" class="border border-accent text-accent hover:bg-accent hover:text-black py-1.5 px-4 text-[10px] uppercase font-bold tracking-widest transition-all">Send Sync Request</button>`;
      } else if (rel.status === 'pending') {
        if (rel.sender_id === myProfile.id) {
          actionBtnHTML = `<span class="text-[9px] uppercase tracking-wider text-secondary border border-primary px-3 py-1 font-mono">Request Pending</span>`;
        } else {
          actionBtnHTML = `<button onclick="window.acceptRequestDirect('${rel.id}', '${userNode.id}')" class="bg-green-600 border border-green-600 text-white hover:bg-green-700 py-1.5 px-4 text-[10px] uppercase font-bold tracking-widest transition-all">Accept Connection</button>`;
        }
      } else if (rel.status === 'accepted') {
        actionBtnHTML = `<span class="text-[9px] uppercase tracking-wider text-green-500 border border-green-500/30 bg-green-500/5 px-3 py-1 font-mono">Linked Node</span>`;
      } else if (rel.status === 'rejected') {
        // Allow resend if rejected
        actionBtnHTML = `<button onclick="window.sendRequestDirect('${userNode.id}')" class="border border-accent text-accent hover:bg-accent hover:text-black py-1.5 px-4 text-[10px] uppercase font-bold tracking-widest transition-all">Resend Sync Request</button>`;
      }

      const avatarHTML = userNode.photo_url 
        ? `<div class="size-10 border border-primary bg-cover bg-center rounded-none" style="background-image: url('${userNode.photo_url}')"></div>`
        : `<div class="size-10 border border-primary flex items-center justify-center text-accent"><span class="material-symbols-outlined text-md">person</span></div>`;

      div.innerHTML = `
        <div class="flex items-center gap-3">
          ${avatarHTML}
          <div>
            <h4 class="text-sm font-bold text-primary">${userNode.first_name || ''} ${userNode.last_name || ''}</h4>
            <p class="text-[9px] text-zinc-500 font-mono uppercase tracking-tighter">@${userNode.username || 'user'} // UID: ${userNode.uid || '------'}</p>
          </div>
        </div>
        <div>
          ${actionBtnHTML}
        </div>
      `;
      container.appendChild(div);
    }

    if (container.children.length === 0) {
      container.innerHTML = '<div class="text-xs font-mono text-secondary py-2 uppercase">No external nodes matching query.</div>';
    }
  } catch (error) {
    console.error('Search error:', error);
    container.innerHTML = `<div class="text-xs font-mono text-red-500 py-2 uppercase">Search Failure: ${error.message}</div>`;
  }
}

async function loadLeaderboard() {
  const container = document.getElementById('leaderboard-container');
  if (!container) return;

  container.innerHTML = '<div class="text-xs font-mono text-muted uppercase">Downloading Leaderboard telemetry...</div>';

  try {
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

    // Get all featured badges for leaderboard users to show badges inline
    const userIds = rewards.map(r => r.user_id);
    const { data: profiles, error: profErr } = await supabase
      .from('profiles')
      .select('id, first_name, last_name, photo_url, username, role, uid')
      .in('id', userIds);

    if (profErr) throw profErr;

    const { data: badges } = await supabase
      .from('badges')
      .select('*')
      .in('user_id', userIds)
      .eq('is_featured', true);

    const BADGE_ICONS = {
      first_mood: '😊', focus_5: '🎯', focus_25: '🔥', focus_50: '⚡', marathon_1h: '🌊',
      marathon_5h: '🏃', zen_10: '🧘', early_bird: '🌅', night_owl: '🦉', streak_7: '👑',
      point_1k: '💎', contributor: '📚', social_share: '📢'
    };

    container.innerHTML = '';
    
    // Fetch friendships to show action button on leaderboard items
    const { data: friendships } = await supabase
      .from('friendships')
      .select('*')
      .or(`sender_id.eq.${myProfile.id},receiver_id.eq.${myProfile.id}`);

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
      
      // Determine friendship relationship
      const rel = friendships?.find(f => 
        (f.sender_id === myProfile.id && f.receiver_id === item.user_id) || 
        (f.sender_id === item.user_id && f.receiver_id === myProfile.id)
      );

      let actionBtnHTML = '';
      if (isMe) {
        actionBtnHTML = `<span class="text-[9px] uppercase tracking-wider text-accent border border-accent/40 bg-accent/5 px-3 py-1 font-mono">You</span>`;
      } else if (!rel) {
        actionBtnHTML = `<button onclick="window.sendRequestDirect('${item.user_id}')" class="border border-accent text-accent hover:bg-accent hover:text-black py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all">Connect</button>`;
      } else if (rel.status === 'pending') {
        actionBtnHTML = `<span class="text-[8px] uppercase font-mono text-muted">${rel.sender_id === myProfile.id ? 'Sent' : 'Pending'}</span>`;
      } else if (rel.status === 'accepted') {
        actionBtnHTML = `<span class="text-[8px] uppercase font-mono text-green-500">Linked</span>`;
      } else if (rel.status === 'rejected') {
        actionBtnHTML = `<button onclick="window.sendRequestDirect('${item.user_id}')" class="border border-accent text-accent hover:bg-accent hover:text-black py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all">Resend</button>`;
      }

      // Collect user badges
      const userBadges = badges?.filter(b => b.user_id === item.user_id) || [];
      const badgeEmojis = userBadges.map(b => BADGE_ICONS[b.type] || '🏆').join(' ');

      const avatarHTML = p.photo_url 
        ? `<div class="size-10 border border-primary bg-cover bg-center rounded-none" style="background-image: url('${p.photo_url}')"></div>`
        : `<div class="size-10 border border-primary flex items-center justify-center text-accent"><span class="material-symbols-outlined text-md">person</span></div>`;

      const rankBadge = index === 0 ? '👑' : index === 1 ? '🥈' : index === 2 ? '🥉' : `#${index + 1}`;

      const card = document.createElement('div');
      card.className = `flex items-center justify-between p-4 border transition-all ${
        isMe ? 'bg-accent/5 border-accent shadow-[0_0_15px_rgba(249,115,22,0.1)]' : 'bg-secondary/15 border-primary hover:border-primary-hover'
      }`;

      card.innerHTML = `
        <div class="flex items-center gap-4">
          <div class="text-xs font-mono font-black text-secondary w-6">${rankBadge}</div>
          ${avatarHTML}
          <div>
            <h4 class="text-sm font-bold text-primary flex items-center gap-2">
              ${p.first_name || ''} ${p.last_name || ''}
              <span class="text-xs">${badgeEmojis}</span>
            </h4>
            <p class="text-[9px] text-zinc-500 font-mono uppercase tracking-tighter">@${p.username || 'user'} // Level ${item.avatar_level || 1} [${item.total_points || 0} XP]</p>
          </div>
        </div>
        <div>
          ${actionBtnHTML}
        </div>
      `;
      container.appendChild(card);
    });
  } catch (error) {
    console.error('Leaderboard load error:', error);
    container.innerHTML = '<div class="text-xs text-red-500 uppercase tracking-widest font-mono">Failed to download leaderboard.</div>';
  }
}

// Window globally exposed functions for inline onclick triggers
window.sendRequestDirect = async (receiverId) => {
  // Rate limit check
  const rlCheck = checkRateLimit('AUTHENTICATED', myProfile?.id);
  if (!rlCheck.allowed) {
    alert(rlCheck.message);
    return;
  }

  try {
    // Try to find if a rejected record already exists to perform a resend
    const { data: existingRel } = await supabase
      .from('friendships')
      .select('*')
      .or(`and(sender_id.eq.${myProfile.id},receiver_id.eq.${receiverId}),and(sender_id.eq.${receiverId},receiver_id.eq.${myProfile.id})`)
      .maybeSingle();

    let error = null;
    if (existingRel) {
      // Upsert/Update friendship to pending
      const { error: updateErr } = await supabase
        .from('friendships')
        .update({
          sender_id: myProfile.id,
          receiver_id: receiverId,
          status: 'pending',
          updated_at: new Date().toISOString()
        })
        .eq('id', existingRel.id);
      error = updateErr;
    } else {
      // Insert new friendship
      const { error: insertErr } = await supabase
        .from('friendships')
        .insert({
          sender_id: myProfile.id,
          receiver_id: receiverId,
          status: 'pending'
        });
      error = insertErr;
    }

    if (error) throw error;

    // Send notification
    await supabase.from('notifications').insert({
      user_id: receiverId,
      message: `${myProfile.first_name} ${myProfile.last_name} (@${myProfile.username}) has sent you a friend request.`,
      type: 'friend_request',
      data: { sender_id: myProfile.id }
    });

    alert('Friend request transmitted successfully.');
    
    // Refresh search or leaderboard
    const searchInput = document.getElementById('user-search-input');
    if (searchInput && searchInput.value.trim()) {
      searchUsers(searchInput.value.trim().toUpperCase());
    } else {
      loadLeaderboard();
    }
  } catch (err) {
    console.error('Send request error:', err);
    alert(getFriendlyErrorMessage(err, 'Failed to transmit request.'));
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
      .from('profiles')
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
      const avatarHTML = p.photo_url 
        ? `<div class="size-12 border border-primary bg-cover bg-center rounded-none" style="background-image: url('${p.photo_url}')"></div>`
        : `<div class="size-12 border border-primary flex items-center justify-center text-accent"><span class="material-symbols-outlined text-lg">person</span></div>`;

      const div = document.createElement('div');
      div.className = 'border border-primary bg-secondary/20 p-4 flex justify-between items-center';
      div.innerHTML = `
        <div class="flex items-center gap-3">
          ${avatarHTML}
          <div>
            <h4 class="text-sm font-bold text-primary">${p.first_name || ''} ${p.last_name || ''}</h4>
            <p class="text-[9px] text-zinc-500 font-mono uppercase tracking-tighter">@${p.username || 'user'} // UID: ${p.uid || '------'}</p>
          </div>
        </div>
        <div class="flex gap-2">
          <button onclick="window.acceptRequestDirect('${req.id}', '${req.sender_id}')" class="bg-green-600 hover:bg-green-700 text-white py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all">Accept</button>
          <button onclick="window.rejectRequestDirect('${req.id}', '${req.sender_id}')" class="bg-red-600 hover:bg-red-700 text-white py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all">Reject</button>
        </div>
      `;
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
      .select('*')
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
      .from('profiles')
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

      const avatarHTML = p.photo_url 
        ? `<div class="size-12 border border-primary bg-cover bg-center rounded-none" style="background-image: url('${p.photo_url}')"></div>`
        : `<div class="size-12 border border-primary flex items-center justify-center text-accent"><span class="material-symbols-outlined text-lg">person</span></div>`;

      const div = document.createElement('div');
      div.className = 'border border-primary bg-secondary/15 p-4 flex justify-between items-center hover:border-accent/30 transition-colors';
      div.innerHTML = `
        <div class="flex items-center gap-3">
          ${avatarHTML}
          <div>
            <h4 class="text-sm font-bold text-primary">${p.first_name || ''} ${p.last_name || ''}</h4>
            <p class="text-[9px] text-zinc-500 font-mono uppercase tracking-tighter">@${p.username || 'user'} // Level ${r.avatar_level || 1} [${r.total_points || 0} XP]</p>
          </div>
        </div>
        <div class="flex gap-2">
          <button onclick="window.quickChatDirect('${oppId}')" class="border border-accent text-accent hover:bg-accent hover:text-black py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all">Chat</button>
          <button onclick="window.quickChallengeDirect('${oppId}')" class="border border-accent text-accent hover:bg-accent hover:text-black py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all">Challenge</button>
          <button onclick="window.unfriendDirect('${f.id}')" class="border border-red-500/40 text-red-400 hover:bg-red-500 hover:text-white py-1 px-2 text-[9px] uppercase font-bold tracking-widest transition-all" title="Unfriend"><span class="material-symbols-outlined text-xs leading-none">link_off</span></button>
        </div>
      `;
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

    // Send notification to sender
    await supabase.from('notifications').insert({
      user_id: senderId,
      message: `${myProfile.first_name} ${myProfile.last_name} accepted your friend request!`,
      type: 'approval'
    });

    alert('Friend connection accepted.');
    loadFriendsTab();
  } catch (err) {
    console.error('Accept request error:', err);
    alert(getFriendlyErrorMessage(err, 'Failed to accept request.'));
  }
};

window.rejectRequestDirect = async (friendshipId, senderId) => {
  try {
    const { error } = await supabase
      .from('friendships')
      .update({ status: 'rejected', updated_at: new Date().toISOString() })
      .eq('id', friendshipId);

    if (error) throw error;

    // Optional notification or silent rejection
    alert('Friend request declined.');
    loadFriendsTab();
  } catch (err) {
    console.error('Reject request error:', err);
    alert(getFriendlyErrorMessage(err, 'Failed to decline request.'));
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

    alert('Node unlinked.');
    loadFriendsTab();
  } catch (err) {
    console.error('Unfriend error:', err);
    alert(getFriendlyErrorMessage(err, 'Failed to unlink node.'));
  }
};

window.quickChatDirect = (friendId) => {
  activeChatFriendId = friendId;
  switchTab('chat');
};

window.quickChallengeDirect = (friendId) => {
  switchTab('challenges');
  setTimeout(() => {
    const select = document.getElementById('challenge-friend-select');
    if (select) {
      select.value = friendId;
    }
  }, 100);
};


// ============ TAB 3: ENCRYPTED CHAT LOGIC ============
async function loadChatTab() {
  loadChatFriends();
}

async function loadChatFriends(skipAutoOpen = false) {
  const container = document.getElementById('chat-friends-list');
  if (!container) return;

  container.innerHTML = '<div class="text-xs font-mono text-muted p-2 uppercase">Syncing...</div>';

  try {
    const { data: friends, error } = await supabase
      .from('friendships')
      .select('*')
      .eq('status', 'accepted')
      .or(`sender_id.eq.${myProfile.id},receiver_id.eq.${myProfile.id}`);

    if (error) throw error;

    if (!friends || friends.length === 0) {
      container.innerHTML = '<div class="text-xs text-secondary p-2 uppercase font-mono leading-relaxed">No linked nodes. Add friends first!</div>';
      return;
    }

    const opponentIds = friends.map(f => f.sender_id === myProfile.id ? f.receiver_id : f.sender_id);
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, first_name, last_name, photo_url, username, role')
      .in('id', opponentIds);

    // Fetch unread message counts for each friend
    const { data: unreadCounts } = await supabase
      .from('chat_messages')
      .select('sender_id')
      .eq('receiver_id', myProfile.id)
      .eq('is_read', false);

    container.innerHTML = '';
    opponentIds.forEach(oppId => {
      const p = profiles?.find(prof => prof.id === oppId);
      if (!p) return;

      const unreadCount = unreadCounts?.filter(m => m.sender_id === oppId).length || 0;
      const isSelected = activeChatFriendId === oppId;

      const btn = document.createElement('button');
      btn.className = `w-full flex items-center justify-between p-3 rounded-none text-left border border-transparent transition-all ${
        isSelected ? 'bg-accent/10 border-accent/30 text-primary' : 'hover:bg-white/5 text-secondary'
      }`;
      
      const avatarHTML = p.photo_url 
        ? `<div class="size-8 border border-primary bg-cover bg-center" style="background-image: url('${p.photo_url}')"></div>`
        : `<div class="size-8 border border-primary flex items-center justify-center text-accent"><span class="material-symbols-outlined text-sm">person</span></div>`;

      btn.innerHTML = `
        <div class="flex items-center gap-3">
          ${avatarHTML}
          <div class="flex flex-col overflow-hidden max-w-[130px]">
            <span class="text-xs font-bold truncate">${p.first_name || ''} ${p.last_name || ''}</span>
            <span class="text-[8px] font-mono text-zinc-500 uppercase tracking-tighter truncate">@${p.username || 'user'}</span>
          </div>
        </div>
        ${unreadCount > 0 ? `<span class="bg-red-600 text-white font-black text-[9px] px-1.5 py-0.5 animate-pulse">${unreadCount}</span>` : ''}
      `;

      btn.onclick = () => {
        establishChatConnection(oppId, p);
      };

      container.appendChild(btn);
    });

    // Auto-open chat if activeChatFriendId is preset and we are not skipping
    if (activeChatFriendId && !skipAutoOpen) {
      const p = profiles?.find(prof => prof.id === activeChatFriendId);
      if (p) establishChatConnection(activeChatFriendId, p);
    }
  } catch (err) {
    console.error('Chat friends load error:', err);
    container.innerHTML = '<div class="text-xs text-red-500 p-2">Sync Error</div>';
  }
}

async function establishChatConnection(friendId, friendProfile) {
  activeChatFriendId = friendId;
  
  // Highlight in sidebar
  const buttons = document.querySelectorAll('#chat-friends-list button');
  buttons.forEach(btn => {
    btn.classList.remove('bg-accent/10', 'border-accent/30', 'text-primary');
    btn.classList.add('hover:bg-white/5', 'text-secondary');
  });
  
  // Mark active chat selector
  loadChatFriends(true);

  // Show active view
  const emptyState = document.getElementById('chat-empty-state');
  const activeView = document.getElementById('chat-active-view');
  if (emptyState) emptyState.classList.add('hidden');
  if (activeView) activeView.classList.remove('hidden');

  // Set header details
  const nameHeader = document.getElementById('active-chat-name');
  const roleHeader = document.getElementById('active-chat-role-level');
  const avatarHeader = document.getElementById('active-chat-avatar');
  
  if (nameHeader) nameHeader.textContent = `${friendProfile.first_name || ''} ${friendProfile.last_name || ''}`;
  if (roleHeader) roleHeader.textContent = `@${friendProfile.username || 'user'} // ${friendProfile.role || 'Student'}`;
  
  if (avatarHeader) {
    if (friendProfile.photo_url) {
      avatarHeader.style.backgroundImage = `url('${friendProfile.photo_url}')`;
      avatarHeader.innerHTML = '';
    } else {
      avatarHeader.style.backgroundImage = 'none';
      avatarHeader.innerHTML = friendProfile.first_name ? friendProfile.first_name[0] : 'U';
    }
  }

  // Hook up Challenge action button
  const challengeBtn = document.getElementById('chat-start-challenge-btn');
  if (challengeBtn) {
    challengeBtn.onclick = () => window.quickChallengeDirect(friendId);
  }

  // Load message history
  loadChatMessageHistory(friendId);

  // Subscribe to real-time additions for this thread
  setupChatRealtimeSubscription(friendId);
}

async function loadChatMessageHistory(friendId) {
  const container = document.getElementById('chat-messages-container');
  if (!container) return;

  container.innerHTML = '<div class="text-xs font-mono text-muted text-center py-8 uppercase">Establishing decrypt handshake...</div>';

  try {
    const { data: messages, error } = await supabase
      .from('chat_messages')
      .select('*')
      .or(`and(sender_id.eq.${myProfile.id},receiver_id.eq.${friendId}),and(sender_id.eq.${friendId},receiver_id.eq.${myProfile.id})`)
      .order('created_at', { ascending: true })
      .limit(50);

    if (error) throw error;

    // Mark these messages as read in database
    await supabase
      .from('chat_messages')
      .update({ is_read: true })
      .eq('sender_id', friendId)
      .eq('receiver_id', myProfile.id);

    container.innerHTML = '';
    if (!messages || messages.length === 0) {
      container.innerHTML = '<div class="text-xs font-mono text-secondary text-center py-12 uppercase opacity-40">// Connection secure. Feed is empty. //</div>';
      return;
    }

    messages.forEach(msg => {
      const isIncoming = msg.sender_id === friendId;
      appendChatBubble(msg, isIncoming);
    });

    // Scroll to bottom
    container.scrollTop = container.scrollHeight;
  } catch (err) {
    console.error('Chat history load error:', err);
    container.innerHTML = '<div class="text-xs text-red-500 text-center py-8 font-mono">Failed to load message log.</div>';
  }
}

function appendChatBubble(msg, isIncoming) {
  const container = document.getElementById('chat-messages-container');
  if (!container) return;

  // Clear feed is empty placeholder
  if (container.querySelector('.opacity-40')) {
    container.innerHTML = '';
  }

  const date = new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const bubble = document.createElement('div');
  bubble.className = `flex flex-col max-w-[70%] space-y-1 ${isIncoming ? 'self-start mr-auto' : 'self-end ml-auto text-right'}`;

  let contentHTML = '';
  if (msg.type === 'text' || msg.type === 'emoji') {
    contentHTML = `<div class="px-4 py-3 border text-sm leading-relaxed rounded-none font-mono ${
      isIncoming 
        ? 'bg-secondary/40 border-primary text-primary' 
        : 'bg-accent/5 border-accent text-primary'
    }">${msg.content}</div>`;
  } else if (msg.type === 'image') {
    contentHTML = `
      <div class="border p-1 bg-black/40 ${isIncoming ? 'border-primary' : 'border-accent'}">
        <img id="chat-img-${msg.id}" src="/assets/Navbar_logo copy.png" class="max-w-[280px] max-h-[200px] object-cover filter brightness-75 hover:brightness-100 transition-all cursor-pointer" alt="Image attachment" />
      </div>
    `;
    loadPrivateChatMedia(msg.file_url, `chat-img-${msg.id}`);
  } else if (msg.type === 'pdf') {
    contentHTML = `
      <div class="px-4 py-3 border flex items-center gap-3 rounded-none font-mono text-left max-w-[280px] cursor-pointer hover:bg-accent/5 transition-all ${
        isIncoming ? 'bg-secondary/40 border-primary text-primary' : 'bg-accent/5 border-accent text-primary'
      }" id="pdf-card-${msg.id}">
        <span class="material-symbols-outlined text-accent text-2xl">picture_as_pdf</span>
        <div class="overflow-hidden">
          <p class="text-xs font-bold truncate">${msg.content || 'Document.pdf'}</p>
          <p class="text-[9px] text-accent font-bold uppercase tracking-widest mt-1">Download PDF</p>
        </div>
      </div>
    `;
    setTimeout(() => {
      const card = document.getElementById(`pdf-card-${msg.id}`);
      if (card) card.onclick = () => downloadPrivateChatPdf(msg.file_url, msg.content || 'Document.pdf');
    }, 50);
  }

  bubble.innerHTML = `
    ${contentHTML}
    <span class="text-[8px] text-zinc-500 font-mono uppercase tracking-widest mt-1 block">${date}</span>
  `;

  container.appendChild(bubble);
  container.scrollTop = container.scrollHeight;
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
      img.onclick = () => window.open(objUrl, '_blank');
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
    alert('Failed to download private file attachment. Access policy restriction.');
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
    }, (payload) => {
      if (activeChatFriendId === friendId) {
        appendChatBubble(payload.new, true);
        // Mark message as read
        supabase.from('chat_messages').update({ is_read: true }).eq('id', payload.new.id).then();
      }
    })
    .subscribe();
}

async function handleFileSelect(file) {
  // Validate file
  const fileCheck = validateFile(file, {
    allowedTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'],
    maxSizeBytes: 10 * 1024 * 1024,
  });
  if (!fileCheck.valid) {
    alert(fileCheck.error);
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

  if (!friendId) return;

  // Disable inputs during send
  if (chatInput) chatInput.disabled = true;

  try {
    let messageType = 'text';
    let fileUrl = null;
    let content = text;

    // Validate chat message content (if no file, text is required)
    if (!selectedFile) {
      const vResult = validate('CHAT_MESSAGE', { content });
      if (!vResult.valid) {
        if (chatInput) chatInput.disabled = false;
        return;
      }
    }

    // Handle File Attachment Uploading
    if (selectedFile) {
      const fileExt = selectedFile.name.split('.').pop();
      const folderPath = `${myId}_${friendId}`;
      const fileName = `${folderPath}/${Date.now()}_${selectedFile.name}`;

      // Upload to private bucket
      const { data, error: uploadErr } = await supabase.storage
        .from('chat-attachments')
        .upload(fileName, selectedFile, {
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

    // Insert Chat Message Row
    const { data: newMsg, error: insertErr } = await supabase
      .from('chat_messages')
      .insert({
        sender_id: myId,
        receiver_id: friendId,
        content: content,
        type: messageType,
        file_url: fileUrl
      })
      .select()
      .single();

    if (insertErr) throw insertErr;

    // Send Alert Notification to receiver
    await supabase.from('notifications').insert({
      user_id: friendId,
      message: `New message from ${myProfile.first_name}: ${messageType === 'text' ? content.substring(0, 30) : '[' + messageType + ' file]'}`,
      type: 'chat',
      data: { sender_id: myId }
    });

    // Clear file selection
    selectedFile = null;
    if (preview) preview.classList.add('hidden');
    if (chatInput) {
      chatInput.value = '';
      chatInput.focus();
    }

    // Render immediately in feed
    appendChatBubble(newMsg, false);
  } catch (err) {
    console.error('Send message error:', err);
    alert(getFriendlyErrorMessage(err, 'Failed to transmit message.'));
  } finally {
    if (chatInput) {
      chatInput.disabled = false;
      chatInput.focus();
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
      .select('*')
      .eq('status', 'accepted')
      .or(`sender_id.eq.${myProfile.id},receiver_id.eq.${myProfile.id}`);

    if (error) throw error;

    const opponentIds = friends?.map(f => f.sender_id === myProfile.id ? f.receiver_id : f.sender_id) || [];
    if (opponentIds.length === 0) {
      select.innerHTML = '<option value="" disabled selected>NO FRIENDS CONNECTED. ADD FRIENDS FIRST!</option>';
      return;
    }

    const { data: profiles } = await supabase
      .from('profiles')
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
  // Rate limit check
  const rlCheck = checkRateLimit('AUTHENTICATED', myProfile?.id);
  if (!rlCheck.allowed) {
    alert(rlCheck.message);
    return;
  }

  const friendSelect = document.getElementById('challenge-friend-select');
  const typeSelect = document.getElementById('challenge-type-select');
  const lengthSelect = document.getElementById('challenge-session-filter');
  const durationSelect = document.getElementById('challenge-duration-select');

  if (!friendSelect || !friendSelect.value) {
    alert('Please select a competitor friend node.');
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

    alert('Challenge invitation transmitted safely to receiver node.');
    friendSelect.value = '';
    loadChallengesTab();
  } catch (err) {
    console.error('Challenge creation error:', err);
    alert(getFriendlyErrorMessage(err, 'Challenge transmission failed.'));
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
      .from('profiles')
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

      const div = document.createElement('div');
      div.className = 'border border-primary bg-secondary/20 p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4';
      div.innerHTML = `
        <div>
          <h4 class="text-xs font-bold text-primary uppercase">Challenge from ${p.first_name || ''} ${p.last_name || ''}</h4>
          <p class="text-[10px] text-zinc-500 font-mono uppercase mt-1">Goal: ${typeNames[c.challenge_type]} ${filterText} // Duration: ${durationNames[c.duration]}</p>
        </div>
        <div class="flex gap-2 self-end md:self-auto">
          <button onclick="window.acceptChallengeDirect('${c.id}', '${c.creator_id}')" class="bg-green-600 hover:bg-green-700 text-white py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all">Accept</button>
          <button onclick="window.rejectChallengeDirect('${c.id}', '${c.creator_id}')" class="bg-red-600 hover:bg-red-700 text-white py-1 px-3 text-[9px] uppercase font-bold tracking-widest transition-all">Reject</button>
        </div>
      `;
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
      .from('profiles')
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
            <h4 class="text-xs font-bold text-primary uppercase">VS ${opp.first_name || ''} ${opp.last_name || ''}</h4>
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
              <span class="text-secondary">${opp.first_name || ''} ${opp.last_name || ''}</span>
              <span class="text-secondary font-bold">${oppPoints} Points</span>
            </div>
            <div class="w-full h-2 bg-primary/20 border border-primary/40 rounded-none overflow-hidden">
              <div class="bg-zinc-600 h-full rounded-none" style="width: ${oppPercent}%"></div>
            </div>
          </div>
        </div>

        <!-- Cancel option -->
        <div class="mt-4 pt-2 border-t border-primary/10 flex justify-end">
          <button onclick="window.cancelChallengeDirect('${c.id}')" class="text-[8px] font-bold text-red-500 hover:text-white uppercase tracking-widest hover:underline">Cancel Challenge</button>
        </div>
      `;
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
      .from('profiles')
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
          <h4 class="font-bold text-primary uppercase mt-0.5">VS ${opp.first_name || ''} ${opp.last_name || ''}</h4>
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
    // Get challenge duration parameter
    const { data: challenge } = await supabase
      .from('challenges')
      .select('duration')
      .eq('id', challengeId)
      .single();

    // Map duration periods to end date
    const durationDays = { '3days': 3, '1week': 7, '2weeks': 14, '1month': 30 };
    const days = durationDays[challenge.duration] || 7;
    
    const start = new Date();
    const end = new Date();
    end.setDate(start.getDate() + days);

    const { error } = await supabase
      .from('challenges')
      .update({
        status: 'active',
        start_date: start.toISOString(),
        end_date: end.toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq('id', challengeId);

    if (error) throw error;

    // Notify creator
    await supabase.from('notifications').insert({
      user_id: creatorId,
      message: `${myProfile.first_name} ${myProfile.last_name} accepted your challenge invitation! The competition has begun.`,
      type: 'challenge',
      data: { challenge_id: challengeId }
    });

    alert('Challenge accepted! The clock is ticking.');
    loadChallengesTab();
  } catch (err) {
    console.error('Accept challenge error:', err);
    alert(getFriendlyErrorMessage(err, 'Failed to accept challenge.'));
  }
};

window.rejectChallengeDirect = async (challengeId, creatorId) => {
  try {
    const { error } = await supabase
      .from('challenges')
      .update({
        status: 'rejected',
        updated_at: new Date().toISOString()
      })
      .eq('id', challengeId);

    if (error) throw error;

    // Notify creator
    await supabase.from('notifications').insert({
      user_id: creatorId,
      message: `${myProfile.first_name} ${myProfile.last_name} declined your challenge invite.`,
      type: 'challenge',
      data: { challenge_id: challengeId }
    });

    alert('Challenge request rejected.');
    loadChallengesTab();
  } catch (err) {
    console.error('Reject challenge error:', err);
    alert(getFriendlyErrorMessage(err, 'Failed to reject challenge.'));
  }
};

window.cancelChallengeDirect = async (challengeId) => {
  if (!confirm('Are you sure you want to cancel this active challenge? The progress will be lost.')) return;
  try {
    const { error } = await supabase
      .from('challenges')
      .update({
        status: 'canceled',
        updated_at: new Date().toISOString()
      })
      .eq('id', challengeId);

    if (error) throw error;

    alert('Challenge canceled.');
    loadChallengesTab();
  } catch (err) {
    console.error('Cancel challenge error:', err);
    alert(getFriendlyErrorMessage(err, 'Failed to cancel challenge.'));
  }
};
