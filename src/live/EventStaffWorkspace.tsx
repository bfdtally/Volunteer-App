import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {Brand,Copyright} from '../components/UI';
import {ParticipantStation} from './ParticipantModule';
import {StemDayGuestWorkspace,StemDayQualtricsLink,StemDayWorkspaceNav,stemDayEventId} from './StemDayWorkspaces';
import {supabase} from '../lib/supabase';

export type StaffEvent = {event_id:string;name:string;role:'lead'|'check_in';event_date:string};
type RosterRow = {registration_id:string;first_name:string;last_name:string;position_id:string|null;position_name:string|null;checked_in:boolean;email:string|null};
type Position = {id:string;name:string};

export function StaffAccessForm({eventId,leadOnly=false}:{eventId:string;leadOnly?:boolean}) {
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  async function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    const {error}=await supabase!.rpc('manage_event_staff',{
      event_key:eventId,staff_email:String(form.get('email')),staff_role:String(form.get('role')),
    });
    setBusy(false);
    setNotice(error?.message ?? 'Event access updated.');
  }
  return <section className="panel">
    <h2>Event staff access</h2>
    <p>Assign a role using the email of a verified VolunteerHQ account. Share the event staff link with that person after saving.</p>
    <p><Link to={`/app/staff/${eventId}`}>Open event staff link</Link>{' '}
      <button className="button" onClick={async()=>{
        try {
          await navigator.clipboard.writeText(new URL(`/app/staff/${eventId}`,location.origin).href);
          setNotice('Event staff link copied.');
        } catch {
          setNotice('Open the event staff link and copy the address from your browser.');
        }
      }}>Copy link</button></p>
    <form onSubmit={save} className="form-grid">
      <label>Staff email<input name="email" type="email" required/></label>
      <label>Access<select name="role" defaultValue="check_in"><option value="check_in">Check-in staff</option>
        {!leadOnly&&<option value="lead">Event lead</option>}<option value="revoke">Remove access</option></select></label>
      <button className="button" disabled={busy}>Save event access</button>
    </form>
    <p aria-live="polite">{notice}</p>
  </section>;
}

export function EventStaffWorkspace({events,onSignOut}:{events:StaffEvent[];onSignOut:()=>void}) {
  const {pathname}=useLocation();
  const [,requested,workspace]=pathname.match(/^\/app\/staff\/([^/]+)(?:\/(volunteers|exhibitors|faculty|students))?\/?$/)??[];
  const event=requested?events.find(item=>item.event_id===requested):events.length===1?events[0]:undefined;
  return <><main className="workspace">
    <div className="page-head"><Brand/><button className="button" onClick={onSignOut}>Log out</button></div>
    {event?event.event_id===stemDayEventId&&event.role==='lead'&&workspace==='students'
      ?<ParticipantStation key={event.event_id} eventId={event.event_id} staff/>
      :event.event_id===stemDayEventId&&event.role==='lead'&&(workspace==='exhibitors'||workspace==='faculty')
      ?<StemDayGuestWorkspace key={workspace} eventId={event.event_id} workspace={workspace} staff/>
      :<EventStation key={event.event_id} event={event}/>:<section className="panel">
      <h1>{requested?'Event access unavailable':'Your event assignments'}</h1>
      {requested&&<p>Sign in with the account assigned to this event or contact the event organizer.</p>}
      {events.length>0&&<ul>{events.map(item=><li key={item.event_id}><Link to={`/app/staff/${item.event_id}`}>{item.name}</Link></li>)}</ul>}
    </section>}
  </main><Copyright/></>;
}

