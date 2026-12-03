(() => {
  const api = 'https://api.bisdex.io/v1/data/';
  const satsPerBtc = 100_000_000;
  const refreshMs = 60_000;
  const pairLink = document.getElementById('quaq-market-link');
  const pairAddress = new URL(pairLink.href).searchParams.get('pair');
  const status = document.getElementById('quaq-market-status');
  const metricIds = ['quaq-volume', 'quaq-tvl', 'quaq-market-cap', 'quaq-holders'];
  const quoteValue = document.getElementById('quaq-price-quote');
  const satsValue = document.getElementById('quaq-price-sats');
  const priceChange = document.getElementById('quaq-price-change');
  const ordiPrice = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5 });
  const percent = new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' });
  const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const sats = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
  const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  let lastUpdated;
  let refreshing = false;

  function nonnegative(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }

  async function read(route) {
    const response = await fetch(api + route, { signal: AbortSignal.timeout(8_000), credentials: 'omit' });
    if (!response.ok) throw new Error(`BISDEX returned HTTP ${response.status}`);
    return response.json();
  }

  async function readPool() {
    const count = 100;
    for (let page = 1; ; page++) {
      const result = await read(`get_table_data?order_by=tvl_desc&page=${page}&count=${count}`);
      const pool = result.data.find(row => row.pair_address?.toLowerCase() === pairAddress);
      if (pool) return pool;
      if (!result.data.length || page * count >= result.total || !Number.isFinite(result.total)) return null;
    }
  }

  function money(value, btcUsd) {
    const amount = nonnegative(value);
    return amount === null || !btcUsd ? null : usd.format(amount / satsPerBtc * btcUsd);
  }

  async function refresh() {
    if (refreshing || document.hidden) return;
    refreshing = true;
    try {
      const results = await Promise.allSettled([
        readPool(),
        read('get_tokens'),
        read('btc/price'),
        read('brc2.0?tick=quaq'),
      ]);
      const [pool, tokenData, bitcoin, holderData] = results.map(result => result.value);
      const tokens = Array.isArray(tokenData?.tokens) ? tokenData.tokens : [];
      const quoteToken = pool?.price_quote_token?.toLowerCase();
      const ordi = quoteToken ? tokens.find(token => token.token_address?.toLowerCase() === quoteToken) : null;
      const quaq = tokens.find(token => token.symbol?.toLowerCase() === 'quaq');
      const quotePrice = nonnegative(pool?.price);
      const quoteSats = nonnegative(ordi?.price_sats);
      const decimals = nonnegative(ordi?.decimals);
      const priceOrdi = quotePrice !== null && decimals !== null ? quotePrice / 10 ** decimals : null;
      const priceSats = priceOrdi !== null && quoteSats !== null ? priceOrdi * quoteSats : null;
      const change = pool?.price_change_24h;
      const hasChange = Number.isFinite(change);
      const btcUsd = nonnegative(bitcoin?.price);
      const volume = nonnegative(pool?.volume_24h);
      // BISDEX rounds pool volume to three BTC decimals before converting it to USD.
      const displayVolume = volume === null ? null : Number((volume / satsPerBtc).toFixed(3)) * satsPerBtc;
      const holders = nonnegative(holderData?.holder_count);
      const values = [
        money(displayVolume, btcUsd),
        money(pool?.tvl, btcUsd),
        money(pool?.market_cap ?? quaq?.market_cap_sats, btcUsd),
        holders === null ? null : integer.format(holders),
      ];

      if (priceOrdi === null && !hasChange && values.every(value => value === null)) {
        status.textContent = lastUpdated ? `Last updated ${time.format(lastUpdated)} · refresh unavailable` : 'Market data unavailable';
        return;
      }
      lastUpdated = new Date();
      values.forEach((value, index) => {
        document.getElementById(metricIds[index]).textContent = value ?? '—';
      });
      quoteValue.textContent = priceOrdi === null ? '—' : `${ordiPrice.format(priceOrdi)} ORDI`;
      satsValue.hidden = priceSats === null;
      satsValue.textContent = priceSats === null ? '' : `≈ ${sats.format(priceSats)} sats`;
      priceChange.hidden = !hasChange;
      priceChange.textContent = hasChange ? percent.format(change / 100) : '';
      priceChange.classList.toggle('is-up', hasChange && change > 0);
      priceChange.classList.toggle('is-down', hasChange && change < 0);
      const partial = (priceSats === null || values.includes(null)) ? ' · some unavailable' : '';
      status.textContent = `Updated ${time.format(lastUpdated)}${partial}`;
    } finally {
      refreshing = false;
    }
  }

  refresh();
  setInterval(refresh, refreshMs);
  document.addEventListener('visibilitychange', () => {
    if (!lastUpdated || Date.now() - lastUpdated.getTime() >= refreshMs) refresh();
  });
})();
