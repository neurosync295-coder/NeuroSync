import { supabase } from './supabase.js';
import { escapeHtml } from './utils.js';

// Initialize rewards functionality
export function initRewards() {
  setupModalCloseListeners();
  loadRewardsData();
  setupShareButtonListener();
}

function setupShareButtonListener() {
  const shareBtn = document.getElementById('share-progress-btn');
  if (shareBtn) {
    shareBtn.addEventListener('click', async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return;

      const pts = document.getElementById('total-points')?.textContent || '0';
      const lvl = document.getElementById('current-level')?.textContent || 'Lvl 1';
      const text = `Check out my NeuroSync stats! Reached ${lvl} with ${pts} Focus XP. Respiration and focus fully aligned.`;

      // Prefer native Web Share API when available; only award badge on confirmed share (#8)
      if (navigator.share) {
        try {
          await navigator.share({ title: 'NeuroSync Stats', text });
          awardBadgeDirect(user.id, 'social_share');
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }

      navigator.clipboard.writeText(text)
        .then(() => {
          alert('Stats shared to clipboard! Share it with your friends.');
          awardBadgeDirect(user.id, 'social_share'); // Only on confirmed clipboard write (#8)
        })
        .catch(err => {
          console.error('Clipboard error:', err);
          prompt('Copy and share this text:', text);
          // Do NOT award social_share badge when clipboard fails (#8)
        });
    });
  }
}

// Load and display rewards data
export async function loadRewardsData() {
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) return;

  try {
    const { data: rewards, error } = await supabase
      .from('rewards')
      .select('*')
      .eq('user_id', user.id)
      .single();

    if (error && error.code !== 'PGRST116') throw error;

    if (rewards) {
      const stats = getLevelProgress(rewards.total_points || 0);

      // Update points display
      const pointsElement = document.getElementById('total-points');
      if (pointsElement) pointsElement.textContent = stats.points;

      // Update level display from authoritative point thresholds
      const levelNum = stats.level;
      const levelElement = document.getElementById('current-level');
      const bgLevelElement = document.getElementById('bg-level-display');

      if (levelElement) levelElement.textContent = `Lvl ${levelNum} - ${stats.levelName}`;
      if (bgLevelElement) bgLevelElement.textContent = levelNum < 10 ? `0${levelNum}` : levelNum;

      // Update progress bar
      updateLevelProgress(stats.points);

      // Update badges
      await displayBadges(user.id);

      // Update statistics
      await loadRewardsStats(user.id);

    } else {
      // Initialize default rewards in Supabase if not exists
      await supabase.from('rewards').insert([{ user_id: user.id, total_points: 0, avatar_level: 1 }]);
      setDefaultRewardsDisplay();
    }
  } catch (error) {
    console.error('Error loading rewards:', error);
    setDefaultRewardsDisplay();
  }
}

// Set default rewards display for new users
function setDefaultRewardsDisplay() {
  const pointsElement = document.getElementById('total-points');
  const levelElement = document.getElementById('current-level');
  const bgLevelElement = document.getElementById('bg-level-display');
  const progressBar = document.getElementById('level-progress-bar');

  if (pointsElement) pointsElement.textContent = '0';
  if (levelElement) levelElement.textContent = 'Lvl 1';
  if (bgLevelElement) bgLevelElement.textContent = '01';
  if (progressBar) progressBar.style.width = '0%';
}

// Update level progress bar
function updateLevelProgress(points) {
  const progressBar = document.getElementById('level-progress-bar');
  const progressText = document.getElementById('level-progress-text');

  if (!progressBar) return;

  const stats = getLevelProgress(points);

  if (stats.isMaxLevel) {
    progressBar.style.width = '100%';
    if (progressText) {
      progressText.textContent = `MAX LEVEL REACHED (${stats.points} XP)`;
    }
    return;
  }

  progressBar.style.width = `${stats.percentage}%`;

  if (progressText) {
    progressText.textContent = `${stats.roundedPercentage}% to Level ${stats.level + 1} (${stats.points}/${stats.nextThreshold} XP)`;
  }
}

// Compute canonical level and progress percentage directly from total XP points
export function getLevelProgress(points) {
  const safePoints = Math.max(Number(points) || 0, 0);
  const level = calculateLevel(safePoints);
  const currentThreshold = getThresholdForLevel(level);
  const nextThreshold = getThresholdForLevel(level + 1);
  const isMaxLevel = !Number.isFinite(nextThreshold);
  const totalNeeded = isMaxLevel ? 0 : Math.max(nextThreshold - currentThreshold, 1);
  const percentage = isMaxLevel
    ? 100
    : Math.min(Math.max(((safePoints - currentThreshold) / totalNeeded) * 100, 0), 100);
  const pointsRemaining = isMaxLevel ? 0 : Math.max(nextThreshold - safePoints, 0);

  return {
    points: safePoints,
    level,
    levelName: getLevelName(level),
    nextLevelName: isMaxLevel ? 'MAX LEVEL' : getLevelName(level + 1),
    currentThreshold,
    nextThreshold,
    isMaxLevel,
    percentage,
    roundedPercentage: Math.round(percentage),
    pointsRemaining
  };
}

// Helper to get total XP required for a specific level (#28)
export function getThresholdForLevel(level) {
  const baseThresholds = [0, 50, 150, 350, 600, 1000, 1500]; // L1-L7
  const MAX_LEVEL = baseThresholds.length;
  if (level < 1) return 0;
  if (level > MAX_LEVEL) return Infinity;
  return baseThresholds[level - 1];
}

// Helper to get level name
export function getLevelName(level) {
  const names = [
    'Beginner',
    'Newbie',
    'Emerge',
    'Enthusiast',
    'Advance',
    'Absolute',
    'Experienced'
  ];
  const cappedLevel = Math.min(Math.max(level, 1), names.length);
  return names[cappedLevel - 1];
}

// Calculate avatar level based on points (#29)
export function calculateLevel(points) {
  const MAX_LEVEL = 7;
  let level = 1;
  while (level < MAX_LEVEL && points >= getThresholdForLevel(level + 1)) {
    level++;
  }
  return level;
}

