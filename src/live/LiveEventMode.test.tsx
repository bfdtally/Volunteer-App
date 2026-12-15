// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter,Route,Routes} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {LiveEventMode} from './LiveAdmin';

const {rpc} = vi.hoisted(() => ({rpc:vi.fn()}));
vi.mock('./Workspace', () => ({useWorkspace:() => ({organization:{id:'org'},profile:{id:'staff'}})}));
vi.mock('../lib/supabase', () => ({supabase:{
 rpc,
 from:() => ({select:() => ({eq:() => ({
  eq:() => ({single:async () => ({data:{name:'STEM Day'}})}),
  order:async () => ({data:[]}),
 })})}),
 channel:() => ({on:() => ({subscribe:() => ({})})}),
 removeChannel:vi.fn(),
}}));

afterEach(() => {
 cleanup();
 rpc.mockReset();
});

it.each(['with Enter','without Enter'])('records scanner input %s', async (suffix) => {
 rpc.mockResolvedValue({data:[{action:'checked_in',message:'Test Volunteer checked in.',occurred_at:new Date().toISOString()}]});
 render(<MemoryRouter initialEntries={['/app/events/stem/event-day']}><Routes>
  <Route path="/app/events/:eventId/event-day" element={<LiveEventMode/>}/>
 </Routes></MemoryRouter>);
 const input = await screen.findByRole('textbox',{name:'USB scanner input'});
 fireEvent.input(input,{target:{value:'0123456789ABCDEF01234567'}});
 if(suffix==='with Enter')fireEvent.submit(input.closest('form')!);
 await screen.findByText('Test Volunteer checked in.');
 await waitFor(() => expect(rpc).toHaveBeenCalledOnce());
 expect(rpc).toHaveBeenCalledWith('scan_event_credential',expect.objectContaining({
  event_id:'stem',secure_token:'0123456789ABCDEF01234567',scan_mode:'checkin',
 }));
});
