// Модульный вариант инициализации Firebase.
// Текущие страницы используют compat-скрипты и js/firebase-config.js,
// поэтому этот файл не подключается. Перед его использованием загрузите
// js/firebase-config.js — он создаёт глобальный объект window.firebaseConfig.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

if (!window.firebaseConfig) {
  throw new Error("Загрузите js/firebase-config.js до js/firebase.js");
}

export const app = initializeApp(window.firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