// Metadata for all available badges (100+ achievements)
export const ALL_BADGES = [
  // Core / First Steps
  { type: 'first_mood', name: 'First Step', icon: '😊', description: 'Logged your first mood' },
  { type: 'focus_1', name: 'First Timer', icon: '⏱️', description: 'Completed your first focus session' },
  { type: 'focus_5', name: 'Focus Initiate', icon: '🎯', description: 'Completed 5 focus sessions' },
  { type: 'focus_10', name: 'Decathlon', icon: '🔟', description: 'Completed 10 focus sessions' },
  { type: 'focus_25', name: 'Focus Elite', icon: '🔥', description: 'Completed 25 focus sessions' },
  { type: 'focus_50', name: 'Focus God', icon: '⚡', description: 'Completed 50 focus sessions' },
  { type: 'focus_100', name: 'Centurion', icon: '💯', description: 'Completed 100 focus sessions' },
  { type: 'focus_200', name: 'Focus Titan', icon: '🏆', description: 'Completed 200 focus sessions' },
  { type: 'focus_500', name: 'Enlightened Node', icon: '👁️', description: 'Completed 500 focus sessions' },

  // Session Duration / Marathons
  { type: 'marathon_15m', name: 'Micro Focus', icon: '⚡', description: 'Completed a 15-minute focus session' },
  { type: 'marathon_30m', name: 'Half Hour Hero', icon: '⏰', description: 'Completed a 30-minute focus session' },
  { type: 'marathon_45m', name: 'Standard Session', icon: '🎓', description: 'Completed a 45-minute focus session' },
  { type: 'marathon_1h', name: 'Deep Diver', icon: '🌊', description: 'Completed a 60-minute session' },
  { type: 'marathon_2h', name: 'Deep Explorer', icon: '🧭', description: 'Completed a 120-minute focus session' },
  { type: 'marathon_5h', name: 'Endurance Runner', icon: '🏃', description: 'Total focus time exceeds 5 hours' },
  { type: 'marathon_10h', name: 'Unyielding Node', icon: '🛡️', description: 'Total focus time exceeds 10 hours' },
  { type: 'marathon_24h', name: 'Mind Ascended', icon: '🌌', description: 'Total focus time exceeds 24 hours' },
  { type: 'marathon_50h', name: 'Hyper Focused', icon: '🚀', description: 'Total focus time exceeds 50 hours' },
  { type: 'marathon_100h', name: 'Grandmaster', icon: '👑', description: 'Total focus time exceeds 100 hours' },

  // Streak Milestones
  { type: 'streak_3', name: 'Triple Threat', icon: '🥉', description: 'Maintained a 3-day focus streak' },
  { type: 'streak_5', name: 'Work Week', icon: '💼', description: 'Maintained a 5-day focus streak' },
  { type: 'streak_7', name: 'Consistency King', icon: '👑', description: 'Maintained a 7-day focus streak' },
  { type: 'streak_14', name: 'Fortnight', icon: '📅', description: 'Maintained a 14-day focus streak' },
  { type: 'streak_30', name: 'Monthly Sync', icon: '🌙', description: 'Maintained a 30-day focus streak' },
  { type: 'streak_60', name: 'Orbital Cycle', icon: '🪐', description: 'Maintained a 60-day focus streak' },
  { type: 'streak_90', name: 'Quarterly Sync', icon: '🌟', description: 'Maintained a 90-day focus streak' },
  { type: 'streak_100', name: 'Century Club', icon: '☄️', description: 'Maintained a 100-day focus streak' },
  { type: 'streak_365', name: 'Solar Year', icon: '☀️', description: 'Maintained a 365-day focus streak' },

  // Points & Levels
  { type: 'point_100', name: 'Points Spark', icon: '✨', description: 'Reached 100 total points' },
  { type: 'point_500', name: 'Halfway to K', icon: '🪙', description: 'Reached 500 total points' },
  { type: 'point_1k', name: 'Knowledge Seeker', icon: '💎', description: 'Reached 1000 total points' },
  { type: 'point_2k', name: 'Double K', icon: '🛡️', description: 'Reached 2000 total points' },
  { type: 'point_5k', name: 'Apex Learner', icon: '🏅', description: 'Reached 5000 total points' },
  { type: 'point_10k', name: 'Legendary Node', icon: '💫', description: 'Reached 10000 total points' },
  { type: 'level_2', name: 'Level 2 Sync', icon: '📶', description: 'Reach Avatar Level 2' },
  { type: 'level_3', name: 'Level 3 Sync', icon: '📶', description: 'Reach Avatar Level 3' },
  { type: 'level_4', name: 'Level 4 Sync', icon: '📶', description: 'Reach Avatar Level 4' },
  { type: 'level_5', name: 'Level 5 Sync', icon: '📶', description: 'Reach Avatar Level 5' },
  { type: 'level_6', name: 'Level 6 Sync', icon: '📶', description: 'Reach Avatar Level 6' },
  { type: 'level_7', name: 'Level 7 Sync', icon: '📶', description: 'Reach Avatar Level 7' },

  // Mood & Mindfulness
  { type: 'mood_5', name: 'Mood Log Starter', icon: '📊', description: 'Log 5 emotional states' },
  { type: 'mood_25', name: 'Self-Aware Node', icon: '🧠', description: 'Log 25 emotional states' },
  { type: 'mood_50', name: 'Mindful Node', icon: '🌊', description: 'Log 50 emotional states' },
  { type: 'mood_100', name: 'Emotion Scholar', icon: '🔮', description: 'Log 100 emotional states' },
  { type: 'mood_200', name: 'Inner Harmony', icon: '🕊️', description: 'Log 200 emotional states' },
  { type: 'zen_10', name: 'Zen Master', icon: '🧘', description: '10 moods + 10 focus sessions logged' },
  { type: 'zen_30', name: 'Zen Master Elite', icon: '🧘', description: 'Log 30 moods + 30 focus sessions' },

  // Contributions & Library
  { type: 'contributor', name: 'Vault Contributor', icon: '📚', description: 'First study material upload' },
  { type: 'contrib_3', name: 'Library Regular', icon: '📁', description: 'Upload 3 approved study materials' },
  { type: 'contrib_5', name: 'Knowledge Vault', icon: '🏦', description: 'Upload 5 approved study materials' },
  { type: 'contrib_10', name: 'Master Archivist', icon: '🏛️', description: 'Upload 10 approved study materials' },
  { type: 'contrib_25', name: 'Oracle of Vault', icon: '🔮', description: 'Upload 25 approved study materials' },

  // Time of Day
  { type: 'early_bird', name: 'Early Bird', icon: '🌅', description: 'Started a focus session before 7:00 AM' },
  { type: 'early_bird_5', name: 'Early Bird Elite', icon: '🐓', description: 'Start 5 focus sessions before 7:00 AM' },
  { type: 'night_owl', name: 'Night Owl', icon: '🦉', description: 'Started a focus session after 11:00 PM' },
  { type: 'night_owl_5', name: 'Midnight Oil', icon: '🕯️', description: 'Start 5 focus sessions after 11:00 PM' },
  { type: 'noon_focus', name: 'Sun Sync', icon: '☀️', description: 'Start a focus session between 12:00 PM and 1:00 PM' },
  { type: 'weekend_warrior', name: 'Sunday Sync', icon: '🏄', description: 'Complete a session on both Saturday & Sunday' },
  { type: 'holiday_sync', name: 'Dedicated Node', icon: '🎈', description: 'Complete a session on a major holiday' },

  // Subject Specializations
  { type: 'subj_math', name: "Euler's Heir", icon: '📐', description: 'Complete 10 Maths focus sessions' },
  { type: 'subj_phys', name: "Newton's Peer", icon: '⚛️', description: 'Complete 10 Physics focus sessions' },
  { type: 'subj_chem', name: 'Alchemist', icon: '🧪', description: 'Complete 10 Chemistry focus sessions' },
  { type: 'subj_bio', name: 'Naturalist', icon: '🌿', description: 'Complete 10 Biology focus sessions' },
  { type: 'subj_hist', name: 'Time Traveler', icon: '⏳', description: 'Complete 10 History focus sessions' },
  { type: 'subj_geo', name: 'Cartographer', icon: '🗺️', description: 'Complete 10 Geography focus sessions' },
  { type: 'subj_econ', name: 'Capitalist', icon: '📈', description: 'Complete 10 Economics focus sessions' },
  { type: 'subj_eng', name: 'Wordsmith', icon: '✍️', description: 'Complete 10 English focus sessions' },
  { type: 'subj_comp', name: 'Code Weaver', icon: '💻', description: 'Complete 10 Computer Science focus sessions' },
  { type: 'subj_socio', name: 'Social Network', icon: '👥', description: 'Complete 10 Sociology focus sessions' },
  { type: 'subj_psych', name: 'Mind Reader', icon: '🧠', description: 'Complete 10 Psychology focus sessions' },

  // Copings & Mindfulness Exercises
  { type: 'breath_1', name: 'First Breath', icon: '🌬️', description: 'Complete a breathing coping exercise' },
  { type: 'breath_10', name: 'Breath Master', icon: '🌬️', description: 'Complete 10 breathing exercises' },
  { type: 'breather_pro', name: 'O2 Infused', icon: '🫁', description: 'Complete 30 breathing coping sessions' },
  { type: 'coping_anxiety', name: 'Panic Defused', icon: '🛡️', description: 'Run an anxiety coping sequence' },
  { type: 'coping_stress', name: 'Stress Relieved', icon: '🍃', description: 'Run a stress coping sequence' },
  { type: 'coping_anger', name: 'Cool Head', icon: '❄️', description: 'Run an anger coping sequence' },

  // System & Settings
  { type: 'theme_switch', name: 'Chameleon', icon: '🎨', description: 'Switch application theme' },
  { type: 'avatar_custom', name: 'Cyber Persona', icon: '👤', description: 'Update profile photo' },
  { type: 'feedback_give', name: 'Quality Inspector', icon: '💬', description: 'Submit app feedback' },
  { type: 'privacy_lock', name: 'Cryptographer', icon: '🔑', description: 'Read privacy rules or change password' },

  // Hybrid & Fun Achievements
  { type: 'marathoner', name: 'Ultra Runner', icon: '🏃‍♂️', description: 'Total focus sessions exceeds 10 hours' },
  { type: 'perfect_week', name: 'Perfect 7', icon: '🎖', description: 'Complete at least one focus session every day of the week' },
  { type: 'perfect_month', name: 'Perfect 30', icon: '🏆', description: 'Complete at least one focus session every day of the month' },
  { type: 'mega_session', name: 'Titanic Focus', icon: '🚀', description: 'Complete a session of 90+ minutes' },
  { type: 'pomodoro_classic', name: 'Classic Tomato', icon: '🍅', description: 'Complete a classic 25-minute Pomodoro session' },
  { type: 'pomodoro_quad', name: 'Four Pack', icon: '🥫', description: 'Complete 4 consecutive 25-minute focus sessions in one day' },
  { type: 'speed_run', name: 'Sprint Focus', icon: '🏃‍♀️', description: 'Complete a 15-minute focus session at maximum intensity' },
  { type: 'evening_chill', name: 'Twilight Focus', icon: '🌆', description: 'Complete a focus session between 6:00 PM and 9:00 PM' },
  { type: 'afternoon_boost', name: 'Siesta Skipper', icon: '⚡', description: 'Complete a focus session between 1:00 PM and 4:00 PM' },
  { type: 'study_buddy', name: 'Peer Sync', icon: '🤝', description: 'Study with a friend or share notes link' },
  { type: 'vault_visitor', name: 'Vault Consumer', icon: '📖', description: 'Open 10 files from the Study Library' },
  { type: 'vault_leecher', name: 'Data Devourer', icon: '📥', description: 'Download 25 files from the Study Library' },
  { type: 'social_share', name: 'Evangelist', icon: '📢', description: 'Share your progress stats' },
  { type: 'secret_agent', name: 'Invisible Node', icon: '🕵️', description: 'Complete a session in focus mode/zen mode' },
  { type: 'sound_sync', name: 'Audiophile', icon: '🎧', description: 'Complete a session with background audio enabled' },
  { type: 'rain_lover', name: 'Pluviophile', icon: '🌧️', description: 'Complete a session listening to rain audio' },
  { type: 'forest_dweller', name: 'Sylvaphile', icon: '🌲', description: 'Complete a session listening to nature audio' },
  { type: 'noise_reducer', name: 'Static Shield', icon: '🔇', description: 'Complete a session listening to white noise' },
  { type: 'night_work', name: 'Midnight Sync', icon: '🌌', description: 'Focus for 2+ hours after 10:00 PM' },
  { type: 'morning_grind', name: 'Dawn Sync', icon: '🌅', description: 'Focus for 2+ hours before 9:00 AM' },
  { type: 'weekly_warrior', name: 'Sunday Scholar', icon: '⛪', description: 'Complete a focus session on Sunday' },
  { type: 'weekend_grind', name: 'No Days Off', icon: '🛠️', description: 'Log 100+ minutes of focus over a single weekend' },
  { type: 'speedy_notes', name: 'Fast Reader', icon: '📚', description: 'Read 5 notes files on the first day' },
  { type: 'persistence', name: 'Resilience', icon: '💪', description: 'Complete a focus session after previous session failed/paused' },
  { type: 'completionist', name: 'Total Sync', icon: '🏆', description: 'Unlock 25 other badges' },
  { type: 'grand_completionist', name: 'Master Sync', icon: '👑', description: 'Unlock 50 other badges' },
  { type: 'ultimate_completionist', name: 'Apex Node', icon: '🌌', description: 'Unlock 75 other badges' },
  { type: 'omega_badge', name: 'Omega Protocol', icon: '🌀', description: 'Unlock 100 other badges' }
];

