/**
 * NeuroSync Input Validator
 *
 * Centralized, schema-based input validation.
 * Rejects invalid data — does NOT sanitize or escape.
 * All schemas are declarative: { field: rules }.
 */

// ── Email regex (RFC 5322 simplified) ──
const EMAIL_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

// ── Allowed values ──

// User-selectable roles only; Admin elevation is strictly server-controlled (#1, #25)
const VALID_ROLES = ['Student', 'Teacher'];

// Canonical class grade format across the entire application (#86)
const VALID_CLASS_GRADES = ['Class 9', 'Class 10', 'Class 11', 'Class 12'];

const VALID_FEEDBACK_TYPES = ['bug', 'feature', 'improvement', 'other', 'general', 'complaint', 'suggestion'];

const VALID_MOODS = [
  'Happy', 'Sad', 'Angry', 'Anxious', 'Excited', 'Ambitious',
  'Stressed', 'Tired', 'Lonely', 'Bored', 'Calm', 'Focused',
  'Curious', 'Confident', 'Annoyed', 'Ashamed', 'Concerned',
  'Confused', 'Disappointed', 'Hopeless', 'Hurt', 'Jealous',
  'Included', 'Proud', 'Determined', 'Grateful',
];

const VALID_MATERIAL_TYPES = [
  'Notes', 'Practice Paper', 'PYQ', 'Question Paper', 'Solution', 'Reference', 'Other',
  'Chapter Wise Questions', 'Formula Sheets', "Pyq's", 'NCERT Exemplar & HOTS',
  'Case Study & Assertion-Reasoning', 'Mind Maps & One-Shot Revision',
  'Syllabus & Exam Blueprint', 'Practicals & Map Work'
];

const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024; // 10MB authoritative PDF upload limit (#40)

// ── Schema definitions ──

