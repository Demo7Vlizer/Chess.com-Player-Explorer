(function () {
  'use strict';

  const API_BASE = 'https://api.chess.com/pub';
  const BATCH_SIZE = 2;   // fetch 2 players at a time (profile + stats each)
  const BATCH_DELAY_MS = 180; // ms between batches to avoid 429

  const COUNTRIES = [
    { code: 'IN', name: 'India' }, { code: 'US', name: 'United States' }, { code: 'GB', name: 'United Kingdom' },
    { code: 'RU', name: 'Russia' }, { code: 'DE', name: 'Germany' }, { code: 'FR', name: 'France' },
    { code: 'ES', name: 'Spain' }, { code: 'IT', name: 'Italy' }, { code: 'NL', name: 'Netherlands' },
    { code: 'PL', name: 'Poland' }, { code: 'UA', name: 'Ukraine' }, { code: 'BR', name: 'Brazil' },
    { code: 'AR', name: 'Argentina' }, { code: 'MX', name: 'Mexico' }, { code: 'CA', name: 'Canada' },
    { code: 'AU', name: 'Australia' }, { code: 'CN', name: 'China' }, { code: 'JP', name: 'Japan' },
    { code: 'KR', name: 'South Korea' }, { code: 'ID', name: 'Indonesia' }, { code: 'PH', name: 'Philippines' },
    { code: 'VN', name: 'Vietnam' }, { code: 'TR', name: 'Turkey' }, { code: 'EG', name: 'Egypt' },
    { code: 'ZA', name: 'South Africa' }, { code: 'PK', name: 'Pakistan' }, { code: 'BD', name: 'Bangladesh' },
    { code: 'IR', name: 'Iran' }, { code: 'SE', name: 'Sweden' }, { code: 'NO', name: 'Norway' },
    { code: 'FI', name: 'Finland' }, { code: 'GR', name: 'Greece' }, { code: 'RO', name: 'Romania' },
    { code: 'HU', name: 'Hungary' }, { code: 'CZ', name: 'Czech Republic' }, { code: 'PT', name: 'Portugal' },
    { code: 'BE', name: 'Belgium' }, { code: 'AT', name: 'Austria' }, { code: 'CH', name: 'Switzerland' },
    { code: 'IL', name: 'Israel' }, { code: 'AE', name: 'UAE' }, { code: 'SA', name: 'Saudi Arabia' },
    { code: 'MY', name: 'Malaysia' }, { code: 'SG', name: 'Singapore' }, { code: 'TH', name: 'Thailand' },
    { code: 'CL', name: 'Chile' }, { code: 'CO', name: 'Colombia' }, { code: 'PE', name: 'Peru' },
    { code: 'NG', name: 'Nigeria' }, { code: 'KE', name: 'Kenya' }, { code: 'OTHER', name: 'Other' }
  ];

  let rawPlayers = [];
  let filteredPlayers = [];
  let currentPage = 1;
  let pageSize = 25;

  const timeClassMap = { bullet: 'chess_bullet', blitz: 'chess_blitz', rapid: 'chess_rapid', daily: 'chess_daily' };

  function $(id) { return document.getElementById(id); }
  function qs(s, el) { return (el || document).querySelector(s); }
  function qsa(s, el) { return (el || document).querySelectorAll(s); }

  function getCountryCodeFromUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const m = url.match(/\/country\/([A-Za-z]{2})\/?$/);
    return m ? m[1].toUpperCase() : '';
  }

  function getCountryName(code) {
    const c = COUNTRIES.find(x => x.code === code);
    return c ? c.name : code || '—';
  }

  function parseUsernames(text) {
    if (!text || !text.trim()) return [];
    return text.split(/[\n,]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
  }

  function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  async function fetchJson(url) {
    const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function fetchPlayerProfile(username) {
    const data = await fetchJson(`${API_BASE}/player/${encodeURIComponent(username)}`);
    if (!data) return null;
    return {
      username: data.username,
      url: data.url,
      country: getCountryCodeFromUrl(data.country),
      joined: data.joined,
      avatar: data.avatar,
      title: data.title || '',
      name: data.name || ''
    };
  }

  async function fetchPlayerStats(username) {
    const data = await fetchJson(`${API_BASE}/player/${encodeURIComponent(username)}/stats`);
    if (!data) return null;
    const stats = {};
    for (const [key, val] of Object.entries(data)) {
      if (key === 'tactics' || key === 'lessons' || key === 'puzzle_rush') continue;
      if (val && val.last && typeof val.last.rating === 'number') {
        const record = val.record || {};
        const win = record.win || 0, loss = record.loss || 0, draw = record.draw || 0;
        const total = win + loss + draw;
        stats[key] = {
          rating: val.last.rating,
          rd: val.last.rd != null ? val.last.rd : 0,
          games: total,
          win: win,
          loss: loss,
          draw: draw,
          winPct: total ? (100 * (win + draw / 2) / total) : null
        };
      }
    }
    return stats;
  }

  function computeConsistency(profile, stats) {
    const tc = $('filter-timecontrol').value;
    const key = timeClassMap[tc] || 'chess_blitz';
    const s = stats[key];
    if (!s || s.games < 5) return { score: 0, label: '—' };
    const rd = s.rd || 150;
    const games = s.games || 0;
    const score = Math.max(0, 100 - rd / 2 + Math.min(50, games / 10));
    const label = score >= 70 ? 'High' : score >= 40 ? 'Medium' : 'Low';
    return { score, label };
  }

  function getAccountAgeMonths(joinedTs) {
    if (!joinedTs) return null;
    const joined = joinedTs * 1000;
    const now = Date.now();
    return (now - joined) / (30.44 * 24 * 60 * 60 * 1000);
  }

  function accountAgeInRange(months, range) {
    if (!range || months == null) return true;
    const [min, max] = range.split('-').map(Number);
    return months >= min && months < (max === 999 ? Infinity : max);
  }

  async function fetchOnePlayer(u) {
    try {
      const [profile, stats] = await Promise.all([fetchPlayerProfile(u), fetchPlayerStats(u)]);
      if (!profile) return null;
      const consistency = computeConsistency(profile, stats || {});
      const ageMonths = getAccountAgeMonths(profile.joined);
      return {
        ...profile,
        stats: stats || {},
        consistency: consistency.score,
        consistencyLabel: consistency.label,
        ageMonths
      };
    } catch (e) {
      console.warn('Skip', u, e);
      return null;
    }
  }

  async function fetchPlayersFromUsernames(usernames) {
    const statusEl = $('fetch-status');
    const btn = $('btn-fetch');
    btn.classList.add('loading');
    if (btn.style) btn.style.position = 'relative';

    rawPlayers = [];
    applyFilters();

    for (let i = 0; i < usernames.length; i += BATCH_SIZE) {
      const batch = usernames.slice(i, i + BATCH_SIZE);
      statusEl.textContent = `Fetching ${Math.min(i + BATCH_SIZE, usernames.length)}/${usernames.length}: ${batch.join(', ')}...`;
      const promises = batch.map(u => fetchOnePlayer(u));
      const done = await Promise.all(promises);
      for (const p of done) {
        if (p) rawPlayers.push(p);
      }
      if (rawPlayers.length) {
        applyFilters();
      }
      if (i + BATCH_SIZE < usernames.length) await sleep(BATCH_DELAY_MS);
    }

    btn.classList.remove('loading');
    statusEl.textContent = `Loaded ${rawPlayers.length} players. ${usernames.length - rawPlayers.length} failed or not found.`;
    applyFilters();
    return rawPlayers;
  }

  function getPlayerExtractCount() {
    const el = $('player-extract-count');
    if (!el) return 30;
    const n = parseInt(el.value, 10);
    if (!Number.isFinite(n) || n < 1) return 1;
    return Math.min(n, 100);
  }

  function parseCountryPlayersList(data) {
    let list = data.players;
    if (!list && data.members) list = data.members;
    if (!list) return [];
    if (!Array.isArray(list)) list = Object.keys(list).length ? Object.values(list) : [];
    const usernames = [];
    for (const item of list) {
      let username = '';
      if (typeof item === 'string') {
        const parts = item.split('/').filter(Boolean);
        username = parts[parts.length - 1] || '';
      } else if (item && typeof item === 'object') {
        username = item.username || item.id || '';
        if (!username && (item['@id'] || item.url)) {
          const url = item['@id'] || item.url;
          const parts = String(url).split('/').filter(Boolean);
          username = parts[parts.length - 1] || '';
        }
      }
      if (username && typeof username === 'string') usernames.push(username.trim().toLowerCase());
    }
    return [...new Set(usernames)];
  }

  async function fetchPlayersFromCountry(code) {
    if (!code || code === 'OTHER') return [];
    const limit = getPlayerExtractCount();
    const statusEl = $('fetch-status');
    statusEl.textContent = 'Loading country player list...';
    let data;
    try {
      data = await fetchJson(`${API_BASE}/country/${code}/players`);
    } catch (e) {
      statusEl.textContent = 'Country list failed. Try "Bulk player names" with specific usernames.';
      console.warn('Country API error', e);
      return [];
    }
    const usernames = parseCountryPlayersList(data || {});
    if (usernames.length === 0) {
      statusEl.textContent = 'No player list for this country. Use "Bulk player names" with usernames.';
      return [];
    }
    statusEl.textContent = `Found ${usernames.length} players, fetching first ${limit}...`;
    return fetchPlayersFromUsernames(usernames.slice(0, limit));
  }

  function getRating(p, timeControl) {
    if (timeControl === 'any') {
      const ratings = ['bullet', 'blitz', 'rapid', 'daily']
        .map(t => (p.stats[timeClassMap[t]] && p.stats[timeClassMap[t]].rating))
        .filter(Number.isFinite);
      return ratings.length ? Math.max(...ratings) : null;
    }
    const key = timeClassMap[timeControl] || 'chess_blitz';
    const s = p.stats[key];
    return s ? s.rating : null;
  }

  function getGames(p, timeControl) {
    if (timeControl === 'any') {
      return ['chess_bullet', 'chess_blitz', 'chess_rapid', 'chess_daily'].reduce(
        (sum, key) => sum + (p.stats[key] ? p.stats[key].games : 0),
        0
      );
    }
    const key = timeClassMap[timeControl] || 'chess_blitz';
    const s = p.stats[key];
    return s ? s.games : 0;
  }

  function getWinPct(p, timeControl) {
    if (timeControl === 'any') {
      let total = 0, wins = 0, draws = 0;
      ['bullet', 'blitz', 'rapid', 'daily'].forEach(t => {
        const s = p.stats[timeClassMap[t]];
        if (s && (s.win + s.loss + s.draw) > 0) {
          total += s.win + s.loss + s.draw;
          wins += s.win;
          draws += s.draw;
        }
      });
      if (total === 0) return '—';
      return (100 * (wins + draws / 2) / total).toFixed(1);
    }
    const key = timeClassMap[timeControl] || 'chess_blitz';
    const s = p.stats[key];
    return s && s.winPct != null ? s.winPct.toFixed(1) : '—';
  }

  function applyFilters() {
    const search = ($('filter-search').value || '').trim().toLowerCase();
    const tc = $('filter-timecontrol').value;
    const minRating = parseInt($('filter-rating-min').value, 10);
    const maxRating = parseInt($('filter-rating-max').value, 10);
    const countrySelect = $('filter-country');
    const selectedCountries = Array.from(countrySelect.selectedOptions).map(o => o.value).filter(Boolean);
    const accountAge = $('filter-account-age').value;
    const consistency = $('filter-consistency').value;

    filteredPlayers = rawPlayers.filter(p => {
      if (search && !(p.username || '').toLowerCase().includes(search)) return false;
      const rating = getRating(p, tc);
      if (Number.isFinite(minRating) && (rating == null || rating < minRating)) return false;
      if (Number.isFinite(maxRating) && (rating == null || rating > maxRating)) return false;
      if (selectedCountries.length && !selectedCountries.includes(p.country || 'OTHER')) return false;
      if (accountAge && !accountAgeInRange(p.ageMonths, accountAge)) return false;
      if (consistency === 'high' && (p.consistency < 50 || p.consistencyLabel === 'Low')) return false;
      if (consistency === 'low' && (p.consistency >= 50 && p.consistencyLabel !== 'Low')) return false;
      return true;
    });

    currentPage = 1;
    renderTable();
    updatePagination();
    updateSummary();
    drawCharts();
  }

  function getSortedList() {
    const order = $('sort-by').value;
    const tc = $('filter-timecontrol').value;
    const list = [...filteredPlayers];

    const cmp = {
      'rating-desc': (a, b) => (getRating(b, tc) || 0) - (getRating(a, tc) || 0),
      'rating-asc': (a, b) => (getRating(a, tc) || 0) - (getRating(b, tc) || 0),
      'games-desc': (a, b) => getGames(b, tc) - getGames(a, tc),
      'games-asc': (a, b) => getGames(a, tc) - getGames(b, tc),
      'joined-desc': (a, b) => (b.joined || 0) - (a.joined || 0),
      'joined-asc': (a, b) => (a.joined || 0) - (b.joined || 0),
      'username-asc': (a, b) => (a.username || '').localeCompare(b.username || ''),
      'username-desc': (a, b) => (b.username || '').localeCompare(a.username || ''),
      'consistency-desc': (a, b) => (b.consistency || 0) - (a.consistency || 0),
      'consistency-asc': (a, b) => (a.consistency || 0) - (b.consistency || 0)
    };
    list.sort(cmp[order] || cmp['rating-desc']);
    return list;
  }

  function getPaginatedRows() {
    const sorted = getSortedList();
    const start = (currentPage - 1) * pageSize;
    return sorted.slice(start, start + pageSize);
  }

  function formatDate(ts) {
    if (!ts) return '—';
    return new Date(ts * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function formatAge(months) {
    if (months == null) return '—';
    if (months < 1) return '<1 mo';
    if (months < 12) return Math.round(months) + ' mo';
    const y = Math.floor(months / 12);
    const m = Math.round(months % 12);
    return m ? `${y}y ${m}mo` : `${y}y`;
  }

  function renderTable() {
    const tbody = $('table-body');
    const rows = getPaginatedRows();
    const minR = parseInt($('filter-rating-min').value, 10);
    const maxR = parseInt($('filter-rating-max').value, 10);
    const hasRatingFilter = Number.isFinite(minR) || Number.isFinite(maxR);

    if (rows.length === 0) {
      let msg = 'No players match the current filters.';
      if (filteredPlayers.length === 0 && rawPlayers.length > 0 && hasRatingFilter) {
        msg = 'No players in this rating range. Chess.com ratings are usually 400–3000 (e.g. try 1000–1200). Clear Min/Max to see all.';
      } else if (rawPlayers.length === 0) {
        msg = 'Fetch players first: enter bulk names above or select a country, then click Fetch players.';
      }
      tbody.innerHTML = '<tr class="empty-row"><td colspan="11">' + escapeHtml(msg) + '</td></tr>';
      return;
    }

    const tc = $('filter-timecontrol').value;
    tbody.innerHTML = rows.map(p => {
      const bullet = getRating(p, 'bullet');
      const blitz = getRating(p, 'blitz');
      const rapid = getRating(p, 'rapid');
      const daily = getRating(p, 'daily');
      const games = getGames(p, tc);
      const winPct = getWinPct(p, tc);
      const consClass = p.consistencyLabel === 'High' ? 'consistency-high' : p.consistencyLabel === 'Low' ? 'consistency-low' : '';
      return `<tr>
        <td class="avatar-cell">${p.avatar ? `<img src="${p.avatar}" alt="" loading="lazy" />` : '—'}</td>
        <td class="username-cell"><a href="https://www.chess.com/member/${encodeURIComponent(p.username)}" target="_blank" rel="noopener">${escapeHtml(p.username)}</a></td>
        <td>${escapeHtml(getCountryName(p.country))}</td>
        <td class="rating-cell num-cell">${bullet != null ? bullet : '—'}</td>
        <td class="rating-cell num-cell">${blitz != null ? blitz : '—'}</td>
        <td class="rating-cell num-cell">${rapid != null ? rapid : '—'}</td>
        <td class="rating-cell num-cell">${daily != null ? daily : '—'}</td>
        <td class="num-cell">${games}</td>
        <td class="num-cell">${winPct}</td>
        <td title="${formatAge(p.ageMonths)}">${formatDate(p.joined)}</td>
        <td class="consistency-cell ${consClass}">${escapeHtml(p.consistencyLabel)}</td>
      </tr>`;
    }).join('');
  }

  function escapeHtml(s) {
    if (s == null) return '';
    const div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  function updatePagination() {
    const total = filteredPlayers.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    $('page-info').textContent = `Page ${currentPage} of ${totalPages} (${total} players)`;
    $('page-prev').disabled = currentPage <= 1;
    $('page-next').disabled = currentPage >= totalPages;
  }

  function updateSummary() {
    const total = filteredPlayers.length;
    const tc = $('filter-timecontrol').value;
    const withRating = filteredPlayers.filter(p => getRating(p, tc) != null).length;
    $('results-summary').textContent = `Showing ${total} players; ${withRating} with ${tc} rating.`;
  }

  function drawCharts() {
    const tc = $('filter-timecontrol').value;
    const list = filteredPlayers;

    drawRatingHistogram(list, tc);
    drawAgeDistribution(list);
    drawCountryBars(list);
  }

  function setupCanvasDPR(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width && rect.height) {
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);
      return { w: rect.width, h: rect.height };
    }
    return { w: canvas.width, h: canvas.height };
  }

  function drawRatingHistogram(players, timeControl) {
    const canvas = $('chart-ratings');
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || 400;
    const h = rect.height || 220;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    const ratings = players.map(p => getRating(p, timeControl)).filter(Number.isFinite);
    if (ratings.length === 0) {
      clearCanvas(ctx, canvas);
      drawNoData(ctx, canvas);
      return;
    }
    const min = Math.min(...ratings);
    const max = Math.max(...ratings);
    const bucketCount = 12;
    const step = (max - min) / bucketCount || 1;
    const buckets = Array(bucketCount).fill(0);
    ratings.forEach(r => {
      const i = Math.min(Math.floor((r - min) / step), bucketCount - 1);
      buckets[i]++;
    });
    const barMax = Math.max(...buckets);
    const padding = { top: 20, right: 20, bottom: 32, left: 44 };
    const chartW = w - padding.left - padding.right;
    const chartH = h - padding.top - padding.bottom;
    clearCanvas(ctx, canvas);
    ctx.font = '11px Outfit, sans-serif';
    for (let i = 0; i < bucketCount; i++) {
      const x = padding.left + (i / bucketCount) * chartW;
      const barH = barMax ? (buckets[i] / barMax) * chartH : 0;
      const y = padding.top + chartH - barH;
      ctx.fillStyle = 'rgba(201, 162, 39, 0.75)';
      ctx.fillRect(x + 2, y, Math.max(2, chartW / bucketCount - 4), barH);
      const label = Math.round(min + (i + 0.5) * step);
      ctx.fillStyle = '#e8e6e3';
      ctx.textAlign = 'center';
      ctx.font = '10px Outfit, sans-serif';
      ctx.fillText(String(label), x + chartW / bucketCount / 2, h - 10);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8b9cad';
    ctx.font = '11px Outfit, sans-serif';
    ctx.fillText('Rating', padding.left, padding.top - 6);
  }

  function drawAgeDistribution(players) {
    const canvas = $('chart-ages');
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || 400;
    const h = rect.height || 220;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    const ages = players.map(p => p.ageMonths).filter(m => m != null);
    if (ages.length === 0) {
      clearCanvas(ctx, canvas);
      drawNoData(ctx, canvas);
      return;
    }
    const buckets = [
      { label: '<1 mo', max: 1, count: 0 },
      { label: '1-4 mo', max: 4, count: 0 },
      { label: '4-6 mo', max: 6, count: 0 },
      { label: '6-12 mo', max: 12, count: 0 },
      { label: '1-2 y', max: 24, count: 0 },
      { label: '>2 y', max: Infinity, count: 0 }
    ];
    ages.forEach(m => {
      let i = 5;
      if (m < 1) i = 0;
      else if (m < 4) i = 1;
      else if (m < 6) i = 2;
      else if (m < 12) i = 3;
      else if (m < 24) i = 4;
      buckets[i].count++;
    });
    const barMax = Math.max(...buckets.map(b => b.count), 1);
    const padding = { top: 20, right: 20, bottom: 28, left: 20 };
    const chartW = w - padding.left - padding.right;
    const chartH = h - padding.top - padding.bottom;
    clearCanvas(ctx, canvas);
    ctx.font = '11px Outfit, sans-serif';
    buckets.forEach((b, i) => {
      const x = padding.left + (i / 6) * chartW;
      const barH = (b.count / barMax) * chartH;
      const y = padding.top + chartH - barH;
      ctx.fillStyle = 'rgba(201, 162, 39, 0.7)';
      ctx.fillRect(x + 2, y, Math.max(4, chartW / 6 - 4), barH);
      ctx.fillStyle = '#e8e6e3';
      ctx.textAlign = 'center';
      ctx.fillText(b.label, x + chartW / 12, h - 10);
      ctx.fillText(String(b.count), x + chartW / 12, y - 4);
    });
  }

  function drawCountryBars(players) {
    const canvas = $('chart-countries');
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(rect.width || 800, 400);
    const h = Math.max(rect.height || 260, 220);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    const countByCountry = {};
    players.forEach(p => {
      const c = p.country || 'OTHER';
      countByCountry[c] = (countByCountry[c] || 0) + 1;
    });
    const sorted = Object.entries(countByCountry)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15);
    if (sorted.length === 0) {
      clearCanvas(ctx, canvas);
      drawNoData(ctx, canvas);
      return;
    }
    const maxCount = Math.max(...sorted.map(([, n]) => n));
    const padding = { top: 16, right: 20, bottom: 24, left: 80 };
    const chartW = w - padding.left - padding.right;
    const chartH = h - padding.top - padding.bottom;
    const barH = chartH / sorted.length - 4;
    clearCanvas(ctx, canvas);
    ctx.font = '11px Outfit, sans-serif';
    sorted.forEach(([code, count], i) => {
      const y = padding.top + i * (chartH / sorted.length) + 2;
      const barW = maxCount ? (count / maxCount) * chartW : 0;
      ctx.fillStyle = 'rgba(201, 162, 39, 0.8)';
      ctx.fillRect(padding.left, y, barW, barH);
      ctx.fillStyle = '#e8e6e3';
      ctx.textAlign = 'right';
      ctx.fillText(getCountryName(code), padding.left - 6, y + barH / 2 + 4);
      ctx.textAlign = 'left';
      ctx.fillText(String(count), padding.left + barW + 6, y + barH / 2 + 4);
    });
  }

  function clearCanvas(ctx, canvas) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  function drawNoData(ctx, canvas) {
    ctx.fillStyle = '#8b9cad';
    ctx.font = '14px Outfit, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('No data', canvas.width / 2, canvas.height / 2);
  }

  function exportCSV() {
    const tc = $('filter-timecontrol').value;
    const sorted = getSortedList();
    const headers = ['Username', 'Country', 'Bullet', 'Blitz', 'Rapid', 'Classical', 'Games', 'Win%', 'Joined', 'Account age', 'Consistency'];
    const rows = sorted.map(p => [
      p.username,
      getCountryName(p.country),
      getRating(p, 'bullet') ?? '',
      getRating(p, 'blitz') ?? '',
      getRating(p, 'rapid') ?? '',
      getRating(p, 'daily') ?? '',
      getGames(p, tc),
      getWinPct(p, tc),
      formatDate(p.joined),
      formatAge(p.ageMonths),
      p.consistencyLabel
    ]);
    const csv = [headers.join(','), ...rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, 'chess-players.csv');
  }

  function exportExcel() {
    if (typeof XLSX === 'undefined') {
      alert('Excel library not loaded. Use CSV export.');
      return;
    }
    const tc = $('filter-timecontrol').value;
    const sorted = getSortedList();
    const rows = sorted.map(p => ({
      Username: p.username,
      Country: getCountryName(p.country),
      Bullet: getRating(p, 'bullet') ?? '',
      Blitz: getRating(p, 'blitz') ?? '',
      Rapid: getRating(p, 'rapid') ?? '',
      Classical: getRating(p, 'daily') ?? '',
      Games: getGames(p, tc),
      'Win %': getWinPct(p, tc),
      Joined: formatDate(p.joined),
      'Account age': formatAge(p.ageMonths),
      Consistency: p.consistencyLabel
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Players');
    XLSX.writeFile(wb, 'chess-players.xlsx');
  }

  function downloadBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function populateCountries() {
    const opts = COUNTRIES.map(c => `<option value="${c.code}">${c.name}</option>`).join('');
    $('country-source').innerHTML = '<option value="">Select country...</option>' + opts;
    $('filter-country').innerHTML = '<option value="">Any country</option>' + COUNTRIES.map(c => `<option value="${c.code}">${c.name}</option>`).join('');
  }

  function bindEvents() {
    $('btn-fetch').addEventListener('click', async () => {
      const country = $('country-source').value;
      let list = [];
      if (country) {
        list = await fetchPlayersFromCountry(country);
      } else {
        const usernames = parseUsernames($('usernames').value);
        if (!usernames.length) {
          $('fetch-status').textContent = 'Enter usernames or select a country.';
          return;
        }
        list = await fetchPlayersFromUsernames(usernames);
      }
      rawPlayers = list;
      applyFilters();
    });

    $('filter-search').addEventListener('input', applyFilters);
    $('filter-timecontrol').addEventListener('change', () => { applyFilters(); drawCharts(); });
    $('filter-rating-min').addEventListener('input', applyFilters);
    $('filter-rating-max').addEventListener('input', applyFilters);
    $('filter-country').addEventListener('change', applyFilters);
    $('filter-account-age').addEventListener('change', applyFilters);
    $('filter-consistency').addEventListener('change', applyFilters);

    $('btn-reset-filters').addEventListener('click', () => {
      $('filter-search').value = '';
      $('filter-rating-min').value = '';
      $('filter-rating-max').value = '';
      $('filter-country').selectedIndex = 0;
      $('filter-account-age').value = '';
      $('filter-consistency').value = '';
      applyFilters();
    });

    $('sort-by').addEventListener('change', () => { renderTable(); updatePagination(); });
    $('btn-export-csv').addEventListener('click', exportCSV);
    $('btn-export-excel').addEventListener('click', exportExcel);

    $('page-prev').addEventListener('click', () => { if (currentPage > 1) { currentPage--; renderTable(); updatePagination(); } });
    $('page-next').addEventListener('click', () => {
      const totalPages = Math.ceil(filteredPlayers.length / pageSize);
      if (currentPage < totalPages) { currentPage++; renderTable(); updatePagination(); }
    });
    $('page-size').addEventListener('change', () => {
      pageSize = parseInt($('page-size').value, 10);
      currentPage = 1;
      renderTable();
      updatePagination();
    });
  }

  function init() {
    populateCountries();
    bindEvents();
    updateSummary();
  }

  init();
})();
