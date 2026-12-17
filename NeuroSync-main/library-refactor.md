# Refactor Study Library to Support Nested Folder Explorer

## Overview
Currently, the study library displays subject categories at the root level and redirects users to `subject-details.html` to view files. To reflect nested folders in Supabase (e.g. creating folders within folders and placing PDFs inside), we will refactor the Study Library into a single-page explorer using a directory stack.

## Project Type
WEB

## Success Criteria
- Dynamic nested folder explorer integrated into `study-library.html`.
- No separate `subject-details.html` / `subject-details.js` file (both deleted).
- Search input filters both folders and files inside the current view dynamically.
- Smooth transition animations when entering/exiting folders.
- Files match database metadata (likes, uploader) where available, falling back to a clean placeholder display with "System Upload" labelling when not.

## Tech Stack
- Vanilla HTML/CSS/JS
- Tailwind CSS (via CDN)
- Supabase JS Client

## File Structure
```plaintext
html/
  └── study-library.html
js/
  └── study-library.js
```

## Task Breakdown

### Task 1: UI updates to `study-library.html`
- **Agent**: `frontend-specialist`
- **Skills**: `frontend-design`, `react-best-practices`
- **Priority**: High
- **Dependencies**: None
- **INPUT**: Existing `study-library.html`
- **OUTPUT**: Updated `study-library.html` with breadcrumbs container, search, and topology toggle controls.
- **VERIFY**: View `study-library.html` and verify the controls and breadcrumbs container are present.

### Task 2: Refactor explorer logic in `study-library.js`
- **Agent**: `frontend-specialist`
- **Skills**: `clean-code`, `frontend-design`
- **Priority**: High
- **Dependencies**: Task 1
- **INPUT**: Existing `study-library.js` and database schema
- **OUTPUT**: Updated `study-library.js` with directory navigation stack, dynamic folder/file fetching, and custom icons.
- **VERIFY**: Test folder loading, breadcrumbs, search filtering, and like/download button interactions.

### Task 3: Delete legacy subject details files
- **Agent**: `project-planner`
- **Skills**: `clean-code`
- **Priority**: Medium
- **Dependencies**: Task 2
- **INPUT**: Presence of `subject-details.html` and `js/subject-details.js`
- **OUTPUT**: Removal of those files from both source and `dist` paths.
- **VERIFY**: Verify those files no longer exist.

## Phase X: Verification
- [ ] Running checklist.py or verify_all.py returning pass
- [ ] No purple/violet hex codes used (Purple Ban check)
- [ ] Tested transitions, breadcrumbs, search, and file downloading manually
