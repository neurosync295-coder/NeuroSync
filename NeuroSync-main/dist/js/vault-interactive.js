import { escapeHtml } from './utils.js';

let activeKeyHandler = null;

function getModalRoot() {
  let root = document.getElementById('vault-modal-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'vault-modal-root';
    document.body.appendChild(root);
  }
  return root;
}

export function closeVaultModal() {
  const root = document.getElementById('vault-modal-root');
  if (root) {
    root.innerHTML = '';
  }
  if (activeKeyHandler) {
    document.removeEventListener('keydown', activeKeyHandler);
    activeKeyHandler = null;
  }
  document.body.classList.remove('overflow-hidden');
}

function mountModalShell(titleText, subtitleText, badgeText) {
  closeVaultModal();
  const root = getModalRoot();

  const backdrop = document.createElement('div');
  backdrop.className = 'fixed inset-0 z-[90] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 lg:p-8';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');

  const panel = document.createElement('div');
  panel.className = 'w-full max-w-3xl max-h-[90vh] flex flex-col bg-secondary border-2 border-primary text-primary shadow-2xl overflow-hidden';

  const header = document.createElement('div');
  header.className = 'flex items-start justify-between gap-4 p-6 lg:p-8 border-b-2 border-primary bg-primary';

  const headerMeta = document.createElement('div');
  headerMeta.className = 'min-w-0';

  const topRow = document.createElement('div');
  topRow.className = 'flex flex-wrap items-center gap-3 mb-2';

  const badge = document.createElement('span');
  badge.className = 'text-[9px] font-black uppercase tracking-[0.25em] px-2.5 py-1 border-2 border-accent text-accent font-mono';
  badge.textContent = badgeText;

  const sub = document.createElement('span');
  sub.className = 'text-[10px] font-mono uppercase tracking-widest text-secondary';
  sub.textContent = subtitleText;

  topRow.appendChild(badge);
  topRow.appendChild(sub);

  const heading = document.createElement('h3');
  heading.className = 'text-2xl lg:text-4xl serif-display italic text-primary leading-tight';
  heading.textContent = titleText;

  headerMeta.appendChild(topRow);
  headerMeta.appendChild(heading);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'px-3 py-2 border-2 border-primary text-primary hover:border-accent hover:bg-accent hover:text-slate-950 text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer shrink-0';
  closeBtn.setAttribute('aria-label', 'Close modal');
  closeBtn.textContent = 'CLOSE [ESC]';
  closeBtn.addEventListener('click', closeVaultModal);

  header.appendChild(headerMeta);
  header.appendChild(closeBtn);

  const body = document.createElement('div');
  body.className = 'p-6 lg:p-8 overflow-y-auto flex-1 space-y-6';

  const footer = document.createElement('div');
  footer.className = 'p-5 lg:p-6 border-t-2 border-primary bg-primary flex flex-wrap items-center justify-between gap-3';

  panel.appendChild(header);
  panel.appendChild(body);
  panel.appendChild(footer);
  backdrop.appendChild(panel);
  root.appendChild(backdrop);
  document.body.classList.add('overflow-hidden');

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeVaultModal();
  });

  activeKeyHandler = (e) => {
    if (e.key === 'Escape') {
      closeVaultModal();
    }
  };
  document.addEventListener('keydown', activeKeyHandler);

  return { body, footer, closeBtn };
}

export function buildFocusShieldUrl(materialTitle, subject) {
  const cleanTitle = String(materialTitle || 'Study Session').replace(/\s+/g, ' ').trim();
  const prefix = subject ? `Study ${subject}: ` : 'Study: ';
  const goal = `${prefix}${cleanTitle}`.slice(0, 120);
  return `/html/dashboard.html?focusGoal=${encodeURIComponent(goal)}#focus-timer`;
}

function createActionButton(label, variantClass) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `${variantClass} px-4 py-2.5 text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer flex items-center gap-2`;
  btn.textContent = label;
  return btn;
}

/**
 * AI Quick Preview & Study Tools Modal
 */
