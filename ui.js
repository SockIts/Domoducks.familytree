const nodeRecords = new Map();
const familyRecords = new Map();
let treeZoom = 1;
let selectedInscription = null;
function escapeHTML(value) { const el = document.createElement('span'); el.textContent = String(value ?? 'N/A'); return el.innerHTML; }
function relativesFor(id) {
  const live = relationCache.get(relationKey(id));
  const fetched = familyRecords.get(id);
  const local = localRelationships(id);
  const saved = getActiveGraph()?.nodes?.[id];
  return {
    parents: live?.parents ?? fetched?.parents ?? local.parents,
    children: live?.children ?? fetched?.children ?? local.children,
    parentsComplete: live?.parentsComplete ?? fetched?.parentsComplete ?? Boolean(saved?.relationshipsVerifiedAt),
    childrenComplete: live?.childrenComplete ?? fetched?.childrenComplete ?? Boolean(saved?.relationshipsVerifiedAt)
  };
}
function renderDetails(id) {
  const item = nodeRecords.get(id);
  if (!item) return;
  selectedInscription = id;
  document.querySelectorAll('.node').forEach(node => { node.classList.toggle('inspected', node.dataset.id === id); node.setAttribute('aria-pressed', String(node.dataset.id === id)); });
  const sourceNode = [...document.querySelectorAll('.node')].find(node => node.dataset.id === id);
  const {parents, children, parentsComplete, childrenComplete} = relativesFor(id);
  const m = item.meta;
  const networkLabel = network === 'fractals' ? 'Fractals' : 'Ordinals';
  const rows = [['Network',networkLabel],['Parents',parentsComplete ? parents.length : `${parents.length}+ (unverified)`],['Children',childrenComplete ? children.length : `${children.length}+ (unverified)`],['File type',m.contentType],['File size', m.contentLength !== 'N/A' ? `${Number(m.contentLength).toLocaleString()} bytes` : 'N/A'],['Creation block',m.genesisBlock]];
  for (const trait of ['SEX','BREED']) { const val = getInscriptionTrait(id,trait); if (val !== 'N/A') rows.push([trait === 'SEX' ? 'Sex' : 'Breed',val]); }
  let relationshipStatus = '';
  if (parentsComplete && childrenComplete) {
    const source = relationCache.get(relationKey(id))?.source || getActiveGraph()?.nodes?.[id]?.relationshipSource;
    relationshipStatus = `<p class="relationship-status">Parent and child lists verified${source === 'ord.net' ? ' against ord.net' : ''}</p>`;
  } else if (network !== 'fractals') {
    relationshipStatus = '<p class="relationship-status">Live lookup unavailable. Bundled relationships may be incomplete.</p>';
  }
  const panel = document.getElementById('details-panel');
  panel.innerHTML = `<div class="inspector-title">Inscription details</div><div class="inspector-identity"><div class="detail-art"></div><div><h2>Inscription #${escapeHTML(item.number)}</h2>${item.duckName ? `<p class="detail-subtitle">${escapeHTML(item.duckName)}</p>` : ''}<span class="network-badge">${network === 'ordinals' ? '₿' : '◈'} &nbsp;${networkLabel}</span></div></div><dl class="detail-meta">${rows.map(([label,value])=>`<div><dt>${label}</dt><dd>${escapeHTML(value)}</dd></div>`).join('')}</dl><div class="id-row">INSCRIPTION ID<button class="id-copy" type="button" title="Copy full inscription ID"><code>${escapeHTML(id)}</code><span>Copy</span></button></div>${relationshipStatus}<div id="parent-relations" class="family-section"></div><div id="child-relations" class="family-section"></div><div class="details-actions"><a class="primary" href="${network === 'fractals' ? 'https://ordinals.fractalbitcoin.io' : 'https://ordinals.com'}/inscription/${encodeURIComponent(id)}" target="_blank" rel="noopener noreferrer">View inscription</a></div>`;
  renderDetailArtwork(panel.querySelector('.detail-art'), sourceNode?.querySelector('.card-art'));
  const copy = panel.querySelector('.id-copy');
  copy.onclick = async () => { try { await navigator.clipboard.writeText(id); copy.querySelector('span').textContent='Copied'; } catch { copy.querySelector('code').style.whiteSpace='normal'; copy.querySelector('code').style.overflowWrap='anywhere'; copy.querySelector('span').textContent='Select ID'; } };
  renderRelatives('parent-relations','Parents',parents,parentsComplete);
  renderRelatives('child-relations','Children',children,childrenComplete);
}
function renderDetailArtwork(container, source) {
  if (!source) return;
  const artwork = source.cloneNode(true);
  const frame = artwork.querySelector('iframe');
  const original = frame?.getAttribute('src');
  if (network === 'fractals' && /^\.\/assets\/fractal\/assets\/[a-f0-9]{64}i\d+\.html$/i.test(original ?? '')) {
    frame.removeAttribute('src');
    const fractalNodes = getActiveGraph()?.nodes;
    fetch(original).then(response => {
      if (!response.ok) throw new Error('Artwork file unavailable');
      return response.text();
    }).then(async html => {
      if (!frame.isConnected) return;
      // Embed the bundled parent artwork so the original script can run inside an isolated frame.
      const referencePattern = /(?:https:\/\/ordinals\.fractalbitcoin\.io)?\/content\/([a-f0-9]{64}i\d+)/gi;
      const ids = new Set(Array.from(html.matchAll(referencePattern), match => match[1]));
      const images = new Map();
      await Promise.allSettled(Array.from(ids, async id => {
        const local = fractalNodes?.[id]?.local;
        if (local?.type !== 'image-content') return;
        const response = await fetch(local.path);
        if (!response.ok) return;
        const image = await response.blob();
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(image);
        });
        images.set(id, data);
      }));
      if (!frame.isConnected) return;
      const playable = html.replace(referencePattern, (url, id) => images.get(id) ?? url);
      if (playable === html) {
        frame.src = original;
        return;
      }
      frame.title = 'Fractal Glitch Stamp animation';
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.srcdoc = playable;
    }).catch(() => {
      if (frame.isConnected) frame.src = original;
    });
  }
  container.appendChild(artwork);
}