// Display earned and locked badges
async function displayBadges(userId) {
  const badgesContainer = document.getElementById('badges-container');
  if (!badgesContainer) return;

  try {
    const { data: earnedBadges, error } = await supabase
      .from('badges')
      .select('*')
      .eq('user_id', userId);

    if (error) throw error;

    badgesContainer.innerHTML = '';
    const earnedTypes = new Set(earnedBadges?.map(b => b.type) || []);
    const featuredTypes = new Set(earnedBadges?.filter(b => b.is_featured).map(b => b.type) || []);

    ALL_BADGES.forEach(badge => {
      const isEarned = earnedTypes.has(badge.type);
      const isFeatured = featuredTypes.has(badge.type);
      const badgeElement = document.createElement('div');

      if (isEarned) {
        badgeElement.className = `border aspect-square flex flex-col items-center justify-center text-center p-4 bg-accent/5 group relative overflow-hidden transition-all hover:bg-accent/10 cursor-pointer ${isFeatured
          ? 'border-accent shadow-[0_0_20px_rgba(249,115,22,0.3)] ring-1 ring-accent ring-opacity-50'
          : 'border-accent/40 hover:border-accent shadow-[0_0_15px_rgba(249,115,22,0.1)]'
          }`;
        badgeElement.innerHTML = `
          ${isFeatured ? '<div class="absolute top-2 right-2 text-[10px] text-accent font-black animate-pulse select-none">★</div>' : ''}
          <div class="absolute inset-x-0 bottom-0 h-1 bg-accent transform origin-left scale-x-0 group-hover:scale-x-100 transition-transform duration-300"></div>
          <div class="text-3xl mb-3 transition-all duration-300 scale-100 group-hover:scale-110 select-none">${badge.icon}</div>
          <h3 class="font-bold text-primary text-[10px] sm:text-xs uppercase tracking-widest leading-tight mb-1">${badge.name}</h3>
          <p class="text-[9px] text-secondary hidden sm:block opacity-80">${badge.description}</p>
        `;
      } else {
        badgeElement.className = 'border border-white/10 aspect-square flex flex-col items-center justify-center text-center p-4 bg-white/5 group relative overflow-hidden opacity-50 grayscale hover:opacity-100 hover:border-primary transition-all cursor-pointer';
        badgeElement.innerHTML = `
          <div class="text-3xl mb-3 opacity-20">🔒</div>
          <h3 class="font-bold text-secondary text-[10px] sm:text-xs uppercase tracking-widest leading-tight mb-1">${badge.name}</h3>
          <p class="text-[9px] text-secondary/50 hidden sm:block uppercase tracking-tighter">Locked achievement</p>
        `;
      }

      badgeElement.addEventListener('click', () => {
        openBadgeModal(badge, isEarned, isFeatured, userId, earnedBadges);
      });

      badgesContainer.appendChild(badgeElement);
    });
  } catch (error) {
    console.error('Error loading badges:', error);
  }
}

