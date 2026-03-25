const FEED_URL =
  window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? './data/articles_with_coords.json'
    : 'https://editorial-static.data.chmedia.ch/bergundbeiz/articles_with_coords.json';

const MARKER_BASE_URL =
  'https://chm-editorial-data-static.s3.eu-west-1.amazonaws.com/bergundbeiz/markers/';

const MAP_TILE_URL = 'https://tile.osm.ch/switzerland/{z}/{x}/{y}.png';

const INITIAL_VIEW = {
  desktop: {
    center: [46.98, 8.42],
    zoom: 8,
  },
  mobile: {
    center: [46.9, 8.42],
    zoom: 6,
  },
};

const MARKER_FILES = {
  wandern: {
    normal: 'wandern.png',
    active: 'wandern-active.png',
  },
  erleben: {
    normal: 'erleben.png',
    active: 'erleben-active.png',
  },
  essen: {
    normal: 'essen.png',
    active: 'essen-active.png',
  },
  fallback: {
    normal: 'normal.png',
    active: 'aktiv.png',
  },
};

const CATEGORY_ORDER = ['wandern', 'erleben', 'essen'];
const CATEGORY_LABELS = {
  wandern: 'Wandern',
  erleben: 'Erleben',
  essen: 'Essen',
};

const DURATION_ORDER = ['short', 'medium', 'long'];
const DURATION_LABELS = {
  short: '<2h',
  medium: '2-4h',
  long: '>4h',
};

const DIFFICULTY_ORDER = ['easy', 'medium', 'hard'];
const DIFFICULTY_LABELS = {
  easy: 'Einfach',
  medium: 'Mittel',
  hard: 'Schwierig',
};

const REGION_LABELS = {
  wallis: 'Wallis',
  nordwestschweiz: 'Nordwestschweiz',
  tessin: 'Tessin',
  jura: 'Jura',
  buendnerland: 'Bündnerland',
  'bern-berner-oberland': 'Berner Oberland',
  westschweiz: 'Westschweiz',
  ueberregional: 'Überregional',
  ostschweiz: 'Ostschweiz',
  zentralschweiz: 'Zentralschweiz',
  'zuerich-schaffhausen': 'Zürich-Schaffhausen',
};

const state = {
  map: null,
  clusterGroup: null,
  allArticles: [],
  filteredArticles: [],
  markersById: new Map(),
  markerIconCache: new Map(),
  activeArticleId: null,
  activeTooltip: null,
};

const elements = {
  filterForm: document.getElementById('filterForm'),
  category: document.getElementById('filterCategory'),
  duration: document.getElementById('filterDuration'),
  difficulty: document.getElementById('filterDifficulty'),
  region: document.getElementById('filterRegion'),
  reset: document.getElementById('resetFilters'),
  loading: document.getElementById('loadingState'),
  error: document.getElementById('errorState'),
  empty: document.getElementById('emptyState'),
  mobileTeaser: document.getElementById('mobileTeaser'),
};

document.addEventListener('DOMContentLoaded', () => {
  initMap();
  bindUi();
  loadFeed();
});

function bindUi() {
  [elements.category, elements.duration, elements.difficulty, elements.region].forEach(
    (select) => {
      select.addEventListener('change', () => {
        applyFilters();
      });
    }
  );

  elements.reset.addEventListener('click', () => {
    elements.filterForm.reset();
    applyFilters();
    resetMapView();
  });

  elements.mobileTeaser.addEventListener('click', (event) => {
    event.stopPropagation();
  });

  window.addEventListener('resize', debounce(handleViewportChange, 120));
}