function renderRelatives(target,title,ids,complete) {
  const section = document.getElementById(target);
  const heading = document.createElement('h3');heading.innerHTML=`<span>${title} (${ids.length}${complete ? '' : '+'})</span>`;section.appendChild(heading);
  if (!ids.length) { const empty=document.createElement('p');empty.className='family-empty';empty.textContent=complete ? `No ${title.toLowerCase()} recorded` : `${title} not verified`;section.appendChild(empty);return; }
  const list = document.createElement('div');section.appendChild(list);
  let shown = 0;
  const more = document.createElement('button');more.type='button';more.className='relative-link';
  function appendBatch(){
    const end = Math.min(shown + 12,ids.length);
    for(;shown<end;shown++){
      const id=ids[shown]; const data=nodeRecords.get(id); const graph=getActiveGraph()?.nodes?.[id];
      const button=document.createElement('button');button.type='button';button.className='relative-link';
      const source=[...document.querySelectorAll('.node')].find(n=>n.dataset.id===id)?.querySelector('img');
      if(source){const img=source.cloneNode();img.alt='';button.appendChild(img);}
      const name=document.createElement('span');name.textContent=data?.number != null ? `#${data.number}` : graph?.number != null ? `#${graph.number}` : `${id.slice(0,8)}…${id.slice(-5)}`;
      button.appendChild(name);const arrow=document.createElement('small');arrow.textContent='↗';button.appendChild(arrow);
      button.onclick=()=>buildTree(id, { preserveView: true });list.appendChild(button);
    }
    more.textContent=`Show more (${ids.length-shown} remaining)`;more.hidden=shown>=ids.length;
  }
  more.onclick=appendBatch;appendBatch();section.appendChild(more);
}
const treeCanvas = document.getElementById('tree');
const treeViewport = document.getElementById('tree-viewport');
const graphSummary = document.getElementById('graph-summary');

const breadcrumb = document.getElementById('lineage-breadcrumb');
const breadcrumbList = breadcrumb.querySelector('ol');

function renderLineageBreadcrumb(id) {
  const root = network === 'fractals' ? DEFAULT_FRACTALS_ID : DEFAULT_ORDINALS_ID;
  // Display one recorded ancestry path for inscriptions with multiple parents.
  const ancestors = findLineagePathToRoot(id, root) ?? [];
  const ids = [...ancestors.reverse(), id];

  const items = ids.map(inscriptionId => {
    const item = document.createElement('li');
    const number = nodeRecords.get(inscriptionId)?.number
      ?? getActiveGraph()?.nodes?.[inscriptionId]?.number;
    const label = number != null && number !== 'N/A' ? `#${number}` : truncate(inscriptionId, 13);
    if (inscriptionId === id) {
      const current = document.createElement('span');
      current.setAttribute('aria-current', 'location');
      current.textContent = label;
      item.append(current);
    } else {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.title = `Explore inscription ${label}`;
      button.onclick = event => buildTree(inscriptionId, { restoreFocus: event.detail === 0, preserveView: true });
      item.append(button);
    }
    return item;
  });

  breadcrumbList.replaceChildren(...items);
  breadcrumb.hidden = false;
  breadcrumb.scrollLeft = breadcrumb.scrollWidth;
}