function openBadgeModal(badge, isEarned, isFeatured, userId, earnedBadges) {
  const modal = document.getElementById('badge-detail-modal');
  const iconEl = document.getElementById('modal-badge-icon');
  const nameEl = document.getElementById('modal-badge-name');
  const descEl = document.getElementById('modal-badge-description');
  const statusEl = document.getElementById('modal-badge-status-tag');
  const featureBtn = document.getElementById('modal-feature-btn');
  const limitEl = document.getElementById('modal-feature-limit-msg');

  if (!modal || !iconEl || !nameEl || !descEl || !statusEl || !featureBtn || !limitEl) return;

  // Set modal details
  iconEl.textContent = isEarned ? badge.icon : '🔒';
  nameEl.textContent = badge.name;
  descEl.textContent = badge.description;

  if (isEarned) {
    statusEl.textContent = 'Unlocked';
    statusEl.className = 'inline-block text-[10px] uppercase font-black tracking-[0.2em] px-2 py-0.5 border border-accent bg-accent/10 text-accent';
    featureBtn.classList.remove('hidden');

    // Check if currently featured
    if (isFeatured) {
      featureBtn.innerHTML = `
        <span class="material-symbols-outlined font-bold text-sm">remove_circle</span>
        Remove from Profile
      `;
      featureBtn.className = 'w-full border-2 border-red-500 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white font-black py-3 uppercase tracking-widest transition-colors flex items-center justify-center gap-2';
    } else {
      featureBtn.innerHTML = `
        <span class="material-symbols-outlined font-bold text-sm">workspace_premium</span>
        Feature on Profile
      `;
      featureBtn.className = 'w-full border-2 border-accent bg-[var(--accent-signal-dim)] text-accent hover:bg-accent hover:text-white font-black py-3 uppercase tracking-widest transition-colors flex items-center justify-center gap-2';
    }
  } else {
    statusEl.textContent = 'Locked';
    statusEl.className = 'inline-block text-[10px] uppercase font-black tracking-[0.2em] px-2 py-0.5 border border-white/10 text-muted';
    featureBtn.classList.add('hidden');
    limitEl.classList.add('hidden');
  }

  // Count current featured badges
  const currentFeaturedCount = earnedBadges?.filter(b => b.is_featured).length || 0;
  if (!isFeatured && currentFeaturedCount >= 4) {
    limitEl.classList.remove('hidden');
  } else {
    limitEl.classList.add('hidden');
  }

  // Handle Feature/Unfeature action (clone to strip old event listeners)
  const newFeatureBtn = featureBtn.cloneNode(true);
  featureBtn.parentNode.replaceChild(newFeatureBtn, featureBtn);

  newFeatureBtn.addEventListener('click', async () => {
    if (!isEarned) return;

    try {
      newFeatureBtn.disabled = true;
      newFeatureBtn.textContent = isFeatured ? 'Removing...' : 'Featuring...';

      // Re-fetch live featured badge count at action time (#25)
      if (!isFeatured) {
        const { count: liveCount, error: countError } = await supabase
          .from('badges')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', userId)
          .eq('is_featured', true);

        if (countError) throw countError;
        if ((liveCount || 0) >= 4) {
          alert('You can only showcase up to 4 badges on your profile.');
          newFeatureBtn.disabled = false;
          newFeatureBtn.textContent = 'Feature on Profile';
          return;
        }
      }

      const { error } = await supabase
        .from('badges')
        .update({ is_featured: !isFeatured })
        .eq('user_id', userId)
        .eq('type', badge.type);

      if (error) throw error;

      // Close modal and reload
      modal.classList.add('hidden');
      await loadRewardsData();
    } catch (e) {
      console.error('Error toggling featured status:', e);
      alert('Failed to update featured status.');
      newFeatureBtn.disabled = false;
    }
  });

  // Open modal
  modal.classList.remove('hidden');
}

