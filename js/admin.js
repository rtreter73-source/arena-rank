// ARENA RANK — админ-панель. Все действия дополнительно проверяются правилами Firestore/Storage.
(function () {
  'use strict';

  var A = window.ARENA;
  var $ = A.$;
  var state = {
    user: null,
    games: [],
    categories: [],
    results: [],
    rawGames: [],
    rawCategories: [],
    rawResults: [],
    editingGameId: null,
    editingCategoryId: null,
    editingResultId: null,
    loading: false
  };

  var PANELS = ['overview', 'games', 'categories', 'leaderboard'];

  function message(id, text, type) { A.setMessage(id, text, type); }

  function setAccess(html, loading) {
    var status = $('access-status');
    status.innerHTML = html;
    status.classList.toggle('loading', !!loading);
    status.classList.remove('hidden');
  }

  function deny(reason) {
    state.user = state.user || null;
    $('admin-content').classList.add('hidden');
    var text = reason || 'Нужна учётная запись с ролью администратора. Роль назначается в Firebase Console.';
    setAccess('<h2>Доступ ограничен</h2><p>' + A.escapeHTML(text) + '</p>' +
      '<a class="btn" href="index.html">На главную</a>');
  }

  function setLoading(value) {
    state.loading = value;
    document.querySelectorAll('.admin-panel .btn').forEach(function (button) {
      if (button.id !== 'admin-logout') button.setAttribute('aria-busy', value ? 'true' : 'false');
    });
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

  function normalizeCategory(doc) {
    var data = doc.data() || {};
    return {
      id: doc.id,
      name: String(data.name || ''),
      description: String(data.description || ''),
      active: data.active !== false,
      order: Number(data.order) || 0
    };
  }

  function normalizeResult(doc) {
    var data = doc.data() || {};
    return {
      id: doc.id,
      uid: String(data.uid || ''),
      playerName: String(data.playerName || 'Игрок'),
      gameId: String(data.gameId || ''),
      gameTitle: String(data.gameTitle || '—'),
      score: Number(data.score) || 0,
      note: String(data.note || ''),
      position: Number(data.position) || 0,
      positionManual: data.positionManual === true,
      createdAt: data.createdAt
    };
  }

  function commitWrites(writes) {
    if (!writes.length) return Promise.resolve();
    return Promise.all(A.chunk(writes, 400).map(function (part) {
      var batch = db.batch();
      part.forEach(function (write) {
        if (write.delete) batch.delete(write.ref);
        else batch.update(write.ref, write.data);
      });
      return batch.commit();
    }));
  }

  // Добавляет недостающие поля в старые документы, не изменяя существующие значения.
  function migrateIfNeeded() {
    var writes = [];

    state.rawGames.forEach(function (doc, index) {
      var data = doc.data() || {};
      var patch = {};
      if (typeof data.published !== 'boolean') patch.published = true;
      if (typeof data.order !== 'number') patch.order = index * 10;
      if (typeof data.popularity !== 'number') patch.popularity = 0;
      if (typeof data.description !== 'string') patch.description = '';
      if (typeof data.categoryId !== 'string') patch.categoryId = '';
      if (typeof data.linkUrl !== 'string') patch.linkUrl = '';
      if (typeof data.genre !== 'string') patch.genre = '';
      if (Object.keys(patch).length) writes.push({ ref: doc.ref, data: patch });
    });

    state.rawCategories.forEach(function (doc) {
      var data = doc.data() || {};
      var patch = {};
      if (typeof data.active !== 'boolean') patch.active = true;
      if (typeof data.order !== 'number') patch.order = 0;
      if (typeof data.description !== 'string') patch.description = '';
      if (Object.keys(patch).length) writes.push({ ref: doc.ref, data: patch });
    });

    var usedManual = {};
    state.rawResults.forEach(function (doc) {
      var data = doc.data() || {};
      if (data.positionManual === true && Number.isInteger(data.position) && data.position > 0) {
        usedManual[data.position] = true;
      }
      var patch = {};
      if (typeof data.positionManual !== 'boolean') patch.positionManual = false;
      if ('position' in data && data.positionManual !== true) {
        patch.position = firebase.firestore.FieldValue.delete();
      }
      if (Object.keys(patch).length) writes.push({ ref: doc.ref, data: patch });
    });

    var next = 1;
    state.rawResults.slice().sort(function (a, b) {
      return (Number(b.data().score) || 0) - (Number(a.data().score) || 0);
    }).forEach(function (doc) {
      var data = doc.data() || {};
      var patch = {};
      if (data.positionManual === true && Number.isInteger(data.position) && data.position > 0) {
        // Ручная позиция сохраняется как есть.
      } else {
        while (usedManual[next]) next++;
        patch.position = next;
        patch.positionManual = false;
        next++;
      }
      if (typeof data.note !== 'string') patch.note = '';
      if (typeof data.gameId !== 'string') patch.gameId = '';
      if (Object.keys(patch).length) writes.push({ ref: doc.ref, data: patch });
    });

    return commitWrites(writes).then(function () { return writes.length; });
  }

  function getCollection(name) {
    return db.collection(name).get().catch(function (error) {
      if (error && (error.code === 'permission-denied' || /permission/i.test(error.message))) {
        return { docs: [] };
      }
      throw error;
    });
  }

  function fetchAll() {
    return Promise.all([
      getCollection('games'),
      getCollection('categories'),
      getCollection('scores')
    ]).then(function (snapshots) {
      state.rawGames = snapshots[0].docs;
      state.rawCategories = snapshots[1].docs;
      state.rawResults = snapshots[2].docs;
      state.games = state.rawGames.map(normalizeGame);
      state.categories = state.rawCategories.map(normalizeCategory);
      state.results = state.rawResults.map(normalizeResult);
    });
  }

  function loadAll() {
    setLoading(true);
    return A.assertAdmin(state.user)
      .then(fetchAll)
      .then(migrateIfNeeded)
      .then(function (changed) { return changed ? fetchAll() : null; })
      .then(function () {
        renderAll();
        $('access-status').classList.add('hidden');
        $('admin-content').classList.remove('hidden');
      })
      .catch(function (error) {
        message('admin-message', 'Не удалось загрузить данные: ' + A.authError(error), 'error');
        if (/прав|permission|denied|доступ/i.test(error.message)) {
          deny('Недостаточно прав для просмотра админ-панели.');
        } else {
          setAccess('Не удалось загрузить данные: ' + A.escapeHTML(A.authError(error)) +
            '<p>Проверьте подключение к интернету и настройки Firebase, затем обновите страницу.</p>');
        }
        throw error;
      })
      .finally(function () { setLoading(false); });
  }

  function verifyAccess() {
    if (!state.user) {
      deny('Войдите в аккаунт администратора.');
      return Promise.resolve(false);
    }
    setAccess('Проверка прав доступа…', true);
    return loadAll().then(function () { return true; }).catch(function () { return false; });
  }

  function adminAction(button, action) {
    return A.busy(button, function () {
      return A.assertAdmin(state.user).then(action);
    }).catch(function (error) {
      A.toast(A.authError(error), 'error');
      if (/прав|permission|denied|доступ/i.test(String(error.message))) deny('Права администратора были отозваны.');
      throw error;
    });
  }

  function gameById(id) { return state.games.find(function (game) { return game.id === id; }); }
  function categoryById(id) { return state.categories.find(function (category) { return category.id === id; }); }
  function resultById(id) { return state.results.find(function (result) { return result.id === id; }); }
  function categoryName(id) { var category = categoryById(id); return category ? category.name : 'Без категории'; }

  function rankMap() {
    var sorted = state.results.slice().sort(function (a, b) { return b.score - a.score; });
    var map = {};
    var previous = null;
    var rank = 0;
    sorted.forEach(function (item, index) {
      var current = item.score === previous ? rank : index + 1;
      map[item.id] = current;
      previous = item.score;
      rank = current;
    });
    return map;
  }

  function fillSelects() {
    var categoryFilter = $('game-category-filter');
    var oldCategoryFilter = categoryFilter.value;
    categoryFilter.innerHTML = '<option value="all">Все категории</option>' + state.categories.map(function (category) {
      return '<option value="' + A.escapeHTML(category.id) + '">' + A.escapeHTML(category.name) + '</option>';
    }).join('');
    categoryFilter.value = state.categories.some(function (category) { return category.id === oldCategoryFilter; })
      ? oldCategoryFilter : 'all';

    var formCategory = $('game-category');
    var oldFormCategory = formCategory.value;
    formCategory.innerHTML = '<option value="">Без категории</option>' + state.categories.slice().sort(function (a, b) {
      return a.order - b.order || a.name.localeCompare(b.name, 'ru');
    }).map(function (category) {
      return '<option value="' + A.escapeHTML(category.id) + '">' + A.escapeHTML(category.name) + '</option>';
    }).join('');
    formCategory.value = state.categories.some(function (category) { return category.id === oldFormCategory; })
      ? oldFormCategory : '';

    var games = state.games.slice().sort(function (a, b) { return a.order - b.order; });
    var selectableGames = [];
    var seenGameTitles = Object.create(null);
    games.forEach(function (game) {
      var key = game.title.trim().toLocaleLowerCase('ru');
      if (!seenGameTitles[key]) {
        seenGameTitles[key] = true;
        selectableGames.push(game);
      }
    });
    var options = selectableGames.map(function (game) {
      return '<option value="' + A.escapeHTML(game.id) + '" data-title="' + A.escapeHTML(game.title) + '">' +
        A.escapeHTML(game.title) + '</option>';
    }).join('');

    var resultFilter = $('result-game-filter');
    var oldResultFilter = resultFilter.value;
    resultFilter.innerHTML = '<option value="all">Все игры</option>' + selectableGames.map(function (game) {
      return '<option value="' + A.escapeHTML(game.id) + '">' + A.escapeHTML(game.title) + '</option>';
    }).join('');
    resultFilter.value = selectableGames.some(function (game) { return game.id === oldResultFilter; }) ? oldResultFilter : 'all';

    var manualGame = $('new-result-game');
    var oldManualGame = manualGame.value;
    manualGame.innerHTML = options;
    manualGame.value = selectableGames.some(function (game) { return game.id === oldManualGame; }) ? oldManualGame : '';
  }

  function thumbnail(game) {
    if (game.imageUrl) return '<span class="thumb"><img src="' + A.escapeHTML(game.imageUrl) + '" alt="" loading="lazy"></span>';
    return '<span class="thumb">' + A.escapeHTML(game.title.slice(0, 2).toUpperCase()) + '</span>';
  }

  function renderGames() {
    var query = $('game-search').value.trim().toLowerCase();
    var categoryId = $('game-category-filter').value;
    var status = $('game-status-filter').value;
    var sort = $('game-sort').value;

    var rows = state.games.filter(function (game) {
      var haystack = (game.title + ' ' + game.description + ' ' + game.genre + ' ' + categoryName(game.categoryId)).toLowerCase();
      return (!query || haystack.indexOf(query) !== -1) &&
        (categoryId === 'all' || game.categoryId === categoryId) &&
        (status === 'all' || (status === 'published' ? game.published : !game.published));
    });

    if (sort === 'popular') rows.sort(function (a, b) { return b.popularity - a.popularity; });
    else if (sort === 'title') rows.sort(function (a, b) { return a.title.localeCompare(b.title, 'ru'); });
    else if (sort === 'date') rows.sort(function (a, b) { return A.millis(b.createdAt) - A.millis(a.createdAt); });
    else rows.sort(function (a, b) { return a.order - b.order || a.title.localeCompare(b.title, 'ru'); });

    $('games-body').innerHTML = rows.length ? rows.map(function (game) {
      var statusClass = game.published ? 'ok' : 'off';
      return '<tr>' +
        '<td><div class="cell-main">' + thumbnail(game) + '<div><span class="cell-title">' + A.escapeHTML(game.title) + '</span>' +
          '<span class="cell-sub">' + (game.description ? A.escapeHTML(game.description.slice(0, 60)) : 'Без описания') + '</span></div></div></td>' +
        '<td><span class="chip">' + A.escapeHTML(categoryName(game.categoryId)) + '</span></td>' +
        '<td><button class="chip ' + statusClass + '" type="button" data-game-toggle="' + A.escapeHTML(game.id) + '" title="Изменить статус">' +
          (game.published ? 'Опубликована' : 'Скрыта') + '</button></td>' +
        '<td>' + game.order + '</td>' +
        '<td>' + game.popularity + '</td>' +
        '<td><div class="row-actions">' +
          '<button class="btn ghost icon" type="button" data-game-up="' + A.escapeHTML(game.id) + '" title="Выше">↑</button>' +
          '<button class="btn ghost icon" type="button" data-game-down="' + A.escapeHTML(game.id) + '" title="Ниже">↓</button>' +
          '<button class="btn ghost icon" type="button" data-game-edit="' + A.escapeHTML(game.id) + '">Изменить</button>' +
          '<button class="btn danger icon" type="button" data-game-delete="' + A.escapeHTML(game.id) + '">Удалить</button>' +
        '</div></td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="6" class="empty">Игры не найдены.</td></tr>';
  }

  function renderCategories() {
    var query = $('category-search').value.trim().toLowerCase();
    var rows = state.categories.filter(function (category) {
      return !query || (category.name + ' ' + category.description).toLowerCase().indexOf(query) !== -1;
    }).sort(function (a, b) { return a.order - b.order || a.name.localeCompare(b.name, 'ru'); });

    $('categories-body').innerHTML = rows.length ? rows.map(function (category) {
      var count = state.games.filter(function (game) { return game.categoryId === category.id; }).length;
      return '<tr>' +
        '<td class="cell-title">' + A.escapeHTML(category.name) + '</td>' +
        '<td>' + (category.description ? A.escapeHTML(category.description) : '—') + '</td>' +
        '<td>' + count + '</td>' +
        '<td><span class="chip ' + (category.active ? 'ok' : 'off') + '">' + (category.active ? 'Активна' : 'Скрыта') + '</span></td>' +
        '<td><div class="row-actions">' +
          '<button class="btn ghost icon" type="button" data-category-edit="' + A.escapeHTML(category.id) + '">Изменить</button>' +
          '<button class="btn danger icon" type="button" data-category-delete="' + A.escapeHTML(category.id) + '">Удалить</button>' +
        '</div></td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="5" class="empty">Категории не найдены.</td></tr>';
  }

  function renderResults() {
    var query = $('result-search').value.trim().toLowerCase();
    var game = $('result-game-filter').value;
    var sort = $('result-sort').value;
    var ranks = rankMap();

    function positionOf(result) {
      return result.positionManual && result.position > 0 ? result.position : ranks[result.id];
    }

    var rows = state.results.filter(function (result) {
      var haystack = (result.playerName + ' ' + result.gameTitle).toLowerCase();
      return (game === 'all' || result.gameId === game ||
        (!result.gameId && state.games.some(function (item) { return item.id === game && item.title === result.gameTitle; }))) &&
        (!query || haystack.indexOf(query) !== -1);
    });

    if (sort === 'asc') rows.sort(function (a, b) { return a.score - b.score; });
    else if (sort === 'position') rows.sort(function (a, b) { return positionOf(a) - positionOf(b); });
    else if (sort === 'name') rows.sort(function (a, b) { return a.playerName.localeCompare(b.playerName, 'ru'); });
    else if (sort === 'date') rows.sort(function (a, b) { return A.millis(b.createdAt) - A.millis(a.createdAt); });
    else rows.sort(function (a, b) { return b.score - a.score; });

    $('results-body').innerHTML = rows.length ? rows.map(function (result) {
      var position = result.positionManual ? result.position : ranks[result.id];
      return '<tr>' +
        '<td><b>' + position + '</b>' + (result.positionManual ? '<span class="note">вручную</span>' : '') + '</td>' +
        '<td>' + A.escapeHTML(result.playerName) +
          (result.note ? '<span class="note">' + A.escapeHTML(result.note) + '</span>' : '') + '</td>' +
        '<td><span class="chip">' + A.escapeHTML(result.gameTitle) + '</span></td>' +
        '<td><b>' + result.score.toLocaleString('ru-RU') + '</b></td>' +
        '<td>' + A.formatDate(result.createdAt) + '</td>' +
        '<td><div class="row-actions">' +
          '<button class="btn ghost icon" type="button" data-result-edit="' + A.escapeHTML(result.id) + '">Изменить</button>' +
          '<button class="btn ghost icon" type="button" data-result-player="' + A.escapeHTML(result.id) + '" title="Удалить все записи игрока">Игрок</button>' +
          '<button class="btn danger icon" type="button" data-result-delete="' + A.escapeHTML(result.id) + '">Удалить</button>' +
        '</div></td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="6" class="empty">Результатов не найдено.</td></tr>';

    $('results-count').textContent = rows.length + ' из ' + state.results.length + ' записей';
  }

  function renderAll() {
    fillSelects();
    $('total').textContent = state.results.length;
    $('players-count').textContent = new Set(state.results.map(function (result) { return result.uid || result.playerName; })).size;
    $('games-count').textContent = state.games.length;
    $('categories-count').textContent = state.categories.length;
    renderGames();
    renderCategories();
    renderResults();
  }

  function switchPanel(name) {
    if (PANELS.indexOf(name) === -1) name = 'overview';
    document.querySelectorAll('[data-panel]').forEach(function (button) {
      button.classList.toggle('active', button.getAttribute('data-panel') === name);
    });
    document.querySelectorAll('.admin-panel').forEach(function (panel) {
      panel.classList.toggle('active', panel.id === 'panel-' + name);
    });
    if (window.location.hash.slice(1) !== name) {
      window.history.replaceState(null, '', '#' + name);
    }
  }

  function openGameForm(id) {
    var game = id ? gameById(id) : null;
    state.editingGameId = game ? game.id : null;
    $('game-modal-title').textContent = game ? 'Редактировать игру' : 'Добавить игру';
    $('game-form').reset();
    $('game-title').value = game ? game.title : '';
    $('game-description').value = game ? game.description : '';
    $('game-genre').value = game ? game.genre : '';
    $('game-rating').value = game && game.rating !== null ? game.rating : '';
    $('game-order').value = game ? game.order : state.games.length * 10;
    $('game-popularity').value = game ? game.popularity : 0;
    $('game-image-url').value = game ? game.imageUrl : '';
    $('game-link').value = game ? game.linkUrl : '';
    $('game-published').checked = game ? game.published : true;
    fillSelects();
    $('game-category').value = game ? game.categoryId : '';
    message('game-form-message', '');
    A.openModal('game-modal');
  }

  function prepareImage() {
    var file = $('game-image-file').files[0];
    if (!file) return Promise.resolve(A.safeHttpUrl($('game-image-url').value));
    if (!storage) throw new Error('Загрузка файлов недоступна: Firebase Storage не подключён.');
    if (!/^image\//.test(file.type)) throw new Error('Выберите изображение (JPG, PNG, WebP).');
    if (file.size > 3 * 1024 * 1024) throw new Error('Размер изображения не должен превышать 3 МБ.');
    var ext = (file.name.split('.').pop() || 'img').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'img';
    var path = 'games/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
    return storage.ref(path).put(file).then(function (snapshot) { return snapshot.ref.getDownloadURL(); });
  }

  function validateUrl(value, fieldName) {
    if (value && !A.isValidHttpUrl(value)) throw new Error(fieldName + ': нужна ссылка вида https://…');
  }

  function gameFormData(imageUrl) {
    var title = $('game-title').value.trim();
    var rating = $('game-rating').value;
    var order = $('game-order').value;
    var popularity = $('game-popularity').value;
    var linkUrl = $('game-link').value.trim();
    if (title.length < 2 || title.length > 60) throw new Error('Название игры: от 2 до 60 символов.');
    if (state.games.some(function (game) {
      return game.id !== state.editingGameId && game.title.trim().toLocaleLowerCase('ru') === title.toLocaleLowerCase('ru');
    })) throw new Error('Игра с таким названием уже существует. Измените название или отредактируйте существующую запись.');
    if (!A.intInRange(order, 0, 100000)) throw new Error('Порядок — целое число от 0 до 100000.');
    if (!A.intInRange(popularity, 0, 100000000)) throw new Error('Популярность — целое число от 0 до 100000000.');
    if (rating !== '' && (Number(rating) < 0 || Number(rating) > 10)) throw new Error('Рейтинг должен быть от 0 до 10.');
    validateUrl(linkUrl, 'Ссылка на игру');
    validateUrl(imageUrl, 'Обложка');

    return {
      title: title,
      description: $('game-description').value.trim(),
      categoryId: $('game-category').value,
      genre: $('game-genre').value.trim(),
      rating: rating === '' ? null : Number(rating),
      order: Number(order),
      popularity: Number(popularity),
      imageUrl: imageUrl,
      linkUrl: A.safeHttpUrl(linkUrl),
      published: $('game-published').checked,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };
  }

  function openCategoryForm(id) {
    var category = id ? categoryById(id) : null;
    state.editingCategoryId = category ? category.id : null;
    $('category-modal-title').textContent = category ? 'Редактировать категорию' : 'Добавить категорию';
    $('category-form').reset();
    $('category-name').value = category ? category.name : '';
    $('category-description').value = category ? category.description : '';
    $('category-order').value = category ? category.order : state.categories.length * 10;
    $('category-active').checked = category ? category.active : true;
    message('category-form-message', '');
    A.openModal('category-modal');
  }

  function openResultForm(id) {
    var result = resultById(id);
    if (!result) return;
    state.editingResultId = result.id;
    $('result-player').value = result.playerName;
    $('result-game').value = result.gameTitle;
    $('result-score').value = result.score;
    $('result-position').value = result.positionManual ? result.position : '';
    $('result-note').value = result.note;
    message('result-form-message', '');
    A.openModal('result-modal');
  }

  function recalculatePositions() {
    return A.assertAdmin(state.user).then(function () {
      return db.collection('scores').get();
    }).then(function (snap) {
      var docs = snap.docs;
      var usedManual = {};
      docs.forEach(function (doc) {
        var data = doc.data() || {};
        if (data.positionManual === true && Number.isInteger(data.position) && data.position > 0) {
          usedManual[data.position] = true;
        }
      });
      var next = 1;
      var writes = [];
      docs.slice().sort(function (a, b) {
        return (Number(b.data().score) || 0) - (Number(a.data().score) || 0);
      }).forEach(function (doc) {
        var data = doc.data() || {};
        if (data.positionManual === true && Number.isInteger(data.position) && data.position > 0) return;
        while (usedManual[next]) next++;
        if (data.position !== next || data.positionManual !== false) {
          writes.push({ ref: doc.ref, data: { position: next, positionManual: false } });
        }
        next++;
      });
      return commitWrites(writes);
    });
  }

  document.querySelectorAll('[data-panel]').forEach(function (button) {
    button.addEventListener('click', function () { switchPanel(button.getAttribute('data-panel')); });
  });
  document.querySelectorAll('[data-go-panel]').forEach(function (button) {
    button.addEventListener('click', function () { switchPanel(button.getAttribute('data-go-panel')); });
  });
  switchPanel((window.location.hash.slice(1) || 'overview').replace(/[^a-z]/gi, ''));

  $('admin-logout').addEventListener('click', function () {
    A.busy(this, function () { return auth.signOut(); })
      .then(function () { window.location.href = 'index.html'; })
      .catch(function (error) { A.toast(A.authError(error), 'error'); });
  });

  $('refresh-all').addEventListener('click', function () {
    adminAction(this, function () { return loadAll(); })
      .then(function () { A.toast('Данные обновлены', 'success'); })
      .catch(function () {});
  });

  $('run-migration').addEventListener('click', function () {
    adminAction(this, function () {
      return fetchAll().then(migrateIfNeeded).then(function (count) {
        message('admin-message', count ? 'Структура данных обновлена: полей добавлено — ' + count + '.' : 'Все документы уже имеют актуальную структуру.', 'success');
        return loadAll();
      });
    }).catch(function () {});
  });

  $('game-add').addEventListener('click', function () { openGameForm(null); });
  $('category-add').addEventListener('click', function () { openCategoryForm(null); });
  $('result-add').addEventListener('click', function () {
    message('manual-result-message', '');
    if (!state.games.length) {
      A.toast('Сначала добавьте хотя бы одну игру', 'error');
      return;
    }
    $('manual-result-form').reset();
    fillSelects();
    A.openModal('manual-result-modal');
  });

  $('game-sort').addEventListener('change', renderGames);
  $('game-category-filter').addEventListener('change', renderGames);
  $('game-status-filter').addEventListener('change', renderGames);
  $('game-search').addEventListener('input', renderGames);
  $('category-search').addEventListener('input', renderCategories);
  $('result-sort').addEventListener('change', renderResults);
  $('result-game-filter').addEventListener('change', renderResults);
  $('result-search').addEventListener('input', renderResults);

  $('game-form').addEventListener('submit', function (event) {
    event.preventDefault();
    message('game-form-message', '');
    var button = event.submitter;
    var editingId = state.editingGameId;
    var previousGame = editingId ? gameById(editingId) : null;
    adminAction(button, function () {
      return prepareImage().then(function (imageUrl) {
        var data = gameFormData(imageUrl);
        var ref = editingId
          ? db.collection('games').doc(editingId)
          : db.collection('games').doc();
        if (!editingId) data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
        return ref.set(data, { merge: true }).then(function () {
          if (!previousGame || previousGame.title === data.title) return;
          return db.collection('scores').where('gameId', '==', editingId).get().then(function (snap) {
            return commitWrites(snap.docs.map(function (doc) {
              return { ref: doc.ref, data: {
                gameTitle: data.title,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
              } };
            }));
          });
        });
      });
    }).then(function () {
      A.closeModal('game-modal');
      A.toast('Игра сохранена', 'success');
      return loadAll();
    }).catch(function (error) { message('game-form-message', A.authError(error), 'error'); });
  });

  $('category-form').addEventListener('submit', function (event) {
    event.preventDefault();
    message('category-form-message', '');
    var name = $('category-name').value.trim();
    var order = $('category-order').value;
    adminAction(event.submitter, function () {
      if (name.length < 2 || name.length > 40) throw new Error('Название категории: от 2 до 40 символов.');
      if (!A.intInRange(order, 0, 100000)) throw new Error('Порядок — целое число от 0 до 100000.');
      var data = {
        name: name,
        description: $('category-description').value.trim(),
        order: Number(order),
        active: $('category-active').checked,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      var ref = state.editingCategoryId
        ? db.collection('categories').doc(state.editingCategoryId)
        : db.collection('categories').doc();
      if (!state.editingCategoryId) data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
      return ref.set(data, { merge: true });
    }).then(function () {
      A.closeModal('category-modal');
      A.toast('Категория сохранена', 'success');
      return loadAll();
    }).catch(function (error) { message('category-form-message', A.authError(error), 'error'); });
  });

  $('result-form').addEventListener('submit', function (event) {
    event.preventDefault();
    message('result-form-message', '');
    adminAction(event.submitter, function () {
      var score = $('result-score').value;
      var position = $('result-position').value;
      if (!A.intInRange(score, 0, 100000000)) throw new Error('Очки — целое число от 0 до 100000000.');
      if (position !== '' && !A.intInRange(position, 1, 100000)) throw new Error('Позиция — целое число от 1 до 100000.');
      return db.collection('scores').doc(state.editingResultId).update({
        score: Number(score),
        note: $('result-note').value.trim(),
        position: position === '' ? null : Number(position),
        positionManual: position !== '',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }).then(recalculatePositions);
    }).then(function () {
      A.closeModal('result-modal');
      A.toast('Результат обновлён', 'success');
      return loadAll();
    }).catch(function (error) { message('result-form-message', A.authError(error), 'error'); });
  });

  $('manual-result-form').addEventListener('submit', function (event) {
    event.preventDefault();
    message('manual-result-message', '');
    adminAction(event.submitter, function () {
      var player = $('new-result-player').value.trim();
      var option = $('new-result-game').selectedOptions[0];
      var score = $('new-result-score').value;
      if (player.length < 2 || player.length > 40) throw new Error('Имя игрока: от 2 до 40 символов.');
      if (!option || !option.value) throw new Error('Выберите игру.');
      if (!A.intInRange(score, 0, 100000000)) throw new Error('Очки — целое число от 0 до 100000000.');
      return db.collection('scores').add({
        uid: state.user.uid,
        playerName: player,
        gameId: option.value,
        gameTitle: option.getAttribute('data-title') || '',
        score: Number(score),
        note: $('new-result-note').value.trim(),
        positionManual: false,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }).then(recalculatePositions);
    }).then(function () {
      A.closeModal('manual-result-modal');
      A.toast('Результат добавлен', 'success');
      return loadAll();
    }).catch(function (error) { message('manual-result-message', A.authError(error), 'error'); });
  });

  $('games-body').addEventListener('click', function (event) {
    var button = event.target.closest('button');
    if (!button) return;
    var id = button.getAttribute('data-game-edit') || button.getAttribute('data-game-delete') ||
      button.getAttribute('data-game-toggle') || button.getAttribute('data-game-up') || button.getAttribute('data-game-down');
    if (!id) return;
    var game = gameById(id);
    if (!game) return;

    if (button.hasAttribute('data-game-edit')) { openGameForm(id); return; }

    if (button.hasAttribute('data-game-toggle')) {
      adminAction(button, function () {
        return db.collection('games').doc(id).update({ published: !game.published, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      }).then(function () { A.toast(game.published ? 'Игра скрыта' : 'Игра опубликована', 'success'); return loadAll(); })
        .catch(function () {});
      return;
    }

    if (button.hasAttribute('data-game-delete')) {
      A.confirmAction({
        title: 'Удалить игру?',
        message: 'Игра «' + game.title + '» будет удалена из каталога. Результаты игроков сохранятся.'
      }).then(function (confirmed) {
        if (!confirmed) return;
        return adminAction(button, function () { return db.collection('games').doc(id).delete(); })
          .then(function () { A.toast('Игра удалена', 'success'); return loadAll(); })
          .catch(function () {});
      });
      return;
    }

    var direction = button.hasAttribute('data-game-up') ? -1 : 1;
    adminAction(button, function () {
      var sorted = state.games.slice().sort(function (a, b) {
        return a.order - b.order || a.title.localeCompare(b.title, 'ru');
      });
      var index = sorted.findIndex(function (item) { return item.id === id; });
      var targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= sorted.length) {
        throw new Error(direction < 0 ? 'Игра уже первая.' : 'Игра уже последняя.');
      }
      var moved = sorted.splice(index, 1)[0];
      sorted.splice(targetIndex, 0, moved);
      return commitWrites(sorted.map(function (item, position) {
        var nextOrder = (position + 1) * 10;
        return item.order === nextOrder ? null : {
          ref: db.collection('games').doc(item.id),
          data: { order: nextOrder, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }
        };
      }).filter(Boolean));
    }).then(function () { return loadAll(); }).catch(function () {});
  });

  $('categories-body').addEventListener('click', function (event) {
    var button = event.target.closest('button');
    if (!button) return;
    var id = button.getAttribute('data-category-edit') || button.getAttribute('data-category-delete');
    if (!id) return;
    var category = categoryById(id);
    if (!category) return;

    if (button.hasAttribute('data-category-edit')) { openCategoryForm(id); return; }

    A.confirmAction({
      title: 'Удалить категорию?',
      message: 'Категория «' + category.name + '» будет удалена. Игры останутся в каталоге без категории.'
    }).then(function (confirmed) {
      if (!confirmed) return;
      return adminAction(button, function () {
        var writes = [{ delete: true, ref: db.collection('categories').doc(id) }];
        state.games.forEach(function (game) {
          if (game.categoryId === id) writes.push({ ref: db.collection('games').doc(game.id), data: { categoryId: '' } });
        });
        return commitWrites(writes);
      }).then(function () { A.toast('Категория удалена', 'success'); return loadAll(); })
        .catch(function () {});
    });
  });

  $('results-body').addEventListener('click', function (event) {
    var button = event.target.closest('button');
    if (!button) return;
    var id = button.getAttribute('data-result-edit') || button.getAttribute('data-result-delete') || button.getAttribute('data-result-player');
    if (!id) return;
    var result = resultById(id);
    if (!result) return;

    if (button.hasAttribute('data-result-edit')) { openResultForm(id); return; }

    if (button.hasAttribute('data-result-delete')) {
      A.confirmAction({ title: 'Удалить результат?', message: 'Запись "' + result.playerName + ' — ' + result.score + ' очков" будет удалена.' })
        .then(function (confirmed) {
          if (!confirmed) return;
          return adminAction(button, function () {
            return db.collection('scores').doc(id).delete().then(recalculatePositions);
          }).then(function () { A.toast('Результат удалён', 'success'); return loadAll(); })
            .catch(function () {});
        });
      return;
    }

    var related = state.results.filter(function (item) {
      return (result.uid && item.uid === result.uid) || item.playerName === result.playerName;
    });
    A.confirmAction({
      title: 'Удалить игрока из рейтинга?',
      message: 'Будет удалено ' + related.length + ' записей игрока ' + result.playerName + '.'
    }).then(function (confirmed) {
      if (!confirmed) return;
      return adminAction(button, function () {
        return commitWrites(related.map(function (item) { return { delete: true, ref: db.collection('scores').doc(item.id) }; }))
          .then(recalculatePositions);
      }).then(function () { A.toast('Игрок удалён из рейтинга', 'success'); return loadAll(); })
        .catch(function () {});
    });
  });

  $('result-recalc').addEventListener('click', function () {
    adminAction(this, function () { return recalculatePositions(); })
      .then(function () { A.toast('Места пересчитаны', 'success'); return loadAll(); })
      .catch(function () {});
  });

  $('result-reset').addEventListener('click', function () {
    A.confirmAction({
      title: 'Сбросить лидерборд?',
      message: 'Все результаты будут удалены без возможности восстановления.',
      requireText: 'СБРОС'
    }).then(function (confirmed) {
      if (!confirmed) return;
      return adminAction($('result-reset'), function () {
        return commitWrites(state.results.map(function (result) {
          return { delete: true, ref: db.collection('scores').doc(result.id) };
        }));
      }).then(function () { A.toast('Лидерборд сброшен', 'success'); return loadAll(); })
        .catch(function () {});
    });
  });

  if (!window.auth || !window.db) {
    deny('Firebase не инициализирован. Проверьте js/firebase-config.js.');
    return;
  }

  auth.onAuthStateChanged(function (nextUser) {
    state.user = nextUser;
    $('admin-user').textContent = nextUser ? (nextUser.email || '') : 'Гость';
    verifyAccess();
  });
})();