function initMap() {
  state.map = L.map('map', {
    zoomControl: false,
    attributionControl: true,
    worldCopyJump: false,
  });

  L.tileLayer(MAP_TILE_URL, {
    maxZoom: 18,
    opacity: 1,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(state.map);

  state.clusterGroup = L.markerClusterGroup({
    removeOutsideVisibleBounds: true,
    spiderfyOnMaxZoom: true,
    showCoverageOnHover: false,
    maxZoom: 9,
    iconCreateFunction(cluster) {
      const childCount = cluster.getChildCount();
      return L.divIcon({
        html: `<div><span>${childCount}</span></div>`,
        className: 'marker-cluster bergbeiz-cluster',
        iconSize: L.point(40, 40),
      });
    },
  });

  state.clusterGroup.on('clusterclick', () => {
    closeActiveTeaser();
  });

  state.map.on('click', () => {
    closeActiveTeaser();
  });

  state.map.addLayer(state.clusterGroup);
  fitToInitialBounds();
}

async function loadFeed() {
  setLoading(true);
  hideError();
  hideEmptyState();

  try {
    const response = await fetch(FEED_URL, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      cache: 'no-store',
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const payload = await response.json();
    const records = extractFeedArray(payload);

    if (!records.length) {
      throw new Error('Der Feed enthält keine Datensätze.');
    }

    const normalized = records
      .map((item, index) => normalizeArticle(item, index))
      .filter(Boolean);

    if (!normalized.length) {
      throw new Error(
        'Im Feed konnten keine vollständigen Datensätze mit Koordinaten verarbeitet werden.'
      );
    }

    state.allArticles = normalized;
    state.filteredArticles = normalized;

    populateFilters(normalized);
    setFiltersEnabled(true);
    renderMarkers(normalized);
    setLoading(false);
  } catch (error) {
    console.error('Fehler beim Laden des JSON-Feeds:', error);
    setLoading(false);
    setFiltersEnabled(false);
    showError(
      'Der JSON-Feed konnte nicht geladen oder verarbeitet werden. Bitte prüfen Sie die Datenquelle oder versuchen Sie es später erneut.'
    );
  }
}

function extractFeedArray(payload) {
  if (Array.isArray(payload)) {
    return payload;
  }

  if (!payload || typeof payload !== 'object') {
    return [];
  }

  const directKeys = ['data', 'articles', 'items', 'results', 'content'];
  for (const key of directKeys) {
    if (Array.isArray(payload[key])) {
      return payload[key];
    }
  }

  for (const value of Object.values(payload)) {
    if (Array.isArray(value)) {
      return value;
    }
  }

  return [];
}

function normalizeArticle(rawArticle, index) {
  const raw = rawArticle && typeof rawArticle === 'object' ? rawArticle : {};
  const metadata = raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : {};

  const title = firstNonEmptyString(raw.title, metadata.firstTitle, metadata.title);
  const categorySource = firstNonEmptyString(
    raw.category,
    raw.leisureCategory,
    metadata.leisureCategory,
    metadata.category
  );
  const categoryKey = normalizeCategory(categorySource);

  const coordinates = extractCoordinates(raw, metadata);
  if (!title || !coordinates) {
    return null;
  }

  const link = firstNonEmptyString(
    raw.seo_canonical_url,
    raw.article_url,
    raw.url,
    metadata.seo_canonical_url,
    metadata.url,
    metadata.link
  );

  const imageUrl = extractImageUrl(raw, metadata);
  const teaserLabel =
    firstNonEmptyString(
      raw.teaser_label,
      raw.catchline,
      metadata.catchline,
      metadata.teaser_label
    ) || 'Berg und Beiz';

  const lead = firstNonEmptyString(
    raw.lead,
    raw.description,
    metadata.lead,
    metadata.description,
    metadata.subtitle,
    metadata.firstText
  );

  const durationSource = firstNonEmptyString(
    raw.duration,
    raw.leisureDuration,
    metadata.leisureDuration,
    metadata.duration
  );
  const difficultySource = firstNonEmptyString(
    raw.difficulty,
    raw.leisureDifficulty,
    metadata.leisureDifficulty,
    metadata.difficulty
  );

  const durationKey = normalizeDuration(durationSource);
  const difficultyKey = normalizeDifficulty(difficultySource);

  const regionValues = normalizeStringArray(
    raw.region ?? raw.regions ?? metadata.leisureRegion ?? metadata.region ?? []
  );
  const regionKeys = Array.from(new Set(regionValues.map(normalizeRegionKey).filter(Boolean)));

  const articleIdSource =
    raw.article_id ??
    raw.id ??
    metadata.article_id ??
    metadata.id ??
    raw.slug ??
    metadata.slug ??
    link ??
    `article-${index}`;

  return {
    id: String(articleIdSource),
    title: title.trim(),
    lead: lead ? lead.trim() : '',
    link: sanitizeUrl(link),
    imageUrl: sanitizeUrl(imageUrl),
    teaserLabel: teaserLabel.trim(),
    categoryKey,
    categoryLabel: CATEGORY_LABELS[categoryKey] || fallbackLabel(categorySource || 'Artikel'),
    durationKey,
    durationLabel:
      DURATION_LABELS[durationKey] || (durationSource ? durationSource.trim() : ''),
    difficultyKey,
    difficultyLabel:
      DIFFICULTY_LABELS[difficultyKey] || (difficultySource ? difficultySource.trim() : ''),
    regionKeys,
    regionLabel: regionKeys.length ? formatRegionLabel(regionKeys[0]) : '',
    lat: coordinates.lat,
    lng: coordinates.lng,
    slug: firstNonEmptyString(raw.slug, metadata.slug),
  };
}

function extractCoordinates(raw, metadata) {
  const directLat =
    firstNumericValue(raw.lat, raw.latitude, metadata.leisureGeoLatitude, metadata.lat) ?? null;
  const directLng =
    firstNumericValue(
      raw.lng,
      raw.lon,
      raw.longitude,
      metadata.leisureGeoLongitude,
      metadata.lng,
      metadata.lon
    ) ?? null;

  if (Number.isFinite(directLat) && Number.isFinite(directLng)) {
    return { lat: directLat, lng: directLng };
  }

  const coordinateSource =
    raw.coordinates ?? raw.coord ?? raw.location?.coordinates ?? metadata.coordinates ?? null;

  if (Array.isArray(coordinateSource) && coordinateSource.length >= 2) {
    return guessCoordinateOrder(coordinateSource[0], coordinateSource[1]);
  }

  if (typeof coordinateSource === 'string') {
    const parts = coordinateSource
      .split(',')
      .map((part) => Number(part.trim()))
      .filter((part) => Number.isFinite(part));

    if (parts.length >= 2) {
      return guessCoordinateOrder(parts[0], parts[1]);
    }
  }

  if (coordinateSource && typeof coordinateSource === 'object') {
    const nestedLat = firstNumericValue(
      coordinateSource.lat,
      coordinateSource.latitude,
      coordinateSource[1]
    );
    const nestedLng = firstNumericValue(
      coordinateSource.lng,
      coordinateSource.lon,
      coordinateSource.longitude,
      coordinateSource[0]
    );

    if (Number.isFinite(nestedLat) && Number.isFinite(nestedLng)) {
      return { lat: nestedLat, lng: nestedLng };
    }

    if (
      Array.isArray(coordinateSource.coordinates) &&
      coordinateSource.coordinates.length >= 2
    ) {
      return guessCoordinateOrder(
        coordinateSource.coordinates[0],
        coordinateSource.coordinates[1]
      );
    }
  }

  return null;
}

function guessCoordinateOrder(valueA, valueB) {
  const a = Number(valueA);
  const b = Number(valueB);

  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return null;
  }

  const looksLikeLatLng = a >= 40 && a <= 60 && b >= 5 && b <= 15;
  const looksLikeLngLat = a >= 5 && a <= 15 && b >= 40 && b <= 60;

  if (looksLikeLatLng) {
    return { lat: a, lng: b };
  }

  if (looksLikeLngLat) {
    return { lat: b, lng: a };
  }

  return { lat: b, lng: a };
}

function extractImageUrl(raw, metadata) {
  const directCandidates = [
    raw.image_url,
    raw.imageUrl,
    raw.teaserimage,
    raw.image?.url,
    raw.image?.src,
    metadata.image_url,
    metadata.imageUrl,
    metadata.image?.url,
    metadata.teaserImage?.url,
  ];

  const directMatch = firstNonEmptyString(...directCandidates);
  if (directMatch) {
    return directMatch;
  }

  const crops =
    raw.teaserImage?.crops ?? metadata.teaserImage?.crops ?? metadata.image?.crops ?? [];

  if (Array.isArray(crops) && crops.length) {
    const cropWithUrl = [...crops].reverse().find((crop) => firstNonEmptyString(crop?.url));
    if (cropWithUrl?.url) {
      return cropWithUrl.url;
    }
  }

  return '';
}

function populateFilters(articles) {
  const categories = collectUniqueOptions(
    articles.map((article) => article.categoryKey).filter(Boolean),
    CATEGORY_ORDER,
    (value) => CATEGORY_LABELS[value] || fallbackLabel(value)
  );

  const durations = collectUniqueOptions(
    articles.map((article) => article.durationKey).filter(Boolean),
    DURATION_ORDER,
    (value) => DURATION_LABELS[value] || fallbackLabel(value)
  );

  const difficulties = collectUniqueOptions(
    articles.map((article) => article.difficultyKey).filter(Boolean),
    DIFFICULTY_ORDER,
    (value) => DIFFICULTY_LABELS[value] || fallbackLabel(value)
  );

  const regions = collectUniqueOptions(
    articles.flatMap((article) => article.regionKeys).filter(Boolean),
    [],
    (value) => formatRegionLabel(value)
  );

  fillSelect(elements.category, categories, 'Alle');
  fillSelect(elements.duration, durations, 'Alle');
  fillSelect(elements.difficulty, difficulties, 'Alle');
  fillSelect(elements.region, regions, 'Alle');
}

function collectUniqueOptions(values, preferredOrder, labelFn) {
  const unique = Array.from(new Set(values));
  unique.sort((left, right) => {
    const leftIndex = preferredOrder.indexOf(left);
    const rightIndex = preferredOrder.indexOf(right);

    if (leftIndex !== -1 || rightIndex !== -1) {
      if (leftIndex === -1) return 1;
      if (rightIndex === -1) return -1;
      return leftIndex - rightIndex;
    }

    return labelFn(left).localeCompare(labelFn(right), 'de-CH');
  });

  return unique.map((value) => ({
    value,
    label: labelFn(value),
  }));
}

function fillSelect(select, options, allLabel) {
  const previousValue = select.value;
  select.innerHTML = '';

  const allOption = document.createElement('option');
  allOption.value = '';
  allOption.textContent = allLabel;
  select.appendChild(allOption);

  options.forEach((option) => {
    const node = document.createElement('option');
    node.value = option.value;
    node.textContent = option.label;
    select.appendChild(node);
  });

  select.value = options.some((option) => option.value === previousValue) ? previousValue : '';
}

function applyFilters() {
  closeActiveTeaser();
  hideError();

  const selected = {
    category: elements.category.value,
    duration: elements.duration.value,
    difficulty: elements.difficulty.value,
    region: elements.region.value,
  };

  const filtered = state.allArticles.filter((article) => matchesFilters(article, selected));
  state.filteredArticles = filtered;

  renderMarkers(filtered);

  if (filtered.length === 0) {
    showEmptyState();
    return;
  }

  hideEmptyState();

  if (selected.region) {
    fitMapToArticles(filtered);
  }
}

function fitMapToArticles(articles) {
  if (!state.map || !Array.isArray(articles) || articles.length === 0) {
    return;
  }

  if (articles.length === 1) {
    state.map.setView([articles[0].lat, articles[0].lng], isMobileViewport() ? 9 : 11);
    return;
  }

  const bounds = L.latLngBounds(articles.map((article) => [article.lat, article.lng]));

  if (!bounds.isValid()) {
    return;
  }

  state.map.fitBounds(bounds, {
    padding: isMobileViewport() ? [30, 30] : [40, 40],
    maxZoom: 11,
  });
}

function matchesFilters(article, selected) {
  if (selected.category && article.categoryKey !== selected.category) {
    return false;
  }

  if (selected.duration && article.durationKey !== selected.duration) {
    return false;
  }

  if (selected.difficulty && article.difficultyKey !== selected.difficulty) {
    return false;
  }

  if (selected.region && !article.regionKeys.includes(selected.region)) {
    return false;
  }

  return true;
}

function renderMarkers(articles) {
  state.clusterGroup.clearLayers();
  state.markersById.clear();

  articles.forEach((article) => {
    const marker = L.marker([article.lat, article.lng], {
      icon: getMarkerIcon(article.categoryKey, false),
      riseOnHover: true,
      keyboard: true,
      title: article.title,
    });

    marker.articleId = article.id;
    marker.on('click', handleMarkerClick);

    state.markersById.set(article.id, marker);
    state.clusterGroup.addLayer(marker);
  });
}

function handleMarkerClick(event) {
  if (event.originalEvent) {
    L.DomEvent.stopPropagation(event.originalEvent);
  }

  const marker = event.target;
  const article = state.filteredArticles.find((item) => item.id === marker.articleId);
  if (!article) {
    return;
  }

  if (state.activeArticleId && state.activeArticleId !== article.id) {
    setMarkerState(state.activeArticleId, false);
  }

  clearDesktopTooltip();
  clearMobileTeaser();

  state.activeArticleId = article.id;
  setMarkerState(article.id, true);

  if (isMobileViewport()) {
    renderMobileTeaser(article);
  } else {
    renderDesktopTooltip(article, marker);
  }
}

function renderDesktopTooltip(article, marker) {
  clearDesktopTooltip();

  const tooltip = L.tooltip({
    permanent: true,
    direction: 'bottom',
    offset: [0, 8],
    interactive: true,
    opacity: 1,
    className: 'bergbeiz-tooltip',
  })
    .setLatLng(marker.getLatLng())
    .setContent(buildTeaserMarkup(article));

  tooltip.on('add', () => {
    const element = tooltip.getElement();
    if (!element) {
      return;
    }

    L.DomEvent.disableClickPropagation(element);
    L.DomEvent.disableScrollPropagation(element);

    const closeButton = element.querySelector('[data-close-teaser]');
    closeButton?.addEventListener('click', (closeEvent) => {
      closeEvent.preventDefault();
      closeEvent.stopPropagation();
      closeActiveTeaser();
    });
  });

  tooltip.addTo(state.map);
  state.activeTooltip = tooltip;
}

function renderMobileTeaser(article) {
  elements.mobileTeaser.innerHTML = buildTeaserMarkup(article);
  elements.mobileTeaser.classList.remove('hidden');

  const closeButton = elements.mobileTeaser.querySelector('[data-close-teaser]');
  closeButton?.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    closeActiveTeaser();
  });
}

