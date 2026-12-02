// The authenticated manager can navigate as soon as the community directory arrives.
// Keep resource ownership within this mount so another account cannot reuse its data.
function mountManagerEntry(bridge, disposed) {
 let resources = new Map();
 let modelVersion = -1;
 let version = 0;
 let visibleKeys = new Set();
 let requestedReviews;
 let invalidModel = false;
 const empty = {recs:[], sites:[], assets:[], profiles:[], users:[], roles:[], grants:[], events:[], calendars:[], permissions:{}};

 function need(key) {
  if (resources.has(key)) return resources.get(key);
  const entry = {};
  resources.set(key, entry);
  // Retry a timed-out catalogue read once while its screen is still open.
  // Never retry a write, an authorization refusal, or a request from an old session.
  entry.request = readBackendResource(key).catch(error => {
   if (error.name !== 'TimeoutError' || disposed() || resources.get(key) !== entry || !visibleKeys.has(key)) throw error;
   return readBackendResource(key);
  }).then(value => {
   entry.value = value;
  }, error => {
   entry.error = error;
  }).finally(() => {
   if (disposed() || resources.get(key) !== entry) return;
   version++;
   if (state.page !== 'demo' && visibleKeys.has(key)) render();
  });
  return entry;
 }

 function applyRows() {
  if (modelVersion === version || !resources.get('recs')?.value) return;
  const rows = {...empty};
  for (const [key, entry] of resources) if (entry.value) rows[key] = entry.value;
  const selected = sessionStorage.getItem('console-community') || comm()?.recId;
  const completePeople = ['users','roles','grants'].every(key => resources.get(key)?.value);
  applyBackendModel(rows, selected, completePeople ? null : bridge.session);
  modelVersion = version;
 }

 function keysForView() {
  const keys = ['recs','sites','permissions'];
  if (state.page === 'overview' && !state.operationsPage) {
   const otherChart = state.communityChartView === 'prices' || state.communityChartView === 'power'
    || (comm()?.recId !== demflexCommunity && comm()?.sourcePayload?.measurement_groups?.length);
   if (otherChart) keys.push('assets','profiles');
   return keys;
  }
  if (state.page === 'settings' && !state.operationsPage) {
   keys.push('assets','profiles');
   return keys;
  }
  keys.push('assets','profiles','users','roles','grants');
  if (state.operationsPage === 'sessions' || state.page === 'sites' && state.site) keys.push('events','calendars');
  return keys;
 }

 function showPending(error) {
  const hasDirectory = !!resources.get('recs')?.value;
  const select = state.page === 'communities';
  const rec = hasDirectory ? comm() : null;
  const header = managerWorkspaceHeader(select, null, hasDirectory ? communities.map((c,i) =>
   '<button data-community="'+i+'"><strong>'+esc(communityLabel(c))+'</strong><small>'+esc(c.place)+'</small></button>').join('') : '');
  let heading = 'Community settings';
  if (select) heading = 'Choose a community';
  else if (state.operationsPage === 'sessions') heading = 'Flexibility';
  else if (state.page === 'overview') heading = communityLabel(rec) || 'Overview';
  else if (state.page === 'sites') heading = 'Inventory';
  else if (state.page === 'admin') heading = 'Administration';
  const list = select && hasDirectory ? '<div class="community-select-list">'+communities.map((c,i)=>
   '<button class="community-select-item" data-community="'+i+'"><strong>'+esc(communityLabel(c))+'</strong> '+esc(c.place)+'</button>').join('')+demoCommunityShortcut()+'</div>' : '';
  const accountError = invalidModel || resources.get('permissions')?.error;
  const showEnergy = !accountError && resources.get('permissions')?.value && rec?.recId === demflexCommunity
   && state.page === 'overview' && !state.operationsPage && (!state.communityChartView || state.communityChartView === 'totals');
  const loading = showEnergy ? 'site inventory' : state.page === 'overview' ? 'community data' : 'workspace data';
  const status = error ? '<p role="alert">'+esc(error.message)+'</p><button class="btn" data-retry-view>Try again</button>'
   : '<p role="status">Loading '+loading+'…</p>';
  const scorecard = !showEnergy && !accountError && rec && state.page === 'overview' && !state.operationsPage ? energyIndicators('community',true) : '';
  const canShowSites = !accountError && rec && resources.get('sites')?.value && resources.get('permissions')?.value;
  const navigator = canShowSites && state.page === 'sites' ? tree() : '';
  const content = showEnergy ? overview(true)+status : '<h1>'+esc(heading)+'</h1>'+scorecard+list+status;
  app.innerHTML = header+'<div class="shell"><main class="main content">'+(navigator ? '<div class="workspace">'+navigator+'<div class="detail">'+content+'</div></div>' : content)+'</main></div>';
  app.querySelector('[data-action="new-community"]')?.remove();
  document.body.classList.remove('connecting');
 }

 function keysForError(key) {
  return ({recs:'Community directory',sites:'Site inventory',assets:'Equipment',permissions:'Workspace permissions',
   profiles:'Telemetry profiles',users:'People',roles:'Roles',grants:'Access grants',events:'Flexibility events',calendars:'Calendars'})[key];
 }
 function prepare(siteRoute) {
  need('recs');
  try {
   applyRows();
   const keys = keysForView();
   // A deep link names the site before the inventory has resolved.
   if (siteRoute && !keys.includes('events')) keys.push('events','calendars');
   visibleKeys = new Set(keys);
   const entries = keys.map(need);
   const failedKey = keys.find(key => resources.get(key)?.error);
   connection.loading = !entries.every(entry => entry.value !== undefined);
   connection.error = failedKey ? keysForError(failedKey)+': '+resources.get(failedKey).error.message : null;
   if (!connection.loading) {
    if (comm() && state.page !== 'communities' && !requestedReviews) {
     requestedReviews = refreshConfigurationWork().then(() => {
      if (!disposed() && state.page !== 'demo' && comm()) updateInventoryReviewIndicators(true);
     });
    }
    return true;
   }
   showPending(connection.error ? {message:connection.error} : null);
  } catch (error) {
   invalidModel = true;
   connection.error = error.message;
   connection.loading = true;
   connection.permissions.clear();
   showPending(error);
  }
  return false;
 }

 document.addEventListener('click', event => {
  if (event.target.closest('[data-retry-view]')) {
   if (invalidModel) {
    resources = new Map();
    invalidModel = false;
    version++;
   } else {
    for (const [key, entry] of resources) if (entry.error) resources.delete(key);
   }
   render();
  }
  const control = event.target.closest('[data-inspect-configuration]');
  if (control) {
   control.disabled = true;
   control.setAttribute('aria-busy','true');
   withConfiguration(() => {
    const holder = document.createElement('div');
    holder.innerHTML = originalNotice();
    const details = holder.firstElementChild;
    details.open = true;
    control.replaceWith(details);
    details.querySelector('summary')?.focus();
   }).catch(error => toast(error.message)).finally(() => {
    control.disabled = false;
    control.removeAttribute('aria-busy');
   });
  }
 });
 async function refresh() {
  resources = new Map();
  version++;
  render();
  const required = keysForView().map(need);
  await Promise.all(required.map(entry => entry.request));
  const failed = required.find(entry => entry.error);
  if (failed) throw failed.error;
  if (!disposed() && comm() && state.page !== 'demo') {
   await refreshConfigurationWork();
   if (!disposed() && comm()) updateInventoryReviewIndicators(true);
  }
 }
 async function withConfiguration(open) {
  const page = state.page, rec = comm()?.recId, generation = resources;
  const keys = ['assets','profiles'];
  for (const key of keys) if (resources.get(key)?.error) resources.delete(key);
  const entries = keys.map(need);
  await Promise.all(entries.map(entry => entry.request));
  if (disposed() || resources !== generation || page !== state.page || rec !== comm()?.recId) return;
  const failed = entries.find(entry => entry.error);
  if (failed) throw failed.error;
  applyRows();
  return open();
 }
 const originalCharts = chartSettings;
 chartSettings = () => withConfiguration(originalCharts);
 const originalNotice = communityNotice;
 communityNotice = function() {
  if (!resources.get('profiles')?.value || !resources.get('assets')?.value)
   return '<button class="icon-btn" data-inspect-configuration aria-label="Review inventory configuration" title="Review inventory configuration">'+icon('settings')+'</button>';
  return originalNotice();
 };
 // Real data only, including the first render before the directory arrives.
 communities.splice(0);
 loadBackend = refresh;
 return {prepare};
}
