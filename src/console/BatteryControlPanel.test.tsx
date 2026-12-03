import {fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {BatteryControlPanel} from './BatteryControlPanel';

const channels = {modeTag: 'mode01', powerTag: 'power01', maxCharge: 4.8, maxDischarge: 2};
afterEach(() => vi.unstubAllGlobals());

it('rehearses mode and power independently without a network request', () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  render(<BatteryControlPanel channels={channels} language="pt-PT"/>);
  const run = screen.getByRole('button', {name:'Executar comando de teste'});
  expect(run).toBeDisabled();
  fireEvent.click(screen.getByRole('button', {name:'Ativar controlo'}));
  expect(screen.getByRole('status')).toHaveTextContent('Simulado · Tag mode01 · Modo manual ativo');
  fireEvent.change(screen.getByLabelText('Potência (kW)'), {target:{value:'4.8'}});
  fireEvent.click(run);
  expect(screen.getByRole('status')).toHaveTextContent(/Simulado · Tag power01 · Carga · 4,8 kW/);
  fireEvent.change(screen.getByLabelText('Sentido'), {target:{value:'discharge'}});
  expect(run).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Potência (kW)'), {target:{value:'2'}});
  fireEvent.click(run);
  expect(screen.getByRole('status')).toHaveTextContent('Tag power01 · Descarga · 2 kW');
  fireEvent.click(screen.getByRole('button', {name:'Desativar controlo'}));
  expect(run).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Tag mode01 · Modo manual inativo');
  expect(fetch).not.toHaveBeenCalled();
});

it('requires a known equipment limit and resets manual mode on equipment changes', () => {
  const {rerender} = render(<BatteryControlPanel key="a" channels={{...channels,maxCharge:null}}/>);
  fireEvent.click(screen.getByRole('button', {name:'Activate control'}));
  fireEvent.change(screen.getByLabelText('Power (kW)'), {target:{value:'1'}});
  expect(screen.getByRole('button', {name:'Run test command'})).toBeDisabled();
  rerender(<BatteryControlPanel key="b" channels={channels}/>);
  expect(screen.getByRole('button', {name:'Activate control'})).toBeEnabled();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});