const SCHEMAS = {

  AUTH_LOGIN: {
    email: {
      type: 'string', required: true,
      minLength: 5, maxLength: 254,
      format: 'email',
      message: 'Valid email address required.',
    },
    password: {
      type: 'string', required: true,
      minLength: 8, maxLength: 72,
      message: 'Password must be 8-72 characters.',
    },
  },

  AUTH_SIGNUP: {
    email: {
      type: 'string', required: true,
      minLength: 5, maxLength: 254,
      format: 'email',
      message: 'Valid email address required.',
    },
    password: {
      type: 'string', required: true,
      minLength: 8, maxLength: 72,
      message: 'Password must be 8-72 characters.',
    },
    fullName: {
      type: 'string', required: false,
      maxLength: 100,
      pattern: /^[a-zA-ZÀ-ÿ\s'-]*$/,
      message: 'Name can only contain letters, spaces, hyphens, and apostrophes.',
    },
  },

  PROFILE: {
    username: {
      type: 'string', required: false,
      minLength: 3, maxLength: 20,
      pattern: /^[a-zA-Z0-9_]+$/,
      message: 'Username must be 3-20 characters: letters, numbers, underscores only.',
    },
    firstName: {
      type: 'string', required: false,
      maxLength: 50,
      pattern: /^[a-zA-ZÀ-ÿ\s'-]*$/,
      message: 'First name can only contain letters, spaces, hyphens, and apostrophes.',
    },
    lastName: {
      type: 'string', required: false,
      maxLength: 50,
      pattern: /^[a-zA-ZÀ-ÿ\s'-]*$/,
      message: 'Last name can only contain letters, spaces, hyphens, and apostrophes.',
    },
    age: {
      type: 'integer', required: false,
      min: 5, max: 120,
      message: 'Age must be between 5 and 120.',
    },
    classGrade: {
      type: 'string', required: false,
      enum: VALID_CLASS_GRADES,
      message: 'Invalid class/grade selection.',
    },
    role: {
      type: 'string', required: false,
      enum: VALID_ROLES,
      message: 'Role must be Student or Teacher.',
    },
    photoUrl: {
      type: 'string', required: false,
      maxLength: 2048,
      format: 'url',
      custom: (value) => {
        if (!value) return true;
        if (/[\s'"()\\<>\x00-\x1F\x7F]/.test(value)) {
          return 'Photo URL contains invalid characters.';
        }
        try {
          const url = new URL(value);
          const isValidProtoAndAuth = url.protocol === 'https:' && !url.username && !url.password;
          const isPinnedSupabase = isValidProtoAndAuth && url.hostname === 'wpluzesjitwmklpwvqlv.supabase.co';
          const isGoogleAvatar = isValidProtoAndAuth && /^[a-z0-9-]+\.googleusercontent\.com$/i.test(url.hostname);
          return (isPinnedSupabase || isGoogleAvatar) || 'Photo URL must be a valid HTTPS Supabase storage or Google profile photo URL.';
        } catch {
          return 'Photo URL must be a valid Supabase storage or Google profile photo URL.';
        }
      },
      message: 'Photo URL must be a Supabase storage URL.',
    },
  },

  FEEDBACK: {
    feedbackType: {
      type: 'string', required: true,
      enum: VALID_FEEDBACK_TYPES,
      message: 'Invalid feedback type.',
    },
    subject: {
      type: 'string', required: true,
      minLength: 3, maxLength: 200,
      message: 'Subject must be 3-200 characters.',
    },
    message: {
      type: 'string', required: true,
      minLength: 10, maxLength: 5000,
      message: 'Message must be 10-5000 characters.',
    },
    rating: {
      type: 'integer', required: true,
      min: 1, max: 5,
      message: 'Rating must be between 1 and 5.',
    },
  },

  UPLOAD: {
    title: {
      type: 'string', required: true,
      minLength: 2, maxLength: 200,
      message: 'Title must be 2-200 characters.',
    },
    chapter: {
      type: 'string', required: false,
      maxLength: 100,
      message: 'Chapter name must be under 100 characters.',
    },
    classLevel: {
      type: 'string', required: true,
      enum: VALID_CLASS_GRADES,
      message: 'Invalid class level selection.',
    },
    subject: {
      type: 'string', required: true,
      minLength: 1, maxLength: 100,
      message: 'Subject is required (max 100 characters).',
    },
    description: {
      type: 'string', required: false,
      maxLength: 2000,
      message: 'Description must be under 2000 characters.',
    },
    credit: {
      type: 'string', required: false,
      maxLength: 100,
      message: 'Credit must be under 100 characters.',
    },
  },

  COMMENT: {
    name: {
      type: 'string', required: true,
      minLength: 1, maxLength: 50,
      pattern: /^[a-zA-ZÀ-ÿ0-9\s._'-]+$/,
      message: 'Display name must be 1-50 characters with no special symbols.',
    },
    text: {
      type: 'string', required: true,
      minLength: 1, maxLength: 2000,
      message: 'Comment must be 1-2000 characters.',
    },
    postId: {
      type: 'string', required: true,
      minLength: 1, maxLength: 100,
      pattern: /^[a-zA-Z0-9_-]+$/,
      message: 'Invalid post reference.',
    },
  },

  CHAT_MESSAGE: {
    content: {
      type: 'string', required: true,
      minLength: 1, maxLength: 5000,
      message: 'Message must be 1-5000 characters.',
    },
  },

  MOOD: {
    mood: {
      type: 'string', required: true,
      enum: VALID_MOODS,
      message: 'Invalid mood selection.',
    },
  },

  SEARCH_QUERY: {
    query: {
      type: 'string', required: true,
      minLength: 2, maxLength: 30,
      pattern: /^[a-zA-Z0-9_-]+$/,
      message: 'Search query must be 2-30 alphanumeric characters.',
    },
  },

  ADMIN_EDIT: {
    title: {
      type: 'string', required: true,
      minLength: 2, maxLength: 200,
      message: 'Title must be 2-200 characters.',
    },
    description: {
      type: 'string', required: false,
      maxLength: 2000,
      message: 'Description must be under 2000 characters.',
    },
    classLevel: {
      type: 'string', required: true,
      enum: VALID_CLASS_GRADES,
      message: 'Invalid class level.',
    },
    subject: {
      type: 'string', required: true,
      minLength: 1, maxLength: 100,
      message: 'Subject is required.',
    },
    materialType: {
      type: 'string', required: true,
      enum: VALID_MATERIAL_TYPES,
      message: 'Invalid material type.',
    },
  },
};

// ── Validation engine ──

/**
 * Validate a single value against a set of rules.
 * @param {*} value - The value to validate
 * @param {object} rules - Validation rules
 * @returns {{ valid: boolean, error: string|null }}
 */
export function validateField(value, rules) {
  const strValue = (value === null || value === undefined) ? '' : String(value).trim();

  // Required check
  if (rules.required && strValue === '') {
    return { valid: false, error: rules.message || 'This field is required.' };
  }

  // Skip further checks if value is empty and not required
  if (strValue === '' && !rules.required) {
    return { valid: true, error: null };
  }

  // Type checks
  if (rules.type === 'string') {
    if (typeof value !== 'string' && typeof value !== 'number') {
      return { valid: false, error: rules.message || 'Must be text.' };
    }
  }

  if (rules.type === 'integer') {
    const parsed = Number(strValue);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
      return { valid: false, error: rules.message || 'Must be a whole number.' };
    }
    if (rules.min !== undefined && parsed < rules.min) {
      return { valid: false, error: rules.message || `Must be at least ${rules.min}.` };
    }
    if (rules.max !== undefined && parsed > rules.max) {
      return { valid: false, error: rules.message || `Must be at most ${rules.max}.` };
    }
    return { valid: true, error: null };
  }

  // Length checks (for strings)
  if (rules.minLength !== undefined && strValue.length < rules.minLength) {
    return { valid: false, error: rules.message || `Must be at least ${rules.minLength} characters.` };
  }
  if (rules.maxLength !== undefined && strValue.length > rules.maxLength) {
    return { valid: false, error: rules.message || `Must be at most ${rules.maxLength} characters.` };
  }

  // Enum check
  if (rules.enum) {
    const lowerEnums = rules.enum.map(e => e.toLowerCase());
    if (!lowerEnums.includes(strValue.toLowerCase())) {
      return { valid: false, error: rules.message || `Must be one of: ${rules.enum.join(', ')}.` };
    }
  }

  // Pattern check
  if (rules.pattern && !rules.pattern.test(strValue)) {
    return { valid: false, error: rules.message || 'Invalid format.' };
  }

  // Format checks
  if (rules.format === 'email' && !EMAIL_RE.test(strValue)) {
    return { valid: false, error: rules.message || 'Invalid email format.' };
  }

  if (rules.format === 'url') {
    try {
      const url = new URL(strValue);
      if (!['http:', 'https:'].includes(url.protocol)) {
        return { valid: false, error: rules.message || 'URL must use http or https.' };
      }
    } catch {
      return { valid: false, error: rules.message || 'Invalid URL format.' };
    }
  }

  // Custom validator
  if (typeof rules.custom === 'function') {
    const result = rules.custom(strValue);
    if (result !== true) {
      return { valid: false, error: result || rules.message || 'Validation failed.' };
    }
  }

  // Control character rejection (prevent null bytes, etc.)
  if (rules.type === 'string' && /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(strValue)) {
    return { valid: false, error: 'Input contains invalid characters.' };
  }

  return { valid: true, error: null };
}

/**
 * Validate a data object against a named schema.
 * @param {string} schemaName - Key from SCHEMAS
 * @param {object} data - Object with field values
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validate(schemaName, data) {
  const schema = SCHEMAS[schemaName];
  if (!schema) {
    console.error(`[Validator] Unknown schema: ${schemaName}`);
    return { valid: false, errors: [{ field: '_schema', message: 'Validation configuration error.' }] };
  }

  const errors = [];

  for (const [field, rules] of Object.entries(schema)) {
    const value = data[field];
    const result = validateField(value, rules);
    if (!result.valid) {
      errors.push({ field, message: result.error });
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate a file against type and size constraints.
 * @param {File} file
 * @param {object} rules - { allowedTypes: string[], maxSizeBytes: number }
 * @returns {{ valid: boolean, error: string|null }}
 */
const BANNED_EXTENSIONS = [
  'html', 'htm', 'js', 'mjs', 'jsx', 'ts', 'tsx', 'sh', 'exe', 'bat',
  'cmd', 'msi', 'php', 'cgi', 'pl', 'py', 'asp', 'aspx', 'jsp', 'vbs',
  'scr', 'pif', 'com'
];

const MIME_TO_EXT = {
  'application/pdf': ['pdf'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/gif': ['gif'],
  'image/webp': ['webp']
};

/**
 * Validate a file against type, size, extension and content consistency constraints.
 * @param {File} file
 * @param {object} rules - { allowedTypes: string[], maxSizeBytes: number }
 * @returns {{ valid: boolean, error: string|null }}
 */
export function validateFile(file, rules) {
  if (!file) {
    return { valid: false, error: 'No file provided.' };
  }

  // 1. Sanity Check: Ensure filename is present
  if (!file.name) {
    return { valid: false, error: 'Invalid file: Filename missing.' };
  }

  // 2. Extract and check file extension
  const fileExt = file.name.split('.').pop().toLowerCase();
  if (BANNED_EXTENSIONS.includes(fileExt)) {
    return { valid: false, error: 'Upload rejected: Security policy forbids this file format.' };
  }

  // 3. Allowed Types check
  if (rules.allowedTypes && rules.allowedTypes.length > 0) {
    if (!rules.allowedTypes.includes(file.type)) {
      return {
        valid: false,
        error: `File type "${file.type || 'unknown'}" is not allowed. Accepted: ${rules.allowedTypes.join(', ')}.`,
      };
    }
  }

  // 4. MIME-to-Extension alignment check (Defense-in-depth against extension spoofing)
  const expectedExts = MIME_TO_EXT[file.type];
  if (expectedExts && !expectedExts.includes(fileExt)) {
    return { valid: false, error: `Upload rejected: Mismatch between file extension (.${fileExt}) and MIME type (${file.type}).` };
  }

  // 5. Size check
  if (rules.maxSizeBytes && file.size > rules.maxSizeBytes) {
    const maxMB = (rules.maxSizeBytes / (1024 * 1024)).toFixed(0);
    return {
      valid: false,
      error: `File size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the ${maxMB} MB limit.`,
    };
  }

  return { valid: true, error: null };
}

/**
 * Get the first error message from a validation result.
 * @param {{ valid: boolean, errors: Array<{ field: string, message: string }> }} result
 * @returns {string|null}
 */
export function firstError(result) {
  if (result.valid || !result.errors || result.errors.length === 0) return null;
  return result.errors[0].message;
}

/**
 * Safely logs the raw error details to console.error and returns a generic,
 * user-friendly message to prevent internal leaks (paths, db errors, stack traces).
 * @param {Error|object|string} error - The raw error caught
 * @param {string} [defaultMsg] - Prefix or default message fallback
 * @returns {string}
 */
export function getFriendlyErrorMessage(error, defaultMsg = 'An unexpected system failure occurred.') {
  console.error('[System Debug Log] Detailed Error:', error);
  
  if (!error) return defaultMsg;
  const message = (error.message || String(error)).toLowerCase();

  // Network failures
  if (message.includes('fetch') || message.includes('network') || message.includes('failed to fetch')) {
    return 'Network connection failure. Please check your connectivity.';
  }
  // Database / Permission failures
  if (message.includes('permission denied') || message.includes('row-level security') || message.includes('violates row-level security')) {
    return 'Access Denied: You do not have permission to execute this operation.';
  }
  // Database constraint failures
  if (message.includes('duplicate key') || message.includes('unique constraint') || message.includes('already exists')) {
    return 'Validation Conflict: This registry already exists in the system.';
  }
  // Auth issues
  if (message.includes('invalid claim') || message.includes('jwt') || message.includes('token') || message.includes('session')) {
    return 'Authentication failure. Please re-authenticate and try again.';
  }

  return defaultMsg;
}

// Export schemas for testing/inspection
export { SCHEMAS, VALID_MOODS, VALID_ROLES, VALID_CLASS_GRADES, MAX_PDF_SIZE_BYTES };