function decorateTree() {
  const levels = [...treeCanvas.querySelectorAll(':scope > .level')];
  const focusedIndex = levels.findIndex(level => level.querySelector('[data-role="main"]'));
  if (focusedIndex === -1) return;

  levels.forEach((level, index) => {
    const generation = index - focusedIndex;
    level.dataset.stage = generation < 0 ? 'ancestor' : generation === 0 ? 'focus' : 'descendant';
    let label = level.querySelector('.generation-label');
    if (!label) {
      label = document.createElement('span');
      label.className = 'generation-label';
      level.prepend(label);
    }
    const title = generation === 0 ? (pages.siblings.ids.length ? 'Focus & siblings' : 'Focus') : generation === 1 ? 'Children'
      : generation === -1 ? 'Parents' : generation === -2 ? 'Grandparents' : 'Earlier ancestors';
    label.textContent = title;
    level.setAttribute('aria-label', title);
    level.setAttribute('role', 'group');
  });
  requestAnimationFrame(drawConnections);
}

function drawConnections() {
  treeCanvas.querySelector('.tree-links')?.remove();
  const nodes = [...treeCanvas.querySelectorAll('.node')];
  if (!nodes.length) {
    graphSummary.textContent = '';
    return;
  }

  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.classList.add('tree-links');
  svg.setAttribute('aria-hidden', 'true');
  const activeLinks = document.createDocumentFragment();
  const origin = treeCanvas.getBoundingClientRect();
  const byId = new Map();

  const positioned = nodes.map(node => {
    const bounds = node.getBoundingClientRect();
    const id = node.dataset.id;
    const position = {
      id,
      role: node.dataset.role,
      input: (bounds.left - origin.left) / treeZoom,
      output: (bounds.right - origin.left) / treeZoom,
      y: (bounds.top + bounds.height / 2 - origin.top) / treeZoom
    };
    if (!byId.has(id)) byId.set(id, []);
    byId.get(id).push(position);
    return position;
  });

  for (const child of positioned) {
    for (const parentId of relativesFor(child.id).parents) {
      for (const parent of byId.get(parentId) ?? []) {
        if (parent.output >= child.input || (child.role === 'child' && parent.id !== selectedInscription)) continue;
        const bend = (child.input - parent.output) * 0.5;
        const path = document.createElementNS(namespace, 'path');
        path.setAttribute('d', `M ${parent.output} ${parent.y} C ${parent.output + bend} ${parent.y}, ${child.input - bend} ${child.y}, ${child.input} ${child.y}`);
        if (parent.id === selectedInscription || child.id === selectedInscription) {
          path.classList.add('active-link');
          activeLinks.append(path);
        } else {
          svg.append(path);
        }
      }
    }
  }
  svg.append(activeLinks);
  treeCanvas.prepend(svg);
  const links = svg.childElementCount;
  graphSummary.textContent = `${nodes.length} ${nodes.length === 1 ? 'node' : 'nodes'} · ${links} ${links === 1 ? 'link' : 'links'}`;
}

function setTreeZoom(value) {
  treeZoom = Math.max(0.3, Math.min(1.6, value));
  treeCanvas.style.zoom = treeZoom;
  document.getElementById('zoom-value').textContent = `${Math.round(treeZoom * 100)}%`;
  requestAnimationFrame(drawConnections);
}

function focusGraphNode() {
  const node = treeCanvas.querySelector('[data-role="main"]');
  if (!node) return;
  const view = treeViewport.getBoundingClientRect();
  const bounds = node.getBoundingClientRect();
  const margin = 32;
  if (bounds.left < view.left + margin || bounds.right > view.right - margin) {
    treeViewport.scrollLeft += (bounds.left + bounds.right - view.left - view.right) / 2;
  }
  if (bounds.top < view.top || bounds.bottom > view.bottom) {
    treeViewport.scrollTop += (bounds.top + bounds.bottom - view.top - view.bottom) / 2;
  }
}

document.getElementById('zoom-in').onclick = () => setTreeZoom(treeZoom + 0.1);
document.getElementById('zoom-out').onclick = () => setTreeZoom(treeZoom - 0.1);
document.getElementById('zoom-fit').onclick = () => {
  setTreeZoom(1);
  const content = treeCanvas.getBoundingClientRect();
  setTreeZoom(Math.min(1, treeViewport.clientWidth / content.width, treeViewport.clientHeight / content.height));
  treeViewport.scrollTo(0, 0);
};

let panStart;
treeViewport.onpointerdown = event => {
  if (event.pointerType !== 'mouse' || event.button !== 0 || event.target.closest('.node, button')) return;
  panStart = {
    id: event.pointerId,
    x: event.clientX + treeViewport.scrollLeft,
    y: event.clientY + treeViewport.scrollTop
  };
  treeViewport.setPointerCapture(event.pointerId);
  treeViewport.classList.add('panning');
};
treeViewport.onpointermove = event => {
  if (panStart?.id !== event.pointerId) return;
  treeViewport.scrollTo(panStart.x - event.clientX, panStart.y - event.clientY);
};
treeViewport.onlostpointercapture = () => {
  panStart = null;
  treeViewport.classList.remove('panning');
};
new ResizeObserver(() => requestAnimationFrame(drawConnections)).observe(treeCanvas);
