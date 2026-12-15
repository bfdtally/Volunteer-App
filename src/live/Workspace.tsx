import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {Navigate,useLocation} from 'react-router-dom';
import {Brand,Copyright} from '../components/UI';
import {supabase} from '../lib/supabase';
import {EventStaffWorkspace,type StaffEvent} from './EventStaffWorkspace';

type Workspace={profile:{id:string;first_name:string;last_name:string;email:string};organization:{id:string;name:string;contact_email:string|null;accent_color:string};role:string;reload:()=>Promise<void>};
const Context=createContext<Workspace|null>(null);
export const useWorkspace=()=>{const value=useContext(Context);if(!value)throw new Error('Workspace unavailable');return value};

export function WorkspaceGate({children}:{children:ReactNode}){
 const [loading,setLoading]=useState(true),[signedIn,setSignedIn]=useState(false),[profile,setProfile]=useState<any>(null),[membership,setMembership]=useState<any>(null),[error,setError]=useState('');
 const [staffEvents,setStaffEvents]=useState<StaffEvent[]>([]);
 const {pathname}=useLocation();
 const load=async()=>{
   if(!supabase){setError('Supabase is not configured.');setLoading(false);return;}
   setLoading(true);
   setError('');
   const {data:{session}}=await supabase.auth.getSession();
   setSignedIn(!!session);
   if(!session){setProfile(null);setMembership(null);setStaffEvents([]);setLoading(false);return;}
   const [member,staff]=await Promise.all([
     supabase.from('organization_members').select('role,user_id,profiles!inner(id,first_name,last_name,email,auth_user_id),organizations(*)').eq('profiles.auth_user_id',session.user.id).eq('status','active').limit(1).maybeSingle(),
     supabase.rpc('my_event_staff_access'),
   ]);
   if(member.error||staff.error){setError(member.error?.message||staff.error?.message||'Access check failed');setLoading(false);return;}
   setStaffEvents(staff.data??[]);
   const m=member.data;
   if(m){setProfile(Array.isArray(m.profiles)?m.profiles[0]:m.profiles);setMembership(m);}
   else {setProfile(session.user);setMembership(null);}
   setLoading(false);
 };
 useEffect(()=>{
   void load();
   let refresh:ReturnType<typeof setTimeout>|undefined;
   const {data}=supabase!.auth.onAuthStateChange(event=>{
     if(event==='SIGNED_OUT'){
       clearTimeout(refresh);setSignedIn(false);setProfile(null);setMembership(null);setStaffEvents([]);setLoading(false);
     }else if(event==='SIGNED_IN'||event==='USER_UPDATED'){
       clearTimeout(refresh);refresh=setTimeout(()=>void load(),0);
     }
   });
   return()=>{clearTimeout(refresh);data.subscription.unsubscribe();};
 },[]);
 if(loading)return <div className="login"><main><div className="login-card"><Brand/><p>Opening your live workspace…</p></div></main></div>;
 if(!signedIn)return <Navigate to="/login" replace state={{staffPath:pathname}}/>;
 if(error)return <div className="login"><main><div className="login-card"><Brand/><div className="error">{error}</div><button className="button" onClick={load}>Try again</button></div></main></div>;
 if(/^\/app\/staff(?:\/|$)/.test(pathname)||(!membership&&staffEvents.length>0))
   return <EventStaffWorkspace events={staffEvents} onSignOut={()=>{void supabase!.auth.signOut({scope:'local'});}}/>;
 if(!membership)return <OrganizationSetup email={profile?.email||''} onDone={load}/>;
 const org=Array.isArray(membership.organizations)?membership.organizations[0]:membership.organizations;
 return <Context.Provider value={{profile,organization:org,role:membership.role,reload:load}}>{children}</Context.Provider>;
}

function OrganizationSetup({email,onDone}:{email:string;onDone:()=>Promise<void>}){const [busy,setBusy]=useState(false),[error,setError]=useState('');const submit=async(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();setBusy(true);const fd=new FormData(e.currentTarget);const {error}=await supabase!.rpc('bootstrap_organization',{organization_name:String(fd.get('name')),contact_email:String(fd.get('email'))});setBusy(false);if(error)setError(error.message);else await onDone()};return <div className="login"><div className="login-art"><Brand/><div><span className="eyebrow">ONE QUICK STEP</span><h1>Create your volunteer workspace.</h1><p>This connects your opportunities and registrations to your live database.</p></div><Copyright/></div><main><div className="login-card"><Brand/><h1>Name your organization</h1><p>You can change these details later.</p>{error&&<div className="error">{error}</div>}<form onSubmit={submit}><label>Organization name<input name="name" required placeholder="e.g. DRS"/></label><label>Contact email<input name="email" type="email" required defaultValue={email}/></label><button disabled={busy} className="button primary submit">{busy?'Creating…':'Create workspace'}</button></form></div></main></div>}
