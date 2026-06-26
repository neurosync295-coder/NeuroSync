// NeuroSync Obsidian Stream Interactivity
import { supabase } from './supabase.js';
import { getThresholdForLevel, getLevelName } from './rewards.js';
import { initFocusTimer } from './focus.js';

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
          updateXpAndEvolutionUI(rewards.total_points, rewards.avatar_level);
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
  function updateXpAndEvolutionUI(points, level) {
    // 1. Evolution section
    const evolutionProgress = document.getElementById('index-evolution-progress');
    const levelDisplay = document.getElementById('index-level-display');
    const nextLevelName = document.getElementById('index-next-level-name');

    if (levelDisplay) levelDisplay.textContent = `LVL_${level.toString().padStart(2, '0')}`;
    if (nextLevelName) nextLevelName.textContent = getLevelName(level + 1);

    if (evolutionProgress) {
      const currentThreshold = getThresholdForLevel(level);
      const nextThreshold = getThresholdForLevel(level + 1);
      const range = nextThreshold - currentThreshold;
      const progressWithinLevel = points - currentThreshold;
      const percent = range > 0 ? Math.min(Math.max((progressWithinLevel / range) * 100, 0), 100) : 100;
      evolutionProgress.style.width = `${percent}%`;
    }

    // 2. XP Tracking Bar under timer
    const currentLevelDisplay = document.getElementById('current-level-display');
    const currentXpDisplay = document.getElementById('current-xp-display');
    const nextLevelXpDisplay = document.getElementById('next-level-xp-display');
    const xpProgressBar = document.getElementById('xp-progress-bar');

    if (currentLevelDisplay) currentLevelDisplay.textContent = level;
    if (currentXpDisplay) currentXpDisplay.textContent = points;
    
    const nextThreshold = getThresholdForLevel(level + 1);
    if (nextLevelXpDisplay) nextLevelXpDisplay.textContent = nextThreshold;

    if (xpProgressBar) {
      const currentThreshold = getThresholdForLevel(level);
      const range = nextThreshold - currentThreshold;
      const progressWithinLevel = points - currentThreshold;
      const percent = range > 0 ? Math.min(Math.max((progressWithinLevel / range) * 100, 0), 100) : 100;
      xpProgressBar.style.width = `${percent}%`;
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

    if (user) {
      if (connectBtn) {
        connectBtn.textContent = 'Dashboard';
        connectBtn.href = '/html/dashboard.html';
      }
      if (evolutionSection) evolutionSection.classList.remove('hidden');
      if (activityRelay) activityRelay.classList.remove('hidden');
      if (xpTrackingContainer) xpTrackingContainer.classList.remove('hidden');

      // Fetch user rewards to update UI
      const { data: rewards } = await supabaseClient
        .from('rewards')
        .select('total_points, avatar_level')
        .eq('user_id', user.id)
        .single();
      
      if (rewards) {
        updateXpAndEvolutionUI(rewards.total_points, rewards.avatar_level);
      }
    } else {
      if (connectBtn) {
        connectBtn.textContent = 'Connect';
        connectBtn.href = '/html/auth.html';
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

        if (!name || !text) {
          alert('Identification and Message required.');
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
          alert('Transmission failure: ' + error);
        }
      });
    }

    loadHomepageComments();
  }

  initComments();

  // ============ BADGE SHOWCASE ============
  async function initBadgeShowcase() {
    const container = document.getElementById('index-badges-container');
    if (!container) return;

    try {
      const { ALL_BADGES } = await import('./rewards.js');
      
      container.innerHTML = '';
      ALL_BADGES.forEach(badge => {
        const badgeEl = document.createElement('div');
        badgeEl.className = 'p-6 bg-[#161618] flex flex-col items-center justify-center text-center group hover:bg-[#1D1D20] transition-all duration-300';
        badgeEl.innerHTML = `
          <div class="text-4xl mb-4 grayscale group-hover:grayscale-0 transition-all transform group-hover:scale-110 duration-500">${badge.icon}</div>
          <h3 class="text-[10px] font-black uppercase tracking-[0.2em] text-primary mb-1">${badge.name}</h3>
          <p class="text-[8px] text-secondary uppercase tracking-tighter opacity-0 group-hover:opacity-100 transition-opacity duration-300">${badge.description}</p>
        `;
        container.appendChild(badgeEl);
      });
    } catch (e) {
      console.warn('Badge showcase init failed:', e);
    }
  }

  initBadgeShowcase();
});
