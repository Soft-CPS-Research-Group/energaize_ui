import { ArrowUpRight, ChevronRight, List, Workflow } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MeasurementChart } from './MeasurementChart';
import { ErmesindeDemoDeployment } from './ErmesindeDemoDeployment';
import type { ServicePlacements } from './deploymentModel';
import { compactPoints, type MeasurementRequest, type TimeWindow } from './measurementData';
import {
  demoChartPoints, demoDay, demoEnd, demoEnergySeries, demoPriceSeries, demoScorecard, demoSites,
  ermesindeCommunity, type DemoSite,
} from './ermesindeDemoData';

const { path, title, location, thumbnail } = ermesindeCommunity;
type Equipment = DemoSite['equipment'][number];
type CeramicArt = Partial<Record<'home' | 'office' | 'bolt' | 'sun' | 'battery' | 'charger', string>>;
const equipmentDetails = {
  'Grid meter': { icon: 'bolt', property: 'Connection capacity', flow: '↕ Grid measurement' },
  'Solar PV': { icon: 'sun', property: 'Installed solar', flow: '↑ Generation to site' },
  'Battery': { icon: 'battery', property: 'Battery capacity', flow: '↕ Charge / discharge' },
  'EV charger': { icon: 'charger', property: 'Charging power', flow: '↓ Supply from site' },
} as const;
const siteTabs = [['summary', 'Overview'], ['assets', 'Equipment'], ['deployment', 'Deployment'], ['settings', 'Settings']] as const;
type SiteTab = (typeof siteTabs)[number][0] | 'topology';

function sitePath(site: DemoSite, tab: SiteTab = 'summary') {
  const query = new URLSearchParams({ site: site.id });
  if (tab !== 'summary') query.set('tab', tab);
  return path + '?' + query;
}

function SiteArt({ site, art, stationThumb = false }: { site: DemoSite; art: CeramicArt; stationThumb?: boolean }) {
  if (site.id === 'station') return stationThumb ? <img className="demo-tree-station" src={thumbnail} alt="" decoding="async" /> : null;
  return <span className="demo-site-art" aria-hidden="true"
    dangerouslySetInnerHTML={{ __html: art[site.type === 'Home' ? 'home' : 'office'] ?? '' }} />;
}

function Scorecard({ site }: { site?: DemoSite }) {
  const [days, setDays] = useState(7);
  const start = demoEnd - days * demoDay;
  const current = demoScorecard(start, demoEnd, site);
  const previous = demoScorecard(start - days * demoDay, start, site);
  const metrics: { key: keyof typeof current; label: string; unit: string; preferLower: boolean }[] = [
    { key: 'cost', label: 'Grid energy cost', unit: '€', preferLower: true },
    { key: 'peak', label: 'Peak demand', unit: 'kW', preferLower: true },
    { key: 'solar', label: 'Solar production', unit: 'kWh', preferLower: false },
    { key: 'shared', label: 'Energy shared locally', unit: 'kWh', preferLower: false },
  ];

  return <section className="overview-scorecard demo-scorecard" aria-label="Energy indicators">
    <div className="sectionhead rec-section-heading">
      <h2>Scorecard</h2>
      <div className="pilltabs" role="group" aria-label="Scorecard period">
        {[7, 30].map(period => <button key={period} type="button" className={days === period ? 'active' : ''}
          aria-pressed={days === period} onClick={() => setDays(period)}>Last {period} days</button>)}
      </div>
    </div>
    <div className="energy-indicator-row">
      {metrics.filter(metric => !site || metric.key !== 'shared').map(({ key, label, unit, preferLower }) => {
        const value = current[key];
        const baseline = previous[key];
        const difference = baseline ? Math.round((value / baseline - 1) * 100) : 0;
        return <div key={key}>
          <span>{label}</span>
          <div className="scorecard-reading">
            <strong>{Math.round(value).toLocaleString('en-GB')} <small>{unit}</small></strong>
            {!!difference && <span className="scorecard-delta" data-gain={preferLower ? difference < 0 : difference > 0}
              title={'Change compared with the previous ' + days + ' simulated days'}
              aria-label={(difference > 0 ? 'Up ' : 'Down ') + Math.abs(difference) + '% compared with the previous period'}>
              <span className="scorecard-delta-arrow" aria-hidden="true">{difference > 0 ? '↑' : '↓'}</span>{Math.abs(difference)}%
            </span>}
          </div>
        </div>;
      })}
    </div>
  </section>;
}

