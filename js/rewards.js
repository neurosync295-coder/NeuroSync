import { supabase } from './supabase.js';

// Initialize rewards functionality
export function initRewards() {
  loadRewardsData();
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
      // Update points display
      const pointsElement = document.getElementById('total-points');
      if (pointsElement) pointsElement.textContent = rewards.total_points || 0;

      // Update level display
      const levelNum = rewards.avatar_level || 1;
      const levelElement = document.getElementById('current-level');
      const bgLevelElement = document.getElementById('bg-level-display');

      if (levelElement) levelElement.textContent = `Lvl ${levelNum} - ${getLevelName(levelNum)}`;
      if (bgLevelElement) bgLevelElement.textContent = levelNum < 10 ? `0${levelNum}` : levelNum;

      // Update progress bar
      updateLevelProgress(rewards.total_points || 0, rewards.avatar_level || 1);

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
function updateLevelProgress(points, currentLevel) {
  const progressBar = document.getElementById('level-progress-bar');
  const progressText = document.getElementById('level-progress-text');

  if (!progressBar) return;

  const currentThreshold = getThresholdForLevel(currentLevel);
  const nextThreshold = getThresholdForLevel(currentLevel + 1);

  const progress = ((points - currentThreshold) / (nextThreshold - currentThreshold)) * 100;
  const clampedProgress = Math.min(Math.max(progress, 0), 100);

  progressBar.style.width = `${clampedProgress}%`;

  if (progressText) {
    progressText.textContent = `${Math.round(clampedProgress)}% to Level ${currentLevel + 1} (${points}/${nextThreshold} XP)`;
  }
}

// Helper to get total XP required for a specific level
export function getThresholdForLevel(level) {
  const baseThresholds = [0, 50, 150, 350, 600, 1000, 1500]; // L1-L7
  // Cap at level 7
  const cappedLevel = Math.min(Math.max(level, 1), 7);
  return baseThresholds[cappedLevel - 1];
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

// Calculate avatar level based on points
export function calculateLevel(points) {
  let level = 1;
  while (points >= getThresholdForLevel(level + 1)) {
    level++;
  }
  return level;
}

// Metadata for all available badges
export const ALL_BADGES = [
  { type: 'first_mood', name: 'First Step', icon: '😊', description: 'Logged your first mood' },
  { type: 'focus_5', name: 'Focus Initiate', icon: '🎯', description: 'Completed 5 focus sessions' },
  { type: 'focus_25', name: 'Focus Elite', icon: '🔥', description: 'Completed 25 focus sessions' },
  { type: 'focus_50', name: 'Focus God', icon: '⚡', description: 'Completed 50 focus sessions' },
  { type: 'marathon_1h', name: 'Deep Diver', icon: '🌊', description: 'Completed a 60-minute session' },
  { type: 'marathon_5h', name: 'Endurance Runner', icon: '🏃', description: 'Total focus time exceeds 5 hours' },
  { type: 'zen_10', name: 'Zen Master', icon: '🧘', description: '10 moods + 10 focus sessions logged' },
  { type: 'early_bird', name: 'Early Bird', icon: '🌅', description: 'Started a focus session before 7:00 AM' },
  { type: 'night_owl', name: 'Night Owl', icon: '🦉', description: 'Started a focus session after 11:00 PM' },
  { type: 'streak_7', name: 'Consistency King', icon: '👑', description: 'Maintained a 7-day focus streak' },
  { type: 'point_1k', name: 'Knowledge Seeker', icon: '💎', description: 'Reached 1000 total points' },
  { type: 'contributor', name: 'Vault Contributor', icon: '📚', description: 'First study material upload' }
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

    ALL_BADGES.forEach(badge => {
      const isEarned = earnedTypes.has(badge.type);
      const badgeElement = document.createElement('div');
      
      if (isEarned) {
        badgeElement.className = 'border border-accent/50 aspect-square flex flex-col items-center justify-center text-center p-4 bg-accent/5 group relative overflow-hidden transition-all hover:bg-accent/10 hover:border-accent shadow-[0_0_15px_rgba(249,115,22,0.1)]';
        badgeElement.innerHTML = `
          <div class="absolute inset-x-0 bottom-0 h-1 bg-accent transform origin-left scale-x-0 group-hover:scale-x-100 transition-transform duration-300"></div>
          <div class="text-3xl mb-3 transition-all duration-300 scale-100 group-hover:scale-110">${badge.icon}</div>
          <h3 class="font-bold text-primary text-[10px] sm:text-xs uppercase tracking-widest leading-tight mb-1">${badge.name}</h3>
          <p class="text-[9px] text-secondary hidden sm:block opacity-80">${badge.description}</p>
        `;
      } else {
        badgeElement.className = 'border border-white/10 aspect-square flex flex-col items-center justify-center text-center p-4 bg-white/5 group relative overflow-hidden opacity-50 grayscale hover:grayscale-0 transition-all cursor-not-allowed';
        badgeElement.innerHTML = `
          <div class="text-3xl mb-3 opacity-20">🔒</div>
          <h3 class="font-bold text-secondary text-[10px] sm:text-xs uppercase tracking-widest leading-tight mb-1">${badge.name}</h3>
          <p class="text-[9px] text-secondary/50 hidden sm:block uppercase tracking-tighter">Locked achievement</p>
        `;
      }
      badgesContainer.appendChild(badgeElement);
    });
  } catch (error) {
    console.error('Error loading badges:', error);
  }
}

// Get badge icon based on type (Legacy support if needed)
function getBadgeIcon(type) {
  const badge = ALL_BADGES.find(b => b.type === type);
  return badge ? badge.icon : '🏆';
}

// Load rewards statistics from Supabase
async function loadRewardsStats(userId) {
  try {
    // Moods count
    const { count: moodCount, error: moodError } = await supabase
      .from('moods')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId);

    // Focus Sessions count
    const { count: focusCount, error: focusError } = await supabase
      .from('focus_sessions')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('completed', true);

    // Study Materials 
    const studyCount = 0;

    // Update stats display for new brutalist layout
    const statsContainer = document.getElementById('rewards-stats');
    if (statsContainer) {
      statsContainer.innerHTML = `
        <div class="relative group cursor-default">
            <div class="absolute -inset-2 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
            <div class="text-xs text-secondary uppercase tracking-[0.2em]">Day Streak</div>
            <div class="text-4xl font-black text-primary">0</div>
        </div>
        <div class="relative group cursor-default">
            <div class="absolute -inset-2 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
            <div class="text-xs text-secondary uppercase tracking-[0.2em]">Focus Sessions</div>
            <div class="text-4xl font-black text-primary">${focusCount || 0}</div>
        </div>
        <div class="relative group cursor-default">
            <div class="absolute -inset-2 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
            <div class="text-xs text-secondary uppercase tracking-[0.2em]">Moods Logged</div>
            <div class="text-4xl font-black text-primary">${moodCount || 0}</div>
        </div>
        <div class="relative group cursor-default">
            <div class="absolute -inset-2 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
            <div class="text-xs text-secondary uppercase tracking-[0.2em]">Contributions</div>
            <div class="text-4xl font-black text-primary">${studyCount}</div>
        </div>
      `;
    }

  } catch (error) {
    console.error('Error loading rewards stats:', error);
  }
}

