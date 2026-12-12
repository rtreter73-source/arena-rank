// Конфигурация Firebase. Классический скрипт (не модуль) — работает и по file://
var firebaseConfig = {
  apiKey: "AIzaSyASBZW90dSbDXtWW8nQaz0aRAOsP0FO0Pk",
  authDomain: "arena-rank-6d647.firebaseapp.com",
  projectId: "arena-rank-6d647",
  storageBucket: "arena-rank-6d647.firebasestorage.app",
  messagingSenderId: "609420508871",
  appId: "1:609420508871:web:bc02cf7e0a99fa144408e2"
};

var firebaseApp = null;
var auth = null;
var db = null;
var storage = null;

try {
  firebaseApp = firebase.initializeApp(firebaseConfig);
  auth = firebase.auth();
  db = firebase.firestore();
  // Storage подключается только там, где загружен firebase-storage-compat.js.
  if (firebase.storage) storage = firebase.storage();
} catch (e) {
  console.error('Firebase init error:', e);
}