function DemoEnergy({ site }: { site?: DemoSite }) {
  const [prices, setPrices] = useState(false);
  const [visible, setVisible] = useState<string[]>(demoEnergySeries.map(series => series.id));
  const energy = site ? demoEnergySeries.slice(0, 2) : demoEnergySeries;
  const series = prices ? demoPriceSeries : energy.filter(item => visible.includes(item.id));
  const readWindow = useCallback((range: TimeWindow) => ({
    points: compactPoints(demoChartPoints(range.start, range.end, site, prices), range, 1200),
    bucket_seconds: (range.end - range.start) / 240_000,
  }), [site, prices]);
  const initialWindow = useMemo(() => {
    const range = { start: demoEnd - demoDay, end: demoEnd };
    return { range, data: readWindow(range) };
  }, [readWindow]);
  const request = useCallback<MeasurementRequest>(async (endpoint, signal) => {
    signal.throwIfAborted();
    const query = new URL(endpoint, 'http://demo.local').searchParams;
    return readWindow({ start: Date.parse(query.get('from_ts') ?? ''), end: Date.parse(query.get('until_ts') ?? '') });
  }, [readWindow]);
  const heading = site ? 'Site energy' : 'Community energy';

  return <section className="rec-overview-data demo-energy" aria-labelledby="ermesinde-energy">
    <div className="sectionhead rec-section-heading"><h2 id="ermesinde-energy">{heading}</h2></div>
    <nav className="tabs" aria-label="Energy data view">
      {([['Energy', false], ['Prices', true]] as const).map(([label, isPrice]) => <button key={label} type="button"
        aria-pressed={prices === isPrice} className={prices === isPrice ? 'active' : ''} onClick={() => setPrices(isPrice)}>{label}</button>)}
    </nav>
    {!prices && <div className="telemetry-series-legend" role="group" aria-label="Visible measurements">
      {energy.map(item => <button key={item.id} type="button" aria-pressed={visible.includes(item.id)}
        onClick={() => setVisible(current => current.includes(item.id) ? current.filter(id => id !== item.id) : [...current, item.id])}>
        <i style={{ background: item.color }} />{item.title}
      </button>)}
    </div>}
    <MeasurementChart key={prices ? 'prices' : 'energy'} title={prices ? 'Example electricity price' : heading}
      series={series} queryKey={series.map(item => item.id).join(',')} endpoint="/series"
      initialEnd={demoEnd} initialWindow={initialWindow} request={request} historicalOnly compactHeader shaded />
  </section>;
}

function DemoEquipment({ site, art, mode = 'summary' }: { site: DemoSite; art: CeramicArt; mode?: 'summary' | 'assets' | 'topology' }) {
  const [selected, setSelected] = useState<Equipment>();
  const details = selected && equipmentDetails[selected[1]];
  const overview = mode === 'summary';
  return <section className={'ceramic-site demo-site-scene' + (overview ? '' : ' demo-equipment-panel')} aria-label={overview ? 'Site overview' : 'Site equipment'}>
    <div className="ceramic-site-stage">
      {overview && <figure className="ceramic-photo">
        <img src={site.image} alt={site.id === 'station' ? 'Illustration of the station and its railway platforms' : 'Illustration of ' + site.name}
          width="1600" height="900" decoding="async" />
      </figure>}
      <aside className="ceramic-inspector" aria-live="polite">
        {selected && details ? <>
          <span className="ceramic-kicker">{selected[1]}</span>
          <div className="ceramic-inspector-art" data-equipment-kind={selected[1].toLowerCase().replaceAll(' ', '-')}
            dangerouslySetInnerHTML={{ __html: art[details.icon] ?? '' }} />
          <h2>{selected[0]}</h2>
          <dl className="ceramic-facts"><div><dt>{details.property}</dt><dd>{selected[2]}</dd></div></dl>
        </> : <>
          <span className="ceramic-kicker">Site overview</span>
          <h2>At a glance</h2>
          <dl className="ceramic-facts">
            <div><dt>Equipment</dt><dd>{site.equipment.length}</dd></div>
            {site.equipment.filter(([, type]) => type === 'Solar PV' || type === 'Battery')
              .map(([name, type, rating]) => <div key={name}><dt>{equipmentDetails[type].property}</dt><dd>{rating}</dd></div>)}
          </dl>
        </>}
      </aside>
    </div>
    {mode === 'topology' && <div className="ceramic-flow-bus demo-flow-bus"><span>Site distribution</span></div>}
    <div className={mode === 'topology' ? 'ceramic-wired-members demo-wired-equipment' : 'ceramic-equipment-dock'}
      role="group" aria-label={mode === 'topology' ? 'Site equipment topology' : 'Equipment at this site'}>
      {site.equipment.map(equipment => {
        const [name, type, rating] = equipment;
        const topology = mode === 'topology';
        return <button key={name} type="button" className={(topology ? 'ceramic-topology-node' : 'ceramic-equipment') + (equipment === selected ? ' is-selected' : '')}
          aria-pressed={equipment === selected} onClick={() => setSelected(equipment === selected ? undefined : equipment)}>
          {topology && <><span className="ceramic-flow-label">{equipmentDetails[type].flow}</span><span className="ceramic-connection-port" aria-hidden="true" /></>}
          <span className="demo-equipment-art" aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: art[equipmentDetails[type].icon] ?? '' }} />
          <span>{name}<small>{topology ? rating : type}</small></span>
        </button>;
      })}
    </div>
  </section>;
}