function buildTeaserMarkup(article) {
  const metaItems = [article.regionLabel, article.durationLabel, article.difficultyLabel].filter(
    Boolean
  );
  const metaHtml = metaItems
    .map((item, index) => {
      const separator =
        index === 0
          ? ''
          : '<span class="teaser-card__meta-separator" aria-hidden="true">&middot;</span>';
      return `${separator}<span class="teaser-card__meta-item">${escapeHtml(item)}</span>`;
    })
    .join('');

  const imageHtml = article.imageUrl
    ? `<div class="teaser-card__image"><img src="${escapeAttribute(article.imageUrl)}" alt="${escapeAttribute(article.title)}" loading="lazy" /></div>`
    : '';

  const titleHtml = article.link
    ? `<a href="${escapeAttribute(article.link)}" target="_top" rel="noopener noreferrer">${escapeHtml(article.title)}</a>`
    : escapeHtml(article.title);

  const leadHtml = article.lead
    ? `<p class="teaser-card__lead">${escapeHtml(article.lead)}</p>`
    : '';

  const cardModifier = article.imageUrl ? '' : ' teaser-card--no-image';

  return `
    <article class="teaser-card${cardModifier}">
      <button class="teaser-card__close" type="button" aria-label="Teaser schliessen" data-close-teaser="true">&times;</button>
      <div class="teaser-card__content">
        ${imageHtml}
        <div class="teaser-card__body">
          <p class="teaser-card__label">${escapeHtml(article.teaserLabel.toUpperCase())}</p>
          <h2 class="teaser-card__title">${titleHtml}</h2>
          ${leadHtml}
          ${metaHtml ? `<div class="teaser-card__meta">${metaHtml}</div>` : ''}
        </div>
      </div>
    </article>
  `;
}

