import { supabase } from '/js/supabase.js';
import { checkRateLimit, checkServerRateLimit } from '/js/rate-limiter.js';
import { validate, validateFile, firstError, getFriendlyErrorMessage } from '/js/input-validator.js';
import { getBadgeIconByType } from '/js/rewards.js';
import { escapeHtml, isSafeProfilePhotoUrl, normalizeClassGrade } from '/js/utils.js';

let profileFormDirty = false; // Track unsaved edits (#100)

function isSafeImageUrl(url) {
  return isSafeProfilePhotoUrl(url);
}

// Track form dirty state so background token refreshes don't wipe unsaved edits (#100)
function bindDirtyTracking() {
  document.querySelectorAll('#profile-form input, #profile-form select').forEach(el => {
    if (!el.hasAttribute('data-dirty-bound')) {
      el.addEventListener('input', () => { profileFormDirty = true; });
      el.addEventListener('change', () => { profileFormDirty = true; });
      el.setAttribute('data-dirty-bound', 'true');
    }
  });
}

async function loadProfile() {
  if (profileFormDirty) {
    console.info('Profile form has unsaved changes — skipping reload.');
    return;
  }

  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;

  if (!user) {
    console.warn('User not logged in for profile load');
    return;
  }

  try {
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        console.info('No profile found — showing new user setup.');
        const msgBox = document.getElementById('message');
        if (msgBox) {
          msgBox.textContent = 'Welcome! Please complete your profile to get started.';
          msgBox.classList.remove('hidden');
        }
        return;
      }
      throw error;
    }

    if (!profile) return;

    document.getElementById('username').value = profile.username || '';
    document.getElementById('firstName').value = profile.first_name || '';
    document.getElementById('lastName').value = profile.last_name || '';
    document.getElementById('age').value = profile.age || '';

    const displayUid = document.getElementById('display-uid');
    if (displayUid) displayUid.textContent = profile.uid || '------';

    // Username real-time check
    const usernameInput = document.getElementById('username');
    const validationMsg = document.getElementById('username-validation-msg');
    if (usernameInput && validationMsg && !usernameInput.hasAttribute('data-check-bound')) {
      usernameInput.addEventListener('input', async () => {
        const val = usernameInput.value.trim();
        if (val === (profile.username || '')) {
          validationMsg.classList.add('hidden');
          return;
        }
        if (val.length < 3) {
          validationMsg.textContent = 'Too short';
          validationMsg.className = 'absolute bottom-[-20px] left-0 text-[9px] uppercase tracking-wider text-red-500';
          validationMsg.classList.remove('hidden');
          return;
        }
        if (!/^[a-zA-Z0-9_]{3,20}$/.test(val)) {
          validationMsg.textContent = 'Invalid format';
          validationMsg.className = 'absolute bottom-[-20px] left-0 text-[9px] uppercase tracking-wider text-red-500';
          validationMsg.classList.remove('hidden');
          return;
        }

        const { data } = await supabase
          .from('profiles')
          .select('id')
          .eq('username', val)
          .neq('id', user.id)
          .maybeSingle();

        if (data) {
          validationMsg.textContent = 'Already taken';
          validationMsg.className = 'absolute bottom-[-20px] left-0 text-[9px] uppercase tracking-wider text-red-500';
        } else {
          validationMsg.textContent = 'Available';
          validationMsg.className = 'absolute bottom-[-20px] left-0 text-[9px] uppercase tracking-wider text-green-500';
        }
        validationMsg.classList.remove('hidden');
      });
      usernameInput.setAttribute('data-check-bound', 'true');
    }

    // Normalize classGrade via shared canonical helper (#86, #87)
    document.getElementById('classGrade').value = normalizeClassGrade(profile.class_grade || '');
    document.getElementById('role').value = profile.role || 'Student';
    document.getElementById('photoUrl').value = profile.photo_url || '';

    // Set profile photo preview src — only if URL passes Supabase origin check (#4)
    const photoPreview = document.getElementById('profile-photo-preview');
    const placeholderText = document.getElementById('photo-placeholder-text');
    if (isSafeImageUrl(profile.photo_url)) {
      photoPreview.src = profile.photo_url;
      if (placeholderText) placeholderText.style.display = 'none';
    } else {
      photoPreview.src = '';
      if (placeholderText) placeholderText.style.display = 'block';
    }

    // Update display text elements
    const displayName = document.getElementById('display-name');
    const displayRole = document.getElementById('display-role');
    if (displayName) displayName.textContent = `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || 'Welcome!';
    if (displayRole) displayRole.textContent = profile.role || 'Student';

    // Wire up security protocol button
    const secBtn = document.getElementById('security-protocol-btn');
    if (secBtn && !secBtn.hasAttribute('data-listener-bound')) {
      secBtn.addEventListener('click', () => {
        alert(`NEURAL_PRIVACY_PROTOCOL:
1. All telemetry logs are encrypted end-to-end.
2. Focus session data is verified using biological consensus.
3. No credentials or personal variables are sold or exposed.
4. Security key rotation protocol is active.

