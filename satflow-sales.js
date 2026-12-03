(() => {
  const socketUrl = 'wss://memflow.satflow.com/api/v1/ws';
  const refreshMs = 120_000;
  const maxSales = 20;
  const collections = new Map([
    ['domoducks', 'DomoDucks'],
    ['domoducks-serial-edition', 'Serial Edition'],
  ]);
  const list = document.getElementById('sales-list');
  const gallery = list.parentElement;
  const controls = document.querySelector('.sales-controls');
  const previous = document.getElementById('sales-prev');
  const next = document.getElementById('sales-next');
  const status = document.querySelector('.sales-status');
  const salesByCollection = new Map();
  const number = new Intl.NumberFormat('en-US');
  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' });
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  let socket;
  let latestAttempt = 0;
  let lastCompleteUpdate;

  function updateGalleryControls() {
    const overflow = list.scrollWidth - list.clientWidth;
    const canGoBack = list.scrollLeft > 1;
    const canGoForward = overflow - list.scrollLeft > 1;
    controls.hidden = overflow <= 1;
    previous.disabled = !canGoBack;
    next.disabled = !canGoForward;
    gallery.classList.toggle('has-previous', canGoBack);
    gallery.classList.toggle('has-next', canGoForward);
  }

  function scrollSales(direction) {
    const [first, second] = list.children;
    if (!second) return;
    const pitch = second.offsetLeft - first.offsetLeft;
    if (pitch <= 0) return;
    const cardsPerView = Math.max(1, Math.floor(list.clientWidth / pitch));
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.scrollBy({ left: direction * cardsPerView * pitch, behavior: reduceMotion ? 'instant' : 'smooth' });
  }

  previous.onclick = () => scrollSales(-1);
  next.onclick = () => scrollSales(1);
  list.addEventListener('scroll', updateGalleryControls, { passive: true });
  new ResizeObserver(updateGalleryControls).observe(list);

  function saleAge(timestamp) {
    const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return relative.format(-minutes, 'minute');
    if (minutes < 1_440) return relative.format(-Math.floor(minutes / 60), 'hour');
    return relative.format(-Math.floor(minutes / 1_440), 'day');
  }

  function renderSales() {
    const confirmed = Array.from(salesByCollection.values()).flat().filter(sale => sale
      && sale.type === 'sale' && sale.marketplace === 'satflow'
      && Number.isSafeInteger(sale.height) && sale.height > 0
      && Number.isSafeInteger(sale.price) && sale.price > 0
      && Number.isSafeInteger(sale.inscriptionNumber) && sale.inscriptionNumber > 0
      && Number.isSafeInteger(sale.firstSeen) && sale.firstSeen > 0
      && /^[a-f0-9]{64}i\d+$/i.test(sale.inscriptionId ?? '')
      && /^[a-f0-9]{64}$/i.test(sale.txid ?? ''));
    confirmed.sort((a, b) => b.firstSeen - a.firstSeen);
    const unique = new Map();
    for (const sale of confirmed) {
      const key = `${sale.txid}:${sale.inscriptionId}`;
      if (!unique.has(key)) unique.set(key, sale);
      if (unique.size === maxSales) break;
    }

    const cards = Array.from(unique.values(), sale => {
      const card = document.createElement('li');
      card.className = 'sale-card';

      const item = sale.ord?.sales?.find(entry => entry.inscription?.id === sale.inscriptionId);
      const name = item?.inscription?.metadata?.meta?.token?.name || `#${sale.inscriptionNumber}`;
      const thumbnail = document.createElement('a');
      thumbnail.className = 'sale-thumbnail';
      thumbnail.href = `https://www.satflow.com/ordinal/${sale.inscriptionId}`;
      thumbnail.setAttribute('aria-label', `View ${name} on Satflow`);
      thumbnail.target = '_blank';
      thumbnail.rel = 'noopener noreferrer';

      const image = document.createElement('img');
      image.alt = '';
      image.width = 400;
      image.height = 400;
      image.loading = 'lazy';
      image.addEventListener('error', () => {
        thumbnail.textContent = 'Artwork unavailable';
      }, { once: true });
      image.src = `https://renders.satflow.com/v3/i/${sale.inscriptionId}/400.webp`;
      thumbnail.append(image);

      const details = document.createElement('div');
      details.className = 'sale-details';
      const title = document.createElement('span');
      title.className = 'sale-name';
      title.textContent = name;
      const collectionName = document.createElement('span');
      collectionName.className = 'sale-collection-name';
      collectionName.textContent = collections.get(sale.collection);

      const transaction = document.createElement('a');
      transaction.className = 'sale-price';
      transaction.href = `https://mempool.space/tx/${sale.txid}`;
      transaction.textContent = `${number.format(sale.price)} sats`;
      transaction.setAttribute('aria-label', `View ${number.format(sale.price)} sat sale transaction`);
      transaction.target = '_blank';
      transaction.rel = 'noopener noreferrer';

      const timestamp = sale.firstSeen * 1_000;
      const seen = document.createElement('time');
      seen.dateTime = new Date(timestamp).toISOString();
      seen.title = date.format(timestamp);
      seen.textContent = saleAge(timestamp);
      details.append(title, collectionName, transaction, seen);
      card.append(thumbnail, details);
      return card;
    });

    const scrollPosition = list.scrollLeft;
    list.replaceChildren(...cards);
    list.scrollLeft = scrollPosition;
    updateGalleryControls();
    return cards.length;
  }

  function refresh() {
    if (document.hidden || socket) return;
    latestAttempt = Date.now();
    const pending = new Set(collections.keys());
    const request = new WebSocket(socketUrl);
    socket = request;

    function finish() {
      if (socket !== request) return;
      socket = null;
      clearTimeout(timeout);
      const count = pending.size < collections.size ? renderSales() : list.children.length;
      if (!pending.size) {
        lastCompleteUpdate = new Date();
        status.textContent = count ? `Updated ${clock.format(lastCompleteUpdate)}` : 'No confirmed Satflow sales found';
      } else if (pending.size < collections.size) {
        status.textContent = 'One collection could not refresh';
      } else {
        status.textContent = lastCompleteUpdate
          ? `Last updated ${clock.format(lastCompleteUpdate)} · refresh unavailable`
          : 'Satflow sales unavailable';
      }
      if (request.readyState < WebSocket.CLOSING) request.close();
    }

    const timeout = setTimeout(finish, 12_000);
    request.addEventListener('open', () => {
      for (const collection of pending) {
        request.send(JSON.stringify({
          'query-events': { metaType: 'ordinals', ordType: 'sale', query: 'collection', collection, size: 50 },
        }));
      }
    });
    request.addEventListener('message', event => {
      if (socket !== request || typeof event.data !== 'string') return;
      let response;
      try {
        response = JSON.parse(event.data)?.['query-events'];
      } catch {
        return;
      }
      const collection = response?.query?.collection;
      if (!pending.has(collection) || !Array.isArray(response.data)) return;
      salesByCollection.set(collection, response.data.filter(sale => sale?.collection === collection));
      pending.delete(collection);
      if (!pending.size) finish();
    });
    request.addEventListener('error', finish);
    request.addEventListener('close', finish);
  }

  refresh();
  setInterval(refresh, refreshMs);
  document.addEventListener('visibilitychange', () => {
    if (Date.now() - latestAttempt >= refreshMs) refresh();
  });
})();
