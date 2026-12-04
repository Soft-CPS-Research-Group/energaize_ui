import { useId, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Check, FlaskConical, LockKeyhole } from 'lucide-react';

type Channels = {
  modeTag: string;
  powerTag: string;
  maxCharge: number | null;
  maxDischarge: number | null;
};

const powerFormat = new Intl.NumberFormat('en-GB', { maximumSignificantDigits: 12 });

export function BatteryControlPanel({ channels }: { channels: Channels }) {
  const id = useId();
  const [manual, setManual] = useState(false);
  const [direction, setDirection] = useState<'charge' | 'discharge'>('charge');
  const [amount, setAmount] = useState('');
  const [result, setResult] = useState('');

  const maximum = direction === 'charge' ? channels.maxCharge : channels.maxDischarge;
  const hasLimit = maximum !== null && Number.isFinite(maximum) && maximum > 0;
  const power = Number(amount);
  const valid = hasLimit && Number.isFinite(power) && power > 0 && power <= maximum;
  const invalid = manual && amount !== '' && hasLimit && !valid;

  function changeMode(enabled: boolean) {
    setManual(enabled);
    setAmount('');
    setResult(`Manual mode ${enabled ? 'on' : 'off'} · Tag ${channels.modeTag}`);
  }

  return <section className="battery-control" lang="en" aria-labelledby={id + '-title'}>
    <header className="battery-control-header">
      <div>
        <h2 id={id + '-title'}>Battery control</h2>
        <p>Test manual mode and power setpoints without sending commands to the battery.</p>
      </div>
      <span className="battery-simulation-label"><FlaskConical size={15} aria-hidden="true"/> Simulation only</span>
    </header>

    <div className="battery-console">
      <div className="battery-controls">
        <section className="battery-manual">
          <h3>Manual mode</h3>
          <p className="battery-channel">Tag <code>{channels.modeTag}</code></p>
          <label className="battery-switch">
            <input type="checkbox" role="switch" aria-label="Simulated manual mode" checked={manual}
              onChange={event => changeMode(event.target.checked)}/>
            <span className="battery-switch-track" aria-hidden="true"><span/></span>
            <strong>{manual ? 'On' : 'Off'}</strong>
          </label>
          <p>{manual ? 'Power setpoint testing is enabled.' : 'Switch on to test a power setpoint.'}</p>
        </section>

        <form className="battery-power" aria-label="Power setpoint" onSubmit={event => {
          event.preventDefault();
          if (manual && valid) {
            setResult(`${direction === 'charge' ? 'Charge' : 'Discharge'} · ${powerFormat.format(power)} kW · Tag ${channels.powerTag}`);
          }
        }}>
          <h3>Power setpoint</h3>
          <p className="battery-channel">Tag <code>{channels.powerTag}</code></p>
          <fieldset className="battery-setpoint" disabled={!manual} aria-label="Setpoint parameters">
            <fieldset className="battery-direction-field">
              <legend>Direction</legend>
              <div className="battery-directions">
                <label>
                  <input type="radio" name="direction" checked={direction === 'charge'} onChange={() => setDirection('charge')}/>
                  <span><ArrowDownLeft size={16} aria-hidden="true"/>Charge</span>
                </label>
                <label>
                  <input type="radio" name="direction" checked={direction === 'discharge'} onChange={() => setDirection('discharge')}/>
                  <span><ArrowUpRight size={16} aria-hidden="true"/>Discharge</span>
                </label>
              </div>
            </fieldset>
            <div className="battery-amount-field">
              <label htmlFor={id + '-power'}>Power</label>
              <div className="battery-power-input">
                <input id={id + '-power'} type="number" step="any" min="0" max={hasLimit ? maximum : undefined}
                  placeholder="0" value={amount} aria-label="Power (kW)" aria-describedby={id + '-limit'} aria-invalid={invalid}
                  onChange={event => setAmount(event.target.value)}/>
                <span aria-hidden="true">kW</span>
              </div>
            </div>
            <p id={id + '-limit'} className="battery-limit">
              {!hasLimit ? `No equipment limit available for ${direction}.` : invalid
                ? `Enter a power greater than zero and up to ${powerFormat.format(maximum)} kW.`
                : `Maximum ${direction} power: ${powerFormat.format(maximum)} kW`}
            </p>
            <button type="submit" className="btn primary" disabled={!manual || !valid}>Test setpoint</button>
          </fieldset>
        </form>
      </div>
      <div className="battery-result">
        <strong>Last simulation</strong>
        <output aria-live="polite">
          {result ? <><Check size={16} aria-hidden="true"/>{result}</> : 'No test run yet.'}
        </output>
      </div>
    </div>

    <p className="battery-live-note"><LockKeyhole size={15} aria-hidden="true"/>
      Live control requires a connection to Percepta and confirmation of manual mode from the battery.</p>
  </section>;
}
