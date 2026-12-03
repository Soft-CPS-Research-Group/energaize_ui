import { ERMESINDE_DEMO_PATH } from '../../config/communityConsolePaths';
import type { MeasurementPoint } from './measurementData';

const artPath = '/assets/mediterranean/';

export const demoSites = [
  { id: 'station', name: 'Estação de Ermesinde', type: 'Railway station', load: 36, solar: 54, image: artPath + 'ermesinde-station.webp',
    equipment: [['Station grid meter', 'Grid meter', '160 kVA'], ['Platform canopy', 'Solar PV', '65 kWp'],
      ['Station battery', 'Battery', '120 kWh'], ['Staff charging', 'EV charger', '2 × 22 kW']] },
  { id: 'garden-house', name: 'Casa do Jardim', type: 'Home', load: 2.8, solar: 4.8, image: artPath + 'house-solar.webp',
    equipment: [['House meter', 'Grid meter', '6.9 kVA'], ['Rooftop panels', 'Solar PV', '5.2 kWp']] },
  { id: 'cedar-house', name: 'Casa do Cedro', type: 'Home', load: 2.1, solar: 3.6, image: artPath + 'house-solar-battery.webp',
    equipment: [['House meter', 'Grid meter', '6.9 kVA'], ['Rooftop panels', 'Solar PV', '4.5 kWp'], ['Home battery', 'Battery', '10 kWh']] },
  { id: 'station-square', name: 'Escritórios do Largo', type: 'Office', load: 13, solar: 5, image: artPath + 'building-solar-battery-charger.webp',
    equipment: [['Office meter', 'Grid meter', '41.4 kVA'], ['Rooftop panels', 'Solar PV', '9.6 kWp']] },
  { id: 'rail-office', name: 'Escritórios da Linha', type: 'Office', load: 10, solar: 0, image: artPath + 'office-charging-hq.webp',
    equipment: [['Office meter', 'Grid meter', '34.5 kVA'], ['Pool vehicles charging', 'EV charger', '2 × 11 kW']] },
] as const;
export type DemoSite = (typeof demoSites)[number];

export const ermesindeCommunity = {
  path: ERMESINDE_DEMO_PATH,
  title: demoSites[0].name,
  location: 'Ermesinde, Valongo',
  thumbnail: artPath + 'ermesinde-station-preview.webp',
  siteCount: demoSites.length,
  equipmentCount: demoSites.reduce((count, site) => count + site.equipment.length, 0),
};

const minute = 60_000;
export const demoDay = 24 * 60 * minute;
const slot = 15 * minute;
export const demoEnd = Date.parse('2026-11-30T00:00:00Z');
const demoStart = demoEnd - 60 * demoDay;

export const demoEnergySeries = [
  { id: 'grid', title: 'Grid demand after sharing', unit: 'kWh', color: '#227771', expectedSeconds: 900 },
  { id: 'solar', title: 'Solar production', unit: 'kWh', color: '#a57021', expectedSeconds: 900 },
  { id: 'shared', title: 'Energy shared locally', unit: 'kWh', color: '#486fa1', expectedSeconds: 900 },
] as const;
export const demoPriceSeries = [
  { id: 'price', title: 'Example electricity price', unit: '€/kWh', color: '#437c70', expectedSeconds: 900, curve: 'stepAfter' },
] as const;

function demoIntervals(start: number, end: number, site?: DemoSite) {
  const members = site ? [site] : demoSites;
  const intervals = [];
  for (let at = Math.max(demoStart, Math.ceil(start / slot) * slot); at < Math.min(end, demoEnd); at += slot) {
    const day = Math.floor(at / demoDay);
    const hour = (at % demoDay) / (60 * minute);
    const sun = Math.max(0, Math.sin(Math.PI * (hour - 7.5) / 10));
    const daylight = hour >= 7.5 && hour <= 17.5 ? sun * (0.74 + 0.22 * Math.sin(day * 1.45)) : 0;
    const price = 0.09 + 0.045 * Math.pow(Math.sin((hour + 1) * Math.PI / 24), 2) + (hour >= 17 && hour < 22 ? 0.045 : 0);
    let imports = 0, surplus = 0, solar = 0;
    for (const member of members) {
      const home = member.type === 'Home';
      const daytime = hour >= 7 && hour < 19;
      const demand = (home ? 0.42 + (hour >= 17 && hour < 23 ? 0.48 : 0) : daytime ? 0.87 : 0.32)
        + 0.08 * Math.sin(hour * 1.3 + day + member.load);
      const use = member.load * demand / 4;
      const produced = member.solar * daylight / 4;
      solar += produced;
      imports += Math.max(0, use - produced);
      surplus += Math.max(0, produced - use);
    }
    const shared = Math.min(imports, surplus);
    intervals.push({ at, grid: imports - shared, solar, shared, price });
  }
  return intervals;
}

export function demoChartPoints(start: number, end: number, site: DemoSite | undefined, prices: boolean): MeasurementPoint[] {
  const channels = prices ? demoPriceSeries : site ? demoEnergySeries.slice(0, 2) : demoEnergySeries;
  return demoIntervals(start, end, site).flatMap(row => channels.map(channel => ({
    channelId: channel.id,
    id: channel.id + ':' + row.at,
    timestamp: new Date(row.at).toISOString(),
    value: row[channel.id],
  })));
}

export function demoScorecard(start: number, end: number, site?: DemoSite) {
  return demoIntervals(start, end, site).reduce((totals, row) => ({
    peak: Math.max(totals.peak, row.grid * 4),
    cost: totals.cost + row.grid * row.price,
    solar: totals.solar + row.solar,
    shared: totals.shared + row.shared,
  }), { peak: 0, cost: 0, solar: 0, shared: 0 });
}