function closeActiveTeaser() {
  if (state.activeArticleId) {
    setMarkerState(state.activeArticleId, false);
  }

  clearDesktopTooltip();
  clearMobileTeaser();
  state.activeArticleId = null;
}

function clearDesktopTooltip() {
  if (state.activeTooltip && state.map.hasLayer(state.activeTooltip)) {
    state.map.removeLayer(state.activeTooltip);
  }
  state.activeTooltip = null;
}

function clearMobileTeaser() {
  elements.mobileTeaser.innerHTML = '';
  elements.mobileTeaser.classList.add('hidden');
}

function setMarkerState(articleId, isActive) {
  const marker = state.markersById.get(articleId);
  const article = state.filteredArticles.find((item) => item.id === articleId);

  if (!marker || !article) {
    return;
  }

  marker.setIcon(getMarkerIcon(article.categoryKey, isActive));
}

function getMarkerIcon(categoryKey, isActive) {
  const normalizedKey = MARKER_FILES[categoryKey] ? categoryKey : 'fallback';
  const cacheKey = `${normalizedKey}-${isActive ? 'active' : 'normal'}`;

  if (state.markerIconCache.has(cacheKey)) {
    return state.markerIconCache.get(cacheKey);
  }

  const fileName = MARKER_FILES[normalizedKey][isActive ? 'active' : 'normal'];
  const size = isActive ? [32, 32] : [28, 28];

  const icon = L.icon({
    iconUrl: `${MARKER_BASE_URL}${fileName}`,
    iconSize: size,
    iconAnchor: [Math.round(size[0] / 2), size[1]],
    popupAnchor: [0, -size[1]],
    className: `map-marker ${isActive ? 'map-marker--active' : 'map-marker--default'}`,
  });

  state.markerIconCache.set(cacheKey, icon);
  return icon;
}