function DemoSiteDetails({ site, art, tab }: { site: DemoSite; art: CeramicArt; tab: SiteTab }) {
  const [placements, setPlacements] = useState<Partial<ServicePlacements>>({});
  const showingEquipment = tab === 'assets' || tab === 'topology';
  return <>
    <header className="sitehead demo-site-header">
      <div>
        <div className="eyebrow">{title} / Site</div>
        <div className="site-identity">
          <SiteArt site={site} art={art} />
          <div><h1>{site.name}</h1><p className="subtitle">{site.type} · Simulated data</p></div>
        </div>
      </div>
    </header>
    <nav className="tabs demo-site-tabs" aria-label="Site sections">
      {siteTabs.map(([key, label]) => {
        const current = tab === key || (key === 'assets' && showingEquipment);
        return <Link key={key} to={sitePath(site, key)} aria-current={current ? 'page' : undefined}>{label}</Link>;
      })}
    </nav>
    {showingEquipment && <div className="site-equipment-toolbar">
      <div className="equipment-view-switch" role="group" aria-label="Equipment views">
        <Link to={sitePath(site, 'assets')} aria-current={tab === 'assets' ? 'page' : undefined}><List size={16}/>List</Link>
        <Link to={sitePath(site, 'topology')} aria-current={tab === 'topology' ? 'page' : undefined}><Workflow size={16}/>Topology</Link>
      </div>
    </div>}
    {tab === 'summary' && <>
      <DemoEquipment art={art} site={site} />
      <div className="energy-overview rec-overview"><Scorecard site={site}/><DemoEnergy site={site}/></div>
    </>}
    {showingEquipment && <DemoEquipment art={art} site={site} mode={tab} />}
    {tab === 'deployment' && <ErmesindeDemoDeployment site={site} overrides={placements}
      onPlacement={(kind, machine) => setPlacements(current => ({ ...current, [kind]: machine }))}/>}
    {tab === 'settings' && <section className="community-settings-section demo-settings" aria-label="Site configuration">
      <h2>Site configuration</h2>
      <dl className="community-settings-fields">
        <div><dt>Name</dt><dd>{site.name}</dd></div>
        <div><dt>Site type</dt><dd>{site.type}</dd></div>
        <div><dt>Location</dt><dd>{location}</dd></div>
        <div><dt>Grid connection</dt><dd>{site.equipment[0][2]}</dd></div>
        <div><dt>Control interval</dt><dd>60 seconds</dd></div>
      </dl>
    </section>}
  </>;
}

function Inventory({ art }: { art: CeramicArt }) {
  return <section className="demo-inventory" aria-labelledby="demo-inventory">
    <h1 id="demo-inventory">Inventory</h1>
    <ul className="demo-inventory-sites">
      {demoSites.map(item => <li key={item.id}>
        <Link className={item.id === 'station' ? 'demo-station-card' : undefined} to={sitePath(item)}>
          {item.id === 'station' ? <img src={thumbnail} alt="" decoding="async" /> : <SiteArt site={item} art={art} />}
          <span className="demo-inventory-site-name"><strong>{item.name}</strong><small>{item.type} · {item.equipment.length} equipment</small></span>
          <ChevronRight size={17} aria-hidden="true" />
        </Link>
      </li>)}
    </ul>
  </section>;
}

export function ErmesindeDemoContent({ art }: { art: CeramicArt }) {
  const [search] = useSearchParams();
  const site = demoSites.find(item => item.id === search.get('site'));
  const currentTab = search.get('tab');
  const tab = currentTab === 'topology' ? currentTab : siteTabs.find(([key]) => key === currentTab)?.[0] ?? 'summary';
  const inventory = !site && currentTab === 'inventory';

  return <div className="workspace ermesinde-demo">
    <aside className="tree" aria-label="Site navigator">
      <p className="eyebrow">Community sites</p>
      <nav className="demo-site-links">
        {demoSites.map(item => <Link key={item.id} to={sitePath(item)}
          aria-current={item === site ? 'page' : undefined}>
          <SiteArt site={item} art={art} stationThumb /><span>{item.name}</span>
        </Link>)}
      </nav>
    </aside>
    <div className="detail" key={site?.id || (inventory ? 'inventory' : 'overview')}>
      {site ? <DemoSiteDetails site={site} art={art} tab={tab}/> : !inventory && <header className="community-identity rec-community-banner demo-community-banner">
        <div className="rec-banner-image" aria-hidden="true"><img src="/assets/mediterranean/ermesinde-overview-v1.webp" alt="" width="1440" height="360" decoding="async" {...{ fetchpriority: 'high' }} /></div>
        <div className="rec-banner-title"><span className="demo-label">Demo · Simulated data</span>
          <h1>{title}</h1><p>{location}</p>
        </div>
      </header>}
      {!site && <div className="energy-overview rec-overview">
        {inventory ? <Inventory art={art} /> : <>
          <Scorecard /><DemoEnergy />
          <Link className="btn demo-inventory-link" to={path + '?tab=inventory'}>View inventory <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </>}
      </div>}
    </div>
  </div>;
}
