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
    const input = await screen.findByLabelText('Cumplimiento sobre el interés atribuido');
    fireEvent.change(input,{target:{value:'80'}});
    fireEvent.click(screen.getByRole('button',{name:'Guardar reglas'}));
    await screen.findByText('Reglas guardadas');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({...policy,thresholdPercent:80});
    expect(refresh).toHaveBeenCalledOnce();
  });
  it('shows the actual rules but prevents edits to an active cycle', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({policy,locked:true,year:2026})}));
    render(<AnnualPolicySettings groupSlug="existing-group" />);
    expect(await screen.findByLabelText('Cumplimiento sobre el interés atribuido')).toBeDisabled();
    expect(screen.getByText('Fijadas para este ciclo')).toBeInTheDocument();
    expect(screen.queryByRole('button',{name:'Guardar reglas'})).not.toBeInTheDocument();
  });
  it('keeps errors visible and does not report a rejected edit as saved', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({policy,locked:false,year:2027})}).mockResolvedValueOnce({ok:false,json:async()=>({message:'El ciclo ya tiene actividad'})}));
    const refresh=vi.fn();
    render(<AnnualPolicySettings groupSlug="group" onSaved={refresh} />);
    fireEvent.click(await screen.findByRole('button',{name:'Guardar reglas'}));
    await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent('El ciclo ya tiene actividad'));
    expect(refresh).not.toHaveBeenCalled();
  });
});
