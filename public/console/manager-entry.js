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
 const profileKey = id => 'profile:'+id;

 async function read(key) {
  if (!key.startsWith('profile:')) return readBackendResource(key);
  const assetId = key.slice('profile:'.length);
  try {
   const profile = await B.request('telemetry','/api/telemetry-profiles/by-asset/'+encodeURIComponent(assetId));
   if (profile?.asset_id !== assetId || !Array.isArray(profile.capabilities)) throw Error('Telemetry returned an invalid equipment profile.');
   return profile;
  } catch (error) {
   if (error.status === 404 && error.message.endsWith('Telemetry profile not found for this asset')) return null;
   throw error;
  }
 }

 function need(key) {
  if (resources.has(key)) return resources.get(key);
  const entry = {};
  resources.set(key, entry);
  // Retry a timed-out catalogue read once while its screen is still open.
  // Never retry a write, an authorization refusal, or a request from an old session.
  entry.request = read(key).catch(error => {
   if (error.name !== 'TimeoutError' || disposed() || resources.get(key) !== entry || !visibleKeys.has(key)) throw error;
   return read(key);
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
  for (const key of Object.keys(rows)) if (resources.get(key)?.value) rows[key] = resources.get(key).value;
  if (!resources.get('profiles')?.value) {
   rows.profiles = [...resources].filter(([key,entry]) => key.startsWith('profile:') && entry.value).map(([,entry]) => entry.value);
  }
  const selected = sessionStorage.getItem('console-community') || comm()?.recId;
  const completePeople = ['users','roles','grants'].every(key => resources.get(key)?.value);
  applyBackendModel(rows, selected, completePeople ? null : bridge.session);
  modelVersion = version;
 }

 function keysForView(siteRoute = false) {
  const keys = ['recs','sites','permissions'];
  if (state.page === 'communities') return [...keys,'assets','users','roles','grants'];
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
  if (state.page === 'sites' && !state.operationsPage && (siteRoute || state.site || state.inventory !== 'vehicles')) {
   keys.push('assets');
   // The list needs all channel definitions only when filtering by configuration.
   if (!siteRoute && !state.site && state.filter !== 'all') keys.push('profiles');
   return keys;
  }
  keys.push('assets','profiles','users','roles','grants');
  if (state.operationsPage === 'sessions') keys.push('events','calendars');
  else if (state.page === 'sites' && state.inventory === 'vehicles' && state.vehicleDetail && state.vehicleTab !== 'channels') keys.push('events');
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
  const demo = bridge.demoCommunity;
  const list = select ? '<ul class="community-select-list">'+(demo ? communityCard(demoCommunityCard(demo)) : '')+
   communities.map((c,index) => communityCard({index,title:communityLabel(c),location:c.place,icon:ceramicArt('community')})).join('')+'</ul>' : '';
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
   const keys = keysForView(siteRoute);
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

 function completeProfiles(site) {
  return !!resources.get('profiles')?.value || site.assets.every(a => resources.get(profileKey(a.id))?.value !== undefined);
 }
 connection.siteProfilesKnown = completeProfiles;
 const originalSiteNotice = siteInventoryNotice;
 siteInventoryNotice = site => completeProfiles(site) ? originalSiteNotice(site)
  : '<button class="btn text" data-inventory-notice data-config-work>Inventory reviews</button>';

 function renderSiteProfiles() {
  if (state.page !== 'sites' || !state.site || state.operationsPage || (!state.equipment && ['deployment','settings','topology'].includes(state.tab)) || resources.get('profiles')?.value) return false;
  const site = chosen();
  if (!site || site.id !== state.site) return false;
  const asset = site.assets.find(a => a.id === state.equipment);
  const keys = (asset ? [asset] : site.assets).map(a => profileKey(a.id));
  keys.forEach(key => visibleKeys.add(key));
  const entries = keys.map(need);
  if (entries.every(entry => entry.value !== undefined)) return false;
  const failure = entries.find(entry => entry.error);
  const status = failure ? '<p role="alert">Equipment telemetry: '+esc(failure.error.message)+'</p><button class="btn" data-retry-view>Try again</button>'
   : '<p role="status">Loading equipment telemetry…</p>';
  const title = asset ? asset.name : site.name;
  const navigation = asset ? '<button class="btn text" data-action="back-to-equipment-list">'+esc(site.name)+' · Equipment</button>' : runtimeSiteSections(siteSections());
  const settings = asset ? identityIcon('Equipment settings','edit-equipment','gear') : identityIcon('Edit site','edit-site');
  const details = asset ? equipmentDetails(asset,site) : state.tab === 'summary'
   ? '<p class="subtitle">'+esc(DomainForm.label(site.sourcePayload?.subtype || site.type))+' · '+site.assets.length+' equipment</p>'+energyIndicators('site',true,site)
   : '';
  app.innerHTML = managerWorkspaceHeader(false,null)+'<div class="shell"><main class="main site-main content"><div class="workspace">'+tree()
   +'<div class="detail"><div class="sitehead"><h1>'+esc(title)+'</h1>'+settings+'</div>'+navigation+details+status+'</div></div></main></div>';
  document.body.classList.remove('connecting');
  void refreshEquipmentReporting();
  return true;
 }
 document.addEventListener('change', event => { if (event.target.id === 'site-filter') render(); });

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
 async function withResources(keys, open) {
  const page = state.page, rec = comm()?.recId, site = state.site, equipment = state.equipment, generation = resources;
  for (const key of keys) if (resources.get(key)?.error) resources.delete(key);
  const entries = keys.map(need);
  await Promise.all(entries.map(entry => entry.request));
  if (disposed() || resources !== generation || page !== state.page || rec !== comm()?.recId || site !== state.site || equipment !== state.equipment) return;
  const failed = entries.find(entry => entry.error);
  if (failed) throw failed.error;
  applyRows();
  return open();
 }
 const withConfiguration = open => withResources(['assets','profiles'], open);
 const verifyPermission = checkPermission;
 checkPermission = async (...args) => {
  if (!person()?.id) {
   const resolved = await withResources(['users','roles','grants'], () => person()?.id);
   if (!resolved) throw Error('Could not verify the current account.');
  }
  return verifyPermission(...args);
 };
 const openSession = editSession;
 editSession = (...args) => state.page === 'sites' && !state.operationsPage
  ? withResources(['users','roles','grants','events','calendars'], () => openSession(...args))
  : openSession(...args);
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
 return {prepare,renderSiteProfiles};
}