function setupModalCloseListeners() {
  const closeBtn = document.getElementById('close-modal-btn');
  const modal = document.getElementById('badge-detail-modal');
  if (closeBtn && modal && !closeBtn.hasAttribute('data-listener-bound')) {
    closeBtn.addEventListener('click', () => {
      modal.classList.add('hidden');
    });
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.add('hidden');
      }
    });
    closeBtn.setAttribute('data-listener-bound', 'true');
  }
}

// Exported single source of truth for badge icons (#74)
export function getBadgeIconByType(type) {
  const badge = ALL_BADGES.find(b => b.type === type);
  return badge?.icon ?? '🏆';
}

// DST-safe consecutive day checker using YYYY-MM-DD strings anchored at local noon (#54)
function hasConsecutiveDays(sortedDateStringsDesc, count) {
  if (!sortedDateStringsDesc || sortedDateStringsDesc.length < count) return false;
  for (let i = 0; i <= sortedDateStringsDesc.length - count; i++) {
    let consecutive = true;
    for (let j = 0; j < count - 1; j++) {
      const a = new Date(sortedDateStringsDesc[i + j] + 'T12:00:00');
      const b = new Date(sortedDateStringsDesc[i + j + 1] + 'T12:00:00');
      const diffDays = (a - b) / (1000 * 60 * 60 * 24);
      if (Math.round(diffDays) !== 1) {
        consecutive = false;
        break;
      }
    }
    if (consecutive) return true;
  }
  return false;
}