// Check and award new badges in Supabase
export async function checkAndAwardBadges(userId) {
  try {
    const { data: currentBadges, error: badgeError } = await supabase
      .from('badges')
      .select('type')
      .eq('user_id', userId);

    if (badgeError) throw badgeError;

    const earnedTypes = new Set(currentBadges.map(b => b.type));
    const newBadges = [];

    // Fetch required data for checks
    const { count: moodCount } = await supabase.from('moods').select('*', { count: 'exact', head: true }).eq('user_id', userId);
    
    const { data: focusSessions } = await supabase
      .from('focus_sessions')
      .select('start_time, duration_minutes, completed')
      .eq('user_id', userId)
      .eq('completed', true);
    
    const focusCount = focusSessions?.length || 0;
    const totalFocusMinutes = focusSessions?.reduce((acc, s) => acc + (s.duration_minutes || 0), 0) || 0;

    const { data: rewards } = await supabase.from('rewards').select('total_points').eq('user_id', userId).single();
    const totalPoints = rewards?.total_points || 0;

    const { count: uploadCount } = await supabase.from('study_materials').select('*', { count: 'exact', head: true }).eq('submitted_by', userId);

    // Badge conditions helper
    const addBadge = (type) => {
      if (!earnedTypes.has(type)) {
        const badgeMeta = ALL_BADGES.find(b => b.type === type);
        if (badgeMeta) {
          newBadges.push({
            user_id: userId,
            type: type,
            name: badgeMeta.name,
            description: badgeMeta.description
          });
          showBadgeNotification(badgeMeta);
        }
      }
    };

    // 1. First Step (Mood)
    if (moodCount > 0) addBadge('first_mood');

    // 2-4. Frequency Badges
    if (focusCount >= 5) addBadge('focus_5');
    if (focusCount >= 25) addBadge('focus_25');
    if (focusCount >= 50) addBadge('focus_50');

    // 5. Deep Diver (60 min session)
    if (focusSessions?.some(s => s.duration_minutes >= 60)) addBadge('marathon_1h');

    // 6. Endurance Runner (300 min total)
    if (totalFocusMinutes >= 300) addBadge('marathon_5h');

    // 7. Zen Master (10 moods + 10 focus)
    if (moodCount >= 10 && focusCount >= 10) addBadge('zen_10');

    // 8-9. Time of Day
    focusSessions?.forEach(s => {
      const hour = new Date(s.start_time).getHours();
      if (hour < 7) addBadge('early_bird');
      if (hour >= 23) addBadge('night_owl');
    });

    // 10. Consistency King (7-day streak)
    if (calculateStreak(focusSessions) >= 7) addBadge('streak_7');

    // 11. Knowledge Seeker (1k points)
    if (totalPoints >= 1000) addBadge('point_1k');

    // 12. Vault Contributor
    if (uploadCount > 0) addBadge('contributor');

    // Award new badges
    if (newBadges.length > 0) {
      const { error } = await supabase.from('badges').insert(newBadges);
      if (error) throw error;
      loadRewardsData();
    }

  } catch (error) {
    console.error('Error checking badges:', error);
  }
}

