/* Mediterranean Ceramic: architecture, equipment and measured energy.
   Uses existing navigation, permission checks, charts, settings and flexibility forms. */
'use strict';
Object.assign(paths, { calendar: 'M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2 M7 2v5 M17 2v5 M3 10h18 M7 14h2 M13 14h2 M7 17h2', up: 'm6 15 6-6 6 6' });
const ceramicSelection = new Map();
const ceramicVehicleCharts = new Set();
function ceramicTile(kind) {
  const primary = { home: 0, sun: 1, solar: 1, battery: 2, charger: 3, car: 3, community: 4, network: 5, device: 5 }[kind];
  if (primary !== undefined) return { sheet: 'ceramic', index: primary };
  const extra = { bolt: 0, appliance: 1, heat: 2, factory: 3, apartment: 4, building: 4, office: 5, store: 5 }[kind];
  return extra === undefined ? null : { sheet: 'ceramic-extra', index: extra };
}
function ceramicArt(kind, thumbnail = false) {
  const tile = ceramicTile(kind);
  if (!tile) return vectorProductArt(kind);
  const original = `url('/assets/mediterranean/${tile.sheet}.webp')`;
  const image = thumbnail ? `var(--chooser-${tile.sheet}, ${original})` : original;
  return `<span class="ceramic-art" data-ceramic-kind="${esc(kind)}" aria-hidden="true" style="background-image:${image};background-position:${(tile.index % 3) * 50}% ${tile.index < 3 ? 0 : 100}%"></span>`;
}
// Existing surfaces retain their SVG-sized slots; exports embed the icon sheets.
productArt = function(kind = 'home') {
  const tile = ceramicTile(kind);
  if (!tile) return vectorProductArt(kind);
  return `<svg class="product-art ceramic-product-art" viewBox="0 0 100 100" aria-hidden="true"><image href="/assets/mediterranean/${tile.sheet}.webp" x="${-(tile.index % 3) * 100}" y="${tile.index < 3 ? 0 : -100}" width="300" height="200" /></svg>`;
};
function ceramicAssets(site) {
  const allowed = person().role === 'manager' ? null : new Set(availableAssets().map(a => a.id));
  return (site.assets || []).filter(a => !allowed || allowed.has(a.backendId || a.id));
}
function ceramicAssetType(asset) { return asset.assetType || asset.asset_type || asset.kindKey || ''; }
function ceramicSolarMeter(asset) {
  return ceramicAssetType(asset) === 'grid_meter' && asset.sourcePayload?.meter_role === 'submeter'
    && asset.sourcePayload.external_references?.some(ref =>
      ref.system === 'OPEVA D6.3' && ref.identifier.endsWith('/ Contador de produção fotovoltaica'));
}
function ceramicGroupType(asset) {
  return ceramicSolarMeter(asset) ? 'pv_system' : ceramicAssetType(asset);
}
function ceramicSolarPair(assets) {
  const active = assets.filter(a => a.sourcePayload?.lifecycle_status !== 'retired');
  const systems = active.filter(a => ceramicAssetType(a) === 'pv_system');
  const meters = active.filter(ceramicSolarMeter);
  return systems.length === 1 && meters.length === 1 ? { system: systems[0], meter: meters[0] } : null;
}
function ceramicAssetIcon(asset) {
  return ({ pv_system: 'sun', battery: 'battery', ev_charger: 'charger', ev: 'car', grid_meter: 'bolt', heat_pump: 'heat', appliance: 'appliance' })[ceramicAssetType(asset)] || asset.icon || 'device';
}
function ceramicEquipmentLink(asset) {
  return person().role === 'manager' ? `data-asset="${esc(asset.id)}"` : `data-personal-asset="${esc(asset.backendId || asset.id)}"`;
}
function ceramicGroups(assets) {
  const groups = new Map();
  const pair = ceramicSolarPair(assets);
  for (const asset of assets) {
    const key = ceramicGroupType(asset);
    if (!groups.has(key)) groups.set(key, []);
    if (asset !== pair?.meter) groups.get(key).push(asset);
  }
  groups.get('pv_system')?.sort((a, b) => Number(ceramicSolarMeter(a)) - Number(ceramicSolarMeter(b)));
  return [...groups.entries()].map(([type, items]) => ({ type, items }));
}
function ceramicGroupLabel(type) {
  return ({ pv_system: 'Solar', battery: 'Batteries', ev_charger: 'EV chargers', ev: 'Vehicles', grid_meter: 'Grid meters', heat_pump: 'Heat pumps', appliance: 'Appliances' })[type] || DomainForm.label(type);
}
function ceramicGroupCount(group) {
  if (group.type === 'pv_system') {
    const systems = group.items.filter(a => ceramicAssetType(a) === 'pv_system').length;
    return systems ? `${systems} PV ${systems === 1 ? 'system' : 'systems'}` : `${group.items.length} production ${group.items.length === 1 ? 'meter' : 'meters'}`;
  }
  if (group.type === 'ev_charger') {
    const chargers = ceramicChargerUnits(group.items).length;
    return `${chargers} ${chargers === 1 ? 'charger' : 'chargers'}`;
  }
  return `${group.items.length} ${group.items.length === 1 ? 'device' : 'devices'}`;
}
function ceramicGroupDevices(group, renderItem) {
  const list = items => `<div class="ceramic-device-list">${items.map(renderItem).join('')}</div>`;
  if (group.type !== 'pv_system') return list(group.items);
  const systems = group.items.filter(a => ceramicAssetType(a) === 'pv_system');
  const meters = group.items.filter(ceramicSolarMeter);
  return `${systems.length ? list(systems) : ''}${meters.length ? `<div class="ceramic-solar-metering"><h3>Production metering</h3>${list(meters)}</div>` : ''}`;
}
function ceramicSpecs(asset) {
  const source = asset.sourcePayload || {};
  const values = [];
  const add = (label, keys, unit = '') => {
    const value = keys.map(key => source[key]).find(v => v !== null && v !== undefined && v !== '');
    if (value !== undefined) values.push([label, typeof value === 'number' ? `${num(value)}${unit}` : typeof value === 'boolean' ? (value ? 'Yes' : 'No') : DomainForm.label(String(value))]);
  };
  const type = ceramicAssetType(asset);
  if (type === 'pv_system') { add('Installed solar', ['dc_peak_power_kwp'], ' kWp'); add('Inverter power', ['inverter_capacity_kw'], ' kW'); add('Panels', ['number_of_panels']); }
  if (type === 'battery' || type === 'ev') { add('Battery capacity', ['capacity_kwh', 'battery_capacity_kwh'], ' kWh'); add('Usable capacity', ['usable_capacity_kwh'], ' kWh'); add('Charge power', ['max_charge_kw'], ' kW'); add('Discharge power', ['max_discharge_kw'], ' kW'); }
  if (type === 'ev') add('Maximum AC charging current', ['max_ac_charging_current_a'], ' A');
  if (type === 'ev_charger') { add('Charging power', ['max_charging_power_kw', 'max_charging_power'], ' kW'); add('Maximum current', ['max_current_a'], ' A'); add('Connection', ['electrical_connection_type']); if (source.plugs?.length) values.push(['Connectors', String(source.plugs.length)]); add('Vehicle to grid', ['vehicle_to_grid_capable']); }
  if (type === 'appliance') { add('Appliance', ['appliance_type']); add('Rated power', ['rated_power_kw', 'nominal_power_kw'], ' kW'); add('Load capacity', ['capacity_kg'], ' kg'); add('Can pause a cycle', ['interruptible']); }
  if (type === 'heat_pump') { add('Heating power', ['heating_capacity_kw', 'nominal_power_kw'], ' kW'); add('Efficiency (COP)', ['cop']); }
  if (type === 'grid_meter') { add('Meter role', ['meter_role']); add('Bidirectional', ['bidirectional']); add('Connection', ['electrical_connection_type']); }
  if (!values.length) add('Rated power', ['nominal_power_kw', 'rated_power_kw', 'max_power_kw'], ' kW');
  const maker = typeof source.manufacturer === 'object' ? source.manufacturer?.name : source.manufacturer;
  if (maker) values.push(['Manufacturer', maker]);
  add('Model', ['model_name', 'model']);
  add('Status', ['lifecycle_status']);
  return values.slice(0, 4);
}
function ceramicFacts(values) { return `<dl class="ceramic-facts">${values.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`; }
function ceramicInspector(site, assets, selected, scene, group) {
  if (group) {
    const devices = ceramicGroupDevices(group, a => {
      const specs = ceramicSpecs(a).slice(0, 2).map(([k,v]) => `${k}: ${v}`).join(' · ');
      const detail = ceramicSolarMeter(a) ? 'Production meter' : specs || DomainForm.label(ceramicAssetType(a));
      return `<button data-med-select="${esc(a.id)}" data-med-owner="${esc(site.id)}"><span><strong>${esc(a.name)}</strong><small>${esc(detail)}</small></span>${icon('right')}</button>`;
    });
    return `<span class="ceramic-kicker">YOUR EQUIPMENT</span><h2>${esc(ceramicGroupLabel(group.type))}</h2><p>${esc(ceramicGroupCount(group))}</p><div class="ceramic-inspector-devices">${devices}</div>`;
  }
  if (!selected) {
    const resident = person().role !== 'manager';
    const facts = [['Equipment', assets.length]];
    if (!resident) facts.push(['Site type', DomainForm.label(site.sourcePayload?.subtype || site.type || 'Not specified')]);
    const total = (type, key, label, unit) => { const items = assets.filter(a => ceramicAssetType(a) === type && a.sourcePayload?.lifecycle_status !== 'retired'); if (items.length && items.every(a => typeof a.sourcePayload?.[key] === 'number')) facts.push([label, `${num(items.reduce((sum,a) => sum + a.sourcePayload[key], 0))} ${unit}`]); };
    total('pv_system', 'dc_peak_power_kwp', 'Installed solar', 'kWp'); total('battery', 'capacity_kwh', 'Battery capacity', 'kWh');
    const hasReadings = assets.some(asset => (asset.channels || []).some(channel => channel.capability_type === 'sensor' && channel.enabled && (channel.mongo_binding || channel.simulation_binding)));
    const intro = assets.length ? 'Select equipment to see its details and readings.' : 'Equipment will appear here once it is linked to your home.';
    return `${resident ? '' : `<span class="ceramic-kicker">YOUR ENERGY SPACE</span><div class="ceramic-inspector-art">${ceramicArt(siteIllustration(site.sourcePayload?.subtype || site.type))}</div>`}<h2>${resident ? 'Your equipment' : 'At a glance'}</h2><p>${intro}</p>${ceramicFacts(facts)}${(!resident || hasReadings) ? `<button type="button" class="btn primary" data-med-site-energy-link>${icon('chart')} View energy data</button>` : ''}`;
  }
  const type = ceramicAssetType(selected), id = selected.backendId || selected.id;
  const canRequest = ['ev_charger', 'appliance', 'heat_pump', 'heater', 'water_pump'].includes(type) && sessionAssets().some(a => a.id === id) && flexCanRequest(id);
  const groupType = ceramicGroupType(selected);
  const specs = ceramicSpecs(selected), siblings = ceramicGroups(assets).find(g => g.type === groupType)?.items || [];
  const solar = ceramicSolarPair(assets);
  const productionSensor = solar?.system === selected ? solar.meter : null;
  const meterContext = ceramicSolarMeter(selected) ? 'Measures on-site solar production.'
    : type === 'grid_meter' ? selected.sourcePayload?.is_simulated ? 'Simulated grid meter.' : 'Measures electricity exchanged with the grid.' : '';
  const groupAction = groupType === 'pv_system' ? 'Back to Solar' : `View all ${siblings.length} ${ceramicGroupLabel(groupType).toLowerCase()}`;
  const facts = productionSensor ? [...specs, ['Production sensor', productionSensor.name]] : specs;
  return `<span class="ceramic-kicker">${esc(ceramicSolarMeter(selected) ? 'Solar production meter' : DomainForm.label(type))}</span><div class="ceramic-inspector-art" data-equipment-kind="${esc(type)}">${ceramicArt(ceramicAssetIcon(selected))}</div><h2>${esc(selected.name)}</h2>${meterContext ? `<p>${esc(meterContext)}</p>` : ''}${siblings.length > 1 ? `<button class="btn text" data-med-select="group:${esc(groupType)}" data-med-owner="${esc(site.id)}">${esc(groupAction)}</button>` : ''}${facts.length ? ceramicFacts(facts) : '<p>Equipment specifications have not been added yet.</p>'}<button class="btn primary" ${ceramicEquipmentLink(selected)}>Open equipment ${icon('right')}</button>${canRequest ? `<button class="btn text" data-equipment-session="${esc(id)}">${icon('calendar')} Create flexibility request</button>` : ''}`;
}
function ceramicSiteScene(site) {
  const assets = ceramicAssets(site), selection = ceramicSelection.get(site.id), groups = ceramicGroups(assets);
  const selected = assets.find(a => a.id === selection), group = groups.find(g => 'group:' + g.type === selection);
  const scene = MediterraneanScenes.select(site, assets), selectedKind = selected && MediterraneanScenes.kind(selected);
  const point = selected?.sourcePayload?.lifecycle_status === 'retired' ? null : scene?.points[selectedKind];
  const targets = Object.entries(scene?.points || {}).map(([kind, coords]) => {
    const equipment = assets.filter(a => MediterraneanScenes.kind(a) === kind && a.sourcePayload?.lifecycle_status !== 'retired');
    const item = equipment[0];
    if (!item) return '';
    const multiple = equipment.length > 1;
    const groupType = ceramicGroupType(item);
    const name = multiple ? ceramicGroupLabel(groupType) : item.name;
    return `<button class="ceramic-image-target" style="left:${coords[0]}%;top:${coords[1]}%;width:${multiple ? 20 : kind === 'solar' ? 24 : 7}%;height:${multiple ? 22 : kind === 'solar' ? 14 : 18}%" data-med-select="${esc(multiple ? 'group:' + groupType : item.id)}" data-med-owner="${esc(site.id)}" data-med-from-image aria-label="Select ${esc(name)}" title="${esc(name)}"><span>${esc(name)}</span></button>`;
  }).join('');
  const marker = point ? `<span class="ceramic-hotspot" style="left:${point[0]}%;top:${point[1]}%" role="img" aria-label="${esc(selected.name)} location"><i></i></span>` : '';
  const photo = scene ? `<div class="ceramic-photo-plane"><img src="${esc(scene.src)}"${scene.fallback ? ` data-photo-fallback="${esc(scene.fallback)}" data-photo-fallback-alt="${esc(scene.fallbackAlt)}" referrerpolicy="no-referrer"` : ''} alt="${esc(scene.alt || scene.type + ' illustration' + (scene.exact && scene.signature !== 'none' ? ' with ' + scene.signature.replaceAll('+', ', ') : ''))}" width="1672" height="941" decoding="async">${targets}${marker}</div>` : `<div class="ceramic-no-photo">${productArt(siteIllustration(site.sourcePayload?.subtype || site.type))}</div>`;
  const solar = ceramicSolarPair(assets);
  const dock = groups.map(g => {
    const first = g.items[0], multiple = g.items.length > 1;
    const active = group === g || selected && ceramicGroupType(selected) === g.type;
    const productionSensor = solar?.system === first && !multiple;
    const detail = productionSensor ? '1 production sensor' : g.type === 'pv_system' || multiple ? ceramicGroupCount(g) : g.type === 'grid_meter' && first.sourcePayload?.is_simulated ? 'Simulated grid meter' : DomainForm.label(g.type);
    return `<button class="ceramic-equipment ${active ? 'is-selected' : ''}" data-med-select="${esc(multiple ? 'group:' + g.type : first.id)}" data-med-owner="${esc(site.id)}" aria-pressed="${!!active}">${ceramicArt(ceramicAssetIcon(first))}<span>${esc(multiple || productionSensor ? ceramicGroupLabel(g.type) : first.name)}<small>${esc(detail)}</small></span></button>`;
  }).join('');
  return `<section class="ceramic-site" data-med-site="${esc(site.id)}" aria-label="Site overview"><div class="ceramic-site-stage"><figure class="ceramic-photo">${photo}</figure><aside class="ceramic-inspector ${group ? 'is-group' : ''}" aria-live="polite">${ceramicInspector(site, assets, selected, scene, group)}</aside></div><div class="ceramic-equipment-dock" aria-label="Select equipment"><button class="ceramic-equipment ${!selected && !group ? 'is-selected' : ''}" data-med-select="" data-med-owner="${esc(site.id)}" aria-pressed="${!selected && !group}">${ceramicArt(siteIllustration(site.sourcePayload?.subtype || site.type))}<span>Overview<small>${assets.length} equipment</small></span></button>${dock}</div></section>`;
}
document.addEventListener('error', event => {
  const image = event.target;
  if (!image?.dataset?.photoFallback) return;
  const fallback = image.dataset.photoFallback;
  image.alt = image.dataset.photoFallbackAlt;
  delete image.dataset.photoFallback;
  delete image.dataset.photoFallbackAlt;
  image.src = fallback;
}, true);
function ceramicSelectedAssets(site) {
  const selected = ceramicSelection.get(site.id);
  const assets = ceramicAssets(site);
  if (selected?.startsWith('group:')) return ceramicGroups(assets).find(group => 'group:' + group.type === selected)?.items || [];
  return assets.filter(asset => asset.id === selected);
}
function ceramicEquipmentReadings(site, equipment) {
  if (!equipment.length) return '';
  const grouped = equipment.length > 1;
  const label = grouped ? ceramicGroupLabel(ceramicGroupType(equipment[0])) : equipment[0].name;
  const solar = ceramicSolarPair(ceramicAssets(site));
  const channelsFor = asset => (asset.channels || []).filter(channel => channel.capability_type === 'sensor' && channel.enabled);
  const local = equipment.flatMap(channelsFor);
  const channels = local.length === 0 && equipment.length === 1 && equipment[0] === solar?.system ? channelsFor(solar.meter) : local;
  const key = grouped ? 'group:' + site.id + ':' + ceramicSelection.get(site.id) : 'asset:' + equipment[0].id;
  return `<section class="house-readings"><div class="sectionhead rec-section-heading"><h2>${esc(label)} readings</h2></div>${channels.length ? tPanel(channels, key) : '<p class="muted">No measurement channels are available for this equipment.</p>'}</section>`;
}
const ceramicSiteMeasurements = siteGraph;
function ceramicHouseMeasurements(site, assets) {
  const scopedSite = { ...site, assets };
  if (siteGridChannels(scopedSite).length) return ceramicSiteMeasurements(scopedSite);
  const channels = assets.flatMap(asset => (asset.channels || []).filter(channel =>
    channel.capability_type === 'sensor' && channel.enabled && (channel.mongo_binding || channel.simulation_binding)));
  return channels.length
    ? `<p class="subtitle">Available equipment readings</p>${tPanel(channels, 'site:' + site.id)}`
    : ceramicSiteMeasurements(scopedSite);
}
function houseTodayScope(site) {
  const visible = new Set(ceramicAssets(site).map(asset => asset.id));
  const assets = (site.assets || []).filter(asset => asset.sourcePayload?.lifecycle_status !== 'retired');
  const ofType = (...types) => assets.filter(asset => types.includes(ceramicAssetType(asset)));
  const input = (asset, names, sign = 1) => {
    if (!asset || !visible.has(asset.id)) return null;
    const channels = (asset.channels || []).filter(channel =>
      channel.capability_type === 'sensor' && channel.enabled && (channel.mongo_binding || channel.simulation_binding));
    for (const name of names) {
      const candidates = channels.filter(channel =>
        [channel.collection?.parameter_type_id, channel.quantity, channel.name].includes(name)).flatMap(channel => {
        const unit = channel.mongo_binding?.value_unit || channel.canonical_unit || channel.unit;
        const mode = channel.value_semantics;
        const seconds = channel.sampling_interval_seconds;
        const energy = (unit === 'kWh' || unit === 'Wh') && (mode === 'interval' || mode === 'cumulative');
        const power = (unit === 'kW' || unit === 'W') && mode === 'instantaneous' && seconds > 0;
        return energy || power ? [{ id: channel.backendId, unit, mode, seconds, sign }] : [];
      });
      if (candidates.length === 1) return candidates[0];
    }
    return null;
  };
  // Each group must cover all its meters. Missing contributors must not be added as zero.
  const complete = channels => channels.length && channels.every(Boolean) ? channels : null;
  const meters = ofType('grid_meter');
  const mains = meters.filter(asset => asset.sourcePayload?.meter_role === 'main');
  const unspecified = meters.filter(asset => !asset.sourcePayload?.meter_role);
  const boundary = mains.length ? mains : unspecified.length === 1 ? unspecified : [];
  const gridImport = complete(boundary.map(asset => input(asset, ['energy_in_total', 'energy_in', 'active_power_import'])));
  const gridExport = complete(boundary.map(asset => input(asset, ['energy_out_total', 'energy_out', 'active_power_export'], -1)));
  const generators = ofType('pv_system', 'micro_wind_turbine');
  const solarPair = ceramicSolarPair(assets);
  const productionInputs = generators.map(asset =>
    input(asset, ['energy', 'energy_out', 'solar_generation', 'active_power_output', 'generation_power', 'active_power', 'power'])
    || (solarPair?.system === asset ? input(solarPair.meter, ['energy_in_total', 'active_power_import']) : null)
  );
  const production = complete(productionInputs);
  const batteries = ofType('battery');
  const storage = complete(batteries.flatMap(asset => [
    input(asset, ['energy_out', 'discharging_power', 'discharge_power', 'active_power_discharge']),
    input(asset, ['energy_in', 'charging_power', 'charge_power', 'active_power_charge'], -1),
  ]));
  const totals = ofType('non_shiftable_load').filter(asset => asset.sourcePayload?.coverage === 'site_total');
  const direct = totals.length === 1 && input(totals[0], ['energy', 'consumption', 'total_consumption', 'active_power', 'power']);
  const zeroExport = !gridExport && site.sourcePayload?.external_references?.some(ref =>
    ref.system === 'energaize-grid-export' && ref.identifier === 'assumed-zero');
  const unresolvedMeter = mains.length > 0 && unspecified.length > 0;
  const supportsBalance = gridImport && (gridExport || zeroExport) && !unresolvedMeter &&
    (!generators.length || production) && (!batteries.length || storage);
  const consumption = direct ? [direct]
    : supportsBalance ? [...gridImport, ...(gridExport || []), ...(production || []), ...(storage || [])] : null;
  return { timezone: site.sourcePayload?.timezone, metrics: { consumption, production, gridImport } };
}
siteGraph = function(site) {
  const equipment = ceramicSelectedAssets(site);
  const resident = person().role !== 'manager';
  const scorecard = energyIndicators('site', true, site);
  return `<div class="house-overview${resident ? ' house-overview--consumer' : ''}">
    ${resident ? `<div data-house-today="${esc(JSON.stringify(houseTodayScope(site)))}" data-house-today-site="${esc(site.id)}"></div>${scorecard}` : ''}
    ${ceramicSiteScene(site)}
    <div data-med-readings>${ceramicEquipmentReadings(site, equipment)}</div>
    ${resident ? '' : scorecard}
    <section class="house-readings" data-med-site-energy aria-label="Site energy"${equipment.length ? ' hidden' : ''}>
      <div class="sectionhead rec-section-heading"><h2 tabindex="-1">Site energy</h2></div>
      ${resident && !ceramicAssets(site).length ? '<p class="muted">Readings will appear here when a meter or other equipment is connected.</p>' : ceramicHouseMeasurements(site, ceramicAssets(site))}
    </section>
  </div>`;
};
overview = function() {
  const community = comm();
  return `<header class="community-identity rec-community-banner">
    <div class="rec-banner-image" aria-hidden="true"><img src="/assets/mediterranean/login-community.webp" alt="" width="1536" height="1024" decoding="async"></div>
    <div class="rec-banner-title"><h1>${esc(communityLabel(community))}</h1>${community.place ? `<p>${esc(community.place)}</p>` : ''}</div>
    <div class="identity-actions">${communityNotice()}${identityIcon('Edit community', 'edit-community-details')}</div>
  </header>
  <div class="energy-overview rec-overview">
    ${energyIndicators('community', true)}
    <section class="rec-overview-data" aria-labelledby="community-energy-title">
      <div class="sectionhead rec-section-heading">
        <h2 id="community-energy-title">Community energy</h2>
        <details class="configuration-notice community-energy-tools">
          <summary class="btn" aria-label="Measurement tools" title="Measurement tools">${icon('settings')}</summary>
          <div class="configuration-popover">
            ${button('Configure charts','chart-settings','chart')}
            <button type="button" class="btn" data-t-explore>${icon('search')} Browse stored measurements</button>
          </div>
        </details>
      </div>
      ${communityMeasurementViews()}
    </section>
  </div>`;
};
document.addEventListener('click', event => {
  const measurementMenu = event.target.closest('.community-energy-tools button')?.closest('details');
  if (measurementMenu) measurementMenu.open = false;
  const energyLink = event.target.closest('[data-med-site-energy-link]');
  if (energyLink) {
    const title = energyLink.closest('.house-overview').querySelector('[data-med-site-energy] h2');
    title.focus({preventScroll:true});
    title.scrollIntoView?.({block:'start',behavior:typeof matchMedia === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto'});
  }
  const vehicleChart = event.target.closest('[data-med-vehicle-chart]');
  if (vehicleChart) {
    const key = vehicleChart.dataset.medVehicleChart;
    if (ceramicVehicleCharts.has(key)) ceramicVehicleCharts.delete(key);
    else ceramicVehicleCharts.add(key);
    render();
    document.querySelector('[data-med-vehicle-chart]')?.focus({preventScroll:true});
  }
  const select = event.target.closest('[data-med-select]');
  if (select) {
    const owner = select.dataset.medOwner;
    const site = (person().role === 'manager' ? scoped() : availableSites()).find(s => s.id === owner);
    if (!site) return;
    const value = select.dataset.medSelect;
    if (value && !ceramicAssets(site).some(a => a.id === value) && !ceramicGroups(ceramicAssets(site)).some(g => 'group:' + g.type === value)) return;
    ceramicSelection.set(owner, select.dataset.medSelect);
    const overview = select.closest('.house-overview');
    select.closest('[data-med-site]').outerHTML = ceramicSiteScene(site);
    const equipment = ceramicSelectedAssets(site);
    const readings = overview.querySelector('[data-med-readings]');
    readings.innerHTML = ceramicEquipmentReadings(site, equipment);
    const panel = readings.querySelector('[data-telemetry-panel]');
    if (panel) tLoad(panel);
    overview.querySelector('[data-med-site-energy]').hidden = equipment.length > 0;
    const current = overview.querySelector('[data-med-site]');
    const nextFocus = [...current.querySelectorAll('[data-med-select]')].find(n => n.dataset.medSelect === value) || current.querySelector('.ceramic-inspector [data-asset], .ceramic-inspector [data-personal-asset]');
    nextFocus?.focus({ preventScroll: true });
    if (select.hasAttribute('data-med-from-image')) current.querySelector('.ceramic-inspector')?.scrollIntoView?.({block:'nearest', behavior:typeof matchMedia === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto'});
  }
});
const ceramicOriginalRender = render;
render = function() {
  ceramicOriginalRender();
  if (connection.loading || connection.error || !state.loggedIn) return;
  document.querySelectorAll('.topbar .brand-logo').forEach(img => { img.src = '/assets/logos/energaize-light.webp'; });
  const account = document.querySelector('.topbar .avatar-btn');
  if (account) { account.innerHTML = userChip(person()); account.setAttribute('aria-expanded', String(!!state.userOpen)); }
};

// Translate a vertical mouse wheel into horizontal browsing only while the strip
// can move. At either end normal page scrolling resumes; trackpads stay native.
document.addEventListener('wheel', event => {
  const strip = event.target.closest('.ceramic-equipment-dock, .ceramic-wiring-scroll');
  if (!strip || event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
  const max = strip.scrollWidth - strip.clientWidth;
  if (max <= 0 || event.deltaY < 0 && strip.scrollLeft <= 0 || event.deltaY > 0 && strip.scrollLeft >= max - 1) return;
  event.preventDefault();
  strip.scrollLeft = Math.max(0, Math.min(max, strip.scrollLeft + event.deltaY * (event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? strip.clientWidth : 1)));
}, { passive: false });

// A membership diagram uses containment, not a web of invented electrical wires.
const ceramicTopologyGroups = new Map();
function ceramicTopologyExport(title, rootKind, entries, wired = false) {
  const cols = 4, width = 1040, height = 250 + Math.ceil(entries.length / cols) * 160;
  const glyph = (kind, x, y, size) => productArt(kind).replace('<svg ', `<svg x="${x}" y="${y}" width="${size}" height="${size}" `);
  const rows = Math.ceil(entries.length / cols);
  const wires = wired && entries.length ? `<g class="ceramic-export-connections" fill="none" stroke="#7a9275" stroke-width="2"><path d="M35 180V${180 + (rows-1)*160}"/>${Array.from({length:rows},(_,row)=>{const end=150+(Math.min(cols,entries.length-row*cols)-1)*245;return `<path d="M35 ${180+row*160}H${Math.max(row===0?520:35,end)}"/>`;}).join('')}${entries.map((entry,i)=>`<path data-connection="${esc(entry.name)}" d="M${150+i%cols*245} ${180+Math.floor(i/cols)*160}v25"/>`).join('')}</g>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="publication-graph ceramic-export" viewBox="0 0 ${width} ${height}" aria-hidden="true"><title>${esc(title)} · equipment and membership</title><rect width="${width}" height="${height}" fill="#f4f1eb"/>${glyph(rootKind, 480, 16, 80)}<text x="520" y="126" text-anchor="middle" fill="#344a39" font-size="22" font-family="Arial">${esc(title)}</text><path d="M520 145V180" stroke="#a6b598" stroke-width="2"/><rect x="20" y="180" width="1000" height="${height-200}" rx="24" fill="#fcfaf6" stroke="#dddfd4"/>${wires}${entries.map((entry,i) => { const x = 150 + i % cols * 245, y = 205 + Math.floor(i / cols) * 160; return `<g><title>${esc(entry.name)}</title>${glyph(entry.kind, x-35,y,70)}<text x="${x}" y="${y+93}" text-anchor="middle" fill="#344a39" font-size="14" font-family="Arial">${esc(entry.name.length > 28 ? entry.name.slice(0,26)+'…' : entry.name)}</text><text x="${x}" y="${y+116}" text-anchor="middle" fill="#6c756d" font-size="11" font-family="Arial">${String(entry.detail || '').split(' · ').map((line,j) => `<tspan x="${x}" dy="${j ? 15 : 0}">${esc(line)}</tspan>`).join('')}</text></g>`; }).join('')}</svg>`;
}
communityTopology = function() {
  const sites = scoped();
  return graphToolbar('Community topology') + `<section class="ceramic-topology" aria-label="Community membership"><button class="ceramic-topology-root" data-page="overview">${ceramicArt('community')}<strong>${esc(communityLabel())}</strong><small>${sites.length} sites in this community</small></button><div class="ceramic-topology-stem"></div><div class="ceramic-topology-members">${sites.map(s => `<button class="ceramic-topology-node" data-site="${esc(s.id)}">${ceramicArt(siteIllustration(s.sourcePayload?.subtype || s.type))}<strong>${esc(s.name)}</strong><small>${ceramicAssets(s).length} equipment</small><span class="ceramic-topology-open">Explore site ${icon('right')}</span></button>`).join('') || '<p>No sites registered yet.</p>'}</div><p class="footnote">Community membership · select a site to explore its energy system.</p>${ceramicTopologyExport(comm().name, 'community', sites.map(s => ({name:s.name,kind:siteIllustration(s.sourcePayload?.subtype || s.type),detail:ceramicAssets(s).length+' equipment'})))}</section>`;
};
function ceramicSiteLimits(site) {
  const grid = site.sourcePayload?.grid_connection || {};
  const limits = [['Import', site.importLimit ?? grid.import_limit_kw], ['Export', site.exportLimit ?? grid.export_limit_kw]];
  if (limits.every(([, value]) => typeof value !== 'number')) return ['Site limits unconfirmed'];
  return limits.map(([label,value]) => `${label}: ${typeof value === 'number' ? '≤ ' + num(value) + ' kW' : 'not set'}`);
}
function ceramicEquipmentLimits(asset) {
  const data = { ...(asset.specification || {}), ...(asset.sourcePayload || {}) }, type = ceramicAssetType(asset);
  const first = (...keys) => keys.map(k => data[k]).find(v => typeof v === 'number' && Number.isFinite(v));
  const limit = (label, max, min) => `${label}: ${max === undefined ? 'not set' : min === undefined ? '≤ ' + num(max) + ' kW' : num(min) + '–' + num(max) + ' kW'}`;
  if (type === 'pv_system') return [limit('Generation', first('inverter_capacity_kw','max_power_kw','nominal_power_kw'))];
  if (type === 'battery') return [limit('Charge',first('max_charge_kw'),first('min_charge_kw')),limit('Discharge',first('max_discharge_kw'),first('min_discharge_kw'))];
  if (type === 'ev_charger') return [limit('Charge',first('max_charging_power_kw','max_charging_power'),first('min_charging_power_kw','min_charging_power')), ...(data.vehicle_to_grid_capable === true || first('max_discharging_power') !== undefined ? [limit('Discharge',first('max_discharging_power'),first('min_discharging_power'))] : [])];
  if (type === 'grid_meter') return [data.meter_role ? DomainForm.label(data.meter_role) + ' meter' : 'Grid measurement'];
  return [limit('Rated power',first('rated_power_kw','nominal_power_kw','max_power_kw'))];
}
function ceramicFlowDirection(asset) {
  const type = ceramicAssetType(asset);
  if (ceramicSolarMeter(asset)) return 'Solar production measurement';
  if (type === 'grid_meter' && asset.sourcePayload?.is_simulated) return 'Simulated grid measurement';
  return type === 'pv_system' ? '↑ Generation to site' : type === 'battery' ? '↕ Charge / discharge' : type === 'grid_meter' ? '↕ Grid measurement' : type === 'ev_charger' && asset.sourcePayload?.vehicle_to_grid_capable === true ? '↕ Charging / vehicle to grid' : '↓ Supply from site';
}
const ceramicPhases = ['L1', 'L2', 'L3'];
function ceramicChargerUnits(items) {
  const units = new Map();
  for (const asset of items) {
    const serial = asset.sourcePayload?.serial_number;
    const key = serial ? `serial:${serial}` : `asset:${asset.id}`;
    if (!units.has(key)) units.set(key, { name: serial || asset.name, items: [] });
    units.get(key).items.push(asset);
  }
  return [...units.values()].sort((a, b) => a.name.localeCompare(b.name));
}
function ceramicHasCommonBoard(group) {
  return !!group?.items.length && group.items.every(asset => asset.sourcePayload?.external_references?.some(ref =>
    ref.system === 'energaize-inventory-charging-board' && ref.identifier === 'common'));
}
function ceramicChargerPhases(asset) {
  const data = asset.sourcePayload || {};
  const connected = (data.phase_connection?.phases || []).map(phase => `L${phase.index}`);
  const outlets = (data.plugs || []).flatMap(plug => plug.phases || []);
  const physical = ceramicPhases.filter(phase => (connected.length ? connected : outlets).includes(phase));
  if (physical.length) return { asset, phases: physical, reference: false };
  const ref = data.external_references?.find(ref => ref.system === 'energaize-inventory-phase-reference');
  const phases = ceramicPhases.filter(phase => ref?.identifier.split('+').includes(phase));
  return { asset, phases, reference: phases.length > 0 };
}
function ceramicTopologySplitter(branch, branchCount, count) {
  const origin = (branch + 0.5) * 1000 / branchCount;
  const children = Array.from({length: count}, (_, index) => (index + 0.5) * 1000 / count);
  const start = Math.min(origin, children[0]), end = Math.max(origin, children[children.length - 1]);
  const feeders = children.map(x => `M${x} 18v18`).join(' ');
  return `<svg class="ceramic-branch-split" viewBox="0 0 1000 36" preserveAspectRatio="none" aria-hidden="true"><path d="M${origin} 0v18 M${start} 18H${end} ${feeders}"/></svg>`;
}
function ceramicPhaseDevice({asset, phases, reference}) {
  const label = asset.name.replace(/^(?:Carregador|Charger)\s*·\s*/i, '');
  return `<button type="button" class="ceramic-phase-charger" ${ceramicEquipmentLink(asset)} aria-label="Open ${esc(asset.name)}" title="${esc(asset.name)}${reference ? ' · reference assignment' : ''}">${ceramicArt(ceramicAssetIcon(asset))}<span>${esc(label)}</span>${phases.length > 1 ? `<small>${esc(phases.join(' + '))}</small>` : ''}</button>`;
}
function ceramicPhaseDiagram(connections, branch, branchCount) {
  const sorted = [...connections].sort((a, b) => a.asset.name.localeCompare(b.asset.name));
  const columns = ceramicPhases.map(phase => {
    const items = sorted.filter(c => c.phases.length === 1 && c.phases[0] === phase);
    const rows = Array.from({length: Math.ceil(items.length / 4)}, (_, i) => items.slice(i * 4, (i + 1) * 4));
    return `<section class="ceramic-phase-column" data-charger-phase="${phase}" aria-label="${phase}"><h3>${phase}</h3>
      ${rows.length ? `<div class="ceramic-phase-leaves" style="--phase-rows:${rows.length}">${rows.map(row => `<div class="ceramic-phase-leaf-row" style="--phase-leaves:${row.length}">${row.map(ceramicPhaseDevice).join('')}</div>`).join('')}</div>` : '<small class="ceramic-phase-empty">No assigned chargers</small>'}
    </section>`;
  }).join('');
  const extra = (kind, title, items) => items.length ? `<section class="ceramic-phase-extra" data-charger-phase="${kind}"><h3>${title}</h3><div>${items.map(ceramicPhaseDevice).join('')}</div></section>` : '';
  return `<section class="ceramic-phase-diagram" aria-label="EV charger phase connections">
    ${ceramicTopologySplitter(branch, branchCount, ceramicPhases.length)}
    <div class="ceramic-phase-tree">${columns}</div>
    ${extra('multi', 'Multi-phase connection', sorted.filter(c => c.phases.length > 1))}
    ${extra('unknown', 'Phase unconfirmed', sorted.filter(c => !c.phases.length))}
  </section>`;
}
function ceramicBoardDiagram(items, branch, branchCount) {
  const chargers = ceramicChargerUnits(items);
  return `<section class="ceramic-board-diagram" aria-label="Common charging board">
    ${ceramicTopologySplitter(branch, branchCount, chargers.length)}
    <div class="ceramic-board-rail" style="--charger-count:${chargers.length}">
      ${chargers.map(({name, items}) => {
        const first = items[0];
        const model = first.sourcePayload?.model_name;
        const outlets = [...items].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        const phaseLabels = outlets.map(asset => {
          const {phases, reference} = ceramicChargerPhases(asset);
          return phases.length ? `${phases.join(' + ')}${reference ? ' · reference' : ''}` : 'Phases unconfirmed';
        });
        const sharedLabel = phaseLabels.every(label => label === phaseLabels[0]) ? phaseLabels[0] : null;
        return `<div class="ceramic-board-charger" data-board-charger="${esc(name)}">${ceramicArt(ceramicAssetIcon(first))}<strong>${esc(name)}</strong>${model ? `<small>${esc(model)}</small>` : ''}${sharedLabel ? `<small class="ceramic-board-phase">${esc(sharedLabel)}</small>` : ''}<div class="ceramic-board-outlets">
          ${outlets.map((asset, index) => {
            const plug = asset.sourcePayload?.plugs?.[0]?.id;
            const label = outlets.length > 1 && plug ? `Connector ${plug}` : 'Open equipment';
            return `<button type="button" ${ceramicEquipmentLink(asset)} aria-label="Open ${esc(name)} · ${esc(label)}"><span>${esc(label)}</span>${sharedLabel ? '' : `<small>${esc(phaseLabels[index])}</small>`}</button>`;
          }).join('')}
        </div></div>`;
      }).join('')}
    </div></section>`;
}
siteTopology = function() {
  const site = chosen(), assets = ceramicAssets(site), groups = ceramicGroups(assets);
  const selected = groups.find(g => g.type === ceramicTopologyGroups.get(site.id));
  const gridLimits = ceramicSiteLimits(site);
  const evGroup = groups.find(g => g.type === 'ev_charger');
  const connections = evGroup?.items.map(ceramicChargerPhases) || [];
  const commonBoard = ceramicHasCommonBoard(evGroup);
  const canShowPhases = !commonBoard && connections.some(c => c.phases.length);
  const showPhases = selected === evGroup && canShowPhases;
  const showBoard = selected === evGroup && commonBoard;
  const gridMeters = groups.find(g => g.type === 'grid_meter')?.items || [];
  const simulatedMeter = gridMeters.length === 1 && gridMeters[0].sourcePayload?.is_simulated ? gridMeters[0] : null;
  const phaseType = site.sourcePayload?.grid_connection?.phase_type;
  const solar = ceramicSolarPair(assets);
  const exportEquipment = groups.flatMap(group => group.items.map(asset => {
    const details = ceramicEquipmentLimits(asset);
    if (asset === solar?.system) details.push(`Production sensor: ${solar.meter.name}`);
    return {name:asset.name,kind:ceramicAssetIcon(asset),detail:details.join(' · ')};
  }));
  const branches = groups.map(g => {
    const single = g.items.length === 1, target = single ? g.items[0].backendId || g.items[0].id : 'group:' + g.type;
    const name = single && g.items[0] !== solar?.system ? g.items[0].name : ceramicGroupLabel(g.type);
    const showByPhase = g === evGroup && canShowPhases;
    const groupBoard = g === evGroup && commonBoard;
    const groupLabel = groupBoard ? 'charging board' : showByPhase ? 'phases' : g.type === 'pv_system' ? 'solar' : 'devices';
    const openLabel = `${selected === g ? 'Hide' : 'View'} ${groupLabel}`;
    const limits = single ? ceramicEquipmentLimits(g.items[0]) : groupBoard ? ['Shared charging board'] : [];
    return `<button class="ceramic-topology-node ${selected === g ? 'is-selected' : ''}" data-connection-from="${esc(site.id)}" data-connection-to="${esc(target)}" ${single ? ceramicEquipmentLink(g.items[0]) : `data-med-topology-group="${esc(g.type)}" aria-expanded="${selected === g}"`}><span class="ceramic-connection-context">${esc(site.name)} connection to </span><span class="ceramic-flow-label">${esc(single ? ceramicFlowDirection(g.items[0]) : ceramicGroupCount(g))}</span><span class="ceramic-connection-port" aria-hidden="true"></span>${ceramicArt(ceramicAssetIcon(g.items[0]))}<strong>${esc(name)}</strong><span class="ceramic-connection-limits">${limits.map(value => `<small>${esc(value)}</small>`).join('')}</span>${single ? '' : `<span class="ceramic-topology-open">${openLabel} ${icon('right')}</span>`}</button>`;
  }).join('');
  return graphToolbar('Energy topology') + `<section class="ceramic-topology ceramic-flow-topology" data-med-topology="${esc(site.id)}" aria-label="Site equipment topology">
    <div class="ceramic-wiring-scroll" tabindex="0" role="group" aria-label="Site connections. Scroll horizontally to explore all equipment."><div class="ceramic-wiring-canvas${showPhases ? ' has-phase-diagram' : ''}" style="--branch-count:${Math.max(1,groups.length)}">
      <div class="ceramic-topology-supply"><button data-action="grid-info">${ceramicArt('network')}<span>Utility grid</span>${simulatedMeter ? `<small>${esc(simulatedMeter.name)} · simulated</small>` : ''}</button><div class="ceramic-grid-link"><svg class="ceramic-grid-wire" viewBox="0 0 150 20" aria-hidden="true"><path d="M2 10H148M9 4l-7 6 7 6M141 4l7 6-7 6"/></svg>${phaseType === 'three_phase' ? '<small>Three-phase connection</small>' : ''}${gridLimits.map(value => `<small>${esc(value)}</small>`).join('')}</div><button class="ceramic-topology-root" data-action="site-overview">${ceramicArt(siteIllustration(site.sourcePayload?.subtype || site.type))}<strong>${esc(site.name)}</strong><small>${assets.length} equipment · site connection</small></button></div>
      ${groups.length ? `<div class="ceramic-topology-stem" aria-hidden="true"></div><div class="ceramic-flow-bus"><span>Site distribution</span></div><div class="ceramic-topology-members ceramic-wired-members">${branches}</div>` : '<p class="empty">No equipment registered yet.</p>'}
      ${showPhases ? ceramicPhaseDiagram(connections, groups.indexOf(evGroup), groups.length) : ''}
      ${showBoard ? ceramicBoardDiagram(evGroup.items, groups.indexOf(evGroup), groups.length) : ''}
    </div></div>
    ${selected && !showPhases && !showBoard ? `<div class="ceramic-topology-devices"><h3>${esc(ceramicGroupLabel(selected.type))}</h3>${ceramicGroupDevices(selected, a => `<button ${ceramicEquipmentLink(a)}><span><strong>${esc(a.name)}</strong><small>${esc(ceramicFlowDirection(a))}</small><small>${esc(ceramicEquipmentLimits(a).join(' · '))}</small></span>${icon('right')}</button>`)}</div>` : ''}
    ${ceramicTopologyExport(site.name,siteIllustration(site.sourcePayload?.subtype || site.type),[{name:'Grid connection',kind:'network',detail:gridLimits.join(' · ')},...exportEquipment],true)}</section>`;
};
document.addEventListener('click', event => {
  const button = event.target.closest('[data-med-topology-group]');
  if (!button) return;
  const owner = button.closest('[data-med-topology]')?.dataset.medTopology;
  if (owner !== chosen()?.id || !ceramicGroups(ceramicAssets(chosen())).some(g => g.type === button.dataset.medTopologyGroup)) return;
  const type = button.dataset.medTopologyGroup;
  const scrollLeft = button.closest('.ceramic-wiring-scroll')?.scrollLeft || 0;
  ceramicTopologyGroups.set(owner, ceramicTopologyGroups.get(owner) === type ? null : type);
  render();
  const next = [...document.querySelectorAll('[data-med-topology-group]')].find(b => b.dataset.medTopologyGroup === type);
  const strip = next?.closest('.ceramic-wiring-scroll');
  if (strip) strip.scrollLeft = scrollLeft;
  next?.focus({preventScroll:true});
});
const ceramicLegacyExport = exportTopology;
const ceramicExportSheets = new Map();
exportTopology = async function() {
  const original = document.querySelector('.ceramic-export');
  if (!original) return ceramicLegacyExport();
  const svg = original.cloneNode(true);
  try {
    for (const img of svg.querySelectorAll('image')) {
      const url = img.getAttribute('href');
      if (!ceramicExportSheets.has(url)) {
        const response = await fetch(url);
        if (!response.ok) throw new Error('Artwork could not be loaded');
        const blob = await response.blob();
        const data = await new Promise((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); });
        ceramicExportSheets.set(url,data);
      }
      img.setAttribute('href',ceramicExportSheets.get(url));
    }
    svg.removeAttribute('class'); svg.removeAttribute('aria-hidden');
    svg.querySelectorAll('svg').forEach(node => node.setAttribute('overflow','hidden'));
    const box = svg.getAttribute('viewBox').split(' '); svg.setAttribute('width',box[2]); svg.setAttribute('height',box[3]);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
    const link = document.createElement('a'); link.href = url; link.download = 'energy-topology.svg'; link.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
  } catch { toast('The topology could not be exported. Please try again.'); }
};

// Equipment is the home for the navigable topology; the list is an equal alternative.
function personalEquipmentLanding(site) {
  const assets = availableAssets().filter(a => a.asset_type !== 'ev' && (!site || a.site_id === site.id));
  const view = state.ceramicEquipmentView || 'topology';
  const toolbar = site && assets.length ? `<div class="site-equipment-toolbar">${equipmentViewSwitch(view, 'data-med-equipment-view', 'Equipment views')}</div>` : '';
  const content = site && assets.length && view === 'topology' ? siteTopology() : personalAssetsTable(assets);
  return personalTitle('Equipment', site ? esc(site.name) : 'Your equipment') + toolbar + content;
}
function ceramicVehicleChartToggle(key) {
  const open = ceramicVehicleCharts.has(key);
  return `<button type="button" class="ceramic-chart-toggle" data-med-vehicle-chart="${esc(key)}" aria-expanded="${open}"><span>${icon('chart')}<strong>Battery &amp; charging</strong><small>Measurements, history and comparisons</small></span><span>${open ? 'Hide charts' : 'Show charts'} ${icon(open ? 'up' : 'down')}</span></button>`;
}
const ceramicPersonalOverview = personalSiteView;
personalSiteView = function() {
  state.personalSiteTab = 'overview';
  return ceramicPersonalOverview().replace(/<nav class="tabs" aria-label="Site views">[\s\S]*?<\/nav>/,'');
};
personalAssetsTable = function(assets) {
  return `<div class="ceramic-equipment-list" aria-label="Equipment list">${assets.map(a=>`<button class="ceramic-equipment-row" data-personal-asset="${esc(a.id)}">${ceramicArt(ceramicAssetIcon(a))}<span><strong>${esc(a.name)}</strong><small>${esc(DomainForm.label(a.asset_type))}</small></span><span class="ceramic-row-spec">${esc(ceramicSpecs(a).map(([k,v])=>k+': '+v).slice(0,2).join(' · ')||peopleCatalog().sites.find(s=>s.id===a.site_id)?.name||'')}</span>${icon('right')}</button>`).join('')||'<p class="empty">No equipment associated with this site.</p>'}</div>`;
};
function ceramicGarage(list, manager = false) {
  return `<section class="ceramic-garage" aria-label="Vehicle garage">${list.map((a,i)=>`<button class="ceramic-parking-bay" ${manager?'data-open-vehicle':'data-personal-asset'}="${esc(a.id)}"><span class="ceramic-bay-number">${String(i+1).padStart(2,'0')}</span><span class="ceramic-garage-arch"><img src="/assets/mediterranean/ev-front-v2.webp" alt="" width="420" height="420"></span><span class="ceramic-car-label"><strong>${esc(a.name)}</strong><small>${a.capacity==null?'Capacity not recorded':esc(num(a.capacity))+' kWh'} · ${esc(DomainForm.label(P.assetRelation(person(),a.id)?.ownership_type||'Electric vehicle'))}</small><span>Explore vehicle ${icon('right')}</span></span></button>`).join('')||'<div class="empty">No vehicles associated with your account.</div>'}</section>`;
}
myVehicles = function() { return personalTitle('My vehicles','Your garage. Energy, charging and plans for every journey.') + ceramicGarage(availableAssets().filter(a=>a.asset_type==='ev')); };
vehicles = function() {
  if(state.vehicleDetail && ownedCommunityVehicles().some(a=>a.id===state.vehicleDetail)) return vehicleView(state.vehicleDetail);
  return title('Electric vehicles','The community garage.',button('Add vehicle','add-vehicle','plus')) + ceramicGarage(ownedCommunityVehicles(),true);
};
function ceramicVehicleEvents(id) {
  return (connection.raw.events||[]).filter(e=>(e.asset_id===id||e.type_specific_data?.vehicle_id===id)&&sessionVisible(e));
}
function ceramicCanControl(id) { return person().role==='manager'||connection.permissions.get(permissionKey('asset',id,'control'))===true; }
function ceramicVehicleSessions(a) {
  const events=ceramicVehicleEvents(a.id).slice().sort((a,b)=>new Date(b.starts_at)-new Date(a.starts_at));
  return `<section class="ceramic-vehicle-sessions"><div class="sectionhead"><div><h2>Flexibility sessions</h2><p class="subtitle">Charging requests and observed sessions linked to ${esc(a.name)}.</p></div></div>${events.map(e=>`<article class="ceramic-session-row">${ceramicArt('charger')}<div><h3>${esc(e.title||'Charging session')}</h3><p>${esc(equipmentRecord(e.asset_id)?.data.name||a.name)} · ${esc(DomainForm.label(e.mode||'Observed'))}</p><p>${esc(new Date(e.starts_at).toLocaleString('en-GB'))} — ${esc(new Date(e.ends_at).toLocaleString('en-GB'))}</p><small>${esc(flexRequirement(e))}</small></div>${e.asset_id!==a.id&&e.mode!=='forecast'&&ceramicCanControl(e.asset_id)?`<button class="btn" data-edit-session="${esc(e.event_id)}">Edit request</button>`:'<span class="muted">Observed data</span>'}</article>`).join('')||'<div class="ceramic-vehicle-empty"><h3>No sessions yet</h3><p>Plan a charging window on an available charger. Requests for this vehicle will appear here.</p></div>'}<p class="footnote">Requests describe availability and needs; they do not confirm a live charging connection. Times shown in ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}.</p></section>`;
}
vehicleView = function(id) {
  const source=(person().role==='manager'?ownedCommunityVehicles():availableAssets().filter(a=>a.asset_type==='ev')).find(a=>a.id===id);
  if(!source) return myVehicles();
  const a=completeVehicle(source), tab=state.vehicleTab||'overview';state.equipment=id;
  if(person().role!=='manager')state.personalPage='vehicles';
  const manage=person().role==='manager'||connection.permissions.get(permissionKey('asset',id,'manage'))===true;
  const canPlan=ceramicCanControl(id)&&sessionAssets().some(a=>a.asset_type==='ev_charger'&&ceramicCanControl(a.id));
  return `<div class="ceramic-vehicle-detail"><div class="equipment-breadcrumb"><button data-vehicle-back>My vehicles</button>${icon('right')}<span>${esc(a.name)}</span></div><header class="ceramic-vehicle-heading"><div><span class="ceramic-kicker">YOUR ELECTRIC VEHICLE</span><h1>${esc(a.name)}</h1></div><div class="actions">${canPlan?`<button class="btn primary" data-med-vehicle-plan="${esc(id)}">${icon('calendar')} Plan charging</button>`:''}${manage?button('Vehicle settings','edit-equipment','gear'):''}</div></header><nav class="tabs" aria-label="Vehicle sections">${[['overview','Overview'],['channels','Channels'],['sessions','Flexibility sessions']].map(([key,label])=>`<button data-med-vehicle-tab="${key}" class="${tab===key?'active':''}">${label}</button>`).join('')}</nav>${tab==='channels'?`<section><div class="sectionhead"><h2>Channels</h2>${manage?'<button class="btn" data-new-channel>Add channel</button>':''}</div>${channelTable(a)}</section>`:tab==='sessions'?ceramicVehicleSessions(a):`<section class="ceramic-vehicle-overview"><div class="ceramic-vehicle-portrait"><img src="/assets/mediterranean/ev-front-v2.webp" width="420" height="420" alt="Electric vehicle illustration"></div><div><span class="ceramic-kicker">AT A GLANCE</span><h2>Ready for your next journey.</h2>${ceramicFacts([...ceramicSpecs(a),['Linked sessions',String(ceramicVehicleEvents(id).length)]])}<p class="muted">Live charging state appears when observations are available.</p></div></section>${ceramicVehicleChartToggle('vehicle:'+id)}${ceramicVehicleCharts.has('vehicle:'+id)?tPanel(a.channels.filter(c=>c.capability_type==='sensor'),'vehicle:'+id):''}`}</div>`;
};
document.addEventListener('click',event=>{
  const view=event.target.closest('[data-med-equipment-view]');
  if(view){state.ceramicEquipmentView=view.dataset.medEquipmentView;render();}
  const tab=event.target.closest('[data-med-vehicle-tab]');
  if(tab){state.vehicleTab=tab.dataset.medVehicleTab;render();document.querySelector(`[data-med-vehicle-tab="${state.vehicleTab}"]`)?.focus({preventScroll:true});}
  const plan=event.target.closest('[data-med-vehicle-plan]');
  if(plan){const id=plan.dataset.medVehiclePlan;const ev=sessionAssets().find(a=>a.id===id&&a.asset_type==='ev');const charger=sessionAssets().find(a=>a.asset_type==='ev_charger'&&ceramicCanControl(a.id));if(ev&&charger&&ceramicCanControl(id))editSession(null,charger.id,id).catch(e=>toast(e.message));}
});
document.addEventListener('click',event=>{if(event.target.closest('[data-open-vehicle],[data-personal-asset]'))state.vehicleTab='overview';},true);