function fitToInitialBounds() {
  const view = getInitialView();
  state.map.setView(view.center, view.zoom);
}

function resetMapView() {
  closeActiveTeaser();
  const view = getInitialView();
  state.map.setView(view.center, view.zoom);
}

function getInitialView() {
  return isMobileViewport() ? INITIAL_VIEW.mobile : INITIAL_VIEW.desktop;
}

function handleViewportChange() {
  if (!state.map) {
    return;
  }

  state.map.invalidateSize();

  if (!state.activeArticleId) {
    return;
  }

  const activeArticle = state.filteredArticles.find(
    (article) => article.id === state.activeArticleId
  );
  const activeMarker = state.markersById.get(state.activeArticleId);

  clearDesktopTooltip();
  clearMobileTeaser();

  if (!activeArticle || !activeMarker) {
    return;
  }

  if (isMobileViewport()) {
    renderMobileTeaser(activeArticle);
  } else {
    renderDesktopTooltip(activeArticle, activeMarker);
  }
}

function isMobileViewport() {
  return window.matchMedia('(max-width: 767px)').matches;
}

function setLoading(isVisible) {
  elements.loading.classList.toggle('hidden', !isVisible);
}

function showError(message) {
  elements.error.textContent = message;
  elements.error.classList.remove('hidden');
}