System privacy policy successfully audited.`);
        import('/js/rewards.js').then(({ awardBadgeDirect }) => {
          awardBadgeDirect(user.id, 'privacy_lock');
        }).catch(e => console.log(e));
      });
      secBtn.setAttribute('data-listener-bound', 'true');
    }
  } catch (error) {
    console.error('Error loading profile:', error);
  }
}

async function saveProfile() {
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;

  if (!user) {
    alert('User not logged in');
    return;
  }

  // Rate limit check (client UX + authoritative server check) (#50)
  const rlCheck = checkRateLimit('AUTHENTICATED', user.id, true);
  if (!rlCheck.allowed) {
    alert(rlCheck.message);
    return;
  }

  const srvCheck = await checkServerRateLimit('authenticated', user.id);
  if (!srvCheck.allowed) {
    alert(srvCheck.message);
    return;
  }

  const username = document.getElementById('username').value.trim();
  const firstName = document.getElementById('firstName').value;
  const lastName = document.getElementById('lastName').value;
  const age = document.getElementById('age').value;
  const classGrade = normalizeClassGrade(document.getElementById('classGrade').value);
  const photoUrl = document.getElementById('photoUrl').value.trim();

  // Secondary domain check for photoUrl (#60)
  if (photoUrl && !isSafeImageUrl(photoUrl)) {
    const messageBox = document.getElementById('message');
    if (messageBox) {
      messageBox.textContent = 'Photo URL must be a valid HTTPS Supabase storage or Google profile photo URL.';
      messageBox.classList.remove('hidden');
      setTimeout(() => messageBox.classList.add('hidden'), 5000);
    }
    return;
  }

  // Strict schema validation (#1: role is server-managed, never submitted by client)
  const vResult = validate('PROFILE', { username, firstName, lastName, age, classGrade, photoUrl });
  if (!vResult.valid) {
    const messageBox = document.getElementById('message');
    if (messageBox) {
      messageBox.textContent = firstError(vResult);
      messageBox.classList.remove('hidden');
      setTimeout(() => messageBox.classList.add('hidden'), 5000);
    }
    return;
  }

  // Check if username is taken (only if provided)
  if (username) {
    try {
      const { data: existingUser, error: checkError } = await supabase
        .from('profiles')
        .select('id')
        .eq('username', username)
        .neq('id', user.id)
        .maybeSingle();

      if (checkError) throw checkError;

      if (existingUser) {
        alert('This username is already taken. Please choose another one.');
        return;
      }
    } catch (err) {
      console.error('Username check error:', err);
      alert(getFriendlyErrorMessage(err, 'Failed to verify username uniqueness.'));
      return;
    }
  }

  try {
    const { error } = await supabase
      .from('profiles')
      .upsert({
        id: user.id,
        username: username || null,
        first_name: firstName,
        last_name: lastName,
        age: parseInt(age, 10) || null,
        class_grade: classGrade,
        photo_url: photoUrl,
        email: user.email,
        updated_at: new Date().toISOString()
      });

    if (error) throw error;

    profileFormDirty = false; // Reset dirty state after save (#100)

    // Evaluate badges (for avatar_custom)
    import('/js/rewards.js').then(({ checkAndAwardBadges }) => {
      checkAndAwardBadges(user.id);
    }).catch(e => console.log(e));

    // Update display names visually without reload
    const displayName = document.getElementById('display-name');
    const displayRole = document.getElementById('display-role');
    if (displayName) displayName.textContent = `${firstName} ${lastName}`.trim() || 'Welcome!';
    if (displayRole) displayRole.textContent = document.getElementById('role')?.value || 'Student';

    const messageBox = document.getElementById('message');
    if (messageBox) {
      messageBox.textContent = 'Profile saved successfully.';
      messageBox.classList.remove('hidden');
      setTimeout(() => messageBox.classList.add('hidden'), 3000);
    }
  } catch (error) {
    console.error('Save profile error:', error);
    alert(getFriendlyErrorMessage(error, 'Error saving profile.'));
  }
}

/**
 * Handle Profile Photo Upload to Supabase Storage
 * Cleans up any previous profile photo file and uses a consistent path (#20).
 */
async function uploadProfilePhoto(file) {
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;

  if (!user || !file) return;

  // Rate limit check (#50)
  const rlCheck = checkRateLimit('AUTHENTICATED', user.id, true);
  if (!rlCheck.allowed) {
    alert(rlCheck.message);
    return;
  }

  const srvCheck = await checkServerRateLimit('upload', user.id);
  if (!srvCheck.allowed) {
    alert(srvCheck.message);
    return;
  }

  // Validate file
  const fileCheck = validateFile(file, {
    allowedTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
    maxSizeBytes: 5 * 1024 * 1024 // 5MB limit
  });
  if (!fileCheck.valid) {
    alert(fileCheck.error);
    return;
  }

  const messageBox = document.getElementById('message');
  if (messageBox) {
    messageBox.textContent = 'Uploading connection established...';
    messageBox.classList.remove('hidden');
  }

  try {
    // 1. Delete previous profile photo if stored in our bucket (#20)
    const { data: currentProfile } = await supabase
      .from('profiles')
      .select('photo_url')
      .eq('id', user.id)
      .maybeSingle();

    if (currentProfile?.photo_url) {
      try {
        const url = new URL(currentProfile.photo_url);
        const marker = '/profile-photos/';
        const idx = url.pathname.indexOf(marker);
        if (idx !== -1) {
          const oldFilePath = decodeURIComponent(url.pathname.substring(idx + marker.length));
          if (oldFilePath && oldFilePath !== `${user.id}/avatar.jpg`) {
            await supabase.storage.from('profile-photos').remove([oldFilePath]);
          }
        }
      } catch (e) {
        console.warn('Could not delete old photo:', e);
      }
    }

    // 2. Use deterministic filename with upsert: true so only 1 file exists per user (#20)
    const fileName = `${user.id}/avatar.jpg`;

    const { error: uploadError } = await supabase.storage
      .from('profile-photos')
      .upload(fileName, file, {
        cacheControl: '3600',
        upsert: true
      });

    if (uploadError) throw uploadError;

    // 3. Get Public URL
    const { data: { publicUrl } } = supabase.storage
      .from('profile-photos')
      .getPublicUrl(fileName);

    const cacheBustedUrl = `${publicUrl}?v=${Date.now()}`;

    // 4. Update UI Preview
    document.getElementById('photoUrl').value = cacheBustedUrl;
    profileFormDirty = true;
    if (isSafeImageUrl(cacheBustedUrl)) {
      document.getElementById('profile-photo-preview').src = cacheBustedUrl;
    }
    const placeholderText = document.getElementById('photo-placeholder-text');
    if (placeholderText) placeholderText.style.display = 'none';

    if (messageBox) {
      messageBox.textContent = 'Photo uploaded to hive. Please commit changes to save.';
    }

  } catch (error) {
    console.error('Upload error:', error);
    alert(getFriendlyErrorMessage(error, 'Failed to transmit photo.'));
  }
}

function openUploadWidget() {
  const fileInput = document.getElementById('profile-photo-input');
  if (fileInput) {
    fileInput.click();

    if (!fileInput.hasAttribute('data-initialized')) {
      fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          uploadProfilePhoto(e.target.files[0]);
        }
      });
      fileInput.setAttribute('data-initialized', 'true');
    }
  }
}

async function loadShowcase() {
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) return;

  try {
    const { data: featuredBadges, error } = await supabase
      .from('badges')
      .select('*')
      .eq('user_id', user.id)
      .eq('is_featured', true);

    if (error) throw error;

    const grid = document.getElementById('equipped-badges-grid');
    const emptyState = document.getElementById('showcase-empty-state');

    if (!grid || !emptyState) return;

    if (!featuredBadges || featuredBadges.length === 0) {
      grid.innerHTML = '';
      grid.classList.add('hidden');
      emptyState.classList.remove('hidden');
    } else {
      grid.classList.remove('hidden');
      emptyState.classList.add('hidden');
      grid.innerHTML = '';

      featuredBadges.forEach(badge => {
        const icon = getBadgeIconByType(badge.type); // Authoritative icon lookup (#45, #74)
        const badgeElement = document.createElement('div');
        badgeElement.className = 'border border-accent/50 p-6 bg-accent/5 flex items-center gap-4 relative overflow-hidden transition-all hover:bg-accent/10 hover:border-accent shadow-[0_0_15px_rgba(249,115,22,0.1)] group';
        badgeElement.innerHTML = `
          <div class="absolute inset-x-0 bottom-0 h-1 bg-accent transform origin-left scale-x-0 group-hover:scale-x-100 transition-transform duration-300"></div>
          <div class="text-4xl transition-all duration-300 scale-100 group-hover:scale-110 select-none">${escapeHtml(icon)}</div>
          <div>
            <h3 class="font-bold text-primary text-sm uppercase tracking-widest leading-tight mb-1">${escapeHtml(badge.name)}</h3>
            <p class="text-xs text-secondary opacity-80">${escapeHtml(badge.description || '')}</p>
          </div>
        `;
        grid.appendChild(badgeElement);
      });
    }
  } catch (error) {
    console.error('Error loading showcase:', error);
  }
}

// Make functions globally available for inline HTML events
window.saveProfile = saveProfile;
window.openUploadWidget = openUploadWidget;
window.uploadProfilePhoto = uploadProfilePhoto;
window.loadShowcase = loadShowcase;

// Direct initialization on module load — handles already-authenticated users (#44)
(async () => {
  bindDirtyTracking();
  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    await loadProfile();
    await loadShowcase();
  }
})();

// Auth state listener — ignores TOKEN_REFRESHED so unsaved form edits aren't overwritten (#100)
supabase.auth.onAuthStateChange((event, session) => {
  if (session && (event === 'SIGNED_IN' || event === 'USER_UPDATED')) {
    loadProfile();
    loadShowcase();
  }
});
