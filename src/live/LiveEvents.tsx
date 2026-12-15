import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Plus,
  PlayCircle,
  Repeat2,
  ScanLine,
  Search,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { Metric, Status, Empty } from "../components/UI";
import { supabase } from "../lib/supabase";
import {
  availabilityMode,
  opportunityLabel,
  type OpportunityType,
} from "../lib/domain";
import { useWorkspace } from "./Workspace";
import { StemDayWorkspaceNav } from "./StemDayWorkspaces";
import { StaffAccessForm } from "./EventStaffWorkspace";

type EventRow = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  opportunity_type: OpportunityType;
  date: string;
  end_date: string | null;
  start_time: string;
  end_time: string;
  location: string;
  capacity: number | null;
  status: string;
  visibility: string;
  participant_registration_enabled: boolean;
  registrations?: { count: number }[];
};
type EventOccurrence = {
  id: string;
  starts_at: string;
  ends_at: string;
  location: string | null;
  status: string;
  instructions?: string | null;
};
const pretty = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export function LiveDashboard() {
  const { profile, organization } = useWorkspace();
  const [tutorialOpen, setTutorialOpen] = useState(true);
  const [stats, setStats] = useState({
    events: 0,
    volunteers: 0,
    registrations: 0,
    sessions: 0,
  });
  useEffect(() => {
    Promise.all([
      supabase!
        .from("events")
        .select("*", { count: "exact", head: true })
        .eq("organization_id", organization.id),
      supabase!
        .from("volunteers")
        .select("*", { count: "exact", head: true })
        .eq("organization_id", organization.id),
      supabase!
        .from("registrations")
        .select("*", { count: "exact", head: true })
        .eq("organization_id", organization.id),
      supabase!
        .from("attendance_sessions")
        .select("*", { count: "exact", head: true })
        .eq("organization_id", organization.id),
    ]).then(
      ([eventsResult, volunteersResult, registrationsResult, sessionsResult]) =>
        setStats({
          events: eventsResult.count || 0,
          volunteers: volunteersResult.count || 0,
          registrations: registrationsResult.count || 0,
          sessions: sessionsResult.count || 0,
        }),
    );
  }, [organization.id]);
  return (
    <>
      <div className="page-head">
        <div>
          <span className="eyebrow">ORGANIZATION DASHBOARD</span>
          <h1>{organization.name}</h1>
          <p>
            Welcome, {profile.first_name}. This is the main administrative home
            for your organization.
          </p>
        </div>
        <Link className="button primary" to="/app/events/new">
          <Plus />
          Create opportunity
        </Link>
      </div>
      <div className="metrics">
        <Metric
          label="Opportunities"
          value={stats.events}
          detail="Published and draft records"
          icon={<CalendarDays />}
        />
        <Metric
          label="Volunteers"
          value={stats.volunteers}
          detail="Organization directory"
          icon={<Users />}
        />
        <Metric
          label="Registrations"
          value={stats.registrations}
          detail="Across all opportunities"
          icon={<Check />}
        />
        <Metric
          label="Attendance sessions"
          value={stats.sessions}
          detail="Recorded check-ins"
          icon={<Clock />}
        />
      </div>
      {tutorialOpen ? (
        <section className="panel organizer-tutorial" aria-labelledby="organizer-tutorial-title">
          <div className="organizer-tutorial-video">
            <video
              controls
              playsInline
              preload="metadata"
              poster="/tutorial/volunteerhq-how-to-poster.jpg"
            >
              <source src="/tutorial/volunteerhq-how-to.mp4" type="video/mp4" />
              Your browser does not support embedded video.
            </video>
          </div>
          <div className="organizer-tutorial-copy">
            <button
              className="icon tutorial-close"
              type="button"
              aria-label="Hide organizer tutorial"
              onClick={() => setTutorialOpen(false)}
            >
              <X />
            </button>
            <span className="eyebrow">NEW ORGANIZER GUIDE</span>
            <h2 id="organizer-tutorial-title">How VolunteerHQ works</h2>
            <p>
              See the complete workflow—from creating an opportunity and
              scheduling multiple days to publishing registration, managing
              volunteers, and recording attendance.
            </p>
            <div className="tutorial-meta">
              <PlayCircle />
              <span>2 minutes 58 seconds · Narrated with captions</span>
            </div>
          </div>
        </section>
      ) : (
        <button
          type="button"
          className="panel tutorial-reopen"
          onClick={() => setTutorialOpen(true)}
        >
          <PlayCircle />
          <span>
            <b>Watch the VolunteerHQ organizer guide</b>
            <small>Learn the complete workflow in under three minutes.</small>
          </span>
          <ChevronRight />
        </button>
      )}
      <section className="panel dashboard-guide">
        <div className="section-head">
          <div>
            <h2>Where would you like to go?</h2>
            <p>Use these shortcuts or the navigation on the left.</p>
          </div>
        </div>
        <div className="quick-links">
          <Link to="/app/events">
            <CalendarDays />
            <span>
              <b>Manage opportunities</b>
              <small>
                Create, edit, publish, and share registration links.
              </small>
            </span>
            <ChevronRight />
          </Link>
          <Link to="/app/volunteers">
            <Users />
            <span>
              <b>View volunteers</b>
              <small>See volunteer records and participation.</small>
            </span>
            <ChevronRight />
          </Link>
          <Link to="/app/organization">
            <Building2 />
            <span>
              <b>{organization.name} settings</b>
              <small>
                Confirm the organization name, contact, and branding.
              </small>
            </span>
            <ChevronRight />
          </Link>
        </div>
      </section>
    </>
  );
}
export function LiveEvents() {
  const { organization, role } = useWorkspace();
  const nav = useNavigate();
  const [rows, setRows] = useState<EventRow[]>([]),
    [loading, setLoading] = useState(true),
    [q, setQ] = useState("");
  const [preparingStemDay, setPreparingStemDay] = useState(false);
  const [stemDayError, setStemDayError] = useState("");
  async function prepareStemDay() {
    setPreparingStemDay(true);
    setStemDayError("");
    const result = await supabase!.rpc("prepare_stem_day_2027", { org_key: organization.id });
    setPreparingStemDay(false);
    if (result.error) setStemDayError(result.error.message);
    else nav(`/app/events/${result.data}`);
  }
  useEffect(() => {
    supabase!
      .from("events")
      .select("*,registrations(count)")
      .eq("organization_id", organization.id)
      .order("date", { ascending: false })
      .then(({ data }) => {
        setRows((data || []) as EventRow[]);
        setLoading(false);
      });
  }, [organization.id]);
  const shown = useMemo(
    () => rows.filter((x) => x.name.toLowerCase().includes(q.toLowerCase())),
    [rows, q],
  );
  return (
    <>
      <div className="page-head">
        <div>
          <span className="eyebrow">PROGRAM MANAGEMENT</span>
          <h1>Volunteer opportunities</h1>
          <p>These are live records from your Supabase database.</p>
        </div>
        <Link className="button primary" to="/app/events/new">
          <Plus />
          Create opportunity
        </Link>
      </div>
      <div className="toolbar">
        {(role === "owner" || role === "administrator") && (
          <button className="button" disabled={preparingStemDay} onClick={() => void prepareStemDay()}>
            {preparingStemDay ? "Preparing draft…" : "Open STEM Day 2027 setup"}
          </button>
        )}
        {stemDayError && <p className="error" role="alert">{stemDayError}</p>}
        <label className="search">
          <Search />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search opportunities…"
          />
        </label>
      </div>
      {loading ? (
        <section className="panel">Loading opportunities…</section>
      ) : shown.length === 0 ? (
        <section className="panel">
          <Empty
            title="No opportunities yet"
            body="Create your first event, multi-day experience, or ongoing program."
            action={
              <Link className="button primary" to="/app/events/new">
                Create opportunity
              </Link>
            }
          />
        </section>
      ) : (
        <div className="panel table-panel">
          <table>
            <thead>
              <tr>
                <th>Opportunity</th>
                <th>Schedule</th>
                <th>Type / Status</th>
                <th>Enrollment</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => (
                <tr
                  className="clickable-row"
                  tabIndex={0}
                  key={e.id}
                  onClick={() => nav(`/app/events/${e.id}`)}
                  onKeyDown={(key) => {
                    if (key.key === "Enter") nav(`/app/events/${e.id}`);
                  }}
                >
                  <td>
                    <Link
                      className="event-name-link"
                      to={`/app/events/${e.id}`}
                    >
                      <b>{e.name}</b>
                      <small>{e.location}</small>
                    </Link>
                  </td>
                  <td>
                    {pretty(e.date)}
                    <small>
                      {e.start_time.slice(0, 5)} – {e.end_time.slice(0, 5)}
                    </small>
                  </td>
                  <td>
                    <span className="type-badge">
                      {opportunityLabel(e.opportunity_type)}
                    </span>
                    <small>
                      <Status value={e.status} />
                    </small>
                  </td>
                  <td>
                    <b>{e.registrations?.[0]?.count || 0}</b>
                    {e.capacity ? ` / ${e.capacity}` : ""}
                  </td>
                  <td
                    className="row-actions"
                    onClick={(click) => click.stopPropagation()}
                  >
                    <Link className="button" to={`/app/events/${e.id}/edit`}>
                      Edit
                    </Link>{" "}
                    {e.visibility !== "private" && <Link
                      aria-label="Open public page"
                      title="Open public page"
                      to={`/event/${e.slug}`}
                    >
                      <ArrowUpRight />
                    </Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function LiveEventDetail() {
  const { organization, role } = useWorkspace();
  const { eventId } = useParams();
  const [event, setEvent] = useState<EventRow | null>(null),
    [days, setDays] = useState<EventOccurrence[]>([]),
    [registrations, setRegistrations] = useState(0),
    [attendance, setAttendance] = useState(0),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  useEffect(() => {
    setLoading(true);
    setError("");
    Promise.all([
      supabase!
        .from("events")
        .select("*")
        .eq("id", eventId!)
        .eq("organization_id", organization.id)
        .single(),
      supabase!
        .from("event_occurrences")
        .select("id,starts_at,ends_at,location,status,instructions")
        .eq("event_id", eventId!)
        .order("starts_at"),
      supabase!
        .from("registrations")
        .select("*", { count: "exact", head: true })
        .eq("event_id", eventId!),
      supabase!
        .from("attendance_sessions")
        .select("*", { count: "exact", head: true })
        .eq("event_id", eventId!),
    ]).then(
      ([eventResult, daysResult, registrationResult, attendanceResult]) => {
        if (eventResult.error) {
          setError(eventResult.error.message);
          setLoading(false);
          return;
        }
        setEvent(eventResult.data as EventRow);
        setDays((daysResult.data || []) as EventOccurrence[]);
        setRegistrations(registrationResult.count || 0);
        setAttendance(attendanceResult.count || 0);
        setLoading(false);
      },
    );
  }, [eventId, organization.id]);
  if (loading)
    return (
      <section className="panel detail-loading">Opening opportunity…</section>
    );
  if (error || !event)
    return (
      <section className="panel empty">
        <h2>Opportunity unavailable</h2>
        <p>{error || "This opportunity could not be found."}</p>
        <Link className="button" to="/app/events">
          Back to opportunities
        </Link>
      </section>
    );
  const multi = event.opportunity_type === "multi_day";
  return (
    <>
      <div className="event-header live-event-header">
        <div>
          <Link to="/app/events" className="back">
            <ChevronLeft />
            Opportunities
          </Link>
          <div className="title-row">
            <h1>{event.name}</h1>
            <Status value={event.status} />
            <span className="type-badge">
              {opportunityLabel(event.opportunity_type)}
            </span>
          </div>
          <p>
            <CalendarDays /> {pretty(event.date)}
            {event.end_date && event.end_date !== event.date
              ? ` – ${pretty(event.end_date)}`
              : ""}{" "}
            <MapPin /> {event.location}
          </p>
        </div>
        <div>
          {event.visibility !== "private" && <Link className="button" to={`/event/${event.slug}`}>
            Public page <ArrowUpRight />
          </Link>}
          <Link className="button event-day-header-action" to={`/app/events/${event.id}/event-day`}>
            <ScanLine /> Event Day Scanning Station
          </Link>
          {event.participant_registration_enabled && <Link className="button event-day-header-action" to={`/app/events/${event.id}/participant-event-day`}>
            <Users /> Participant Scanning Station
          </Link>}
          <Link className="button primary" to={`/app/events/${event.id}/edit`}>
            Edit opportunity
          </Link>
        </div>
      </div>
      <StemDayWorkspaceNav eventId={event.id} />
      {(role === "owner" || role === "administrator") && <StaffAccessForm eventId={event.id} />}
      <div className="metrics compact-metrics">
        <Metric
          label="Registrations"
          value={registrations}
          detail="Volunteers enrolled"
          icon={<Users />}
        />
        <Metric
          label="Attendance sessions"
          value={attendance}
          detail="Recorded check-ins"
          icon={<Check />}
        />
        <Metric
          label="Scheduled days"
          value={multi ? days.length : 1}
          detail={multi ? "Individual dates" : "Single-day event"}
          icon={<CalendarDays />}
        />
        <Metric
          label="Status"
          value={event.status.replaceAll("_", " ")}
          detail="Current opportunity state"
          icon={<Clock />}
        />
      </div>
      <section className="panel event-day-launch">
        <div className="event-day-launch-icon"><ScanLine /></div>
        <div>
          <span className="eyebrow">EVENT DAY</span>
          <h2>Event Day Scanning Station</h2>
          <p>Open the station to scan volunteer QR codes, check people in or out manually, and watch attendance update across every station.</p>
        </div>
        <Link className="button primary" to={`/app/events/${event.id}/event-day`}>
          <UserCheck /> Open Event Day Station <ChevronRight />
        </Link>
      </section>
      {event.participant_registration_enabled && <section className="panel event-day-launch participant-launch">
        <div className="event-day-launch-icon"><Users /></div>
        <div>
          <span className="eyebrow">PARTICIPANT EVENT MODE</span>
          <h2>Participant Scanning Station</h2>
          <p>Scan participant-only credentials, manage the participant roster, and record individual attendance for families and groups.</p>
        </div>
        <Link className="button primary" to={`/app/events/${event.id}/participant-event-day`}>
          <UserCheck /> Open Participant Station <ChevronRight />
        </Link>
      </section>}
      <div className="two-col wide-left live-event-detail">
        <section className="panel event-overview">
          <div className="section-head">
            <div>
              <h2>Opportunity overview</h2>
              <p>The live details volunteers receive.</p>
            </div>
          </div>
          <dl>
            <div>
              <dt>Description</dt>
              <dd>{event.description || "No description has been added."}</dd>
            </div>
            <div>
              <dt>Primary location</dt>
              <dd>{event.location}</dd>
            </div>
            <div>
              <dt>Default hours</dt>
              <dd>
                {event.start_time.slice(0, 5)} – {event.end_time.slice(0, 5)}
              </dd>
            </div>
            <div>
              <dt>Public registration</dt>
              <dd>
                {event.visibility === "private" ? "Private event. Use the event’s designated signup source." : <Link to={`/event/${event.slug}`}>
                  View volunteer page <ArrowUpRight />
                </Link>}
              </dd>
            </div>
          </dl>
        </section>
        <section className="panel event-activity">
          <div className="section-head">
            <div>
              <h2>What’s happening</h2>
              <p>Current activity at a glance.</p>
            </div>
          </div>
          <div className="activity-number">
            <b>{registrations}</b>
            <span>registered volunteers</span>
          </div>
          <div className="activity-number">
            <b>{attendance}</b>
            <span>check-in sessions</span>
          </div>
          {registrations === 0 && (
            <p className="quiet-note">
              {event.visibility === "private" ? "No volunteers are on this event roster yet." : "No one has registered yet. Share the public page when you are ready."}
            </p>
          )}
        </section>
      </div>
      {multi && (
        <section className="panel occurrence-panel">
          <div className="section-head">
            <div>
              <h2>Daily schedule</h2>
              <p>Each event day, time, and location.</p>
            </div>
            <Link className="button" to={`/app/events/${event.id}/edit`}>
              Edit schedule
            </Link>
          </div>
          {days.length ? (
            <div className="occurrence-list">
              {days.map((day, index) => (
                <div key={day.id}>
                  <span className="date-block">
                    <b>{new Date(day.starts_at).getDate()}</b>
                    <span>
                      {new Date(day.starts_at).toLocaleDateString(undefined, {
                        month: "short",
                      })}
                    </span>
                  </span>
                  <div>
                    <b>{day.instructions || `Day ${index + 1}`}</b>
                    <small>
                      {new Date(day.starts_at).toLocaleDateString(undefined, {
                        weekday: "long",
                        month: "long",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </small>
                  </div>
                  <div>
                    <Clock />{" "}
                    {new Date(day.starts_at).toLocaleTimeString(undefined, {
                      hour: "numeric",
                      minute: "2-digit",
                    })}{" "}
                    –{" "}
                    {new Date(day.ends_at).toLocaleTimeString(undefined, {
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </div>
                  <div>
                    <MapPin /> {day.location || event.location}
                  </div>
                  <Status value={day.status} />
                </div>
              ))}
            </div>
          ) : (
            <div className="empty">
              <p>No individual days were saved for this multi-day event.</p>
              <Link
                className="button primary"
                to={`/app/events/${event.id}/edit`}
              >
                Add event days
              </Link>
            </div>
          )}
        </section>
      )}
    </>
  );
}

const steps = [
  "Details",
  "Registration",
  "Positions",
  "Check-In",
  "Documents",
  "Review",
];
export function LiveOpportunityWizard() {
  const { organization, profile } = useWorkspace();
  const nav = useNavigate();
  const { eventId } = useParams();
  const editing = Boolean(eventId);
  const draftKey = `volunteer-opportunity-draft:${organization.id}:${eventId || "new"}`;
  const emptyForm = {
    name: "",
    description: "",
    type: "one_time" as OpportunityType,
    date: "",
    endDate: "",
    startTime: "08:00",
    endTime: "16:00",
    location: "",
    term: "",
    availability: "flexible",
  };
  const recovered = (() => {
    try {
      return JSON.parse(localStorage.getItem(draftKey) || "null");
    } catch {
      return null;
    }
  })();
  const [step, setStep] = useState<number>(recovered?.step || 0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [form, setForm] = useState(recovered?.form || emptyForm);
  const set = (key: string, value: string) =>
    setForm((x: typeof emptyForm) => ({ ...x, [key]: value }));
  useEffect(() => {
    localStorage.setItem(
      draftKey,
      JSON.stringify({ step, form, savedAt: new Date().toISOString() }),
    );
  }, [draftKey, step, form]);
  useEffect(() => {
    if (!eventId || recovered) return;
    supabase!
      .from("events")
      .select("*")
      .eq("id", eventId)
      .eq("organization_id", organization.id)
      .single()
      .then(({ data, error }) => {
        if (error) {
          setError(error.message);
          return;
        }
        if (data)
          setForm({
            name: data.name,
            description: data.description || "",
            type: data.opportunity_type,
            date: data.date,
            endDate: data.end_date || "",
            startTime: data.start_time.slice(0, 5),
            endTime: data.end_time.slice(0, 5),
            location: data.location,
            term: data.program_term || "",
            availability: data.availability_mode,
          });
      });
  }, [eventId, organization.id]);
  const publish = async () => {
    if (!form.name || !form.date || !form.location) {
      setError("Name, date, and location are required.");
      setStep(0);
      return;
    }
    if (form.type !== "one_time" && !form.endDate) {
      setError("An end date is required for multi-day and ongoing programs.");
      setStep(0);
      return;
    }
    setBusy(true);
    setError("");
    const slug =
      form.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") +
      "-" +
      crypto.randomUUID().slice(0, 6);
    const eventPayload = {
      organization_id: organization.id,
      created_by: profile.id,
      name: form.name,
      slug,
      description: form.description || null,
      opportunity_type: form.type,
      date: form.date,
      end_date: form.type === "one_time" ? null : form.endDate,
      start_time: form.startTime,
      end_time: form.endTime,
      timezone: "America/New_York",
      location: form.location,
      visibility: "public",
      status: "published",
      attendance_mode:
        form.type === "ongoing_program" ? "program_signin" : "event_checkin",
      availability_mode: availabilityMode(form.type, form.availability),
      program_term: form.type === "ongoing_program" ? form.term : null,
    };
    const query = editing
      ? supabase!.from("events").update(eventPayload).eq("id", eventId!)
      : supabase!.from("events").insert(eventPayload);
    const { data, error: e } = await query.select("id").single();
    if (e) {
      setError(e.message);
      setBusy(false);
      return;
    }
    localStorage.removeItem(draftKey);
    if (!editing)
      await supabase!
        .from("event_registration_fields")
        .insert(
          [
            "first_name",
            "last_name",
            "email",
            "phone",
            "school_organization",
          ].map((field, i) => ({
            event_id: data.id,
            field_key: field,
            label: field.replace("_", " "),
            field_type: i === 2 ? "email" : i === 3 ? "phone" : "text",
            required: i < 3,
            sort_order: i,
          })),
        );
    nav("/app/events");
  };
  return (
    <div className="wizard">
      <div className="wizard-top">
        <button className="back" onClick={() => nav("/app/events")}>
          <ChevronLeft />
          Opportunities
        </button>
        <div>
          <h1>{editing ? "Edit opportunity" : "Create a live opportunity"}</h1>
          <span className="autosave">
            <Check />
            Publishes to Supabase
          </span>
        </div>
      </div>
      <ol className="steps">
        {steps.map((s, i) => (
          <li
            className={i === step ? "active" : i < step ? "done" : ""}
            key={s}
          >
            <span>{i < step ? <Check /> : i + 1}</span>
            <b>{s}</b>
          </li>
        ))}
      </ol>
      <section className="panel form-card">
        {error && <div className="error">{error}</div>}
        {step === 0 ? (
          <Details form={form} set={set} />
        ) : step === 5 ? (
          <>
            <span className="eyebrow">STEP 6 OF 6</span>
            <h2>Ready to publish?</h2>
            <div className="review-box">
              <div>
                <Check />
                <span>
                  <b>{form.name || "Untitled opportunity"}</b>
                  <small>
                    {opportunityLabel(form.type)} ·{" "}
                    {form.location || "Location needed"}
                  </small>
                </span>
              </div>
              <div>
                <Check />
                <span>
                  <b>Live registration</b>
                  <small>
                    Name and email required; phone and school optional
                  </small>
                </span>
              </div>
              <div>
                <Check />
                <span>
                  <b>Attendance</b>
                  <small>
                    {form.type === "ongoing_program"
                      ? "Repeated sign-in and sign-out sessions"
                      : "QR event check-in and checkout"}
                  </small>
                </span>
              </div>
            </div>
          </>
        ) : (
          <>
            <span className="eyebrow">STEP {step + 1} OF 6</span>
            <h2>{steps[step]}</h2>
            <p>
              {step === 1
                ? "The live form collects name, email, phone, and school or organization."
                : step === 2
                  ? "A General Volunteer role will be available by default."
                  : step === 3
                    ? "Secure QR and manual lookup are enabled for attendance."
                    : step === 4
                      ? "Service documents can be generated after attendance is finalized."
                      : ""}
            </p>
            <div className="program-callout">
              <Check />
              <div>
                <b>Configured</b>
                <span>You can add more options after publishing.</span>
              </div>
            </div>
          </>
        )}
        <div className="form-actions">
          <button
            className="button"
            disabled={step === 0 || busy}
            onClick={() => setStep((s) => s - 1)}
          >
            Back
          </button>
          {step < 5 ? (
            <button
              className="button primary"
              onClick={() => setStep((s) => s + 1)}
            >
              Continue <ChevronRight />
            </button>
          ) : (
            <button
              disabled={busy}
              className="button primary"
              onClick={publish}
            >
              {busy
                ? "Saving…"
                : editing
                  ? "Save changes"
                  : "Publish opportunity"}{" "}
              <ArrowUpRight />
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
function Details({
  form,
  set,
}: {
  form: any;
  set: (k: string, v: string) => void;
}) {
  const types: [OpportunityType, string, string][] = [
    ["one_time", "One-time event", "STEM Day, conference, competition"],
    ["multi_day", "Multi-day event", "Camp, tournament, festival"],
    [
      "ongoing_program",
      "Ongoing program",
      "Semester volunteers, tutoring, office support",
    ],
  ];
  return (
    <>
      <span className="eyebrow">STEP 1 OF 6</span>
      <h2>What are you organizing?</h2>
      <div className="opportunity-types">
        {types.map(([id, title, example]) => (
          <button
            type="button"
            key={id}
            className={form.type === id ? "selected" : ""}
            onClick={() => set("type", id)}
          >
            {id === "ongoing_program" ? <Repeat2 /> : <CalendarDays />}
            <span>
              <b>{title}</b>
              <small>{example}</small>
            </span>
            {form.type === id && <Check className="choice-check" />}
          </button>
        ))}
      </div>
      <div className="form-grid">
        <label className="full">
          Opportunity name *
          <input
            required
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
          />
        </label>
        <label className="full">
          Description
          <textarea
            rows={4}
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
          />
        </label>
        <label>
          Start date *
          <input
            type="date"
            value={form.date}
            onChange={(e) => set("date", e.target.value)}
          />
        </label>
        {form.type !== "one_time" && (
          <label>
            End date *
            <input
              type="date"
              value={form.endDate}
              onChange={(e) => set("endDate", e.target.value)}
            />
          </label>
        )}
        <label>
          Start time *
          <input
            type="time"
            value={form.startTime}
            onChange={(e) => set("startTime", e.target.value)}
          />
        </label>
        <label>
          End time *
          <input
            type="time"
            value={form.endTime}
            onChange={(e) => set("endTime", e.target.value)}
          />
        </label>
        {form.type === "ongoing_program" && (
          <>
            <label>
              Term
              <input
                value={form.term}
                onChange={(e) => set("term", e.target.value)}
                placeholder="Fall 2026"
              />
            </label>
            <label>
              Availability
              <select
                value={form.availability}
                onChange={(e) => set("availability", e.target.value)}
              >
                <option value="flexible">Flexible visits</option>
                <option value="scheduled">Reserve shifts</option>
                <option value="assigned">Coordinator assigned</option>
              </select>
            </label>
          </>
        )}
        <label className="full">
          Primary location *
          <input
            value={form.location}
            onChange={(e) => set("location", e.target.value)}
          />
        </label>
      </div>
    </>
  );
}
