// NeuroSync Obsidian Stream Interactivity
import { supabase } from './supabase.js';
import { getLevelProgress } from './rewards.js';
import { initFocusTimer } from './focus.js';
import { checkRateLimit, checkServerRateLimit } from '/js/rate-limiter.js';
import { validate, firstError, getFriendlyErrorMessage } from '/js/input-validator.js';
import { escapeHtml } from './utils.js';

document.addEventListener('DOMContentLoaded', function () {
  // ============ REVEAL ON SCROLL ============
  const revealElements = document.querySelectorAll('.reveal-on-scroll');
  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('reveal-active');
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1 });

  revealElements.forEach(el => revealObserver.observe(el));

  // ============ MOUSE PARALLAX ============
  document.addEventListener('mousemove', (e) => {
    const { clientX, clientY } = e;
    const centerX = window.innerWidth / 2;
    const centerY = window.innerHeight / 2;

    const moveX = (clientX - centerX) / 50;
    const moveY = (clientY - centerY) / 50;

    const megaText = document.querySelector('.text-mega');
    if (megaText) {
      megaText.style.transform = `translate(${moveX * 2}px, ${moveY * 2}px)`;
    }

    const sprite = document.querySelector('.asymmetric-hero .relative.group');
    if (sprite) {
      sprite.style.transform = `translate(${-moveX}px, ${-moveY}px)`;
    }
  });

  // ============ INITIALIZE UNIFIED FOCUS TIMER ============
  initFocusTimer();

  let currentUser = null;

  async function checkInitialSession() {
    // Rate limit check for public data fetch
    const rlCheck = checkRateLimit('PUBLIC');
    if (!rlCheck.allowed) {
      console.warn('Rate limited on initial session check:', rlCheck.message);
      return;
    }

    try {
      const { data: { session } } = await supabase.auth.getSession();
      currentUser = session?.user || null;
      const xpTrackingContainer = document.getElementById('xp-tracking-container');
      if (currentUser) {
        if (xpTrackingContainer) xpTrackingContainer.classList.remove('hidden');

        // Fetch and display initial XP stats
        const { data: rewards } = await supabase
          .from('rewards')
          .select('total_points, avatar_level')
          .eq('user_id', currentUser.id)
          .single();

        if (rewards) {
          updateXpAndEvolutionUI(rewards.total_points);
        }
      } else {
        if (xpTrackingContainer) xpTrackingContainer.classList.add('hidden');
      }
    } catch (err) {
      console.warn('NeuroSync init: Session check failed:', err.message);
    }
  }
  checkInitialSession();

  // ============ UNIFIED XP & EVOLUTION UI ============
  function updateXpAndEvolutionUI(points) {
    const stats = getLevelProgress(points);

    // 1. Evolution section
    const evolutionProgress = document.getElementById('index-evolution-progress');
    const levelDisplay = document.getElementById('index-level-display');
    const nextLevelName = document.getElementById('index-next-level-name');

    if (levelDisplay) levelDisplay.textContent = `LVL_${stats.level.toString().padStart(2, '0')}`;
    if (nextLevelName) nextLevelName.textContent = stats.nextLevelName;
    if (evolutionProgress) evolutionProgress.style.width = `${stats.percentage}%`;

    // 2. XP Tracking Bar under timer
    const currentLevelDisplay = document.getElementById('current-level-display');
    const currentXpDisplay = document.getElementById('current-xp-display');
    const nextLevelXpDisplay = document.getElementById('next-level-xp-display');
    const xpProgressBar = document.getElementById('xp-progress-bar');

    if (currentLevelDisplay) currentLevelDisplay.textContent = stats.level;
    if (currentXpDisplay) currentXpDisplay.textContent = stats.points;
    if (nextLevelXpDisplay) nextLevelXpDisplay.textContent = stats.isMaxLevel ? 'MAX' : stats.nextThreshold;
    if (xpProgressBar) xpProgressBar.style.width = `${stats.percentage}%`;
  }

  async function loadRecentActivityRelay(userId, supabaseClient) {
    const container = document.getElementById('activity-logs-container');
    if (!container) return;

    try {
      const [moodsRes, sessionsRes] = await Promise.all([
        supabaseClient.from('moods').select('mood, timestamp').eq('user_id', userId).order('timestamp', { ascending: false }).limit(3),
        supabaseClient.from('focus_sessions').select('duration_minutes, completed, start_time').eq('user_id', userId).order('start_time', { ascending: false }).limit(3)
      ]);

      const items = [
        ...(moodsRes.data || []).map(m => ({ label: `MOOD // ${m.mood}`, detail: 'Bio-telemetry state logged', ts: m.timestamp })),
        ...(sessionsRes.data || []).map(s => ({ label: s.completed ? `FOCUS // ${s.duration_minutes}M` : 'FOCUS // PAUSED', detail: s.completed ? 'Cognitive session completed' : 'Incomplete focus quest', ts: s.start_time }))
      ].sort((a, b) => new Date(b.ts) - new Date(a.ts)).slice(0, 6);

      container.innerHTML = '';
      if (items.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'p-6 bg-[#161618] text-secondary text-xs font-mono uppercase col-span-full';
        empty.textContent = 'No telemetry activity recorded yet.';
        container.appendChild(empty);
        return;
      }

      items.forEach(item => {
        const card = document.createElement('div');
        card.className = 'p-6 bg-[#161618] flex flex-col gap-2';
        const title = document.createElement('div');
        title.className = 'text-[10px] font-mono font-bold text-accent uppercase tracking-widest';
        title.textContent = item.label;
        const body = document.createElement('p');
        body.className = 'text-xs text-primary font-medium';
        body.textContent = item.detail;
        const tsEl = document.createElement('span');
        tsEl.className = 'text-[9px] font-mono text-secondary opacity-70';
        tsEl.textContent = new Date(item.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        card.append(title, body, tsEl);
        container.appendChild(card);
      });
    } catch (err) {
      console.warn('Activity relay load error:', err);
    }
  }

  // ============ AUTH STATE SYNC (SUPABASE) ============
  document.addEventListener('neurosync:auth-update', async (e) => {
    const { session, supabase: supabaseClient } = e.detail;
    const user = session?.user;
    currentUser = user || null;
    const connectBtn = document.querySelector('a[href*="auth.html"]');
    const evolutionSection = document.getElementById('evolution-section');
    const activityRelay = document.getElementById('activity-relay');
    const xpTrackingContainer = document.getElementById('xp-tracking-container');
    const loggedOutActions = document.getElementById('logged-out-actions');
    const loggedInGreeting = document.getElementById('logged-in-greeting');
    const userGreetingName = document.getElementById('user-greeting-name');

    if (user) {
      if (connectBtn) {
        connectBtn.textContent = 'Dashboard';
        connectBtn.href = '/html/dashboard.html';
      }
      if (loggedOutActions) loggedOutActions.classList.add('hidden');
      if (loggedInGreeting) {
        loggedInGreeting.classList.remove('hidden');
        loggedInGreeting.classList.add('flex');
      }
      if (evolutionSection) evolutionSection.classList.remove('hidden');
      if (activityRelay) activityRelay.classList.remove('hidden');
      if (xpTrackingContainer) xpTrackingContainer.classList.remove('hidden');

      const [{ data: rewards }, { data: prof }] = await Promise.all([
        supabaseClient.from('rewards').select('total_points, avatar_level').eq('user_id', user.id).maybeSingle(),
        supabaseClient.from('profiles').select('first_name, username').eq('id', user.id).maybeSingle()
      ]);

      if (userGreetingName) {
        const friendly = prof?.first_name || prof?.username || user.email?.split('@')[0] || 'Traveler';
        userGreetingName.textContent = `Welcome, ${friendly}`;
      }
      if (rewards) {
        updateXpAndEvolutionUI(rewards.total_points, rewards.avatar_level);
      }

      loadRecentActivityRelay(user.id, supabaseClient);
      loadActiveChallengeBanner(user.id, 'active-challenge-banner-container', supabaseClient);
    } else {
      if (connectBtn) {
        connectBtn.textContent = 'Connect';
        connectBtn.href = '/html/auth.html';
      }
      if (loggedOutActions) loggedOutActions.classList.remove('hidden');
      if (loggedInGreeting) {
        loggedInGreeting.classList.add('hidden');
        loggedInGreeting.classList.remove('flex');
      }
      if (evolutionSection) evolutionSection.classList.add('hidden');
      if (activityRelay) activityRelay.classList.add('hidden');
      if (xpTrackingContainer) xpTrackingContainer.classList.add('hidden');
    }
  });

  // ============ TIMER COMPLETION SYNC ============
  document.addEventListener('neurosync:focus-complete', async (e) => {
    const { userId } = e.detail;
    if (userId) {
      // Reload rewards to update the XP & Evolution bars
      const { data: rewards } = await supabase
        .from('rewards')
        .select('total_points, avatar_level')
        .eq('user_id', userId)
        .single();

      if (rewards) {
        updateXpAndEvolutionUI(rewards.total_points, rewards.avatar_level);
      }
    }
  });

  // ============ COMMENT SYSTEM (SUPABASE) ============
  const commentForm = document.getElementById('comment-form');
  const commentsDisplay = document.getElementById('comments-display');
  const nameInput = document.getElementById('name-input');
  const commentInput = document.getElementById('comment-input');
  const postIdInput = document.getElementById('postId-input');

  async function initComments() {
    const { addComment, getComments } = await import('./comment.js');

    async function loadHomepageComments() {
      const postId = postIdInput?.value || 'homepage';
      const { success, data, error } = await getComments(postId);

      if (success) {
        commentsDisplay.innerHTML = '';
        if (data.length === 0) {
          commentsDisplay.innerHTML = '<p class="text-secondary text-center italic">No logs found in this sector.</p>';
        } else {
          data.forEach(comment => {
            const date = new Date(comment.created_at).toLocaleDateString();
            const commentEl = document.createElement('div');
            commentEl.className = 'bg-[#161618] border border-[var(--border-raw)] p-6 reveal-on-scroll';

            const headerEl = document.createElement('div');
            headerEl.className = 'flex justify-between items-start mb-4';

            const nameSpan = document.createElement('span');
            nameSpan.className = 'text-[var(--accent-signal)] font-bold tracking-widest text-[10px] uppercase';
            nameSpan.textContent = `Log Entry: ${comment.user_name}`;

            const dateSpan = document.createElement('span');
            dateSpan.className = 'text-secondary text-[10px] font-mono';
            dateSpan.textContent = date;

            headerEl.appendChild(nameSpan);
            headerEl.appendChild(dateSpan);

            const contentP = document.createElement('p');
            contentP.className = 'text-primary text-sm leading-relaxed';
            contentP.textContent = comment.content;

            commentEl.appendChild(headerEl);
            commentEl.appendChild(contentP);

            commentsDisplay.appendChild(commentEl);
          });
        }
      } else {
        console.error('Failed to load comments:', error);
      }
    }

    if (commentForm) {
      commentForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!currentUser) {
          if (window.openAuthModal) {
            window.openAuthModal();
          } else {
            window.location.href = '/html/auth.html';
          }
          return;
        }

        const name = nameInput.value.trim();
        const text = commentInput.value.trim();
        const postId = postIdInput.value;
        const userId = currentUser.id;

        // Strict schema validation & rate limit (#31)
        const vResult = validate('COMMENT', { name, text, postId });
        if (!vResult.valid) {
          alert(firstError(vResult));
          return;
        }

        const rlCheck = checkRateLimit('AUTHENTICATED', userId, true);
        if (!rlCheck.allowed) {
          alert(rlCheck.message);
          return;
        }
        const srvCheck = await checkServerRateLimit('authenticated', userId);
        if (!srvCheck.allowed) {
          alert(srvCheck.message);
          return;
        }

        const submitBtn = commentForm.querySelector('button');
        const originalText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Transmitting...';

        const { success, error } = await addComment(postId, userId, name, text);

        submitBtn.disabled = false;
        submitBtn.textContent = originalText;

        if (success) {
          nameInput.value = '';
          commentInput.value = '';
          loadHomepageComments();
        } else {
          alert(getFriendlyErrorMessage(error, 'Transmission failure. Please try again.'));
        }
      });
    }

    loadHomepageComments();
  }

  initComments();

  // ============ BADGE SHOWCASE ============
  async function initBadgeShowcase() {
    const container = document.getElementById('index-badges-container');
    const extraContainer = document.getElementById('extra-badges-container');
    const showMoreBtn = document.getElementById('show-more-badges-btn');
    const showMoreIcon = document.getElementById('show-more-icon');
    if (!container || !extraContainer || !showMoreBtn) return;

    try {
      const { ALL_BADGES } = await import('./rewards.js');

      container.innerHTML = '';
      extraContainer.innerHTML = '';

      // First 24 badges
      const visibleBadges = ALL_BADGES.slice(0, 24);
      const remainingBadges = ALL_BADGES.slice(24);

      visibleBadges.forEach(badge => {
        const badgeEl = document.createElement('div');
        badgeEl.className = 'p-6 bg-[#161618] flex flex-col items-center justify-center text-center group hover:bg-[#1D1D20] transition-all duration-300';
        badgeEl.innerHTML = `
          <div class="text-4xl mb-4 grayscale group-hover:grayscale-0 transition-all transform group-hover:scale-110 duration-500">${badge.icon}</div>
          <h3 class="text-[10px] font-black uppercase tracking-[0.2em] text-primary mb-1">${badge.name}</h3>
          <p class="text-[8px] text-secondary uppercase tracking-tighter opacity-0 group-hover:opacity-100 transition-opacity duration-300">${badge.description}</p>
        `;
        container.appendChild(badgeEl);
      });

      remainingBadges.forEach(badge => {
        const badgeEl = document.createElement('div');
        badgeEl.className = 'p-6 bg-[#161618] flex flex-col items-center justify-center text-center group hover:bg-[#1D1D20] transition-all duration-300';
        badgeEl.innerHTML = `
          <div class="text-4xl mb-4 grayscale group-hover:grayscale-0 transition-all transform group-hover:scale-110 duration-500">${badge.icon}</div>
          <h3 class="text-[10px] font-black uppercase tracking-[0.2em] text-primary mb-1">${badge.name}</h3>
          <p class="text-[8px] text-secondary uppercase tracking-tighter opacity-0 group-hover:opacity-100 transition-opacity duration-300">${badge.description}</p>
        `;
        extraContainer.appendChild(badgeEl);
      });

      // Show More Toggle Logic
      showMoreBtn.addEventListener('click', () => {
        const isHidden = extraContainer.classList.contains('hidden');
        if (isHidden) {
          extraContainer.classList.remove('hidden');
          // Trigger reflow to start transition
          extraContainer.offsetHeight;
          extraContainer.classList.add('opacity-100');
          if (showMoreBtn.childNodes[0]) {
            showMoreBtn.childNodes[0].nodeValue = 'Show Less ';
          }
          if (showMoreIcon) showMoreIcon.classList.add('rotate-180');
        } else {
          extraContainer.classList.add('hidden');
          extraContainer.classList.remove('opacity-100');
          if (showMoreBtn.childNodes[0]) {
            showMoreBtn.childNodes[0].nodeValue = 'Show More ';
          }
          if (showMoreIcon) showMoreIcon.classList.remove('rotate-180');
        }
      });

    } catch (e) {
      console.warn('Badge showcase init failed:', e);
    }
  }

  initBadgeShowcase();

  // ============ AMBIENT SOUND CONTROLS ============
  const btnRain = document.getElementById('btn-rain');
  const btnNature = document.getElementById('btn-nature');
  const btnWhiteNoise = document.getElementById('btn-white-noise');
  const rainSound = document.getElementById('rain-sound');
  const natureSound = document.getElementById('nature-sound');
  const whiteNoiseSound = document.getElementById('white-noise-sound');
  const audioActiveIndicator = document.getElementById('audio-active-indicator');

  function toggleAmbientSound(audioEl, btnEl) {
    if (!audioEl || !btnEl) return;
    const audios = [rainSound, natureSound, whiteNoiseSound];
    const buttons = [btnRain, btnNature, btnWhiteNoise];

    const wasPlaying = !audioEl.paused;

    // Stop all first
    audios.forEach(a => { if (a) { a.pause(); } });
    buttons.forEach(b => { if (b) { b.classList.remove('border-accent', 'text-accent'); b.classList.add('border-primary', 'text-secondary'); } });
    if (audioActiveIndicator) audioActiveIndicator.classList.add('hidden');

    if (!wasPlaying) {
      audioEl.play().catch(err => console.log('Audio playback blocked by browser:', err));
      btnEl.classList.remove('border-primary', 'text-secondary');
      btnEl.classList.add('border-accent', 'text-accent');
      if (audioActiveIndicator) audioActiveIndicator.classList.remove('hidden');

      // Track playing state for rewards
      window.ambientSoundPlaying = audioEl.id;
    } else {
      window.ambientSoundPlaying = null;
    }
  }

  if (btnRain && rainSound) btnRain.addEventListener('click', () => toggleAmbientSound(rainSound, btnRain));
  if (btnNature && natureSound) btnNature.addEventListener('click', () => toggleAmbientSound(natureSound, btnNature));
  if (btnWhiteNoise && whiteNoiseSound) btnWhiteNoise.addEventListener('click', () => toggleAmbientSound(whiteNoiseSound, btnWhiteNoise));

  document.querySelectorAll('[data-action="open-auth"]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (window.openAuthModal) window.openAuthModal();
      else window.location.href = '/html/auth.html';
    });
  });

  document.querySelectorAll('[data-action="scroll-target"]').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target');
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) target.scrollIntoView({ behavior: 'smooth' });
    });
  });
});