export function openPreviewModal(material, progress, callbacks = {}) {
  const resourceType = String(material.resource_type || 'pdf').toUpperCase();
  const subtitle = [material.class_level, material.subject, material.target_folder || material.material_type]
    .filter(Boolean)
    .join(' // ');

  const { body, footer } = mountModalShell(
    material.title || 'Study Material',
    subtitle || 'NEUROSYNC ARCHIVE',
    `${resourceType} // PREVIEW`
  );

  // Meta Pills Row
  const pills = document.createElement('div');
  pills.className = 'flex flex-wrap gap-2';
  const metaItems = [];
  if (material.difficulty) metaItems.push(`LEVEL: ${String(material.difficulty).toUpperCase()}`);
  if (material.estimated_minutes) metaItems.push(`EST: ${material.estimated_minutes} MIN`);
  if (material.ai_confidence !== null && material.ai_confidence !== undefined) {
    metaItems.push(`AI_TRUST: ${material.ai_confidence}%`);
  }
  if (progress?.last_quiz_score !== null && progress?.last_quiz_score !== undefined) {
    metaItems.push(`BEST_SCORE: ${progress.last_quiz_score}%`);
  }
  if (Array.isArray(material.tags)) {
    material.tags.slice(0, 5).forEach((tag) => metaItems.push(`#${String(tag).toUpperCase()}`));
  }

  metaItems.forEach((text) => {
    const chip = document.createElement('span');
    chip.className = 'text-[9px] font-mono uppercase tracking-wider px-2.5 py-1 border border-primary text-secondary bg-primary';
    chip.textContent = text;
    pills.appendChild(chip);
  });
  if (metaItems.length > 0) body.appendChild(pills);

  // AI Quick Summary / Takeaways Box
  const summaryBox = document.createElement('div');
  summaryBox.className = 'border-2 border-primary bg-primary p-5 space-y-3';

  const summaryLabel = document.createElement('div');
  summaryLabel.className = 'text-[9px] font-black uppercase tracking-[0.35em] text-accent font-mono';
  summaryLabel.textContent = material.ai_summary ? 'AI_QUICK_SUMMARY' : 'MODULE_OVERVIEW';

  const summaryText = document.createElement('p');
  summaryText.className = 'text-sm text-primary leading-relaxed';
  summaryText.textContent = material.ai_summary || material.description || 'Verified NeuroSync study resource ready for focused study.';

  summaryBox.appendChild(summaryLabel);
  summaryBox.appendChild(summaryText);
  body.appendChild(summaryBox);

  // Structured AI Report details (when available)
  const report = material.ai_report && typeof material.ai_report === 'object' ? material.ai_report : null;
  if (report) {
    const takeaways = [];
    if (Array.isArray(report.key_topics)) takeaways.push(...report.key_topics);
    if (Array.isArray(report.strengths)) takeaways.push(...report.strengths);
    if (typeof report.reason === 'string' && report.reason.trim()) takeaways.push(report.reason.trim());

    if (takeaways.length > 0) {
      const reportBox = document.createElement('div');
      reportBox.className = 'border border-primary p-5 space-y-3';

      const rTitle = document.createElement('div');
      rTitle.className = 'text-[9px] font-black uppercase tracking-[0.35em] text-secondary font-mono';
      rTitle.textContent = 'KEY_TAKEAWAYS_&_AUDIT_NOTES';
      reportBox.appendChild(rTitle);

      const ul = document.createElement('ul');
      ul.className = 'space-y-2 text-xs text-secondary list-disc pl-5';
      takeaways.slice(0, 6).forEach((item) => {
        const li = document.createElement('li');
        li.textContent = String(item);
        ul.appendChild(li);
      });
      reportBox.appendChild(ul);
      body.appendChild(reportBox);
    }
  }

  // Interactive Payload Preview Summary
  if (resourceType === 'QUIZ' && Array.isArray(material.interactive_payload?.questions)) {
    const qNote = document.createElement('div');
    qNote.className = 'border border-accent/40 bg-accent/10 p-4 text-xs font-mono text-primary';
    qNote.textContent = `INTERACTIVE_QUIZ: ${material.interactive_payload.questions.length} chapter questions with instant explanations.`;
    body.appendChild(qNote);
  } else if (resourceType === 'FLASHCARDS' && Array.isArray(material.interactive_payload?.cards)) {
    const fNote = document.createElement('div');
    fNote.className = 'border border-accent/40 bg-accent/10 p-4 text-xs font-mono text-primary';
    fNote.textContent = `ACTIVE_RECALL_DECK: ${material.interactive_payload.cards.length} flip cards ready for rapid revision.`;
    body.appendChild(fNote);
  }

  // Footer Actions
  const leftGroup = document.createElement('div');
  leftGroup.className = 'flex flex-wrap gap-2';

  const bookmarkBtn = createActionButton(
    progress?.is_bookmarked ? 'BOOKMARKED' : 'BOOKMARK',
    progress?.is_bookmarked
      ? 'bg-accent text-slate-950 border-2 border-accent'
      : 'border-2 border-primary text-primary hover:border-accent'
  );
  bookmarkBtn.addEventListener('click', async () => {
    if (!callbacks.onToggleBookmark) return;
    const nextState = await callbacks.onToggleBookmark();
    if (typeof nextState === 'boolean') {
      bookmarkBtn.textContent = nextState ? 'BOOKMARKED' : 'BOOKMARK';
      bookmarkBtn.className = `${nextState ? 'bg-accent text-slate-950 border-2 border-accent' : 'border-2 border-primary text-primary hover:border-accent'} px-4 py-2.5 text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer flex items-center gap-2`;
    }
  });

  const revisedBtn = createActionButton(
    progress?.is_revised ? 'REVISED ✓' : 'MARK REVISED',
    progress?.is_revised
      ? 'bg-emerald-500 text-slate-950 border-2 border-emerald-500'
      : 'border-2 border-primary text-primary hover:border-emerald-500'
  );
  revisedBtn.addEventListener('click', async () => {
    if (!callbacks.onToggleRevised) return;
    const nextState = await callbacks.onToggleRevised();
    if (typeof nextState === 'boolean') {
      revisedBtn.textContent = nextState ? 'REVISED ✓' : 'MARK REVISED';
      revisedBtn.className = `${nextState ? 'bg-emerald-500 text-slate-950 border-2 border-emerald-500' : 'border-2 border-primary text-primary hover:border-emerald-500'} px-4 py-2.5 text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer flex items-center gap-2`;
    }
  });

  leftGroup.appendChild(bookmarkBtn);
  leftGroup.appendChild(revisedBtn);

  const rightGroup = document.createElement('div');
  rightGroup.className = 'flex flex-wrap gap-2';

  if (typeof callbacks.onOpenFocusReader === 'function') {
    const focusBtn = createActionButton(
      'FOCUS READER',
      'border-2 border-primary text-primary hover:border-accent hover:text-accent'
    );
    focusBtn.addEventListener('click', () => {
      closeVaultModal();
      callbacks.onOpenFocusReader();
    });
    rightGroup.appendChild(focusBtn);
  } else {
    const focusLink = document.createElement('a');
    focusLink.href = buildFocusShieldUrl(material.title, material.subject);
    focusLink.className = 'px-4 py-2.5 border-2 border-primary text-primary hover:border-accent hover:text-accent text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2';
    focusLink.textContent = 'FOCUS SHIELD';
    rightGroup.appendChild(focusLink);
  }

  const primaryLabel =
    resourceType === 'QUIZ' ? 'PLAY QUIZ' :
    resourceType === 'FLASHCARDS' ? 'STUDY DECK' : 'OPEN RESOURCE';
  const primaryBtn = createActionButton(
    primaryLabel,
    'bg-accent text-slate-950 border-2 border-accent hover:bg-secondary hover:text-accent'
  );
  primaryBtn.addEventListener('click', () => {
    closeVaultModal();
    callbacks.onOpenPrimary?.();
  });
  rightGroup.appendChild(primaryBtn);

  footer.appendChild(leftGroup);
  footer.appendChild(rightGroup);
}