function toLocalDateStr(dateInput) {
  const d = new Date(dateInput);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Load rewards statistics from Supabase (#23, #24)
async function loadRewardsStats(userId) {
  try {
    const [
      { count: moodCount },
      { data: focusSessions },
      { count: studyCount }
    ] = await Promise.all([
      supabase.from('moods').select('*', { count: 'exact', head: true }).eq('user_id', userId),
      supabase.from('focus_sessions').select('start_time').eq('user_id', userId).eq('completed', true).order('start_time', { ascending: false }),
      supabase.from('study_materials').select('*', { count: 'exact', head: true }).eq('uploader_id', userId).eq('status', 'approved')
    ]);

    const focusCount = focusSessions?.length || 0;
    const currentStreak = calculateStreak(focusSessions || []);

    const statsContainer = document.getElementById('rewards-stats');
    if (statsContainer) {
      statsContainer.innerHTML = `
        <div class="relative group cursor-default">
            <div class="absolute -inset-2 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
            <div class="text-xs text-secondary uppercase tracking-[0.2em]">Day Streak</div>
            <div class="text-4xl font-black text-primary">${currentStreak}</div>
        </div>
        <div class="relative group cursor-default">
            <div class="absolute -inset-2 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
            <div class="text-xs text-secondary uppercase tracking-[0.2em]">Focus Sessions</div>
            <div class="text-4xl font-black text-primary">${focusCount}</div>
        </div>
        <div class="relative group cursor-default">
            <div class="absolute -inset-2 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
            <div class="text-xs text-secondary uppercase tracking-[0.2em]">Moods Logged</div>
            <div class="text-4xl font-black text-primary">${moodCount || 0}</div>
        </div>
        <div class="relative group cursor-default">
            <div class="absolute -inset-2 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
            <div class="text-xs text-secondary uppercase tracking-[0.2em]">Contributions</div>
            <div class="text-4xl font-black text-primary">${studyCount || 0}</div>
        </div>
      `;
    }

  } catch (error) {
    console.error('Error loading rewards stats:', error);
  }
}

// Persist badges strictly through the server-verified award-badge Edge Function (R3)
async function persistBadges(badgeObjects) {
  if (!badgeObjects || badgeObjects.length === 0) return [];
  const badgeTypes = [...new Set(badgeObjects.map(b => b.type))];

  const { data, error } = await supabase.functions.invoke('award-badge', {
    body: { badgeTypes }
  });
  if (error) throw error;
  if (!data?.success) {
    throw new Error(data?.error || 'Server rejected badge award request.');
  }
  return Array.isArray(data.awarded) ? data.awarded : [];
}

const inFlightBadgeChecks = new Map();
const earnedBadgeCache = new Map(); // userId -> Set<string>

// Check and award new badges in Supabase (#82 parallel fetch, #30 subject sessions, #54 DST-safe)
export async function checkAndAwardBadges(userId) {
  if (!userId) return;
  if (inFlightBadgeChecks.has(userId)) {
    return inFlightBadgeChecks.get(userId);
  }

  const run = _runCheckAndAwardBadges(userId).finally(() => {
    inFlightBadgeChecks.delete(userId);
  });
  inFlightBadgeChecks.set(userId, run);
  return run;
}

async function _runCheckAndAwardBadges(userId) {
  try {
    const [
      { data: currentBadges, error: badgeError },
      { count: moodCount },
      focusRes,
      { data: rewards },
      { count: uploadCount },
      { data: uploads },
      { data: profile },
      { count: feedbackCount }
    ] = await Promise.all([
      supabase.from('badges').select('type').eq('user_id', userId),
      supabase.from('moods').select('*', { count: 'exact', head: true }).eq('user_id', userId),
      supabase.from('focus_sessions').select('start_time, duration_minutes, completed, subject').eq('user_id', userId).eq('completed', true),
      supabase.from('rewards').select('total_points, avatar_level').eq('user_id', userId).maybeSingle(),
      supabase.from('study_materials').select('*', { count: 'exact', head: true }).eq('uploader_id', userId).eq('status', 'approved'),
      supabase.from('study_materials').select('subject').eq('uploader_id', userId).eq('status', 'approved'),
      supabase.from('profiles').select('photo_url').eq('id', userId).maybeSingle(),
      supabase.from('feedback').select('*', { count: 'exact', head: true }).eq('user_id', userId)
    ]);

    if (badgeError) throw badgeError;

    // Fallback if focus_sessions.subject column hasn't been migrated yet
    let focusSessions = focusRes?.data;
    if (focusRes?.error) {
      const fallbackRes = await supabase
        .from('focus_sessions')
        .select('start_time, duration_minutes, completed')
        .eq('user_id', userId)
        .eq('completed', true);
      focusSessions = fallbackRes.data;
    }

    const initialEarnedTypes = new Set((currentBadges || []).map(b => b.type));
    earnedBadgeCache.set(userId, new Set(initialEarnedTypes));
    const earnedTypes = new Set(initialEarnedTypes);
    const newBadges = [];

    const focusCount = focusSessions?.length || 0;
    const totalFocusMinutes = focusSessions?.reduce((acc, s) => acc + (s.duration_minutes || 0), 0) || 0;
    const totalPoints = rewards?.total_points || 0;
    const avatarLevel = rewards?.avatar_level || 1;
    const profilePhotoUrl = profile?.photo_url || '';

    const streak = calculateStreak(focusSessions);
    const hours = focusSessions?.map(s => new Date(s.start_time).getHours()) || [];
    const earlyBirdCount = hours.filter(h => h < 7).length;
    const nightOwlCount = hours.filter(h => h >= 23).length;

    // Badge conditions helper (notification deferred until server confirms insert)
    const addBadge = (type) => {
      if (!earnedTypes.has(type)) {
        const badgeMeta = ALL_BADGES.find(b => b.type === type);
        if (badgeMeta) {
          earnedTypes.add(type);
          newBadges.push({
            user_id: userId,
            type: type,
            name: badgeMeta.name,
            description: badgeMeta.description
          });
        }
      }
    };

    // 1. Core / First Steps
    if (moodCount > 0) addBadge('first_mood');
    if (focusCount >= 1) addBadge('focus_1');
    if (focusCount >= 5) addBadge('focus_5');
    if (focusCount >= 10) addBadge('focus_10');
    if (focusCount >= 25) addBadge('focus_25');
    if (focusCount >= 50) addBadge('focus_50');
    if (focusCount >= 100) addBadge('focus_100');
    if (focusCount >= 200) addBadge('focus_200');
    if (focusCount >= 500) addBadge('focus_500');

    // 2. Session Duration / Marathons
    if (focusSessions?.some(s => s.duration_minutes >= 15)) addBadge('marathon_15m');
    if (focusSessions?.some(s => s.duration_minutes >= 30)) addBadge('marathon_30m');
    if (focusSessions?.some(s => s.duration_minutes >= 45)) addBadge('marathon_45m');
    if (focusSessions?.some(s => s.duration_minutes >= 60)) addBadge('marathon_1h');
    if (focusSessions?.some(s => s.duration_minutes >= 120)) addBadge('marathon_2h');
    if (totalFocusMinutes >= 300) addBadge('marathon_5h');
    if (totalFocusMinutes >= 600) { addBadge('marathon_10h'); addBadge('marathoner'); }
    if (totalFocusMinutes >= 1440) addBadge('marathon_24h');
    if (totalFocusMinutes >= 3000) addBadge('marathon_50h');
    if (totalFocusMinutes >= 6000) addBadge('marathon_100h');

    // 3. Streak Milestones
    if (streak >= 3) addBadge('streak_3');
    if (streak >= 5) addBadge('streak_5');
    if (streak >= 7) addBadge('streak_7');
    if (streak >= 14) addBadge('streak_14');
    if (streak >= 30) addBadge('streak_30');
    if (streak >= 60) addBadge('streak_60');
    if (streak >= 90) addBadge('streak_90');
    if (streak >= 100) addBadge('streak_100');
    if (streak >= 365) addBadge('streak_365');

    // 4. Points & Levels
    if (totalPoints >= 100) addBadge('point_100');
    if (totalPoints >= 500) addBadge('point_500');
    if (totalPoints >= 1000) addBadge('point_1k');
    if (totalPoints >= 2000) addBadge('point_2k');
    if (totalPoints >= 5000) addBadge('point_5k');
    if (totalPoints >= 10000) addBadge('point_10k');
    if (avatarLevel >= 2) addBadge('level_2');
    if (avatarLevel >= 3) addBadge('level_3');
    if (avatarLevel >= 4) addBadge('level_4');
    if (avatarLevel >= 5) addBadge('level_5');
    if (avatarLevel >= 6) addBadge('level_6');
    if (avatarLevel >= 7) addBadge('level_7');

    // 5. Mood & Mindfulness
    if (moodCount >= 5) addBadge('mood_5');
    if (moodCount >= 25) addBadge('mood_25');
    if (moodCount >= 50) addBadge('mood_50');
    if (moodCount >= 100) addBadge('mood_100');
    if (moodCount >= 200) addBadge('mood_200');
    if (moodCount >= 10 && focusCount >= 10) addBadge('zen_10');
    if (moodCount >= 30 && focusCount >= 30) addBadge('zen_30');

    // 6. Contributions & Library
    if (uploadCount >= 1) addBadge('contributor');
    if (uploadCount >= 3) addBadge('contrib_3');
    if (uploadCount >= 5) addBadge('contrib_5');
    if (uploadCount >= 10) addBadge('contrib_10');
    if (uploadCount >= 25) addBadge('contrib_25');

    // 7. Time of Day
    if (earlyBirdCount >= 1) addBadge('early_bird');
    if (earlyBirdCount >= 5) addBadge('early_bird_5');
    if (nightOwlCount >= 1) addBadge('night_owl');
    if (nightOwlCount >= 5) addBadge('night_owl_5');
    if (focusSessions?.some(s => new Date(s.start_time).getHours() === 12)) addBadge('noon_focus');
    if (focusSessions?.some(s => { const h = new Date(s.start_time).getHours(); return h >= 13 && h < 16; })) addBadge('afternoon_boost');
    if (focusSessions?.some(s => { const h = new Date(s.start_time).getHours(); return h >= 18 && h < 21; })) addBadge('evening_chill');
    if (focusSessions?.filter(s => new Date(s.start_time).getHours() < 9).reduce((acc, s) => acc + s.duration_minutes, 0) >= 120) addBadge('morning_grind');
    if (focusSessions?.filter(s => new Date(s.start_time).getHours() >= 22).reduce((acc, s) => acc + s.duration_minutes, 0) >= 120) addBadge('night_work');

    const holidays = [
      { m: 0, d: 1 },  // Jan 1
      { m: 6, d: 4 },  // Jul 4
      { m: 9, d: 31 }, // Oct 31
      { m: 11, d: 25 } // Dec 25
    ];
    const onHoliday = focusSessions?.some(s => {
      const d = new Date(s.start_time);
      return holidays.some(h => d.getMonth() === h.m && d.getDate() === h.d);
    });
    if (onHoliday) addBadge('holiday_sync');

    const sortedDateStringsDesc = [...new Set(
      (focusSessions || []).map(s => toLocalDateStr(s.start_time))
    )].sort((a, b) => b.localeCompare(a));

    if (hasConsecutiveDays(sortedDateStringsDesc, 7)) addBadge('perfect_week');
    if (hasConsecutiveDays(sortedDateStringsDesc, 30)) addBadge('perfect_month');

    const sessionsByDay = {};
    focusSessions?.forEach(s => {
      if (s.duration_minutes === 25) {
        const dayStr = new Date(s.start_time).toDateString();
        sessionsByDay[dayStr] = (sessionsByDay[dayStr] || 0) + 1;
      }
    });
    const hasPomodoroQuad = Object.values(sessionsByDay).some(count => count >= 4);
    if (hasPomodoroQuad) addBadge('pomodoro_quad');

    const days = focusSessions?.map(s => new Date(s.start_time).getDay()) || [];
    if (days.includes(0)) addBadge('weekly_warrior');
    if (days.includes(6) && days.includes(0)) addBadge('weekend_warrior');
    if (focusSessions?.filter(s => { const day = new Date(s.start_time).getDay(); return day === 0 || day === 6; }).reduce((acc, s) => acc + s.duration_minutes, 0) >= 100) addBadge('weekend_grind');

    // 8. Subject Specializations — verify completed focus sessions per subject (#30)
    const countSubjectSessions = (keywords) =>
      (focusSessions || []).filter(s => {
        const sub = (s.subject || '').toLowerCase();
        return keywords.some(kw => sub.includes(kw));
      }).length;

    if (countSubjectSessions(['math']) >= 10) addBadge('subj_math');
    if (countSubjectSessions(['phys']) >= 10) addBadge('subj_phys');
    if (countSubjectSessions(['chem']) >= 10) addBadge('subj_chem');
    if (countSubjectSessions(['bio', 'botan', 'zool']) >= 10) addBadge('subj_bio');
    if (countSubjectSessions(['hist']) >= 10) addBadge('subj_hist');
    if (countSubjectSessions(['geo']) >= 10) addBadge('subj_geo');
    if (countSubjectSessions(['econ']) >= 10) addBadge('subj_econ');
    if (countSubjectSessions(['eng']) >= 10) addBadge('subj_eng');
    if (countSubjectSessions(['comp', 'inform']) >= 10) addBadge('subj_comp');
    if (countSubjectSessions(['socio']) >= 10) addBadge('subj_socio');
    if (countSubjectSessions(['psych']) >= 10) addBadge('subj_psych');

    // 9. Feedback & Avatar Custom
    if (feedbackCount >= 1) addBadge('feedback_give');
    if (profilePhotoUrl !== null && profilePhotoUrl !== '') addBadge('avatar_custom');

    // 10. Hybrid & Fun / Focus Modes (Fallback logic: unlocked via trigger or simple milestones)
    if (focusSessions?.some(s => s.duration_minutes >= 90)) addBadge('mega_session');
    if (focusSessions?.some(s => s.duration_minutes === 25)) addBadge('pomodoro_classic');
    if (focusSessions?.some(s => s.duration_minutes === 15)) addBadge('speed_run');

    // 11. Completionists (Earned based on how many OTHER badges user has unlocked)
    const totalUnlockedCount = earnedTypes.size + newBadges.length;
    if (totalUnlockedCount >= 25) addBadge('completionist');
    if (totalUnlockedCount >= 50) addBadge('grand_completionist');
    if (totalUnlockedCount >= 75) addBadge('ultimate_completionist');
    if (totalUnlockedCount >= 100) addBadge('omega_badge');

    // Award new badges via Edge Function and notify ONLY for newly inserted DB badges
    if (newBadges.length > 0) {
      const awardedTypes = await persistBadges(newBadges);
      const cachedSet = earnedBadgeCache.get(userId) || new Set();
      let anyNew = false;

      awardedTypes.forEach(type => {
        cachedSet.add(type);
        if (!initialEarnedTypes.has(type)) {
          anyNew = true;
          const badgeMeta = ALL_BADGES.find(b => b.type === type);
          if (badgeMeta) showBadgeNotification(badgeMeta);
        }
      });

      earnedBadgeCache.set(userId, cachedSet);
      if (anyNew && window.location.pathname.includes('rewards.html')) {
        loadRewardsData();
      }
    }

  } catch (error) {
    console.error('Error checking badges:', error);
  }
}

// Award a badge directly from authenticated module calls (R3: no global custom event or window exposure)
export async function awardBadgeDirect(userId, type) {
  if (!userId || !type) return;
  try {
    const cachedSet = earnedBadgeCache.get(userId);
    if (cachedSet?.has(type)) return;

    const { data: currentBadges, error: checkError } = await supabase
      .from('badges')
      .select('type')
      .eq('user_id', userId)
      .eq('type', type);

    if (checkError) throw checkError;

    if (currentBadges && currentBadges.length > 0) {
      const nextSet = cachedSet || new Set();
      nextSet.add(type);
      earnedBadgeCache.set(userId, nextSet);
      return;
    }

    const badgeMeta = ALL_BADGES.find(b => b.type === type);
    if (!badgeMeta) return;

    const awardedTypes = await persistBadges([{
      user_id: userId,
      type: type,
      name: badgeMeta.name,
      description: badgeMeta.description
    }]);

    const nextSet = cachedSet || new Set();
    awardedTypes.forEach(t => nextSet.add(t));
    earnedBadgeCache.set(userId, nextSet);

    if (awardedTypes.includes(type)) {
      showBadgeNotification(badgeMeta);
      if (window.location.pathname.includes('rewards.html')) {
        loadRewardsData();
      }
    }
  } catch (e) {
    console.error('Error awarding badge direct:', e);
  }
}

// Calculate unbroken consecutive focus streak starting from today or yesterday (#10)
export function calculateStreak(sessions) {
  if (!sessions || sessions.length === 0) return 0;

  const uniqueDates = [...new Set(
    sessions.map(s => {
      const d = new Date(s.start_time);
      return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    })
  )].sort((a, b) => b - a);

  const ONE_DAY = 24 * 60 * 60 * 1000;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

  if (uniqueDates[0] < todayUtc - ONE_DAY) return 0;

  let streak = 0;
  let expected = uniqueDates[0];

  for (const dateMs of uniqueDates) {
    if (dateMs === expected) {
      streak++;
      expected -= ONE_DAY;
    } else {
      break;
    }
  }

  return streak;
}

// Synthesized Web Audio API chime — zero external audio requests (#80)
function playBadgeChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.08;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.36);
    });
  } catch {
    // Ignore audio context errors when autoplay is blocked
  }
}