function hideError() {
  elements.error.textContent = '';
  elements.error.classList.add('hidden');
}

function showEmptyState() {
  elements.empty.classList.remove('hidden');
}

function hideEmptyState() {
  elements.empty.classList.add('hidden');
}

function setFiltersEnabled(isEnabled) {
  [elements.category, elements.duration, elements.difficulty, elements.region, elements.reset].forEach(
    (element) => {
      element.disabled = !isEnabled;
    }
  );
}

function normalizeCategory(value) {
  const key = slugify(value);

  if (!key) {
    return '';
  }

  if (key.includes('wander')) {
    return 'wandern';
  }

  if (key.includes('erleb')) {
    return 'erleben';
  }

  if (key.includes('ess') || key.includes('restaurant') || key.includes('beiz')) {
    return 'essen';
  }

  return key;
}

function normalizeDuration(value) {
  const key = slugify(value);

  if (!key) {
    return '';
  }

  if (['short', 'kurz', 'unter-2h', 'klein'].includes(key)) {
    return 'short';
  }

  if (['medium', 'mittel', '2-4h', '2-bis-4h'].includes(key)) {
    return 'medium';
  }

  if (['long', 'lang', 'ueber-4h', 'mehr-als-4h'].includes(key)) {
    return 'long';
  }

  return key;
}

function normalizeDifficulty(value) {
  const key = slugify(value);

  if (!key) {
    return '';
  }

  if (['easy', 'einfach', 'leicht'].includes(key)) {
    return 'easy';
  }

  if (['medium', 'mittel'].includes(key)) {
    return 'medium';
  }

  if (['hard', 'schwierig', 'anspruchsvoll'].includes(key)) {
    return 'hard';
  }

  return key;
}

function normalizeRegionKey(value) {
  const key = slugify(value);
  return key || '';
}

function formatRegionLabel(key) {
  if (REGION_LABELS[key]) {
    return REGION_LABELS[key];
  }

  return key
    .split('-')
    .filter(Boolean)
    .map((part) => fallbackLabel(part))
    .join(' ');
}

function fallbackLabel(value) {
  return String(value || '')
    .replace(/[-_]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function slugify(value) {
  if (value === null || value === undefined) {
    return '';
  }

  return String(value)
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeStringArray(value) {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => normalizeStringArray(entry));
  }

  if (value === null || value === undefined) {
    return [];
  }

  if (typeof value === 'string') {
    return value
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return [String(value)];
  }

  return [];
}

function firstNonEmptyString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value;
    }
  }
  return '';
}

function firstNumericValue(...values) {
  for (const value of values) {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) {
      return numeric;
    }
  }
  return null;
}

function sanitizeUrl(value) {
  const candidate = firstNonEmptyString(value);
  if (!candidate) {
    return '';
  }

  try {
    const parsed = new URL(candidate, window.location.href);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch (error) {
    return '';
  }

  return '';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, '&#96;');
}

function debounce(fn, delay) {
  let timerId = null;
  return (...args) => {
    window.clearTimeout(timerId);
    timerId = window.setTimeout(() => {
      fn(...args);
    }, delay);
  };
}