async function loadActiveChallengeBanner(userId, containerId, supabaseClient) {
  const container = document.getElementById(containerId);
  if (!container) return;

  try {
    const { data: challenges, error } = await supabaseClient
      .from('challenges')
      .select('*')
      .eq('status', 'active')
      .or(`creator_id.eq.${userId},competitor_id.eq.${userId}`)
      .limit(1);

    if (error) throw error;

    if (!challenges || challenges.length === 0) {
      container.classList.add('hidden');
      container.innerHTML = '';
      return;
    }

    const c = challenges[0];

    const { data: profiles, error: profErr } = await supabaseClient
      .from('public_profiles')
      .select('id, first_name, last_name, username')
      .in('id', [c.creator_id, c.competitor_id]);

    if (profErr) throw profErr;

    const p1 = profiles?.find(p => p.id === c.creator_id) || { first_name: 'Unknown', last_name: 'User', username: 'user' };
    const p2 = profiles?.find(p => p.id === c.competitor_id) || { first_name: 'Unknown', last_name: 'User', username: 'user' };

    const isCreator = c.creator_id === userId;
    const opponent = isCreator ? p2 : p1;
    const myPoints = isCreator ? c.creator_points : c.competitor_points;
    const oppPoints = isCreator ? c.competitor_points : c.creator_points;

    // Time left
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

    const maxPoints = Math.max(myPoints, oppPoints, 10);
    const myPercent = (myPoints / maxPoints) * 100;
    const oppPercent = (oppPoints / maxPoints) * 100;

    const challengeTypesNames = {
      highest_focus_time: 'Highest Focus Time',
      most_focus_sessions: 'Most Focus Sessions',
      longest_single_session: 'Longest Focus Session'
    };

    const oppFull = escapeHtml(`${opponent.first_name || ''} ${opponent.last_name || ''}`.trim() || 'User');
    const oppShort = escapeHtml(opponent.first_name ? opponent.first_name.toUpperCase() : 'OPP');

    container.innerHTML = `
      <div class="border border-accent/40 bg-accent/5 p-4 flex flex-col md:flex-row justify-between items-center gap-6 shadow-[0_0_15px_rgba(249,115,22,0.05)] rounded-none">
        <div class="flex-grow w-full md:w-auto">
          <div class="flex items-center gap-3 mb-1">
            <span class="text-[9px] font-black uppercase tracking-[0.2em] text-accent animate-pulse">COGNITIVE SYNC CHALLENGE // ACTIVE_RELAY</span>
            <span class="text-[8px] font-mono text-zinc-500 uppercase">${escapeHtml(timeLeftText)}</span>
          </div>
          <h4 class="text-xs font-bold text-primary uppercase">VS ${oppFull} // ${escapeHtml(challengeTypesNames[c.challenge_type] || 'Focus')}</h4>
          
          <div class="mt-3 flex items-center gap-3 w-full max-w-md">
            <span class="text-[9px] font-mono font-bold text-accent min-w-[30px]">YOU (${myPoints})</span>
            <div class="flex-grow h-2 bg-primary/20 border border-primary/40 flex">
              <div class="bg-accent h-full text-right" style="width: ${myPercent}%"></div>
            </div>
            <div class="flex-grow h-2 bg-primary/20 border border-primary/40 flex justify-end">
              <div class="bg-zinc-600 h-full" style="width: ${oppPercent}%"></div>
            </div>
            <span class="text-[9px] font-mono text-secondary min-w-[30px] text-right">${oppShort} (${oppPoints})</span>
          </div>
        </div>
        
        <div class="w-full md:w-auto flex justify-end">
          <a href="/html/social.html" class="border border-accent text-accent hover:bg-accent hover:text-black py-2 px-5 text-[9px] font-bold uppercase tracking-widest transition-all">
            Open Social Sync
          </a>
        </div>
      </div>
    `;
    container.classList.remove('hidden');
  } catch (err) {
    console.error('Error loading active challenge banner:', err);
  }
}
