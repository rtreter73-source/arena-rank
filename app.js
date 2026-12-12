// ARENA RANK — публичная страница: рейтинг, каталог, авторизация и отправка результатов.
(function () {
  'use strict';

  var A = window.ARENA;
  var $ = A.$;
  var user = null;
  var role = null;
  var stopRoleWatch = null;
  var scores = [];
  var games = [];
  var categories = [];

  function setTab(name) {
    document.querySelectorAll('[data-tab]').forEach(function (button) {
      button.classList.toggle('active', button.getAttribute('data-tab') === name);
    });
    $('login-form').classList.toggle('hidden', name !== 'login');
    $('register-form').classList.toggle('hidden', name !== 'register');
    $('auth-title').textContent = name === 'login' ? 'Вход в аккаунт' : 'Создать аккаунт';
    A.setMessage('auth-message', '');
  }

  function openAuth(tab) { setTab(tab); A.openModal('auth-modal'); }

  $('login-open').addEventListener('click', function () { openAuth('login'); });
  $('register-open').addEventListener('click', function () { openAuth('register'); });
  document.querySelectorAll('[data-tab]').forEach(function (button) {
    button.addEventListener('click', function () { setTab(button.getAttribute('data-tab')); });
  });

  $('menu').addEventListener('click', function () { $('nav').classList.toggle('open'); });
  $('nav').addEventListener('click', function (event) {
    if (event.target.closest('a')) $('nav').classList.remove('open');
  });

  if (!window.auth || !window.db) {
    $('scores-body').innerHTML = '<tr><td colspan="5" class="empty">Firebase не инициализирован. Проверьте js/firebase-config.js</td></tr>';
    $('catalog-grid').innerHTML = '<p class="empty">Firebase не инициализирован.</p>';
    A.toast('Не удалось подключиться к Firebase', 'error');
    return;
  }

  function normalizeGame(doc) {
    var data = doc.data() || {};
    return {
      id: doc.id,
      title: String(data.title || ''),
      description: String(data.description || ''),
      categoryId: String(data.categoryId || ''),
      genre: String(data.genre || ''),
      rating: typeof data.rating === 'number' ? data.rating : null,
      imageUrl: A.safeHttpUrl(data.imageUrl),
      linkUrl: A.safeHttpUrl(data.linkUrl),
      published: data.published !== false,
      order: Number(data.order) || 0,
      popularity: Number(data.popularity) || 0,
      createdAt: data.createdAt
    };
  }

  function normalizeScore(doc) {
    var data = doc.data() || {};
    return {
      id: doc.id,
      uid: String(data.uid || ''),
      playerName: String(data.playerName || 'Игрок'),
      gameId: String(data.gameId || ''),
      gameTitle: String(data.gameTitle || '—'),
      score: Number(data.score) || 0,
      note: String(data.note || ''),
      createdAt: data.createdAt
    };
  }

  function publicGames() {
    var sorted = games.filter(function (game) {
      return game.published && game.title.length > 1;
    }).sort(function (a, b) {
      if (a.order !== b.order) return a.order - b.order;
      return a.title.localeCompare(b.title, 'ru');
    });
    var seenTitles = Object.create(null);
    return sorted.filter(function (game) {
      var key = game.title.trim().toLocaleLowerCase('ru');
      if (seenTitles[key]) return false;
      seenTitles[key] = true;
      return true;
    });
  }

  function categoryName(id) {
    var found = categories.find(function (category) { return category.id === id; });
    return found ? found.name : '';
  }

  function updateUserUI() {
    $('login-open').classList.toggle('hidden', !!user);
    $('register-open').classList.toggle('hidden', !!user);
    $('logout').classList.toggle('hidden', !user);
    $('user-name').textContent = user ? (user.displayName || user.email || '') : '';
    $('admin-link').classList.toggle('hidden', role !== 'admin');
  }

  auth.onAuthStateChanged(function (nextUser) {
    user = nextUser;
    role = null;
    if (stopRoleWatch) { stopRoleWatch(); stopRoleWatch = null; }
    updateUserUI();
    if (!user) return;
    stopRoleWatch = A.watchRole(user, function (nextRole) {
      role = nextRole;
      updateUserUI();
    });
  });

  db.collection('games').where('published', '==', true).onSnapshot(function (snap) {
    games = snap.docs.map(normalizeGame);
    fillFilters();
  }, function (error) {
    $('catalog-grid').innerHTML = '<p class="empty">Не удалось загрузить каталог: ' + A.escapeHTML(error.message) + '</p>';
  });

  db.collection('categories').onSnapshot(function (snap) {
    categories = snap.docs.map(function (doc) {
      var data = doc.data() || {};
      return { id: doc.id, name: String(data.name || ''), active: data.active !== false, order: Number(data.order) || 0 };
    }).filter(function (category) { return category.active && category.name; })
      .sort(function (a, b) { return a.order - b.order || a.name.localeCompare(b.name, 'ru'); });
    fillFilters();
  }, function () {
    categories = [];
    fillFilters();
  });

  db.collection('scores').onSnapshot(function (snap) {
    scores = snap.docs.map(normalizeScore);
    fillFilters();
  }, function (error) {
    $('scores-body').innerHTML = '<tr><td colspan="5" class="empty">Не удалось загрузить рейтинг: ' + A.escapeHTML(error.message) + '</td></tr>';
  });

  function fillFilters() {
    var list = publicGames();
    var leaderboardSelect = $('score-game');
    var oldLeaderboardGame = leaderboardSelect.value;
    leaderboardSelect.innerHTML = '<option value="all">Все игры</option>' + list.map(function (game) {
      return '<option value="' + A.escapeHTML(game.id) + '">' + A.escapeHTML(game.title) + '</option>';
    }).join('');
    leaderboardSelect.value = list.some(function (game) { return game.id === oldLeaderboardGame; }) ? oldLeaderboardGame : 'all';

    var submitSelect = $('score-game-select');
    var oldSubmitGame = submitSelect.value;
    submitSelect.innerHTML = '<option value="">Выбери игру</option>' + list.map(function (game) {
      return '<option value="' + A.escapeHTML(game.id) + '">' + A.escapeHTML(game.title) + '</option>';
    }).join('');
    submitSelect.value = list.some(function (game) { return game.id === oldSubmitGame; }) ? oldSubmitGame : '';

    var categorySelect = $('catalog-category');
    var oldCategory = categorySelect.value;
    var usedCategories = {};
    list.forEach(function (game) { if (game.categoryId) usedCategories[game.categoryId] = true; });
    var options = categories.filter(function (category) { return usedCategories[category.id]; });
    categorySelect.innerHTML = '<option value="all">Все категории</option>' + options.map(function (category) {
      return '<option value="' + A.escapeHTML(category.id) + '">' + A.escapeHTML(category.name) + '</option>';
    }).join('');
    categorySelect.value = options.some(function (category) { return category.id === oldCategory; }) ? oldCategory : 'all';

    renderCatalog();
    renderLeaderboard();
    renderStats();
  }

  function renderCatalog() {
    var query = $('catalog-search').value.trim().toLowerCase();
    var categoryId = $('catalog-category').value;
    var list = publicGames().filter(function (game) {
      var haystack = (game.title + ' ' + game.description + ' ' + game.genre + ' ' + categoryName(game.categoryId)).toLowerCase();
      return (!query || haystack.indexOf(query) !== -1) &&
        (categoryId === 'all' || game.categoryId === categoryId);
    });

    $('games-total').textContent = list.length + (list.length === 1 ? ' игра' : ' игр');
    $('catalog-grid').innerHTML = list.length ? list.map(function (game) {
      var cover = game.imageUrl
        ? '<img src="' + A.escapeHTML(game.imageUrl) + '" alt="Обложка игры ' + A.escapeHTML(game.title) + '" loading="lazy">'
        : A.escapeHTML(game.title.slice(0, 2).toUpperCase());
      var category = categoryName(game.categoryId) || game.genre || 'Игра';
      var rating = game.rating !== null ? '★ ' + game.rating.toFixed(1) : '';
      return '<article class="game-card">' +
          '<div class="game-cover">' + cover + '</div>' +
          '<div class="game-card-body">' +
            '<h3>' + A.escapeHTML(game.title) + '</h3>' +
            (game.description ? '<p>' + A.escapeHTML(game.description) + '</p>' : '') +
            '<div class="game-meta">' +
              '<span class="chip">' + A.escapeHTML(category) + '</span>' +
              (rating ? '<span class="chip">' + rating + '</span>' : '') +
              '<button class="btn ghost btn-sm" type="button" data-game-filter="' + A.escapeHTML(game.id) + '">Рейтинг</button>' +
              (game.linkUrl ? '<a class="btn ghost btn-sm" href="' + A.escapeHTML(game.linkUrl) + '" target="_blank" rel="noopener">Игра ↗</a>' : '') +
            '</div>' +
          '</div>' +
        '</article>';
    }).join('') : '<p class="empty">Игры не найдены.</p>';
  }

  function rankMap() {
    var sorted = scores.slice().sort(function (a, b) { return b.score - a.score; });
    var map = {};
    var previousScore = null;
    var previousRank = 0;
    sorted.forEach(function (item, index) {
      var rank = item.score === previousScore ? previousRank : index + 1;
      map[item.id] = rank;
      previousScore = item.score;
      previousRank = rank;
    });
    return map;
  }

  function renderLeaderboard() {
    var game = $('score-game').value;
    var query = $('score-search').value.trim().toLowerCase();
    var sort = $('score-sort').value;
    var ranks = rankMap();

    var rows = scores.filter(function (score) {
      var matchesGame = game === 'all'
        || score.gameId === game
        || (!score.gameId && games.some(function (item) {
             return item.id === game && item.title === score.gameTitle;
           }));
      var haystack = (score.playerName + ' ' + score.gameTitle).toLowerCase();
      return matchesGame && (!query || haystack.indexOf(query) !== -1);
    });

    if (sort === 'asc') rows.sort(function (a, b) { return a.score - b.score; });
    else if (sort === 'name') rows.sort(function (a, b) { return a.playerName.localeCompare(b.playerName, 'ru'); });
    else if (sort === 'date') rows.sort(function (a, b) { return A.millis(b.createdAt) - A.millis(a.createdAt); });
    else rows.sort(function (a, b) { return b.score - a.score; });

    $('scores-body').innerHTML = rows.length ? rows.map(function (score) {
      var position = String(ranks[score.id] || 0).padStart(2, '0');
      return '<tr>' +
          '<td><b>' + position + '</b></td>' +
          '<td>' + A.escapeHTML(score.playerName) +
            (score.note ? '<span class="note">' + A.escapeHTML(score.note) + '</span>' : '') + '</td>' +
          '<td><span class="chip">' + A.escapeHTML(score.gameTitle) + '</span></td>' +
          '<td><b>' + score.score.toLocaleString('ru-RU') + '</b></td>' +
          '<td>' + A.formatDate(score.createdAt) + '</td>' +
        '</tr>';
    }).join('') : '<tr><td colspan="5" class="empty">Результатов не найдено.</td></tr>';

    $('scores-count').textContent = 'Показано ' + rows.length + ' из ' + scores.length;
  }

  function renderStats() {
    var best = scores.length ? Math.max.apply(null, scores.map(function (score) { return score.score; })) : 0;
    var players = new Set(scores.map(function (score) { return score.uid || score.playerName; })).size;
    $('stat-players').textContent = players;
    $('stat-scores').textContent = scores.length;
    $('stat-games').textContent = publicGames().length;
    $('stat-best').textContent = scores.length ? best.toLocaleString('ru-RU') : '—';

    var leader = scores.length ? scores.slice().sort(function (a, b) { return b.score - a.score; })[0] : null;
    $('hero-best').textContent = leader ? leader.score.toLocaleString('ru-RU') : '—';
    $('hero-best-player').textContent = leader ? leader.playerName + ' · ' + leader.gameTitle : 'Пока нет результатов';
  }

  ['score-game', 'score-sort'].forEach(function (id) { $(id).addEventListener('change', renderLeaderboard); });
  $('score-search').addEventListener('input', renderLeaderboard);
  $('catalog-search').addEventListener('input', renderCatalog);
  $('catalog-category').addEventListener('change', renderCatalog);

  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-game-filter]');
    if (!button) return;
    $('score-game').value = button.getAttribute('data-game-filter');
    renderLeaderboard();
    $('toplist').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('login-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var email = $('login-email').value.trim();
    var password = $('login-password').value;
    A.busy(event.submitter, function () {
      return auth.signInWithEmailAndPassword(email, password).then(function () {
        A.setMessage('auth-message', '');
        A.closeModal('auth-modal');
        $('login-form').reset();
        A.toast('Вход выполнен', 'success');
      });
    }).catch(function (error) { A.setMessage('auth-message', A.authError(error)); });
  });

  $('register-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var name = $('reg-name').value.trim();
    var email = $('reg-email').value.trim();
    var password = $('reg-password').value;
    if (name.length < 2 || name.length > 40) {
      A.setMessage('auth-message', 'Ник должен содержать от 2 до 40 символов.');
      return;
    }
    A.busy(event.submitter, function () {
      return auth.createUserWithEmailAndPassword(email, password).then(function (result) {
        return result.user.updateProfile({ displayName: name }).then(function () {
          return db.collection('users').doc(result.user.uid).set({
            name: name,
            email: email,
            role: 'user',
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });
        });
      }).then(function () {
        A.setMessage('auth-message', '');
        A.closeModal('auth-modal');
        $('register-form').reset();
        A.toast('Аккаунт создан', 'success');
      });
    }).catch(function (error) { A.setMessage('auth-message', A.authError(error)); });
  });

  $('logout').addEventListener('click', function () {
    A.busy(this, function () {
      return auth.signOut().then(function () { A.toast('Вы вышли из аккаунта', 'success'); });
    }).catch(function (error) { A.toast(A.authError(error), 'error'); });
  });

  $('score-open').addEventListener('click', function () {
    if (!user) {
      openAuth('login');
      A.setMessage('auth-message', 'Войдите в аккаунт, чтобы отправить результат.');
      return;
    }
    if (!publicGames().length) {
      A.toast('В каталоге нет игр. Они появятся после добавления администратором.', 'error');
      return;
    }
    A.setMessage('score-message', '');
    A.openModal('score-modal');
  });

  $('score-form').addEventListener('submit', function (event) {
    event.preventDefault();
    if (!user) return;
    var gameId = $('score-game-select').value;
    var game = games.find(function (item) { return item.id === gameId; });
    var score = Number($('score-value').value);
    var note = $('score-note').value.trim();

    if (!game) { A.setMessage('score-message', 'Выберите игру.'); return; }
    if (!A.intInRange(score, 0, 100000000)) { A.setMessage('score-message', 'Очки должны быть целым числом от 0 до 100 000 000.'); return; }
    if (note.length > 100) { A.setMessage('score-message', 'Комментарий не длиннее 100 символов.'); return; }

    A.busy(event.submitter, function () {
      return db.collection('scores').add({
        uid: user.uid,
        playerName: (user.displayName || user.email || '').slice(0, 40),
        gameId: game.id,
        gameTitle: game.title,
        score: score,
        note: note,
        positionManual: false,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }).then(function () {
        A.setMessage('score-message', '');
        A.closeModal('score-modal');
        $('score-form').reset();
        A.toast('Результат опубликован', 'success');
      });
    }).catch(function (error) {
      A.setMessage('score-message', A.authError(error));
    });
  });
})();