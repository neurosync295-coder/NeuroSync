// Web Crypto API wrapper for E2E encryption
// X25519 key exchange + AES-GCM encryption

const CRYPTO_DB_NAME = 'neurosync-crypto';
const CRYPTO_DB_VERSION = 1;
const STORES = {
  MY_KEYS: 'my_keys',           // { id: 'x25519', privateKey, publicKey, createdAt }
  CONV_KEYS: 'conversation_keys', // { conversationId: friendId, key: CryptoKey, iv: number, friendPublicKey, createdAt }
  PUBLIC_KEYS: 'public_keys',    // { friendId, publicKey, fetchedAt }
};

let dbPromise = null;

function getCryptoDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(CRYPTO_DB_NAME, CRYPTO_DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORES.MY_KEYS)) {
        db.createObjectStore(STORES.MY_KEYS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.CONV_KEYS)) {
        const store = db.createObjectStore(STORES.CONV_KEYS, { keyPath: 'conversationId' });
        store.createIndex('friendId', 'friendId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.PUBLIC_KEYS)) {
        db.createObjectStore(STORES.PUBLIC_KEYS, { keyPath: 'friendId' });
      }
    };
  });
  return dbPromise;
}

// --- Key Generation ---

export async function generateX25519KeyPair() {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'X25519' },
    true,
    ['deriveKey', 'deriveBits']
  );
  const publicKeyRaw = await crypto.subtle.exportKey('raw', keyPair.publicKey);
  const privateKeyRaw = await crypto.subtle.exportKey('pkcs8', keyPair.privateKey);
  return {
    publicKey: keyPair.publicKey,
    privateKey: keyPair.privateKey,
    publicKeyRaw: new Uint8Array(publicKeyRaw),
    privateKeyRaw: new Uint8Array(privateKeyRaw),
  };
}

export async function importX25519PublicKey(raw) {
  return crypto.subtle.importKey('raw', raw, { name: 'ECDH', namedCurve: 'X25519' }, true, []);
}

export async function importX25519PrivateKey(pkcs8) {
  return crypto.subtle.importKey('pkcs8', pkcs8, { name: 'ECDH', namedCurve: 'X25519' }, true, ['deriveKey', 'deriveBits']);
}

// --- Key Agreement ---

export async function deriveSharedKey(myPrivateKey, theirPublicKey) {
  const sharedSecret = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: theirPublicKey },
    myPrivateKey,
    256
  );
  return crypto.subtle.importKey('raw', sharedSecret, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// Derive a conversation key from shared secret + context
export async function deriveConversationKey(sharedKey, conversationId, salt) {
  const keyMaterial = await crypto.subtle.exportKey('raw', sharedKey);
  const baseKey = await crypto.subtle.importKey('raw', keyMaterial, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: salt || new Uint8Array(32),
      info: new TextEncoder().encode(`neurosync-chat-${conversationId}`),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// --- AES-GCM Encryption/Decryption ---

export async function encryptMessage(key, plaintext, associatedData = new Uint8Array()) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: associatedData },
    key,
    encoded
  );
  return { iv, ciphertext: new Uint8Array(ciphertext) };
}

export async function decryptMessage(key, iv, ciphertext, associatedData = new Uint8Array()) {
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: associatedData },
    key,
    ciphertext
  );
  return new TextDecoder().decode(decrypted);
}

// Encrypt file (streaming for large files)
export async function encryptFile(key, file) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const chunkSize = 64 * 1024; // 64KB chunks
  const fileSize = file.size;
  const chunks = Math.ceil(fileSize / chunkSize);

  const encryptedChunks = [];
  let offset = 0;

  for (let i = 0; i < chunks; i++) {
    const chunk = file.slice(offset, offset + chunkSize);
    const arrayBuffer = await chunk.arrayBuffer();
    const isLast = i === chunks - 1;

    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv.buffer, 0, 12) },
      key,
      arrayBuffer
    );

    encryptedChunks.push(new Uint8Array(encrypted));
    offset += chunkSize;
  }

  // Concatenate all chunks
  const totalLength = encryptedChunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(totalLength);
  let pos = 0;
  for (const chunk of encryptedChunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }

  return { iv, ciphertext: result };
}

export async function decryptFile(key, iv, ciphertext) {
  const chunkSize = 64 * 1024 + 16; // encrypted chunk size (AES-GCM adds 16 bytes auth tag)
  const chunks = Math.ceil(ciphertext.length / chunkSize);

  const decryptedChunks = [];
  let offset = 0;

  for (let i = 0; i < chunks; i++) {
    const chunk = ciphertext.slice(offset, offset + chunkSize);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv.buffer, 0, 12) },
      key,
      chunk
    );
    decryptedChunks.push(new Uint8Array(decrypted));
    offset += chunkSize;
  }

  const totalLength = decryptedChunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(totalLength);
  let pos = 0;
  for (const chunk of decryptedChunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }

  return result;
}

// --- IndexedDB Storage ---

