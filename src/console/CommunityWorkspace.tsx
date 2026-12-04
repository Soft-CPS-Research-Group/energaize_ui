import { deferredView, EntryLoading } from '../components/ui/deferredView';
import { loadErmesindeDemo } from '../routes/communityConsole';
import { useEffect, useRef, useState } from 'react';
import {History, Moon, Sun} from 'lucide-react';
import type { ActivityScope } from './ActivityPanel';
import { createPortal } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useUI } from '../contexts/UIContext';
import { ProfileAvatar } from '../components/ui/ProfileAvatar';
import profileCss from '../styles/profile.css?inline';
import { UserMenu } from '../components/layout/UserMenu';
import { InstitutionalDock } from '../components/layout/InstitutionalDock';
import './community-shell.css';
import recOverviewCss from './rec-overview.css?inline';
import { EVChargingLoader } from '../components/ui/EVChargingLoader';
import { AUTH_SCENE_STORAGE_KEY } from '../constants';
import type { MeasurementChartProps } from './MeasurementChart';
import type { MeasurementWorkspaceProps } from './MeasurementWorkspace';
import { createWorkspaceEnvironment } from './runtime-environment';
import { ermesindeCommunity } from './ermesindeDemoData';
import demoCss from './ermesinde-demo.css?inline';
import { mountWorkspace } from 'virtual:community-runtime';
import baseCss from 'virtual:community-styles';
import calendarCss from 'react-day-picker/style.css?inline';
import telemetryCss from './telemetry.css?inline';


import { CommunityEnergy, CommunitySensors, recentCommunitySensorPath } from './CommunityEnergy';
import { readJson } from './readJson';
import deploymentCss from './deployment.css?inline';
import type { CalendarEquipment } from './FlexibilityCalendar';
import availabilityCss from './flexibility-calendar.css?inline';
import runtimeCss from './runtime.css?inline';
import perceptaCss from './percepta.css?inline';
import messagesCss from './percepta-messages.css?inline';
import presentationCss from './presentation.css?inline';
import experienceCss from './experience.css?inline';
import mediterraneanCss from './mediterranean.css?inline';
import loaderCss from '../components/ui/EVChargingLoader.css?inline';

const BatteryControlPanel = deferredView(() => import('./BatteryControlPanel').then(module => module.BatteryControlPanel));
const ActivityPanel = deferredView(() => import('./ActivityPanel').then(module => module.ActivityPanel));
const MeasurementChart = deferredView(() => import('./MeasurementChart').then(module => module.MeasurementChart));
const MeasurementWorkspace = deferredView(() => import('./MeasurementWorkspace').then(module => module.MeasurementWorkspace));
const PerceptaSetup = deferredView(() => import('./PerceptaSetup').then(module => module.PerceptaSetup));
const RuntimePanel = deferredView(() => import('./RuntimePanel').then(module => module.RuntimePanel));
const DeploymentWorkspace = deferredView(() => import('./DeploymentWorkspace').then(module => module.DeploymentWorkspace));
const FlexibilityCalendar = deferredView(() => import('./FlexibilityCalendar').then(module => module.FlexibilityCalendar));
const ResidentServices = deferredView(() => import('./ResidentServices').then(module => module.ResidentServices));
const SiteEnergySummary = deferredView(() => import('./SiteEnergySummary').then(module => module.SiteEnergySummary));
const CommunityMarketPrice = deferredView(() => import('./HouseEnergy').then(module => module.CommunityMarketPrice));
const HouseEnergy = deferredView(() => import('./HouseEnergy').then(module => module.HouseEnergy));

