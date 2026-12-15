// Keep the server-rendered cards usable while fetching the editable collections.
async function readList(file) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(new URL('./data/' + file, import.meta.url), {
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(file + ' ' + response.status);
    return await response.json();
  } catch (error) {
    console.warn('[Sweet Times]', file, error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

const dates = Object.fromEntries(['id-ID', 'en-GB'].map(locale => [
  locale.slice(0, 2),
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
]));

function formatDates({date, endDate}, language) {
  const format = dates[language].format;
  const start = new Date(date);
  if (!endDate || endDate === date) return format(start);
  const end = new Date(endDate);
  return date.slice(0, 7) === endDate.slice(0, 7)
    ? start.getUTCDate() + '–' + format(end)
    : format(start) + ' – ' + format(end);
}

function archiveRows(data, category) {
  const rows = data?.[category + 's'];
  if (!Array.isArray(rows)) return [];
  return rows.filter(row => row?.name && typeof row.date === 'string' && Number.isFinite(Date.parse(row.date)))
    .map((row, index) => {
      const endDate = Date.parse(row.endDate) > Date.parse(row.date) ? row.endDate : null;
      const range = {date: row.date, endDate};
      return {
        ...row, category,
        id: row.id || category + '-' + row.date + '-' + index,
        year: Number(row.date.slice(0, 4)),
        displayDate: {id: formatDates(range, 'id'), en: formatDates(range, 'en')},
      };
    }).sort((a, b) => a.date.localeCompare(b.date));
}

// Reuse existing cards where possible, including their prepared images and surfaces.
function renderCards(grid, rows, render) {
  const sample = grid.firstElementChild;
  const cards = Array.from(grid.children);
  rows.forEach((row, i) => {
    const card = cards[i] || sample.cloneNode(true);
    render(card, row, i);
    if (!cards[i]) grid.append(card);
  });
  cards.slice(rows.length).forEach(card => card.remove());
}

function setPhoto(card, image) {
  const img = card.querySelector('img');
  if (!image) {
    img.removeAttribute('src');
    img.hidden = true;
    return;
  }
  img.hidden = false;
  for (const key of ['width', 'height']) {
    if (image[key]) img[key] = image[key];
    else img.removeAttribute(key);
  }
  const url = new URL(image.src, import.meta.url).href;
  if (img.src !== url) img.src = url;
}

export async function loadCollections() {
  const [archive, catalogue] = await Promise.all([readList('activities.json'), readList('products.json')]);
  const products = Array.isArray(catalogue?.products) ? catalogue.products.filter(p => p?.id && p.name) : [];
  const activities = [...archiveRows(archive, 'event'), ...archiveRows(archive, 'workshop')];
  const labels = [];
  const translate = (language, ui) => {
    const text = value => typeof value === 'string' ? value : value?.[language] ?? value?.id ?? value?.en ?? '';
    labels.forEach(update => update(text, ui));
  };

  function mount(photos, language, ui) {
    // A new photo can be specified directly without editing the initial preload manifest.
    for (const item of [...activities, ...products]) {
      if (typeof item.photo !== 'string' || !item.photo.startsWith('assets/photos/')) continue;
      item.photoSlug = 'photo-' + item.id;
      photos[item.photoSlug] = {src: item.photo};
    }
    for (const section of ['events', 'workshops']) {
      const button = document.querySelector('[data-archive-open="' + section + '"]');
      if (!Array.isArray(archive?.[section])) {
        button.onclick = event => {
          event.stopPropagation();
          location.reload();
        };
        labels.push((text) => {
          button.textContent = text({en: 'Reload to see the archive', id: 'Muat ulang untuk melihat arsip'});
        });
        continue;
      }
      const rows = activities.filter(row => row.category + 's' === section);
      button.querySelector('.count-label').textContent = rows.length;
      const highlights = rows.filter(row => row.featured && photos[row.photoSlug]);
      renderCards(document.querySelector('#' + section + ' .activity-grid'), highlights, (card, row, i) => {
        card.classList.toggle('activity-large', i === 0);
        const link = card.querySelector('a');
        link.dataset.activityId = row.id;
        const photo = photos[row.photoSlug];
        setPhoto(card, photo);
        link.href = new URL(photo.src, import.meta.url).href;
        labels.push((text, ui) => {
          const name = text(row.name);
          const date = text(row.displayDate);
          card.querySelector('figcaption span').textContent = date;
          card.querySelector('h3').textContent = name;
          card.querySelector('img').alt = name;
          link.dataset.caption = name + ' · ' + date;
          link.setAttribute('aria-label', ui.viewPhoto + ': ' + link.dataset.caption);
        });
      });
    }

    if (products.length) {
      const groups = new Map((catalogue.groups || []).map(group => [group.id, group.name]));
      const chips = products.find(p => p.id === 'tempe-chips');
      const feature = document.querySelector('.chips-feature');
      function productCard(card, product) {
        const button = card.querySelector('[data-product-open]');
        button.dataset.productOpen = product.id;
        card.dataset.productGroup = product.group;
        setPhoto(card, photos[product.photoSlug]);
        labels.push((text, ui) => {
          const name = text(product.name);
          card.querySelector('img').alt = name;
          button.setAttribute('aria-label', ui.viewDetails + ': ' + name);
          if (product === chips) {
            card.querySelector('.chips-copy h3 + p').textContent = text(chips.description);
            card.querySelector('.flavour-list').replaceChildren(...(chips.variants || []).map(variant => {
              const li = document.createElement('li');
              li.textContent = text(variant.name ?? variant);
              return li;
            }));
          } else {
            button.textContent = name;
            card.querySelector('.product-group').textContent = text(groups.get(product.group));
          }
        });
      }
      renderCards(document.querySelector('.product-grid'), products.filter(p => p !== chips), productCard);
      if (chips) productCard(feature, chips);
      else feature.remove();
    }
    translate(language, ui);
  }
  return {activities, products, mount, translate};
}
