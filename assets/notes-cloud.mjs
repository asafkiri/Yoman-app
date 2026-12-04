import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { collection, doc, getDocFromServer, getFirestore, onSnapshot, runTransaction } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

// Public configuration for the registered web app. Firestore Rules enforce permissions.
const app = initializeApp({
  apiKey: "AIzaSyDuCtdNY2pyiHkkh1-gb2Y3pMY2FDf6osI",
  authDomain: "projekt-f71c6.firebaseapp.com",
  projectId: "projekt-f71c6",
  appId: "1:1036879281618:web:205aa334231468591bdc0b"
});
const auth = getAuth(app);
const db = getFirestore(app);
const notes = collection(db, 'yomanProjectNotes');
const fields = ['text', 'topic', 'origin', 'state', 'done'];

export function watchAccess(callback, error) {
  let change = 0;
  const unsubscribe = onAuthStateChanged(auth, async user => {
    const current = ++change;
    callback(Boolean(user), false);
    if (!user?.emailVerified || !user.email) return;
    try {
      const membership = await getDocFromServer(doc(db, 'yomanNoteEditors', user.email));
      if (change === current) callback(true, membership.exists() && membership.data().enabled === true);
    } catch (err) {
      if (change === current) error(err);
    }
  }, error);
  return () => { change++; unsubscribe(); };
}

export function watchNotes(callback, error) {
  return onSnapshot(notes, { includeMetadataChanges: true }, snapshot => {
    if (snapshot.metadata.fromCache && snapshot.empty) return;
    const entries = snapshot.docs.map(record => ({ ...record.data(), id: record.id }));
    entries.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || a.id.localeCompare(b.id));
    callback(entries);
  }, error);
}

export function login() {
  return signInWithPopup(auth, new GoogleAuthProvider());
}

export function logout() {
  return signOut(auth);
}

export function save(previous, next) {
  const ref = doc(notes, (previous || next).id);
  return runTransaction(db, async transaction => {
    const record = await transaction.get(ref);
    const data = record.data();
    if (previous ? !data || fields.some(field => data[field] !== previous[field]) : record.exists()) return false;
    if (next) {
      const clean = Object.fromEntries(fields.map(field => [field, next[field]]));
      transaction.set(ref, { ...clean, createdAt: data?.createdAt ?? Date.now() });
    } else {
      transaction.delete(ref);
    }
    return true;
  });
}