// Queued Badge Earned Notification (#81)
const badgeNotificationQueue = [];
const notifiedBadgeTypes = new Set();
let isBadgeNotifying = false;

function showBadgeNotification(badge) {
  if (!badge?.type || notifiedBadgeTypes.has(badge.type)) return;
  notifiedBadgeTypes.add(badge.type);
  badgeNotificationQueue.push(badge);
  if (!isBadgeNotifying) processNextBadgeNotification();
}

function processNextBadgeNotification() {
  if (badgeNotificationQueue.length === 0) {
    isBadgeNotifying = false;
    return;
  }

  isBadgeNotifying = true;
  const badge = badgeNotificationQueue.shift();

  const container = document.createElement('div');
  container.className = 'fixed inset-0 flex items-center justify-center z-[9999] pointer-events-none p-4';

  const notification = document.createElement('div');
  notification.className = 'bg-black border-2 border-accent p-8 max-w-sm w-full shadow-[0_0_50px_rgba(249,115,22,0.3)] transform scale-0 transition-transform duration-500 pointer-events-auto text-center relative overflow-hidden';

  const bgEffect = document.createElement('div');
  bgEffect.className = 'absolute inset-0 bg-gradient-to-b from-accent/10 to-transparent opacity-50';

  const content = document.createElement('div');
  content.className = 'relative z-10';
  content.innerHTML = `
    <div class="text-6xl mb-4 animate-bounce">${escapeHtml(badge.icon)}</div>
    <div class="text-[10px] uppercase font-black tracking-[0.4em] text-accent mb-2">New Achievement Unlocked</div>
    <h2 class="text-3xl font-black text-primary leading-tight mb-2 uppercase">${escapeHtml(badge.name)}</h2>
    <p class="text-secondary text-sm mb-6">${escapeHtml(badge.description)}</p>
    <button type="button" class="w-full bg-accent text-white font-black py-3 uppercase tracking-widest hover:bg-white hover:text-black transition-colors">Acknowledge</button>
  `;

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    clearTimeout(autoTimer);
    container.remove();
    processNextBadgeNotification();
  };

  content.querySelector('button').addEventListener('click', dismiss);
  const autoTimer = setTimeout(dismiss, 5000);

  notification.appendChild(bgEffect);
  notification.appendChild(content);
  container.appendChild(notification);
  document.body.appendChild(container);

  requestAnimationFrame(() => {
    notification.classList.remove('scale-0');
    notification.classList.add('scale-100');
  });

  playBadgeChime();
}

