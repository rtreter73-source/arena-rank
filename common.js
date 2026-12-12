// ARENA RANK — общие helper'ы для публичной страницы и админ-панели.
(function (global) {
  'use strict';

  var A = {};

  A.$ = function (id) { return document.getElementById(id); };

  A.escapeHTML = function (value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  };

  A.safeHttpUrl = function (value) {
    var url = String(value == null ? '' : value).trim();
    return /^https?:\/\/\S+$/i.test(url) ? url : '';
  };

  A.isValidHttpUrl = function (value) {
    return A.safeHttpUrl(value).length > 0;
  };

  A.millis = function (value) {
    if (!value) return 0;
    if (typeof value.toMillis === 'function') return value.toMillis();
    if (typeof value.toDate === 'function') return value.toDate().getTime();
    if (typeof value.seconds === 'number') return value.seconds * 1000;
    return 0;
  };

  A.formatDate = function (value) {
    var ms = A.millis(value);
    return ms ? new Date(ms).toLocaleDateString('ru-RU') : '—';
  };

  A.toast = function (message, type) {
    var el = A.$('toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast show' + (type === 'error' ? ' error' : type === 'success' ? ' success' : '');
    clearTimeout(A.toast.timer);
    A.toast.timer = setTimeout(function () { el.className = 'toast'; }, 3600);
  };

  A.openModal = function (id) {
    var el = A.$(id);
    if (el) el.classList.remove('hidden');
  };

  A.closeModal = function (id) {
    var el = A.$(id);
    if (el) el.classList.add('hidden');
  };

  A.setMessage = function (id, text, type) {
    var el = A.$(id);
    if (!el) return;
    el.textContent = text || '';
    el.className = 'message' + (text ? ' visible' : '') + (type === 'success' ? ' success' : '');
  };

  // Показывает спиннер внутри кнопки на время асинхронного действия.
  A.busy = function (button, task) {
    if (button && button.disabled) return Promise.resolve(null);
    var html = button ? button.innerHTML : '';
    if (button) {
      button.disabled = true;
      button.innerHTML = '<span class="spinner" aria-hidden="true"></span> Работаем…';
    }
    return Promise.resolve()
      .then(task)
      .finally(function () {
        if (button) {
          button.disabled = false;
          button.innerHTML = html;
        }
      });
  };

  A.chunk = function (items, size) {
    var result = [];
    for (var i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
    return result;
  };

  A.intInRange = function (value, min, max) {
    var number = Number(value);
    return Number.isInteger(number) && number >= min && number <= max;
  };

  // Роль хранится только в Firestore и проверяется правилами безопасности.
  A.getRole = function (user) {
    if (!user || !global.db) return Promise.resolve(null);
    return global.db.collection('users').doc(user.uid).get()
      .then(function (snap) { return snap.exists ? (snap.data().role || null) : null; })
      .catch(function () { return null; });
  };

  A.watchRole = function (user, callback) {
    if (!user || !global.db) return function () {};
    return global.db.collection('users').doc(user.uid).onSnapshot(function (snap) {
      callback(snap.exists ? (snap.data().role || null) : null);
    }, function () { callback(null); });
  };

  A.assertAdmin = function (user) {
    return A.getRole(user).then(function (role) {
      if (role !== 'admin') throw new Error('Недостаточно прав: нужна роль администратора.');
      return true;
    });
  };

  // Человекочитаемые сообщения об ошибках Firebase Auth / Firestore.
  A.authError = function (error) {
    var code = (error && error.code) || '';
    var map = {
      'auth/invalid-email': 'Некорректный email.',
      'auth/user-not-found': 'Аккаунт не найден.',
      'auth/wrong-password': 'Неверный пароль.',
      'auth/invalid-credential': 'Неверный email или пароль.',
      'auth/email-already-in-use': 'Этот email уже зарегистрирован.',
      'auth/weak-password': 'Пароль слишком простой (минимум 6 символов).',
      'auth/too-many-requests': 'Слишком много попыток. Попробуйте позже.',
      'auth/network-request-failed': 'Нет соединения с сетью.',
      'permission-denied': 'Недостаточно прав для этого действия.'
    };
    return map[code] || 'Не удалось выполнить действие. Попробуйте ещё раз.';
  };

  // Собственный диалог подтверждения вместо window.confirm.
  function ensureConfirmModal() {
    if (A.$('confirm-modal')) return;
    var wrap = document.createElement('div');
    wrap.id = 'confirm-modal';
    wrap.className = 'modal hidden';
    wrap.innerHTML =
      '<div class="shade" data-close="confirm-modal"></div>' +
      '<div class="dialog" role="dialog" aria-modal="true">' +
        '<button class="x" type="button" data-close="confirm-modal" aria-label="Закрыть">×</button>' +
        '<h2 id="confirm-title">Подтвердите действие</h2>' +
        '<p class="dialog-text" id="confirm-text"></p>' +
        '<label class="hidden" id="confirm-text-field">' +
          'Для подтверждения введите <b id="confirm-word"></b>' +
          '<input id="confirm-input" type="text" autocomplete="off">' +
        '</label>' +
        '<div class="dialog-actions">' +
          '<button class="btn ghost" type="button" id="confirm-cancel">Отмена</button>' +
          '<button class="btn danger" type="button" id="confirm-ok">Подтвердить</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
  }

  A.confirmAction = function (options) {
    options = options || {};
    ensureConfirmModal();
    var modal = A.$('confirm-modal');
    var required = options.requireText || '';
    var input = A.$('confirm-input');

    A.$('confirm-title').textContent = options.title || 'Подтвердите действие';
    A.$('confirm-text').textContent = options.message || '';
    A.$('confirm-text-field').classList.toggle('hidden', !required);
    A.$('confirm-word').textContent = required;
    input.value = '';
    A.openModal('confirm-modal');

    return new Promise(function (resolve) {
      var closers = Array.prototype.slice.call(modal.querySelectorAll('[data-close]'));
      function finish(result) {
        A.closeModal('confirm-modal');
        A.$('confirm-ok').removeEventListener('click', ok);
        A.$('confirm-cancel').removeEventListener('click', cancel);
        closers.forEach(function (el) { el.removeEventListener('click', cancel); });
        document.removeEventListener('keydown', onKey);
        resolve(result);
      }
      function ok() {
        if (required && input.value.trim().toUpperCase() !== required.toUpperCase()) {
          input.classList.add('invalid');
          input.focus();
          return;
        }
        finish(true);
      }
      function cancel() { finish(false); }
      function onKey(event) { if (event.key === 'Escape') cancel(); }
      A.$('confirm-ok').addEventListener('click', ok);
      A.$('confirm-cancel').addEventListener('click', cancel);
      closers.forEach(function (el) { el.addEventListener('click', cancel); });
      document.addEventListener('keydown', onKey);
      setTimeout(function () { (required ? input : A.$('confirm-ok')).focus(); }, 30);
    });
  };

  document.addEventListener('click', function (event) {
    var closer = event.target.closest && event.target.closest('[data-close]');
    if (closer) A.closeModal(closer.getAttribute('data-close'));
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      ['confirm-modal', 'auth-modal', 'score-modal', 'game-modal', 'category-modal', 'result-modal', 'manual-result-modal']
        .forEach(function (id) { A.closeModal(id); });
    }
  });

  global.ARENA = A;
})(window);