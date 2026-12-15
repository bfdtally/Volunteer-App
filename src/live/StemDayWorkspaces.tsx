import {useEffect,useState,type FormEvent} from 'react';
import {ArrowUpRight,Check,GraduationCap,Presentation,Store,Users} from 'lucide-react';
import {Link,NavLink} from 'react-router-dom';
import {Empty,Metric} from '../components/UI';
import {supabase} from '../lib/supabase';

// The forms belong to this one event, including when it is opened via a staff link.
export const stemDayEventId = '2b27a804-3daa-4c8a-86c5-0a3249e891ff';
const workspaces = {
  volunteers: {label:'Volunteers',icon:Users,path:'event-day',form:'https://qualtricsxmkhxstd28q.qualtrics.com/jfe/form/SV_3mxgHy07U8n0URg'},
  exhibitors: {label:'Exhibitors',icon:Store,path:'workspaces/exhibitors',form:'https://famu.co1.qualtrics.com/jfe/form/SV_9pN0HD8TBMwhokS'},
  faculty: {label:'Faculty',icon:Presentation,path:'workspaces/faculty',form:'https://famu.co1.qualtrics.com/jfe/form/SV_7TEqJITCmykCHYy'},
  students: {label:'Student Registration',icon:GraduationCap,path:'participant-event-day',form:'https://famu.co1.qualtrics.com/jfe/form/SV_9NccVl1Df9t9bwi'},
} as const;
export type StemDayWorkspace = keyof typeof workspaces;
export type GuestWorkspace = 'exhibitors'|'faculty';
const workspaceKeys = Object.keys(workspaces) as StemDayWorkspace[];

export function StemDayWorkspaceNav({eventId,staff=false}:{eventId?:string;staff?:boolean}) {
  if(eventId!==stemDayEventId)return null;
  return <nav className="stem-day-workspaces" aria-label="STEM Day workspaces">
    {workspaceKeys.map(key=>{
      const {icon:Icon,label,path}=workspaces[key];
      const to=staff?`/app/staff/${eventId}/${key}`:`/app/events/${eventId}/${path}`;
      return <NavLink className="button" end key={key} to={to}><Icon aria-hidden="true"/>{label}</NavLink>;
    })}
  </nav>;
}

export function StemDayQualtricsLink({eventId,workspace}:{eventId?:string;workspace:StemDayWorkspace}) {
  if(eventId!==stemDayEventId)return null;
  return <a className="button" href={workspaces[workspace].form} target="_blank" rel="noopener noreferrer">
    Open Qualtrics form <ArrowUpRight aria-hidden="true"/>
  </a>;
}

type Guest = {id:string;name:string;affiliation:string;assignment:string;location:string;arrived_at:string|null};
const guestLabels = {
  exhibitors:{singular:'exhibitor',name:'Exhibitor or team',assignment:'Booth assignment',location:'Expo location'},
  faculty:{singular:'presenter',name:'Presenter name',assignment:'Demo or session',location:'Room or location'},
} as const;