/**
 * Update rewards points and recalculate level in Supabase (#15, #99).
 * @param {string} userId - Target user UUID
 * @param {number} xpAmount - Numeric XP amount to add (positive integer)
 * @returns {Promise<{ success: boolean, pointsAdded?: number, totalPoints?: number, level?: number, message?: string, error?: string }>}
 */
export async function updateRewards(userId, xpAmount, activityType = null) {
  try {
    const numericXp = Math.round(Number(xpAmount));
    if (!Number.isFinite(numericXp) || numericXp <= 0) {
      console.warn('Invalid XP amount passed to updateRewards:', xpAmount);
      return { success: false, message: 'Invalid XP amount' };
    }

    const ALLOWED_ACTIVITY_TYPES = new Set([
      'mood', 'feedback', 'focus', 'focus_15', 'focus_25', 'focus_30', 'focus_45', 'focus_60', 'approval'
    ]);
    const resolvedActivity = (typeof activityType === 'string' && ALLOWED_ACTIVITY_TYPES.has(activityType))
      ? activityType
      : String(numericXp);

    const { data, error } = await supabase.rpc('add_points', {
      activity_type: resolvedActivity
    });

    if (error) throw error;

    if (data && !data.success) {
      console.warn('Point addition rejected:', data.message);
      return { success: false, message: data.message };
    }

    await checkAndAwardBadges(userId);

    if (window.location.pathname.includes('rewards.html')) {
      loadRewardsData();
    }

    return { success: true, pointsAdded: data.points_added, totalPoints: data.total_points, level: data.level };

  } catch (error) {
    console.error('Error updating rewards:', error);
    return { success: false, error: error.message };
  }
}
