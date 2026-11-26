// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AnnualPolicySettings from './AnnualPolicySettings';

afterEach(() => vi.unstubAllGlobals());
const policy = { thresholdPercent: 65, bonusPercent: 10, suspensionRetentionPercent: 50 };
describe('annual policy settings', () => {
  it('saves configured percentages for a new group', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({policy,locked:false,year:2027}) }).mockResolvedValueOnce({ok:true,json:async()=>({success:true})});
    vi.stubGlobal('fetch',fetchMock);
    const refresh = vi.fn();
    render(<AnnualPolicySettings groupSlug="new-group" onSaved={refresh} />);
    await screen.findAllByText('Configurable · 2027');
    fireEvent.click(screen.getByRole('button', { name: /Reparto y cierre anual/ }));
    const input = await screen.findByLabelText('Cumplimiento para reparto');
    fireEvent.change(input,{target:{value:'80'}});
    fireEvent.click(screen.getByRole('button',{name:'Guardar reglas'}));
    await screen.findByText('Reglas guardadas');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({...policy,thresholdPercent:80});
    expect(refresh).toHaveBeenCalledOnce();
  });
  it('a 2027 group sets the performance-reward percentage with the other rules', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ policy: { ...policy, rewardPercent: 0 }, locked: false, year: 2027, supportsRewards: true }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', fetchMock);
    render(<AnnualPolicySettings groupSlug="g2027" />);
    await screen.findAllByText('Configurable · 2027');
    fireEvent.click(screen.getByRole('button', { name: /Reparto y cierre anual/ }));
    const reward = await screen.findByLabelText('Premios por buen desempeño');
    expect(reward).toHaveValue(0);
    expect(reward).toHaveAttribute('max', '50');
    fireEvent.change(reward, { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reglas' }));
    await screen.findByText('Reglas guardadas');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ ...policy, rewardPercent: 10 });
  });
  it('groups before 2027 do not offer performance rewards', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ policy, locked: false, year: 2026, supportsRewards: false }) }));
    render(<AnnualPolicySettings groupSlug="g2026" />);
    await screen.findAllByText('Configurable · 2026');
    fireEvent.click(screen.getByRole('button', { name: /Reparto y cierre anual/ }));
    await screen.findByLabelText('Cumplimiento para reparto');
    expect(screen.queryByLabelText('Premios por buen desempeño')).not.toBeInTheDocument();
  });
  it('discards unsaved changes, closes with Escape and restores page scrolling', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({policy,locked:false,year:2027})}));
    render(<AnnualPolicySettings groupSlug="new-group" />);
    await screen.findAllByText('Configurable · 2027');
    const trigger = screen.getByRole('button',{name:/Reparto y cierre anual/});
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.change(screen.getByLabelText('Cumplimiento para reparto'),{target:{value:'80'}});
    fireEvent.keyDown(document,{key:'Escape'});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body.style.overflow).not.toBe('hidden');
    fireEvent.click(trigger);
    expect(screen.getByLabelText('Cumplimiento para reparto')).toHaveValue(65);
  });
  it('shows the actual rules but prevents edits to an approved closeout', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({policy,locked:true,year:2026})}));
    render(<AnnualPolicySettings groupSlug="existing-group" />);
    await screen.findAllByText('Cierre aprobado · 2026');
    fireEvent.click(screen.getByRole('button', { name: /Reparto y cierre anual/ }));
    expect(await screen.findByLabelText('Cumplimiento para reparto')).toBeDisabled();
    expect(screen.getByText('Cierre aprobado')).toBeInTheDocument();
    expect(screen.queryByRole('button',{name:'Guardar reglas'})).not.toBeInTheDocument();
  });
  it('keeps errors visible and does not report a rejected edit as saved', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({policy,locked:false,year:2027})}).mockResolvedValueOnce({ok:false,json:async()=>({message:'El cierre ya fue aprobado'})}));
    const refresh=vi.fn();
    render(<AnnualPolicySettings groupSlug="group" onSaved={refresh} />);
    await screen.findAllByText('Configurable · 2027');
    fireEvent.click(screen.getByRole('button', { name: /Reparto y cierre anual/ }));
    fireEvent.click(await screen.findByRole('button',{name:'Guardar reglas'}));
    await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent('El cierre ya fue aprobado'));
    expect(refresh).not.toHaveBeenCalled();
  });
});
