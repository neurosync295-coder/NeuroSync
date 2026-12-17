// feedback.js - Handle user feedback collection
import { supabase } from './supabase.js';
import { updateRewards } from './rewards.js';
import { checkRateLimit, checkServerRateLimit } from '/js/rate-limiter.js';
import { validate, firstError } from '/js/input-validator.js';
import { escapeHtml } from './utils.js';

// Initialize feedback functionality
export function initFeedback() {
  const feedbackForm = document.getElementById('feedback-form');
  if (feedbackForm) {
    feedbackForm.addEventListener('submit', handleFeedbackSubmission);
  }
}

// Handle feedback form submission
async function handleFeedbackSubmission(event) {
  event.preventDefault();

  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;

  if (!user) {
    showNotification('Please log in to submit feedback.', 'error');
    return;
  }

  // Rate limit check (#50 autoRecord)
  const rlCheck = checkRateLimit('AUTHENTICATED', user.id, true);
  if (!rlCheck.allowed) {
    showNotification(rlCheck.message, 'error');
    return;
  }

  const srvCheck = await checkServerRateLimit('authenticated', user.id);
  if (!srvCheck.allowed) {
    showNotification(srvCheck.message, 'error');
    return;
  }

  const feedbackType = document.getElementById('feedback-type').value;
  const subject = document.getElementById('feedback-subject').value.trim();
  const message = document.getElementById('feedback-message').value.trim();
  const rating = document.getElementById('feedback-rating').value;

  // Strict schema validation
  const vResult = validate('FEEDBACK', { feedbackType, subject, message, rating });
  if (!vResult.valid) {
    showNotification(firstError(vResult), 'error');
    return;
  }

  const submitBtn = event.target.querySelector('button[type="submit"]');
  const originalBtnText = submitBtn ? submitBtn.textContent : 'Submit';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting...';
  }

  try {
    const isAnonymous = document.getElementById('anonymous')?.checked ?? false;

    // Get user profile for additional context when not anonymous (#23)
    let pData = {};
    if (!isAnonymous) {
      const { data: profileData } = await supabase
        .from('profiles')
        .select('first_name, last_name, role, class_grade')
        .eq('id', user.id)
        .single();
      pData = profileData || {};
    }

    const displayName = isAnonymous
      ? 'Anonymous'
      : (pData.first_name && pData.last_name
          ? `${pData.first_name} ${pData.last_name}`
          : user.email.split('@')[0]);

    // Submit feedback to Supabase
    const { error } = await supabase
      .from('feedback')
      .insert([
        {
          user_id: user.id,
          user_email: isAnonymous ? 'Redacted' : user.email,
          user_name: displayName,
          feedback_type: feedbackType,
          subject: subject,
          message: message,
          rating: parseInt(rating),
          user_role: isAnonymous ? 'Anonymous' : (pData.role || 'Student'),
          user_class: isAnonymous ? 'Redacted' : (pData.class_grade || 'Not specified'),
          status: 'pending'
        }
      ]);

    if (error) throw error;

    showNotification('Thank you for your feedback! We appreciate your input.', 'success');

    // Reset form
    document.getElementById('feedback-form').reset();

    // Update rewards (+1 point for feedback)
    await updateRewards(user.id, 1, 'feedback');

    // Refresh history
    loadUserFeedback();

  } catch (error) {
    console.error('Error submitting feedback:', error);
    showNotification('Failed to submit feedback. Please try again.', 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalBtnText;
    }
  }
}

// Load user's previous feedback from Supabase
export async function loadUserFeedback() {
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) return;

  try {
    const { data, error } = await supabase
      .from('feedback')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(5);

    if (error) throw error;

    const feedbackHistory = document.getElementById('feedback-history');
    if (!feedbackHistory) return;

    feedbackHistory.innerHTML = '';

    if (!data || data.length === 0) {
      feedbackHistory.innerHTML = '<p class="text-center text-secondary py-4">No feedback submitted yet.</p>';
      return;
    }

    data.forEach((feedback) => {
      const feedbackItem = document.createElement('div');
      feedbackItem.className = 'bg-obsidian border border-raw p-4 mb-4 relative hover:border-white/20 transition-colors';

      const submittedDate = new Date(feedback.created_at).toLocaleDateString();
      const statusColor = feedback.status === 'addressed' ? 'text-green-500' :
        feedback.status === 'reviewed' ? 'text-blue-500' : 'text-accent-signal';

      const rawMsg = String(feedback.message || '');
      const snippet = rawMsg.substring(0, 100) + (rawMsg.length > 100 ? '...' : '');
      feedbackItem.innerHTML = `
        <div class="absolute left-0 top-0 bottom-0 w-1 bg-[#27272A] group-hover:bg-accent-signal transition-colors"></div>
        <div class="flex justify-between items-start mb-3 ml-2">
          <h4 class="font-bold text-primary text-sm font-mono truncate max-w-[200px]">${escapeHtml(feedback.subject)}</h4>
          <span class="text-[10px] font-mono border border-raw px-1 py-0.5 ${statusColor} uppercase tracking-wider">${escapeHtml(feedback.status)}</span>
        </div>
        <p class="text-xs font-mono text-secondary mb-3 ml-2">${escapeHtml(snippet)}</p>
        <div class="flex justify-between items-center text-[10px] text-muted font-mono ml-2 border-t border-raw pt-2">
          <span>TX: ${escapeHtml(feedback.feedback_type)}</span>
          <span>TS: ${escapeHtml(submittedDate)}</span>
        </div>
        ${feedback.admin_response ? `
          <div class="mt-3 ml-2 p-2 bg-graphite border-l-2 border-green-500/50 relative overflow-hidden">
            <div class="absolute inset-0 bg-green-500/5 pointer-events-none"></div>
            <p class="text-[10px] text-green-500 font-mono mb-1">SYS_RESPONSE:</p>
            <p class="text-xs text-primary font-mono">${escapeHtml(feedback.admin_response)}</p>
          </div>
        ` : ''}
      `;

      feedbackHistory.appendChild(feedbackItem);
    });

  } catch (error) {
    console.error('Error loading feedback history:', error);
  }
}

// Show notification matching Obsidian Stream theme
function showNotification(message, type) {
  const notification = document.createElement('div');
  const isError = type === 'error';
  
  notification.className = `fixed top-10 right-10 p-4 border border-raw z-[100] text-primary animate-fade-in flex items-center gap-3 backdrop-blur-md shadow-accent-lg bg-obsidian`;
  
  // Custom styling elements based on type
  if (isError) {
      notification.classList.add('border-red-500');
  }

  const icon = document.createElement('span');
  icon.className = `material-symbols-outlined ${isError ? 'text-red-500' : 'text-accent-signal'}`;
  icon.textContent = isError ? 'error' : 'check_circle';
  
  const text = document.createElement('span');
  text.className = 'font-space-grotesk tracking-wide text-sm';
  text.textContent = message;

  notification.appendChild(icon);
  notification.appendChild(text);

  document.body.appendChild(notification);

  setTimeout(() => {
    notification.remove();
  }, 4000);
}