function EventStation({event}:{event:StaffEvent}) {
  const lead=event.role==='lead';
  const [rows,setRows]=useState<RosterRow[]>([]);
  const [positions,setPositions]=useState<Position[]>([]);
  const [query,setQuery]=useState('');
  const [mode,setMode]=useState('checkin');
  const [scan,setScan]=useState('');
  const [feedback,setFeedback]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const scanInput=useRef<HTMLInputElement>(null);
  const station=useRef(crypto.randomUUID());

  async function loadRoster(name:string) {
    if(!lead&&name.trim().length<2){setRows([]);return;}
    const {data,error}=await supabase!.rpc('staff_event_roster',{event_key:event.event_id,search_name:name});
    if(error){setRows([]);setError(error.message);return;}
    setRows(data??[]);
  }

  useEffect(()=>{
    if(!lead)return;
    void loadRoster('');
    void supabase!.rpc('staff_event_positions',{event_key:event.event_id})
      .then(({data,error})=>{if(error)setError(error.message);else setPositions(data??[]);});
    // Remounted when the event changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[lead]);

  async function attendance(registrationId?:string) {
    const raw=scan.trim();
    if(busy||(!registrationId&&!raw))return;
    setError('');
    setFeedback('');
    setBusy(true);
    let token=raw;
    try {
      const url=new URL(raw);
      const match=url.pathname.match(/^\/registration\/([^/]+)\/?$/i);
      if(match)token=decodeURIComponent(match[1]);
    } catch { /* Plain tokens are also valid scanner input. */ }
    const result=registrationId
      ? await supabase!.rpc('staff_manual_attendance',{event_key:event.event_id,registration_key:registrationId,scan_mode:mode,station:station.current})
      : await supabase!.rpc('scan_event_credential',{event_id:event.event_id,secure_token:token,scan_mode:mode,device_session:station.current});
    setScan('');
    if(result.error)setError(result.error.message);
    else {
      setFeedback(result.data?.[0]?.message??'No attendance result returned.');
      await loadRoster(query);
    }
    setBusy(false);
    if(!registrationId)scanInput.current?.focus();
  }

  async function assign(registrationId:string,positionId:string) {
    setBusy(true);
    setError('');
    const {error}=await supabase!.rpc('staff_assign_position',{
      event_key:event.event_id,registration_key:registrationId,position_key:positionId||null,
    });
    if(error)setError(error.message);
    else await loadRoster(query);
    setBusy(false);
  }

  return <>
    <header className="page-head"><div><h1>{event.name}</h1>
      <p>{lead?'Event lead':'Check-in staff'} · {new Date(event.event_date+'T12:00:00').toLocaleDateString()}</p></div>
      <StemDayQualtricsLink eventId={event.event_id} workspace="volunteers"/></header>
    {lead&&<StemDayWorkspaceNav eventId={event.event_id} staff/>}
    {error&&<p role="alert" className="error">{error}</p>}
    <section className="panel">
      <h2>Volunteer scanning station</h2>
      <form className="form-grid" onSubmit={e=>{e.preventDefault();void attendance();}}>
        <label>Attendance action<select value={mode} onChange={e=>setMode(e.target.value)}>
          <option value="checkin">Check in</option><option value="checkout">Check out</option>
        </select></label>
        <label>Scan volunteer QR pass<input ref={scanInput} value={scan} onChange={e=>setScan(e.target.value)} autoComplete="off" autoFocus/></label>
        <button className="button primary" disabled={busy||!scan.trim()}>Record scan</button>
      </form>
      <p aria-live="polite">{feedback}</p>
    </section>
    <section className="panel">
      <h2>{lead?'Volunteer roster and assignments':'Find a volunteer'}</h2>
      <form className="form-grid" onSubmit={e=>{e.preventDefault();setError('');void loadRoster(query);}}>
        <label>Volunteer name<input value={query} onChange={e=>setQuery(e.target.value)} placeholder={lead?'Search or leave blank':'Enter at least two characters'}/></label>
        <button className="button" disabled={busy||(!lead&&query.trim().length<2)}>Find volunteers</button>
      </form>
      {rows.length>0&&<div className="table-panel"><table><thead><tr><th>Volunteer</th><th>Assignment</th><th>Attendance</th><th>Action</th></tr></thead>
        <tbody>{rows.map(row=><tr key={row.registration_id}>
          <td>{row.first_name} {row.last_name}{lead&&row.email&&<small>{row.email}</small>}</td>
          <td>{lead?<select aria-label={`Assignment for ${row.first_name} ${row.last_name}`} disabled={busy}
            value={row.position_id||''} onChange={e=>void assign(row.registration_id,e.target.value)}>
            <option value="">Unassigned</option>{row.position_id&&!positions.some(p=>p.id===row.position_id)&&<option value={row.position_id}>{row.position_name}</option>}
            {positions.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>:row.position_name||'Unassigned'}</td>
          <td>{row.checked_in?'Checked in':'Away'}</td>
          <td><button className="button" disabled={busy||(mode==='checkin')===row.checked_in}
            onClick={()=>void attendance(row.registration_id)}>{mode==='checkin'?'Check in':'Check out'}</button></td>
        </tr>)}</tbody></table></div>}
    </section>
    {lead&&<StaffAccessForm eventId={event.event_id} leadOnly/>}
  </>;
}
