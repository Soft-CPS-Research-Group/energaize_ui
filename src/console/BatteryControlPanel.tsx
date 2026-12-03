import { useState } from 'react';
import { FlaskConical, LockKeyhole } from 'lucide-react';

type Channels = { modeTag: string; powerTag: string; maxCharge: number | null; maxDischarge: number | null };

const labels = {
  en: {
    title: 'Battery control', mode: 'Manual mode', power: 'Power setpoint', physical: 'Physical control',
    blocked: 'Field commissioning is pending. The battery’s manual mode has no confirmed readback.',
    rehearsal: 'Local rehearsal', scope: 'Changes apply only to this rehearsal. Closing the tab resets it.',
    activate: 'Activate control', deactivate: 'Deactivate control', on: 'Manual mode on', off: 'Manual mode off',
    direction: 'Direction', charge: 'Charge', discharge: 'Discharge', amount: 'Power (kW)',
    rated: 'Equipment maximum', unknown: 'Equipment maximum unavailable', test: 'Run test command',
    simulated: 'Simulated', tag: 'Tag', limit: 'Enter a positive power within the equipment maximum.',
  },
  pt: {
    title: 'Controlo da bateria', mode: 'Modo manual', power: 'Referência de potência', physical: 'Controlo físico',
    blocked: 'O ensaio em campo aguarda autorização. O modo manual da bateria ainda não tem confirmação de leitura.',
    rehearsal: 'Ensaio local', scope: 'As alterações aplicam-se apenas a este ensaio. Sair do separador reinicia-o.',
    activate: 'Ativar controlo', deactivate: 'Desativar controlo', on: 'Modo manual ativo', off: 'Modo manual inativo',
    direction: 'Sentido', charge: 'Carga', discharge: 'Descarga', amount: 'Potência (kW)',
    rated: 'Máximo do equipamento', unknown: 'Máximo do equipamento indisponível', test: 'Executar comando de teste',
    simulated: 'Simulado', tag: 'Tag', limit: 'Indica uma potência positiva dentro do máximo do equipamento.',
  },
};

export function BatteryControlPanel({channels, language}: {channels: Channels; language?: string | null}) {
  const pt = /^pt/i.test(language || '');
  const t = labels[pt ? 'pt' : 'en'];
  const [manual, setManual] = useState(false);
  const [direction, setDirection] = useState<'charge' | 'discharge'>('charge');
  const [amount, setAmount] = useState('');
  const [receipt, setReceipt] = useState('');
  const maximum = direction === 'charge' ? channels.maxCharge : channels.maxDischarge;
  const hasLimit = typeof maximum === 'number' && Number.isFinite(maximum) && maximum > 0;
  const value = Number(amount);
  const valid = hasLimit && Number.isFinite(value) && value > 0 && value <= maximum;
  const format = (n: number) => n.toLocaleString(pt ? 'pt-PT' : 'en-GB', {maximumSignificantDigits: 12});

  return <section className="battery-control equipment-specifications">
    <h2>{t.title}</h2>
    <dl className="equipment-facts">
      <div><dt>{t.mode}</dt><dd>{t.tag} <code>{channels.modeTag}</code></dd></div>
      <div><dt>{t.power}</dt><dd>{t.tag} <code>{channels.powerTag}</code> · kW</dd></div>
    </dl>
    <div className="battery-field-status"><LockKeyhole size={17} aria-hidden="true"/><div><strong>{t.physical}</strong><p>{t.blocked}</p></div></div>
    <section className="battery-rehearsal">
      <h3><FlaskConical size={18} aria-hidden="true"/>{t.rehearsal}</h3>
      <p>{t.scope}</p>
      <div className="battery-mode">
        <button type="button" className="btn" onClick={()=>{
          setManual(!manual);
          setReceipt(`${t.simulated} · ${t.tag} ${channels.modeTag} · ${manual ? t.off : t.on}`);
          setAmount('');
        }}>{manual ? t.deactivate : t.activate}</button>
        <span>{manual ? t.on : t.off}</span>
      </div>
      <form onSubmit={event=>{
        event.preventDefault();
        if (manual && valid) setReceipt(`${t.simulated} · ${t.tag} ${channels.powerTag} · ${t[direction]} · ${format(value)} kW`);
      }}>
        <fieldset disabled={!manual}>
          <div className="percepta-fields">
            <label>{t.direction}<select value={direction} onChange={event=>setDirection(event.target.value === 'charge' ? 'charge' : 'discharge')}>
              <option value="charge">{t.charge}</option><option value="discharge">{t.discharge}</option>
            </select></label>
            <label>{t.amount}<input type="number" step="any" min="0" max={hasLimit ? maximum : undefined} value={amount} onChange={event=>setAmount(event.target.value)}/></label>
          </div>
          <p>{hasLimit ? `${t.rated} · ${format(maximum)} kW` : t.unknown}</p>
          {amount !== '' && hasLimit && !valid && <p>{t.limit}</p>}
          <button type="submit" className="btn primary" disabled={!manual || !valid}>{t.test}</button>
        </fieldset>
      </form>
      <output aria-live="polite">{receipt}</output>
    </section>
  </section>;
}
