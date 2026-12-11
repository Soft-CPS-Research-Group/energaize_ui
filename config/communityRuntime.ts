import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

export const communityModules = ['inventory-model', 'app', 'inventory-ui', 'people-model', 'people-ui', 'backend-client', 'connected-ui', 'telemetry-ui', 'domain-form', 'operations-ui', 'price-rules', 'community-charts', 'workspace-refinement', 'equipment-wizard', 'runtime-ui', 'experience-ui', 'product-art', 'flexibility-calendar', 'flexibility-planning', 'community-management', 'mediterranean-scenes', 'mediterranean-ui', 'percepta-demo'];
const exportsByFile: Record<string, string> = {'inventory-model':'InventoryModel','people-model':'PeopleModel','backend-client':'ConsoleBackend','domain-form':'DomainForm','price-rules':'PriceRules'};

/** Compile the existing workspace into a normal module, inside the React app.
 * No iframe, injected scripts, eval, second document or second authentication.
 * Keeping the existing modules preserves the tested domain forms during migration.
 */
export function communityRuntime(): Plugin {
  const id = 'virtual:community-runtime';
  return {
    name: 'community-workspace-module',
    resolveId(source) { if (source === id || source === 'virtual:community-styles') return '\0' + source; },
    load(source) {
      if (source === '\0virtual:community-styles') {
        const css = ['style','inventory-ui','people-ui'].map(name => {
          const file=resolve('public/console',name+'.css');this.addWatchFile(file);return readFileSync(file,'utf8');
        }).join('\n');
        return 'export default '+JSON.stringify(css);
      }
      if (source !== '\0' + id) return;
      const modules = communityModules.map(name => {
        const file = resolve('public/console', name + '.js');
        this.addWatchFile(file);
        const code = readFileSync(file, 'utf8')
          .replace(/^render\(\);$/gm, '')
          .replace('render();loadBackend().then(()=>refreshHistory()).catch(showConnectionError);', '')
          .replace(/src="assets\/energaize-light\.png"/g, 'src="/assets/logos/energaize-light.webp"')
          .replace(/src="assets\//g, 'src="/console/assets/');
        return `\n// ${name}\n${code}\n${exportsByFile[name] ? `const ${exportsByFile[name]}=globalThis.${exportsByFile[name]};` : ''}`;
      }).join('\n');
      return `export function mountWorkspace(environment, bridge) {
        const {document, window, fetch, setTimeout, clearTimeout, setInterval, clearInterval}=environment;
        const globalThis=window;
        ${modules}
        userMenu=()=>state.userOpen?'<div data-shared-user-menu></div>':'';
        const workspaceRender=render;
        let requestedSite=null;
        let lastScope=null;
        let accountInCommunity=false;
        let activeAccountPath=null;
        const siteTabs=['summary','topology','assets','deployment','settings'];
        render=function(){
          if(environment.disposed())return;
          const scope=communityViewScope();
          if(scope!==lastScope){
            ++catalogueVersion;
            lastScope=scope;
            connection.error=null;
            connection.loading=scope==='workspace'?!connection.raw:scope==='directory'&&!hasDirectory;
            if(connection.loading)void loadBackend().catch(showConnectionError);
          }
          if(scope!=='workspace'){
            const path=scope==='directory'?'/communities':activeAccountPath;
            if(connection.loading||connection.error)app.innerHTML=connectionScreen();
            else{
              state.loggedIn=true;
              const header=bridge.session.role==='prosumer'?personalHeader():managerHeader(scope==='directory'||!accountInCommunity);
              app.innerHTML=scope==='account'?header:header+'<div class="shell community-selection"><main class="main content">'+allCommunities()+'</main></div>';
            }
            bridge.onRoute(path);
            if(!connection.loading)bridge.onReady?.('chooser');
            return;
          }
          if(requestedSite&&!connection.loading&&!connection.error){
            const {site,tab,equipment,deviceTab}=requestedSite;
            requestedSite=null;
            const index=communities.findIndex(c=>c.sites.some(s=>s.id===site));
            if(index!==-1){
              state.community=index;
              state.site=site;
              state.tab=siteTabs.includes(tab)?tab:'summary';
              state.equipment=chosen().assets.some(asset=>asset.id===equipment)?equipment:null;
              state.deviceTab=deviceTab==='sensors'?'sensors':'overview';
            }
          }
          const mountedPeople=app.querySelector('[data-community-people]');
          const mountedToday=app.querySelector('[data-house-today]');
          const mountedChargeAlert=app.querySelector('[data-consumer-charge-alert]');
          workspaceRender();
          const peopleSlot=app.querySelector('[data-community-people]');
          if(mountedPeople && peopleSlot && mountedPeople.dataset.communityPeople===peopleSlot.dataset.communityPeople){
            peopleSlot.replaceWith(mountedPeople);
          }
          const todaySlot=app.querySelector('[data-house-today]');
          if(mountedToday && todaySlot && mountedToday.dataset.houseTodaySite===todaySlot.dataset.houseTodaySite &&
            mountedToday.dataset.houseToday===todaySlot.dataset.houseToday){
            todaySlot.replaceWith(mountedToday);
          }
          const chargeAlertSlot=app.querySelector('[data-consumer-charge-alert]');
          if(mountedChargeAlert && chargeAlertSlot && mountedChargeAlert.dataset.consumerChargeAlert===chargeAlertSlot.dataset.consumerChargeAlert){
            chargeAlertSlot.replaceWith(mountedChargeAlert);
          }
          if(chargeAlertSlot)publishConsumerChargingPlans();
          const path=workspacePath();
          bridge.onRoute(path);
          if(!connection.loading)bridge.onReady?.(path==='/communities'?'chooser':undefined);
        };
        function workspacePath(){
          if(!state.loggedIn||connection.loading||connection.error)return null;
          if(person().role!=='manager')return '/app/community/'+(state.personalAsset?(availableAssets().find(a=>a.id===state.personalAsset)?.asset_type==='ev'?'vehicles':'equipment'):state.operationsPage==='sessions'?'flexibility':({sites:'equipment',vehicles:'vehicles'}[state.personalPage]||'dashboard'));
          if(state.operationsPage)return '/app/community/'+(state.operationsPage==='sessions'?'flexibility':'contracts');
          if(state.page==='sites'&&state.site){
            const query=new URLSearchParams({site:state.site,tab:state.tab});
            if(state.equipment){
              query.set('equipment',state.equipment);
              if(state.deviceTab==='sensors')query.set('deviceTab',state.deviceTab);
            }
            return '/app/community/inventory?'+query;
          }
          return state.page==='communities'?'/communities':'/app/community/'+({overview:'dashboard',sites:'inventory',admin:'administration'}[state.page]||state.page);
        }
        function setPath(path){
          state.operationsPage=null;state.site=null;state.equipment=null;state.personalAsset=null;
          requestedSite=null;
          const [pathname,query]=path.split('?');
          const part=pathname.split('/').filter(Boolean).at(-1);
          if(window.AppBridge.accountPagePath(pathname)){
            activeAccountPath=path;
            if(lastScope!=='account')accountInCommunity=lastScope==='workspace' && !!connection.raw && communities.length>0;
            state.page='account';state.userOpen=false;state.dropdown=false;
            render();return;
          }
          if(bridge.session.role==='prosumer'){
            state.page='overview';
            state.personalPage=({equipment:'sites',vehicles:'vehicles'}[part]||'overview');
            if(part==='flexibility')state.operationsPage='sessions';
          }else{
            state.page=pathname==='/communities'?'communities':({dashboard:'overview',inventory:'sites',topology:'sites',administration:'admin',users:'admin',people:'people'}[part]||'overview');
            if(part==='inventory'&&query){
              const params=new URLSearchParams(query);
              const site=params.get('site');
              if(site)requestedSite={site,tab:params.get('tab'),equipment:params.get('equipment'),deviceTab:params.get('deviceTab')};
            }
            if(part==='flexibility')state.operationsPage='sessions';
            if(part==='contracts'||part==='settings')state.page='settings';
            if(part==='insights')state.page='overview';
          }
          if(part==='topology')state.view='topology';
          render();
        }
        if(bridge.session.role==='rec_manager'){
          communities.length=0;
          people.splice(0,people.length,{...bridge.session,role:'manager'});
          state.personId=bridge.session.id;
        }
        setPath(bridge.path);
        return {setPath,closeAccount(){state.userOpen=false;render();},activityScope(){
          if(connection.loading||connection.error||!state.loggedIn||communityViewScope()!=='workspace')return {};
          const manager=person().role==='manager';
          const site=manager?(state.page==='sites'&&state.site?chosen():null):selectedPersonalSite();
          const resourceId=manager?state.equipment:state.personalAsset;
          const asset=resourceId?peopleCatalog().assets.find(a=>a.id===resourceId):null;
          return {communityId:comm()?.recId,siteId:asset?.asset_type==='ev'?undefined:site?.id,resourceId:resourceId||undefined,label:asset?.name||site?.name||communityLabel()};
        }};
      }`;
    },
    handleHotUpdate(ctx) {
      if (communityModules.some(name => ctx.file.endsWith('/public/console/' + name + '.js'))) {
        const module=ctx.server.moduleGraph.getModuleById('\0'+id);
        if(module){ctx.server.moduleGraph.invalidateModule(module);ctx.server.ws.send({type:'full-reload'});return [];}
      }
    }
  };
}