export function StemDayGuestWorkspace({eventId,workspace,staff=false}:{eventId:string;workspace:GuestWorkspace;staff?:boolean}) {
  const {label,icon:Icon}=workspaces[workspace];
  const labels=guestLabels[workspace];
  const [rows,setRows]=useState<Guest[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [query,setQuery]=useState('');
  const [editing,setEditing]=useState<Guest|'new'|null>(null);
  const [busy,setBusy]=useState(false);

  useEffect(()=>{
    let current=true;
    void supabase!.from('stem_day_guest_roster').select('id,name,affiliation,assignment,location,arrived_at')
      .eq('event_id',eventId).eq('workspace',workspace).order('name').then(({data,error})=>{
        if(!current)return;
        if(error)setError(error.message);
        else setRows(data);
        setLoading(false);
      });
    return()=>{current=false;};
  },[eventId,workspace]);

  const save=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    const fields=new FormData(e.currentTarget);
    const guest={name:String(fields.get('name')??'').trim(),affiliation:String(fields.get('affiliation')??'').trim(),
      assignment:String(fields.get('assignment')??'').trim(),location:String(fields.get('location')??'').trim()};
    if(!guest.name){setError('Enter a name for the roster.');return;}
    setBusy(true);setError('');
    const table=supabase!.from('stem_day_guest_roster');
    const request=editing&&editing!=='new'
      ?table.update(guest).eq('id',editing.id).eq('event_id',eventId).eq('workspace',workspace)
      :table.insert({...guest,event_id:eventId,workspace});
    const result=await request.select('id,name,affiliation,assignment,location,arrived_at').single();
    if(result.error)setError(result.error.message);
    else{
      setRows(current=>[...current.filter(row=>row.id!==result.data.id),result.data].sort((a,b)=>a.name.localeCompare(b.name)));
      setEditing(null);
    }
    setBusy(false);
  };

  const setArrival=async(row:Guest)=>{
    setBusy(true);setError('');
    const {data,error}=await supabase!.rpc('set_stem_day_guest_arrival',{
      target_event:eventId,target_workspace:workspace,target_guest:row.id,arrived:!row.arrived_at,
    });
    if(error)setError(error.message);
    else setRows(current=>current.map(guest=>guest.id===row.id?{...guest,arrived_at:data}:guest));
    setBusy(false);
  };

  const shown=rows.filter(row=>[row.name,row.affiliation,row.assignment,row.location].some(field=>field.toLowerCase().includes(query.trim().toLowerCase())));
  const entry=editing==='new'?null:editing;
  return <>
    {!staff&&<Link className="back dashboard-return" to={`/app/events/${eventId}`}>Back to STEM Day dashboard</Link>}
    <header className="page-head"><div><h1>{label}</h1><p>FAMU STEM Day 2027</p></div><StemDayQualtricsLink eventId={eventId} workspace={workspace}/></header>
    <StemDayWorkspaceNav eventId={eventId} staff={staff}/>
    {error&&<p className="error" role="alert">{error}</p>}
    {loading?<section className="panel">Opening roster…</section>:<>
      <div className="metrics compact-metrics">
        <Metric label="Roster entries" value={rows.length} icon={<Icon/>}/>
        <Metric label="Checked in" value={rows.filter(row=>row.arrived_at).length} icon={<Check/>}/>
      </div>
      {editing&&<section className="panel"><h2>{entry?'Edit roster entry':`Add ${labels.singular}`}</h2>
        <form className="form-grid" onSubmit={save} key={entry?.id??'new'}>
          <label>{labels.name}<input name="name" defaultValue={entry?.name} required maxLength={200}/></label>
          <label>Department or organization<input name="affiliation" defaultValue={entry?.affiliation} maxLength={200}/></label>
          <label>{labels.assignment}<input name="assignment" defaultValue={entry?.assignment} maxLength={200}/></label>
          <label>{labels.location}<input name="location" defaultValue={entry?.location} maxLength={200}/></label>
          <div className="account-actions"><button className="button primary" disabled={busy}>Save</button>{' '}
            <button className="button" type="button" disabled={busy} onClick={()=>setEditing(null)}>Cancel</button></div>
        </form>
      </section>}
      <section className="panel table-panel">
        <div className="section-head padded"><div><h2>{label} roster</h2><p>Add entries from Qualtrics to manage assignments and arrivals.</p></div>
          <button className="button primary" disabled={busy} onClick={()=>setEditing('new')}>Add {labels.singular}</button></div>
        {rows.length>0&&<div className="toolbar inset"><label className="search"><input aria-label={`Search ${label.toLowerCase()} roster`} placeholder="Search roster…" value={query} onChange={e=>setQuery(e.target.value)}/></label></div>}
        {shown.length>0?<table><thead><tr><th>{labels.name}</th><th>{labels.assignment}</th><th>Attendance</th><th>Actions</th></tr></thead>
          <tbody>{shown.map(row=><tr key={row.id}><td><b>{row.name}</b><small>{row.affiliation}</small></td>
            <td>{row.assignment||'Unassigned'}<small>{row.location}</small></td><td>{row.arrived_at?'Checked in':'Not checked in'}</td>
            <td><button className="button" disabled={busy} onClick={()=>setEditing(row)}>Edit</button>{' '}
              <button className="button" disabled={busy} onClick={()=>void setArrival(row)}>{row.arrived_at?'Undo check-in':'Check in'}</button></td></tr>)}</tbody>
        </table>:<Empty title={rows.length?'No matching entries':'No roster entries yet'} body={rows.length?'Try a different search.':`Add a ${labels.singular} to get started.`}/>}
      </section>
    </>}
  </>;
}