export async function storeMyKeys(keyPair) {
  const db = await getCryptoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.MY_KEYS, 'readwrite');
    tx.objectStore(STORES.MY_KEYS).put({
      id: 'x25519',
      privateKey: keyPair.privateKeyRaw,
      publicKey: keyPair.publicKeyRaw,
      createdAt: Date.now(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getMyKeys() {
  const db = await getCryptoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.MY_KEYS, 'readonly');
    const request = tx.objectStore(STORES.MY_KEYS).get('x25519');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function storeConversationKey(conversationId, friendId, key, iv, friendPublicKey) {
  const db = await getCryptoDB();
  const keyRaw = await crypto.subtle.exportKey('raw', key);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.CONV_KEYS, 'readwrite');
    tx.objectStore(STORES.CONV_KEYS).put({
      conversationId,
      friendId,
      key: new Uint8Array(keyRaw),
      iv: Number(iv), // Store IV counter for message sequencing
      friendPublicKey,
      createdAt: Date.now(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getConversationKey(conversationId) {
  const db = await getCryptoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.CONV_KEYS, 'readonly');
    const request = tx.objectStore(STORES.CONV_KEYS).get(conversationId);
    request.onsuccess = async () => {
      const result = request.result;
      if (!result) return resolve(null);
      const key = await crypto.subtle.importKey('raw', result.key, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      resolve({ ...result, key });
    };
    request.onerror = () => reject(request.error);
  });
}

export async function getConversationKeyByFriendId(friendId) {
  const db = await getCryptoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.CONV_KEYS, 'readonly');
    const index = tx.objectStore(STORES.CONV_KEYS).index('friendId');
    const request = index.get(friendId);
    request.onsuccess = async () => {
      const result = request.result;
      if (!result) return resolve(null);
      const key = await crypto.subtle.importKey('raw', result.key, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      resolve({ ...result, key });
    };
    request.onerror = () => reject(request.error);
  });
}

export async function incrementConversationIV(conversationId) {
  const db = await getCryptoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.CONV_KEYS, 'readwrite');
    const store = tx.objectStore(STORES.CONV_KEYS);
    const getReq = store.get(conversationId);
    getReq.onsuccess = () => {
      const result = getReq.result;
      if (result) {
        result.iv = (result.iv || 0) + 1;
        store.put(result);
      }
      tx.oncomplete = () => resolve(result?.iv || 0);
      tx.onerror = () => reject(tx.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

export async function storePublicKey(friendId, publicKeyRaw) {
  const db = await getCryptoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.PUBLIC_KEYS, 'readwrite');
    tx.objectStore(STORES.PUBLIC_KEYS).put({
      friendId,
      publicKey: publicKeyRaw,
      fetchedAt: Date.now(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getPublicKey(friendId) {
  const db = await getCryptoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.PUBLIC_KEYS, 'readonly');
    const request = tx.objectStore(STORES.PUBLIC_KEYS).get(friendId);
    request.onsuccess = () => resolve(request.result?.publicKey);
    request.onerror = () => reject(request.error);
  });
}

export async function clearAllKeys() {
  const db = await getCryptoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORES.MY_KEYS, STORES.CONV_KEYS, STORES.PUBLIC_KEYS], 'readwrite');
    tx.objectStore(STORES.MY_KEYS).clear();
    tx.objectStore(STORES.CONV_KEYS).clear();
    tx.objectStore(STORES.PUBLIC_KEYS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- High-level API ---

export async function initializeMyKeys() {
  const existing = await getMyKeys();
  if (existing) {
    const privateKey = await importX25519PrivateKey(existing.privateKey);
    const publicKey = await importX25519PublicKey(existing.publicKey);
    return { privateKey, publicKey, publicKeyRaw: existing.publicKey };
  }
  const keyPair = await generateX25519KeyPair();
  await storeMyKeys(keyPair);
  return keyPair;
}

export async function getOrCreateConversationKey(myId, friendId, supabase) {
  const conversationId = [myId, friendId].sort().join('_');

  // Check local cache first
  let conv = await getConversationKey(conversationId);
  if (conv) return { conversationId, key: conv.key, iv: conv.iv };

  // Fetch friend's public key from server
  let friendPublicKeyRaw = await getPublicKey(friendId);
  if (!friendPublicKeyRaw) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('public_key')
      .eq('id', friendId)
      .maybeSingle();
    if (profile?.public_key) {
      friendPublicKeyRaw = Uint8Array.from(atob(profile.public_key), c => c.charCodeAt(0));
      await storePublicKey(friendId, friendPublicKeyRaw);
    }
  }
  if (!friendPublicKeyRaw) throw new Error('Friend has no public key (encryption not set up)');

  // Get my keys
  const myKeys = await initializeMyKeys();
  const friendPublicKey = await importX25519PublicKey(friendPublicKeyRaw);

  // Derive shared secret and conversation key
  const sharedKey = await deriveSharedKey(myKeys.privateKey, friendPublicKey);
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const convKey = await deriveConversationKey(sharedKey, conversationId, salt);

  // Store locally
  await storeConversationKey(conversationId, friendId, convKey, 0, friendPublicKeyRaw);

  return { conversationId, key: convKey, iv: 0 };
}

export function arrayBufferToBase64(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)));
}

export function base64ToArrayBuffer(b64) {
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer;
}

export function uint8ArrayToBase64(arr) {
  return btoa(String.fromCharCode(...arr));
}

export function base64ToUint8Array(b64) {
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}