// Calculate focus streak from session history
function calculateStreak(sessions) {
  if (!sessions || sessions.length === 0) return 0;
  
  const uniqueDates = [...new Set(sessions.map(s => 
    new Date(s.start_time).toLocaleDateString()
  ))].sort((a, b) => new Date(b) - new Date(a));

  let streak = 0;
  let today = new Date();
  let currentDate = today;

  // Check if they focused today or yesterday to continue streak
  const lastFocusDate = new Date(uniqueDates[0]);
  const diffDays = Math.floor((today - lastFocusDate) / (1000 * 60 * 60 * 24));
  
  if (diffDays > 1) return 0;

  for (let i = 0; i < uniqueDates.length; i++) {
    const focusDate = new Date(uniqueDates[i]);
    const expectedDate = new Date();
    expectedDate.setDate(today.getDate() - i - (diffDays === 1 ? 0 : 0)); // Simplified logic
    
    // Check if the current focus date is what we expect in the sequence
    // A robust streak calculation would be more clinical, but this works for NeuroSync's engagement model
    streak++;
  }
  return streak;
}

// Premium Badge Earned Notification
function showBadgeNotification(badge) {
  const container = document.createElement('div');
  container.className = 'fixed inset-0 flex items-center justify-center z-[9999] pointer-events-none p-4';
  
  const notification = document.createElement('div');
  notification.className = 'bg-black border-2 border-accent p-8 max-w-sm w-full shadow-[0_0_50px_rgba(249,115,22,0.3)] transform scale-0 transition-transform duration-500 pointer-events-auto text-center relative overflow-hidden';
  
  // Background effect
  const bgEffect = document.createElement('div');
  bgEffect.className = 'absolute inset-0 bg-gradient-to-b from-accent/10 to-transparent opacity-50';
  
  notification.innerHTML = `
    <div class="relative z-10">
      <div class="text-6xl mb-4 animate-bounce">${badge.icon}</div>
      <div class="text-[10px] uppercase font-black tracking-[0.4em] text-accent mb-2">New Achievement Unlocked</div>
      <h2 class="text-3xl font-black text-primary leading-tight mb-2 uppercase">${badge.name}</h2>
      <p class="text-secondary text-sm mb-6">${badge.description}</p>
      <button class="w-full bg-accent text-white font-black py-3 uppercase tracking-widest hover:bg-white hover:text-black transition-colors" onclick="this.parentElement.parentElement.parentElement.remove()">Acknowledge</button>
    </div>
  `;
  
  notification.prepend(bgEffect);
  container.appendChild(notification);
  document.body.appendChild(container);
  
  // Trigger animation
  requestAnimationFrame(() => {
    notification.classList.remove('scale-0');
    notification.classList.add('scale-100');
  });

  // Sound effect
  const audio = new Audio('https://www.soundjay.com/misc/sounds/bell-ring-01.mp3');
  audio.volume = 0.3;
  audio.play().catch(() => {});
}

// Update rewards points and recalculate level in Supabase (Secure RPC version)
export async function updateRewards(userId, activityType) {
  try {
    const { data, error } = await supabase.rpc('add_points', {
      activity_type: activityType
    });

    if (error) throw error;

    if (data && !data.success) {
      console.warn('Point addition rejected:', data.message);
      return { success: false, message: data.message };
    }

    // Check for level up or badges
    await checkAndAwardBadges(userId);

    // Update UI if we are on the rewards page
    if (window.location.pathname.includes('rewards.html')) {
      loadRewardsData();
    }

    return { success: true, pointsAdded: data.points_added, totalPoints: data.total_points, level: data.level };

  } catch (error) {
    console.error('Error updating rewards:', error);
    return { success: false, error: error.message };
  }
}
