import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

export const communityModules = ['inventory-model', 'app', 'inventory-ui', 'people-model', 'people-ui', 'backend-client', 'connected-ui', 'telemetry-ui', 'domain-form', 'operations-ui', 'price-rules', 'community-charts', 'workspace-refinement', 'equipment-wizard', 'runtime-ui', 'experience-ui', 'product-art', 'flexibility-calendar', 'flexibility-planning', 'community-management', 'mediterranean-scenes', 'mediterranean-ui', 'percepta-demo', 'ermesinde-entry', 'manager-entry'];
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
          .replace(/src="assets\//g, 'src="/console/assets/');
        return `\n// ${name}\n${code}\n${exportsByFile[name] ? `const ${exportsByFile[name]}=globalThis.${exportsByFile[name]};` : ''}`;
      }).join('\n');
      return `export function mountWorkspace(environment, bridge) {
        const {document, window, fetch, setTimeout, clearTimeout, setInterval, clearInterval}=environment;
        const globalThis=window;
        ${modules}
        userMenu=()=>state.userOpen?'<div data-shared-user-menu></div>':'';
        const workspaceRender=render;
        const demoEntry=mountDemoEntry(bridge, environment.disposed);
        const managerEntry=bridge.session.role==='rec_manager'?mountManagerEntry(bridge, environment.disposed):null;
        let requestedSite=null;
        const siteTabs=['summary','topology','assets','deployment','settings'];
        render=function(){
          if(environment.disposed())return;
          const previousEnergy = app.querySelector('[data-community-energy]');
          const previousPhoto = app.querySelector('.rec-banner-image img, .community-select-panel-head img');
          const previousControl = app.querySelector('[data-battery-control]');
          const isDemo = state.page === 'demo' && bridge.demoCommunity;
          const ready = isDemo || !managerEntry || managerEntry.prepare(!!requestedSite);
          if(requestedSite&&ready&&!connection.loading&&!connection.error){
            const {site,tab,equipment,deviceTab}=requestedSite;
            requestedSite=null;
            const index=communities.findIndex(c=>c.sites.some(s=>s.id===site));
            if(index!==-1){
              state.community=index;
              sessionStorage.setItem('console-community',communities[index].recId);
              state.site=site;
              state.tab=siteTabs.includes(tab)?tab:'summary';
              state.equipment=chosen().assets.some(asset=>asset.id===equipment)?equipment:null;
              state.deviceTab=['sensors','control'].includes(deviceTab)?deviceTab:'overview';
            }
          }
          const previousDemo = app.querySelector('[data-ermesinde-demo]');
          if(isDemo)demoEntry.renderDemo();
          else if(ready && !managerEntry?.renderSiteProfiles())workspaceRender();
          const photo = app.querySelector('.rec-banner-image img, .community-select-panel-head img');
          if(previousPhoto && photo && photo!==previousPhoto && previousPhoto.src === photo.src) photo.replaceWith(previousPhoto);
          const control = app.querySelector('[data-battery-control]');
          if(previousControl && control && control!==previousControl
            && control.dataset.controlAsset===previousControl.dataset.controlAsset
            && control.dataset.batteryControl===previousControl.dataset.batteryControl) control.replaceWith(previousControl);
          const energy = app.querySelector('[data-community-energy]');
          if(previousEnergy && energy && previousEnergy!==energy && energy.dataset.communityEnergy===previousEnergy.dataset.communityEnergy){
            if(energy.dataset.communityCoverageSites===undefined)delete previousEnergy.dataset.communityCoverageSites;
            else previousEnergy.dataset.communityCoverageSites=energy.dataset.communityCoverageSites;
            energy.replaceWith(previousEnergy);
          }
          const demo = app.querySelector('[data-ermesinde-demo]');
          if(demo){
            if(previousDemo)demo.replaceWith(previousDemo);
            else demo.dataset.ermesindeArt=JSON.stringify(Object.fromEntries(
              ['home','office','bolt','sun','battery','charger'].map(kind=>[kind,ceramicArt(kind)])
            ));
          }
          bridge.onRoute(workspacePath());
        };
        function workspacePath(){
          if(state.page==='demo'||requestedSite)return null;
          if(!managerEntry&&(!state.loggedIn||connection.loading||connection.error))return null;
          if(!managerEntry&&person().role!=='manager')return '/app/community/'+(state.personalAsset?(availableAssets().find(a=>a.id===state.personalAsset)?.asset_type==='ev'?'vehicles':'equipment'):state.operationsPage==='sessions'?'flexibility':({sites:'equipment',vehicles:'vehicles'}[state.personalPage]||'dashboard'));
          if(state.operationsPage)return '/app/community/'+(state.operationsPage==='sessions'?'flexibility':'contracts');
          if(state.page==='sites'&&state.site){
            const query=new URLSearchParams({site:state.site,tab:state.tab});
            if(state.equipment){
              query.set('equipment',state.equipment);
              if(['sensors','control'].includes(state.deviceTab))query.set('deviceTab',state.deviceTab);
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
          if(bridge.session.role==='prosumer'){
            state.personalPage=({equipment:'sites',vehicles:'vehicles'}[part]||'overview');
            if(part==='flexibility')state.operationsPage='sessions';
          }else if(pathname===bridge.demoCommunity?.path||pathname===bridge.demoCommunity?.path+'/'){
            state.page='demo';
            const params=new URLSearchParams(query);
            state.demoSite=params.has('site');
            state.demoInventory=params.get('tab')==='inventory'||state.demoSite;
          }else{
            state.page=pathname==='/communities'?'communities':({dashboard:'overview',inventory:'sites',topology:'sites',administration:'admin'}[part]||'overview');
            if(part==='inventory'&&query){
              const params=new URLSearchParams(query);
              const site=params.get('site');
              if(site){state.inventory='sites';requestedSite={site,tab:params.get('tab'),equipment:params.get('equipment'),deviceTab:params.get('deviceTab')};}
            }
            if(part==='flexibility')state.operationsPage='sessions';
            if(part==='contracts'||part==='settings')state.page='settings';
            if(part==='insights')state.page='overview';
          }
          if(part==='topology')state.view='topology';
          if(state.page!=='demo'&&!managerEntry)demoEntry.loadLiveWorkspace();
          render();
        }
        setPath(bridge.path);
        return {setPath,closeAccount(){state.userOpen=false;render();},activityScope(){
          if(connection.loading||connection.error||!state.loggedIn||state.page==='communities')return {};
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
