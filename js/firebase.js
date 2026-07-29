/* SpotlightAI - Firebase & Cloud Integration Module */

// Default Firebase Configuration (Update with your project keys)
const firebaseConfig = {
  apiKey: "AIzaSyDMkqSx3YcxDN5ROX5e4FDdrRXpqXIgKrk",
  authDomain: "spotlightai-9d083.firebaseapp.com",
  projectId: "spotlightai-9d083",
  storageBucket: "spotlightai-9d083.firebasestorage.app",
  messagingSenderId: "1075372435290",
  appId: "1:1075372435290:web:4aa6f144088e5e82d63563"
};

let app = null;
let auth = null;
let db = null;
let storage = null;
let isFirebaseAvailable = false;

// Mock local storage for demo mode when Firebase is not connected or in offline mode
const LOCAL_STORAGE_HISTORY_KEY = "spotlightai_local_history";
const LOCAL_STORAGE_USER_KEY = "spotlightai_local_user";

export function initFirebase() {
  try {
    if (window.firebase && window.firebase.initializeApp) {
      app = window.firebase.initializeApp(firebaseConfig);
      auth = window.firebase.auth();
      db = window.firebase.firestore();
      storage = window.firebase.storage();
      isFirebaseAvailable = true;
      console.log("SpotlightAI: Firebase initialized successfully.");
    } else {
      console.warn("SpotlightAI: Firebase SDK not detected. Operating in Local Demo Mode.");
    }
  } catch (err) {
    console.warn("SpotlightAI: Firebase init fallback to Local Demo Mode:", err.message);
    isFirebaseAvailable = false;
  }
}

export function getAuthInstance() {
  return auth;
}

export function getDbInstance() {
  return db;
}

export function getStorageInstance() {
  return storage;
}

export function getUserCollection() {
  if (!db) throw new Error('Firestore not initialized');
  return db.collection('users');
}

export function getUserDocRef(userId) {
  if (!db) throw new Error('Firestore not initialized');
  return getUserCollection().doc(userId);
}

export function getUserHistoryCollection(userId) {
  if (!db) throw new Error('Firestore not initialized');
  return getUserCollection().doc(userId).collection('history');
}

export async function ensureUserProfile(user) {
  if (!db) throw new Error('Firestore not initialized');
  if (!user || !user.uid) return false;

  const userDoc = getUserDocRef(user.uid);

  const created = await db.runTransaction(async (tx) => {
    const snap = await tx.get(userDoc);
    if (snap.exists) {
      return false;
    }

    tx.set(userDoc, {
      name: user.displayName || user.name || user.email?.split('@')[0] || 'User',
      email: user.email || null,
      createdAt: window.firebase.firestore.FieldValue.serverTimestamp()
    });

    return true;
  });

  return created;
}

export async function incrementUserCount() {
  const counterDoc = getUserCounterDoc();
  const newCount = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(counterDoc);
    const current = snapshot.exists && typeof snapshot.data().count === 'number' ? snapshot.data().count : 0;
    const next = current + 1;
    transaction.set(counterDoc, { count: next }, { merge: true });
    return next;
  });
  return newCount;
}

export function isCloudAvailable() {
  return isFirebaseAvailable;
}

// Local Fallback Storage Helpers
export function saveLocalDetection(record) {
  const history = getLocalDetections();
  history.unshift(record);
  localStorage.setItem(LOCAL_STORAGE_HISTORY_KEY, JSON.stringify(history.slice(0, 50)));
}

export function getLocalDetections() {
  const data = localStorage.getItem(LOCAL_STORAGE_HISTORY_KEY);
  return data ? JSON.parse(data) : [];
}

export async function clearUserHistory(userId) {
  const userHistory = getUserHistoryCollection(userId);
  const query = await userHistory.get();
  const batch = db.batch();
  query.forEach(doc => batch.delete(doc.ref));
  await batch.commit();
}

export function saveLocalUser(user) {
  localStorage.setItem(LOCAL_STORAGE_USER_KEY, JSON.stringify(user));
}

export function getLocalUser() {
  const data = localStorage.getItem(LOCAL_STORAGE_USER_KEY);
  return data ? JSON.parse(data) : null;
}