/**
 * Interactive MCQ Quiz Runner Modal
 */
export function openQuizModal(material, callbacks = {}) {
  const questions = Array.isArray(material.interactive_payload?.questions)
    ? material.interactive_payload.questions
    : [];

  if (questions.length === 0) {
    openPreviewModal(material, null, callbacks);
    return;
  }

  const subtitle = [material.class_level, material.subject].filter(Boolean).join(' // ');
  const { body, footer } = mountModalShell(
    material.title || 'Chapter Quiz',
    subtitle || 'INTERACTIVE QUIZ',
    'QUIZ_RUNNER'
  );

  let currentIdx = 0;
  const selections = new Array(questions.length).fill(null);

  const renderQuestion = () => {
    body.innerHTML = '';
    footer.innerHTML = '';

    if (currentIdx >= questions.length) {
      renderResults();
      return;
    }

    const qObj = questions[currentIdx];
    const selected = selections[currentIdx];
    const isAnswered = selected !== null;

    // Progress Header
    const progRow = document.createElement('div');
    progRow.className = 'flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-secondary';
    progRow.innerHTML = `<span>QUESTION ${currentIdx + 1} OF ${questions.length}</span><span>${Math.round(((currentIdx + 1) / questions.length) * 100)}%</span>`;
    body.appendChild(progRow);

    const barTrack = document.createElement('div');
    barTrack.className = 'w-full h-1.5 bg-primary overflow-hidden';
    const barFill = document.createElement('div');
    barFill.className = 'h-full bg-accent transition-all duration-300';
    barFill.style.width = `${((currentIdx + 1) / questions.length) * 100}%`;
    barTrack.appendChild(barFill);
    body.appendChild(barTrack);

    // Question Prompt
    const qText = document.createElement('div');
    qText.className = 'text-lg lg:text-xl font-bold text-primary leading-snug pt-2';
    qText.textContent = qObj.q || '';
    body.appendChild(qText);

    // Options
    const optsWrap = document.createElement('div');
    optsWrap.className = 'space-y-3';
    (qObj.options || []).forEach((optText, optIdx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      let stateClasses = 'border-primary bg-primary text-primary hover:border-accent';
      if (isAnswered) {
        if (optIdx === qObj.answer) {
          stateClasses = 'border-emerald-500 bg-emerald-500/15 text-primary';
        } else if (optIdx === selected) {
          stateClasses = 'border-red-500 bg-red-500/15 text-primary';
        } else {
          stateClasses = 'border-primary bg-primary text-secondary opacity-60';
        }
      }
      btn.className = `w-full text-left p-4 border-2 ${stateClasses} transition-all flex items-start gap-3 cursor-pointer`;
      btn.disabled = isAnswered;

      const labelSpan = document.createElement('span');
      labelSpan.className = 'font-mono text-xs font-black text-accent shrink-0 mt-0.5';
      labelSpan.textContent = `${String.fromCharCode(65 + optIdx)}.`;

      const textSpan = document.createElement('span');
      textSpan.className = 'text-sm leading-relaxed';
      textSpan.textContent = String(optText);

      btn.appendChild(labelSpan);
      btn.appendChild(textSpan);

      btn.addEventListener('click', () => {
        selections[currentIdx] = optIdx;
        renderQuestion();
      });
      optsWrap.appendChild(btn);
    });
    body.appendChild(optsWrap);

    // Explanation Reveal
    if (isAnswered && qObj.explanation) {
      const expBox = document.createElement('div');
      expBox.className = 'border-l-4 border-accent bg-primary p-4 text-xs text-secondary leading-relaxed';
      const verdict = selected === qObj.answer ? 'CORRECT' : 'REVIEW';
      expBox.innerHTML = `<div class="text-[9px] font-black font-mono uppercase tracking-widest text-accent mb-1">${verdict} // EXPLANATION</div>`;
      const expText = document.createElement('p');
      expText.textContent = qObj.explanation;
      expBox.appendChild(expText);
      body.appendChild(expBox);
    }

    // Footer Controls
    const prevBtn = createActionButton('PREVIOUS', 'border-2 border-primary text-primary hover:border-accent disabled:opacity-30');
    prevBtn.disabled = currentIdx === 0;
    prevBtn.addEventListener('click', () => {
      if (currentIdx > 0) {
        currentIdx -= 1;
        renderQuestion();
      }
    });

    const nextLabel = currentIdx === questions.length - 1 ? 'FINISH QUIZ' : 'NEXT QUESTION';
    const nextBtn = createActionButton(
      nextLabel,
      'bg-accent text-slate-950 border-2 border-accent hover:bg-secondary hover:text-accent disabled:opacity-40'
    );
    nextBtn.disabled = !isAnswered;
    nextBtn.addEventListener('click', () => {
      currentIdx += 1;
      renderQuestion();
    });

    footer.appendChild(prevBtn);
    footer.appendChild(nextBtn);
  };

  const renderResults = () => {
    let correctCount = 0;
    questions.forEach((q, idx) => {
      if (selections[idx] === q.answer) correctCount += 1;
    });
    const pct = Math.round((correctCount / questions.length) * 100);
    callbacks.onQuizComplete?.(pct);

    const scoreBanner = document.createElement('div');
    scoreBanner.className = 'border-2 border-accent bg-primary p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4';
    scoreBanner.innerHTML = `
      <div>
        <div class="text-[9px] font-black font-mono uppercase tracking-[0.35em] text-accent mb-2">QUIZ_COMPLETE</div>
        <div class="text-4xl lg:text-5xl serif-display italic text-primary">${correctCount} / ${questions.length} Correct</div>
      </div>
      <div class="text-5xl font-black font-mono text-accent">${pct}%</div>
    `;
    body.appendChild(scoreBanner);

    const reviewList = document.createElement('div');
    reviewList.className = 'space-y-3';
    questions.forEach((q, idx) => {
      const ok = selections[idx] === q.answer;
      const row = document.createElement('div');
      row.className = `p-4 border ${ok ? 'border-emerald-500/40' : 'border-red-500/40'} bg-primary space-y-1`;
      const qHead = document.createElement('div');
      qHead.className = 'text-xs font-bold text-primary';
      qHead.textContent = `Q${idx + 1}. ${q.q}`;
      const ansLine = document.createElement('div');
      ansLine.className = 'text-[11px] font-mono text-secondary';
      ansLine.textContent = `Answer: ${q.options?.[q.answer] ?? ''}`;
      row.appendChild(qHead);
      row.appendChild(ansLine);
      reviewList.appendChild(row);
    });
    body.appendChild(reviewList);

    const retryBtn = createActionButton('RETRY QUIZ', 'border-2 border-primary text-primary hover:border-accent');
    retryBtn.addEventListener('click', () => {
      selections.fill(null);
      currentIdx = 0;
      renderQuestion();
    });

    const rightWrap = document.createElement('div');
    rightWrap.className = 'flex flex-wrap gap-2';

    const focusLink = document.createElement('a');
    focusLink.href = buildFocusShieldUrl(material.title, material.subject);
    focusLink.className = 'px-4 py-2.5 border-2 border-primary text-primary hover:border-accent hover:text-accent text-[10px] font-black uppercase tracking-widest transition-all';
    focusLink.textContent = 'FOCUS SHIELD';
    rightWrap.appendChild(focusLink);

    const reviseBtn = createActionButton('MARK REVISED ✓', 'bg-emerald-500 text-slate-950 border-2 border-emerald-500 hover:opacity-90');
    reviseBtn.addEventListener('click', async () => {
      await callbacks.onMarkRevised?.();
      reviseBtn.textContent = 'SAVED AS REVISED ✓';
      reviseBtn.disabled = true;
    });
    rightWrap.appendChild(reviseBtn);

    footer.appendChild(retryBtn);
    footer.appendChild(rightWrap);
  };

  renderQuestion();
}