const communityConsoleStyles = [deploymentCss,baseCss,calendarCss,telemetryCss,presentationCss,runtimeCss,experienceCss,loaderCss,mediterraneanCss,profileCss,perceptaCss,messagesCss,availabilityCss,recOverviewCss,demoCss].join('\n')
  .replaceAll(':root', ':host').replace(/\bbody\b(?=[\s.{:#])/g, '.console-root');
type ChartProps = MeasurementChartProps & Partial<Pick<MeasurementWorkspaceProps,'channels'|'batteryWindow'|'showChannelConfiguration'|'onLinkChannel'|'onUnlinkChannel'|'onConfigureChannel'>>;

/** Community is a route of the main React app. Shadow DOM only isolates the
 * existing workspace styles from Jobs while its views migrate to components. */
export function CommunityWorkspace(): JSX.Element {
  const {session,logout}=useAuth();
  const {theme, toggleTheme}=useUI();
  const themeAction = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  const {pathname,search}=useLocation();
  const route=pathname+search;
  const navigate=useNavigate();
  const navigation=useRef(navigate);navigation.current=navigate;
  const host=useRef<HTMLDivElement>(null);
  const runtime=useRef<ReturnType<typeof mountWorkspace>>();
  const activePath=useRef(route);
  const [avatarSlot,setAvatarSlot]=useState<HTMLElement|null>(null);
  const [accountSlot,setAccountSlot]=useState<HTMLElement|null>(null);
  const [activitySlot,setActivitySlot]=useState<HTMLElement|null>(null);
  const [activityScope,setActivityScope]=useState<ActivityScope|null>(null);
  const [loaderSlot,setLoaderSlot]=useState<HTMLElement|null>(null);
  const [demoSlot,setDemoSlot]=useState<HTMLElement|null>(null);
  const [demo, setDemo] = useState<{ Content?: Awaited<ReturnType<typeof loadErmesindeDemo>>; failed?: boolean }>();
  const [chooserReady, setChooserReady] = useState(false);
  const currentPath = pathname.replace(/\/$/, '');
  const isDemo = currentPath === ermesindeCommunity.path;
  const isChooser = session?.role === 'rec_manager' && currentPath === '/communities';
  const opening = (isDemo && (!demo?.Content || !demoSlot?.isConnected)) || (isChooser && !chooserReady);
  const DemoContent = demo?.Content;

  useEffect(() => {
    if (!isDemo || demo) return;
    let active = true;
    void loadErmesindeDemo()
      .then(Content => { if (active) setDemo({ Content }); })
      .catch(() => { if (active) setDemo({ failed: true }); });
    return () => { active = false; };
  }, [isDemo, demo]);
  useEffect(()=>{
    if(!host.current || !session)return;
    const shadow=host.current.shadowRoot||host.current.attachShadow({mode:'open'});
    const sheet=document.createElement('style');sheet.textContent=communityConsoleStyles;
    const body=document.createElement('div');body.className='console-root';
    body.innerHTML='<div id="app"></div><div id="overlay"></div><div id="toast" role="status"></div>';
    shadow.replaceChildren(sheet,body);
    const roots=new Map<HTMLElement,Root>();
    const settledCommunityCharts = new WeakSet<HTMLElement>();
    const communityPhotos = new WeakSet<HTMLImageElement>();
    const chartSiteCatalogues = new WeakMap<HTMLElement,string | undefined>();
    const chartCache = new Map<string, { at: number; data: unknown }>();
    const chartRequests = new Map<string, Promise<unknown>>();
    const chartLifetime = new AbortController();
    const clearChartCache = () => chartCache.clear();
    const readChart: typeof readJson = async <T,>(path: string, signal: AbortSignal): Promise<T> => {
      signal.throwIfAborted();
      const cached = chartCache.get(path);
      if (cached && Date.now() - cached.at < 55_000) return cached.data as T;
      let request = chartRequests.get(path);
      if (!request) {
        request = readJson<T>(path, chartLifetime.signal).then(data => {
          if (chartCache.size >= 24) chartCache.delete(chartCache.keys().next().value!);
          chartCache.set(path, { at: Date.now(), data });
          return data;
        }).finally(() => chartRequests.delete(path));
        chartRequests.set(path, request);
      }
      const data = await request;
      signal.throwIfAborted();
      return data as T;
    };
    const warmSensors = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const tab = event.target.closest('[data-community-chart-view="sensors"][aria-pressed="false"]');
      const scope = tab?.closest<HTMLElement>('[data-community-measurements-scope]')?.dataset.communityMeasurementsScope;
      if (scope) void readChart(recentCommunitySensorPath(scope), chartLifetime.signal).catch(() => {});
    };
    body.addEventListener('pointerover', warmSensors, { signal: chartLifetime.signal });
    body.addEventListener('focusin', warmSensors, { signal: chartLifetime.signal });
    const warmDemo = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('[data-demo-community]')) {
        void loadErmesindeDemo().catch(() => {});
      }
    };
    body.addEventListener('pointerover', warmDemo, { signal: chartLifetime.signal });
    body.addEventListener('focusin', warmDemo, { signal: chartLifetime.signal });
    const openReadingDetails = (siteId: string, view: 'issues' | 'sensors') => navigation.current('/app/community/inventory?' + new URLSearchParams({
      site: siteId, tab: 'deployment', deploymentView: view,
    }));
    body.addEventListener('site-reading-issues', event => {
      if (session.role === 'rec_manager' && event instanceof CustomEvent && typeof event.detail === 'string') openReadingDetails(event.detail, 'issues');
    }, { signal: chartLifetime.signal });
    const charts={mount(node:HTMLElement,props:ChartProps,key:string){
      let root=roots.get(node);if(!root){root=createRoot(node);roots.set(node,root);}
      root.render(props.channels?<MeasurementWorkspace key={key} {...props} channels={props.channels}/>:<MeasurementChart key={key} {...props}/>);
    }};
    const bridge={session,path:activePath.current,charts,
      demoCommunity:session.role==='rec_manager'?ermesindeCommunity:undefined,
      logout:()=>{sessionStorage.setItem(AUTH_SCENE_STORAGE_KEY,'logout');logout();},
      navigate:(path:string)=>navigation.current(path),
      onRoute:(path:string|null)=>{
        if(!path || path===activePath.current)return;
        const previous=new URL(activePath.current,location.origin),next=new URL(path,location.origin);
        if(['proposal','messages','issues','configure','sensors'].includes(previous.searchParams.get('deploymentView') || '') && next.pathname===previous.pathname && next.searchParams.get('tab')==='deployment' && next.searchParams.get('site')===previous.searchParams.get('site'))return;
        activePath.current=path;navigation.current(path);
      }
    };
    const environment=createWorkspaceEnvironment(shadow,body,bridge);
    let refreshInventory=false;
    const sync=()=>{
      shadow.querySelectorAll<HTMLImageElement>('.rec-banner-image img, .community-select-panel-head img').forEach(photo => {
        if (communityPhotos.has(photo)) return;
        communityPhotos.add(photo);
        // Keep the banner's background visible until the whole photograph can be painted.
        if (typeof photo.decode !== 'function') { photo.dataset.photoReady = ''; return; }
        void photo.decode().then(() => { photo.dataset.photoReady = ''; }).catch(() => {});
      });
      roots.forEach((root,node)=>{if(!node.isConnected){root.unmount();roots.delete(node);}});
      shadow.querySelectorAll<HTMLElement>('[data-house-energy]').forEach(node=>{
        if(roots.has(node))return;
        const root=createRoot(node);roots.set(node,root);
        root.render(<HouseEnergy archive={JSON.parse(node.dataset.houseEnergy!)}/>);
      });
      shadow.querySelectorAll<HTMLElement>('[data-site-energy-summary]').forEach(node=>{
        if(roots.has(node))return;
        const root=createRoot(node);roots.set(node,root);
        root.render(<SiteEnergySummary inputs={JSON.parse(node.dataset.siteEnergySummary!)} read={readChart}/>);
      });
      shadow.querySelectorAll<HTMLElement>('[data-community-energy],[data-community-market-site],[data-community-sensors]').forEach(node=>{
        const siteCatalogue=node.dataset.communityCoverageSites;
        const updateSites=node.dataset.communityEnergy && chartSiteCatalogues.get(node)!==siteCatalogue;
        if(roots.has(node) && !updateSites){
          if(!settledCommunityCharts.has(node) && node.querySelector('[data-measurements-settled]')){
            settledCommunityCharts.add(node);
            node.dispatchEvent(new CustomEvent('community-measurements-settled',{bubbles:true}));
          }
          return;
        }
        const root=roots.get(node) || createRoot(node);roots.set(node,root);
        chartSiteCatalogues.set(node,siteCatalogue);
        root.render(node.dataset.communityEnergy
          ? <CommunityEnergy communityId={node.dataset.communityEnergy} sites={siteCatalogue ? JSON.parse(siteCatalogue) : undefined} onSite={openReadingDetails} read={readChart} clearCache={clearChartCache}/>
          : node.dataset.communitySensors
          ? <CommunitySensors communityId={node.dataset.communitySensors} sites={JSON.parse(node.dataset.communityCoverageSites || '[]')} onSite={openReadingDetails} read={readChart} clearCache={clearChartCache}/>
          : <CommunityMarketPrice siteId={node.dataset.communityMarketSite!} siteName={node.dataset.communityMarketName!} read={readChart} clearCache={clearChartCache}
              archive={node.dataset.communityMarketArchive ? JSON.parse(node.dataset.communityMarketArchive) : undefined}/>);
      });
      const deploymentSlots=shadow.querySelectorAll<HTMLElement>('[data-deployment-site]');
      if(refreshInventory&&!deploymentSlots.length){
        refreshInventory=false;
        body.dispatchEvent(new CustomEvent('collection-settings-saved',{bubbles:true,composed:true}));
      }
      if(session.role==='rec_manager')deploymentSlots.forEach(node=>{
        if(roots.has(node))return;
        const root=createRoot(node);roots.set(node,root);
        const query=new URL(activePath.current,location.origin).searchParams;
        const view=query.get('deploymentView');
        const cycle=(view==='proposal' || view==='messages') && query.get('site')===node.dataset.deploymentSite ? query.get('cycle') : null;
        root.render(<DeploymentWorkspace reviewEquipment={query.get("reviewEquipment") || undefined} initialAction={query.get('site')===node.dataset.deploymentSite && (view==='issues'||view==='configure'||view==='sensors')?view:undefined} initialMessages={view==='messages'} initialCycle={cycle && Number.isFinite(Date.parse(cycle)) ? cycle : undefined} key={node.dataset.deploymentSite} communityName={node.dataset.deploymentCommunity} deployActionLabel={/^pt(?:[-_]|$)/i.test(session.language || "") ? "Fazer deployment" : undefined} chargers={JSON.parse(node.dataset.deploymentChargers || '[]')} siteId={node.dataset.deploymentSite!} siteName={node.dataset.deploymentName||'House'} navigate={path=>navigation.current(path)} onCollectionChange={()=>{refreshInventory=true;}}/>);
      });
      shadow.querySelectorAll<HTMLElement>('[data-flex-calendar]').forEach(node=>{
        if(roots.has(node))return;
        const root=createRoot(node);roots.set(node,root);
        let equipment:CalendarEquipment[]=[];try{equipment=JSON.parse(node.dataset.flexEquipment||'[]');}catch{/* an empty inventory is valid */}
        root.render(<FlexibilityCalendar equipment={equipment} actorId={node.dataset.flexActor||''} initialDay={node.dataset.flexInitialDay} initialMonth={node.dataset.flexInitialMonth} initialAsset={node.dataset.flexInitialAsset} refreshTarget={node}
          onAction={detail=>node.dispatchEvent(new CustomEvent('flex-calendar-action',{detail,bubbles:true,composed:true}))}
          onState={detail=>node.dispatchEvent(new CustomEvent('flex-calendar-state',{detail,bubbles:true,composed:true}))}/>);
      });
      shadow.querySelectorAll<HTMLElement>('[data-resident-services]').forEach(node=>{
        if(roots.has(node))return;
        const root=createRoot(node);roots.set(node,root);
        root.render(<ResidentServices siteId={node.dataset.residentServices!}/>);
      });
      shadow.querySelectorAll<HTMLElement>('[data-runtime-site], [data-runtime-admin]').forEach(node=>{
        if(roots.has(node))return;
        const root=createRoot(node);roots.set(node,root);
        root.render(<RuntimePanel siteId={node.dataset.runtimeSite} siteName={node.dataset.runtimeName} kind={node.dataset.runtimeKind as 'percepta'|'controller'|undefined} navigate={path=>navigation.current(path)}/>);
      });
      shadow.querySelectorAll<HTMLElement>('[data-community-collection]').forEach(node=>{
        if(roots.has(node))return;
        const root=createRoot(node);roots.set(node,root);
        root.render(<PerceptaSetup communityId={node.dataset.communityCollection} onChange={()=>{}}/>);
      });
      if(session.role==='rec_manager') shadow.querySelectorAll<HTMLElement>('[data-battery-control]').forEach(node=>{
        if(roots.has(node))return;
        const root=createRoot(node);roots.set(node,root);
        root.render(<BatteryControlPanel key={node.dataset.controlAsset} channels={JSON.parse(node.dataset.batteryControl!)} language={session.language}/>);
      });
      shadow.querySelectorAll<HTMLElement>('[data-equipment-collection]').forEach(node=>{
        if(roots.has(node))return;
        const root=createRoot(node);roots.set(node,root);let changed=false;
        root.render(<PerceptaSetup siteId={node.dataset.collectionSite} equipmentId={node.dataset.equipmentCollection} onChange={()=>{changed=true;}} onOpenChange={open=>{if(!open&&changed){changed=false;node.dispatchEvent(new CustomEvent('collection-settings-saved',{bubbles:true,composed:true}));}}}/>);
      });
      const avatarButton=shadow.querySelector<HTMLElement>('.topbar .avatar-btn');
      let avatar=avatarButton?.querySelector<HTMLElement>('[data-shared-avatar]') || null;
      if(avatarButton&&!avatar){avatar=document.createElement('span');avatar.dataset.sharedAvatar='';avatarButton.replaceChildren(avatar);}
      setAvatarSlot(avatar);
      let activity=avatarButton?.parentElement?.querySelector<HTMLElement>('[data-activity-slot]')||null;
      if(avatarButton&&!activity){activity=document.createElement('span');activity.dataset.activitySlot='';avatarButton.before(activity);}
      setActivitySlot(activity);
      setAccountSlot(shadow.querySelector<HTMLElement>('[data-shared-user-menu]'));
      setLoaderSlot(shadow.querySelector<HTMLElement>('[data-console-loader]'));
      setDemoSlot(shadow.querySelector<HTMLElement>('[data-ermesinde-demo]'));
      setChooserReady(!!shadow.querySelector('.community-select-shell,[data-chooser-error]'));
    };
    const observer=new MutationObserver(sync);observer.observe(body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-measurements-settled']});
    runtime.current=mountWorkspace(environment,bridge);sync();
    return ()=>{chartLifetime.abort();environment.dispose();observer.disconnect();runtime.current=undefined;const retired=[...roots.values()];queueMicrotask(()=>retired.forEach(root=>root.unmount()));};
  },[session?.email,session?.role,session?.language,logout]);
  useEffect(()=>{setActivityScope(null);},[pathname,session?.email,session?.role]);
  useEffect(()=>{if(route!==activePath.current){activePath.current=route;runtime.current?.setPath(route);}},[route]);
  useEffect(()=>{if(host.current)host.current.scrollTop=0;},[pathname]);
  return <>
    {opening && <EntryLoading failed={isDemo && demo?.failed} />}
    <div className="community-workspace-shell" data-theme={theme} style={opening ? { display: 'none' } : undefined}>
      <div ref={host} data-community-workspace data-theme={theme} />
      <InstitutionalDock collapsible />
      {activitySlot&&createPortal(<div className="workspace-tools">
        {!isDemo&&<button className="icon-btn workspace-activity" type="button" title="Activity" aria-label="Open activity" aria-haspopup="dialog" onClick={()=>setActivityScope(runtime.current?.activityScope()||{})}><History size={19}/></button>}
        <button className="icon-btn workspace-theme" type="button" title={themeAction} aria-label={themeAction} onClick={toggleTheme}>
          {theme === 'dark' ? <Sun size={18}/> : <Moon size={18}/>}
        </button>
      </div>,activitySlot)}
      {activityScope&&<ActivityPanel scope={activityScope} theme={theme} onClose={()=>{setActivityScope(null);activitySlot?.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')?.focus();}}/>}
      {avatarSlot&&createPortal(<ProfileAvatar session={session}/>,avatarSlot)}
      {accountSlot&&createPortal(<UserMenu open onClose={()=>runtime.current?.closeAccount()}/>,accountSlot)}
      {loaderSlot&&createPortal(<EVChargingLoader label="Loading your community, equipment and permissions…"/>,loaderSlot)}
      {demoSlot&&isDemo&&DemoContent&&createPortal(<DemoContent art={JSON.parse(demoSlot.dataset.ermesindeArt || '{}')}/>,demoSlot)}
    </div>
  </>;
}
