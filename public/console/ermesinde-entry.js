// The demo uses the authenticated manager's shell. Its charts and equipment are local.
function mountDemoEntry(bridge, disposed) {
 let directory;
 let directoryRequest;
 let directoryError = false;
 let liveLoad;

 function loadLiveWorkspace() {
  if (!liveLoad) {
   liveLoad = loadBackend().then(() => {
    if (!disposed() && state.page !== 'demo') return refreshHistory();
   }).catch(error => {
    if (!disposed()) showConnectionError(error);
   });
  }
  return liveLoad;
 }

 function liveReady() {
  return !!connection.raw && !connection.loading && !connection.error && state.loggedIn;
 }

 function loadDirectory() {
  if (directory || directoryRequest || liveReady()) return;
  directoryError = false;
  directoryRequest = B.request('community', '/api/recs/').then(rows => {
   directory = rows;
  }).catch(() => {
   directoryError = true;
  }).finally(() => {
   directoryRequest = undefined;
   if (!disposed() && state.page === 'demo' && state.dropdown) render();
  });
 }

 function pickerOptions() {
  if (liveReady()) return undefined;
  if (!directory) return directoryError
   ? '<span role="alert">Could not load communities.</span>'
   : '<span role="status">Loading communities…</span>';
  return directory.map(rec => `<button data-open-real-community="${esc(rec.id)}"><span><strong>${esc(communityLabel(rec))}</strong><br><small>${esc(rec.localization?.name || '')}</small></span></button>`).join('');
 }

 const connectedAction = action;
 action = function(key) {
  if (state.page === 'demo') {
   if (key === 'all-communities') {
    state.dropdown = false;
    state.userOpen = false;
    bridge.navigate('/communities');
    return;
   }
   if (key === 'switch' && !state.dropdown) loadDirectory();
   if (key === 'new-community' && !liveReady()) {
    state.dropdown = false;
    bridge.navigate('/communities');
    loadLiveWorkspace().then(() => {
     if (!disposed() && state.page === 'communities' && liveReady()) connectedAction(key);
    });
    return;
   }
  }
  return connectedAction(key);
 };

 document.addEventListener('click', event => {
  const button = event.target.closest('[data-open-real-community]');
  if (!button || state.page !== 'demo') return;
  sessionStorage.setItem('console-community', button.dataset.openRealCommunity);
  state.dropdown = false;
  bridge.navigate('/app/community/dashboard');
 });

 function renderDemo() {
  app.innerHTML = managerWorkspaceHeader(false, bridge.demoCommunity, state.dropdown ? pickerOptions() : '')
   + `<div class="shell"><main class="main ${state.demoSite ? 'site-main' : ''} content"><div data-ermesinde-demo></div></main></div>`;
  document.body.classList.remove('connecting');
 }
 return {loadLiveWorkspace, renderDemo};
}
