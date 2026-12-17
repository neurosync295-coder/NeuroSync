document.addEventListener('DOMContentLoaded', () => {
  const editBtn = document.getElementById('edit-button');
  const saveBtn = document.getElementById('save-button');
  const inputs = document.querySelectorAll('#profile-form input, #profile-form select');
  const changePhotoBtn = document.getElementById('change-photo-button');

  editBtn?.addEventListener('click', () => {
    inputs.forEach(i => {
      if (i.id !== 'photoUrl' && i.id !== 'role') {
        i.removeAttribute('readonly');
        i.removeAttribute('disabled');
        i.classList.add('border-accent', 'text-primary');
        if (i.tagName === 'SELECT') {
          i.classList.remove('border-primary');
          i.classList.add('border-accent');
        }
      }
    });
    editBtn.style.display = 'none';
    if (saveBtn) saveBtn.style.display = 'flex';
  });

  saveBtn?.addEventListener('click', () => {
    if (typeof window.saveProfile === 'function') window.saveProfile();
    inputs.forEach(i => {
      i.setAttribute('readonly', true);
      if (i.tagName === 'SELECT') {
        i.setAttribute('disabled', true);
        i.classList.add('border-primary');
      }
      i.classList.remove('border-accent', 'text-primary');
    });
    saveBtn.style.display = 'none';
    if (editBtn) editBtn.style.display = 'flex';
  });

  changePhotoBtn?.addEventListener('click', () => {
    if (typeof window.openUploadWidget === 'function') window.openUploadWidget();
  });

  const tabPersonalData = document.getElementById('tab-personal-data');
  const tabShowcase = document.getElementById('tab-showcase');
  const personalDataContainer = document.getElementById('personal-data-container');
  const badgeShowcaseContainer = document.getElementById('badge-showcase-container');
  const profileActionButtons = document.getElementById('profile-action-buttons');

  tabPersonalData?.addEventListener('click', () => {
    tabPersonalData.classList.add('border-b-2', 'border-accent', 'text-primary');
    tabPersonalData.classList.remove('text-muted');
    tabShowcase?.classList.remove('border-b-2', 'border-accent', 'text-primary');
    tabShowcase?.classList.add('text-muted');

    personalDataContainer?.classList.remove('hidden');
    badgeShowcaseContainer?.classList.add('hidden');
    if (profileActionButtons) {
      profileActionButtons.style.opacity = '1';
      profileActionButtons.style.pointerEvents = 'auto';
    }
  });

  tabShowcase?.addEventListener('click', () => {
    tabShowcase.classList.add('border-b-2', 'border-accent', 'text-primary');
    tabShowcase.classList.remove('text-muted');
    tabPersonalData?.classList.remove('border-b-2', 'border-accent', 'text-primary');
    tabPersonalData?.classList.add('text-muted');

    personalDataContainer?.classList.add('hidden');
    badgeShowcaseContainer?.classList.remove('hidden');
    if (profileActionButtons) {
      profileActionButtons.style.opacity = '0';
      profileActionButtons.style.pointerEvents = 'none';
    }

    if (typeof window.loadShowcase === 'function') window.loadShowcase();
  });
});