/**
 * Interactive Active-Recall Flashcard Deck Player Modal
 */
export function openFlashcardsModal(material, callbacks = {}) {
  const sourceCards = Array.isArray(material.interactive_payload?.cards)
    ? material.interactive_payload.cards
    : [];

  if (sourceCards.length === 0) {
    openPreviewModal(material, null, callbacks);
    return;
  }

  let cards = sourceCards.slice();
  let currentIdx = 0;
  let isFlipped = false;
  let showHint = false;
  const masteredSet = new Set();

  const subtitle = [material.class_level, material.subject].filter(Boolean).join(' // ');
  const { body, footer } = mountModalShell(
    material.title || 'Flashcard Deck',
    subtitle || 'ACTIVE RECALL DECK',
    'FLASHCARDS'
  );

  const prevHandler = activeKeyHandler;
  activeKeyHandler = (e) => {
    if (e.key === 'Escape') {
      closeVaultModal();
      return;
    }
    if (e.key === ' ' || e.key === 'Enter') {
      if (document.activeElement?.tagName !== 'BUTTON' && document.activeElement?.tagName !== 'A') {
        e.preventDefault();
        isFlipped = !isFlipped;
        renderCard();
      }
    } else if (e.key === 'ArrowRight') {
      if (currentIdx < cards.length - 1) {
        currentIdx += 1;
        isFlipped = false;
        showHint = false;
        renderCard();
      }
    } else if (e.key === 'ArrowLeft') {
      if (currentIdx > 0) {
        currentIdx -= 1;
        isFlipped = false;
        showHint = false;
        renderCard();
      }
    }
  };
  if (prevHandler) document.removeEventListener('keydown', prevHandler);
  document.addEventListener('keydown', activeKeyHandler);

  const renderCard = () => {
    body.innerHTML = '';
    footer.innerHTML = '';

    const card = cards[currentIdx];

    // Status Row
    const statusRow = document.createElement('div');
    statusRow.className = 'flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-widest text-secondary';
    statusRow.innerHTML = `
      <span>CARD ${currentIdx + 1} / ${cards.length}</span>
      <span>MASTERED: ${masteredSet.size} / ${cards.length}</span>
    `;
    body.appendChild(statusRow);

    // Card Face
    const cardBtn = document.createElement('button');
    cardBtn.type = 'button';
    cardBtn.className = `w-full min-h-[240px] p-8 border-2 ${isFlipped ? 'border-accent bg-primary' : 'border-primary bg-primary'} text-left flex flex-col justify-between gap-6 transition-all cursor-pointer hover:border-accent`;
    cardBtn.addEventListener('click', () => {
      isFlipped = !isFlipped;
      renderCard();
    });

    const sideLabel = document.createElement('div');
    sideLabel.className = 'flex items-center justify-between w-full text-[9px] font-black font-mono uppercase tracking-[0.35em] text-accent';
    sideLabel.innerHTML = `<span>${isFlipped ? 'ANSWER / FORMULA' : 'PROMPT / CONCEPT'}</span><span>CLICK TO FLIP</span>`;

    const cardContent = document.createElement('div');
    cardContent.className = 'text-xl lg:text-2xl font-bold text-primary leading-relaxed whitespace-pre-line';
    cardContent.textContent = isFlipped ? (card.back || '') : (card.front || '');

    const cardFoot = document.createElement('div');
    cardFoot.className = 'text-[10px] font-mono text-secondary uppercase tracking-wider';
    cardFoot.textContent = isFlipped ? 'Use Arrow Keys for Prev / Next' : 'Try recalling before flipping';

    cardBtn.appendChild(sideLabel);
    cardBtn.appendChild(cardContent);
    cardBtn.appendChild(cardFoot);
    body.appendChild(cardBtn);

    // Optional Hint + Confidence Controls
    const toolsRow = document.createElement('div');
    toolsRow.className = 'flex flex-wrap items-center justify-between gap-3';

    if (card.hint && !isFlipped) {
      const hintBtn = createActionButton(showHint ? 'HIDE HINT' : 'SHOW HINT', 'border border-primary text-secondary hover:border-accent hover:text-primary');
      hintBtn.addEventListener('click', () => {
        showHint = !showHint;
        renderCard();
      });
      toolsRow.appendChild(hintBtn);
    } else {
      toolsRow.appendChild(document.createElement('span'));
    }

    const gotItBtn = createActionButton(
      masteredSet.has(currentIdx) ? 'GOT IT ✓' : 'MARK GOT IT',
      masteredSet.has(currentIdx)
        ? 'bg-emerald-500 text-slate-950 border-2 border-emerald-500'
        : 'border-2 border-primary text-primary hover:border-emerald-500'
    );
    gotItBtn.addEventListener('click', () => {
      if (masteredSet.has(currentIdx)) {
        masteredSet.delete(currentIdx);
      } else {
        masteredSet.add(currentIdx);
      }
      renderCard();
    });
    toolsRow.appendChild(gotItBtn);
    body.appendChild(toolsRow);

    if (showHint && card.hint && !isFlipped) {
      const hintBox = document.createElement('div');
      hintBox.className = 'border-l-4 border-accent bg-primary p-4 text-xs text-secondary';
      hintBox.textContent = `HINT: ${card.hint}`;
      body.appendChild(hintBox);
    }

    // Footer Navigation
    const navGroup = document.createElement('div');
    navGroup.className = 'flex flex-wrap gap-2';

    const prevBtn = createActionButton('PREV', 'border-2 border-primary text-primary hover:border-accent disabled:opacity-30');
    prevBtn.disabled = currentIdx === 0;
    prevBtn.addEventListener('click', () => {
      if (currentIdx > 0) {
        currentIdx -= 1;
        isFlipped = false;
        showHint = false;
        renderCard();
      }
    });

    const flipBtn = createActionButton('FLIP CARD', 'border-2 border-accent text-accent hover:bg-accent hover:text-slate-950');
    flipBtn.addEventListener('click', () => {
      isFlipped = !isFlipped;
      renderCard();
    });

    const nextBtn = createActionButton('NEXT', 'border-2 border-primary text-primary hover:border-accent disabled:opacity-30');
    nextBtn.disabled = currentIdx >= cards.length - 1;
    nextBtn.addEventListener('click', () => {
      if (currentIdx < cards.length - 1) {
        currentIdx += 1;
        isFlipped = false;
        showHint = false;
        renderCard();
      }
    });

    const shuffleBtn = createActionButton('SHUFFLE', 'border border-primary text-secondary hover:border-accent hover:text-primary');
    shuffleBtn.addEventListener('click', () => {
      for (let i = cards.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [cards[i], cards[j]] = [cards[j], cards[i]];
      }
      masteredSet.clear();
      currentIdx = 0;
      isFlipped = false;
      showHint = false;
      renderCard();
    });

    navGroup.appendChild(prevBtn);
    navGroup.appendChild(flipBtn);
    navGroup.appendChild(nextBtn);
    navGroup.appendChild(shuffleBtn);

    const actionGroup = document.createElement('div');
    actionGroup.className = 'flex flex-wrap gap-2';

    const focusLink = document.createElement('a');
    focusLink.href = buildFocusShieldUrl(material.title, material.subject);
    focusLink.className = 'px-4 py-2.5 border-2 border-primary text-primary hover:border-accent hover:text-accent text-[10px] font-black uppercase tracking-widest transition-all';
    focusLink.textContent = 'FOCUS SHIELD';
    actionGroup.appendChild(focusLink);

    const reviseBtn = createActionButton('MARK DECK REVISED', 'bg-accent text-slate-950 border-2 border-accent hover:bg-secondary hover:text-accent');
    reviseBtn.addEventListener('click', async () => {
      await callbacks.onMarkRevised?.();
      reviseBtn.textContent = 'DECK REVISED ✓';
      reviseBtn.disabled = true;
    });
    actionGroup.appendChild(reviseBtn);

    footer.appendChild(navGroup);
    footer.appendChild(actionGroup);
  };

  renderCard();
}
