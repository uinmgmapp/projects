import './shared/fonts';
import './shared/styles.css';
import './app.css';
import { sb, whoami, errText, type Whoami, can } from './shared/supabase';
import { requireSession, signOut, notice, ensureMfa } from './shared/auth';
import { h, mount, toast, fmtDate, fmtDateTime } from './shared/ui';
import { t, lang } from './shared/i18n';
import { shell, card, field, sheet } from './shared/shell';
import { navGroups } from './shared/nav';
import { tx, type TKey } from './text';

// ---------- types ----------
type CheckItem = { key: string; q: string; q_th?: string | null };
type Dept = { key: string; name: string; name_th: string | null; stage: number; sort: number; reviewer_id: string | null; backup_id: string | null;
  reviewer_name: string | null; backup_name: string | null; checklist: CheckItem[]; active: boolean };
type Question = { id: string; key: string; q: string; q_th: string | null; help: string | null; kind: 'yesno' | 'text'; risk_if_yes: string | null; risk_if_no: string | null;
  dept_key: string | null; sort: number; active: boolean };
type Answer = { a?: string; note?: string };
type Project = { id: string; code: string; name: string; customer_id: string | null; contract_id: string | null; customer_name: string; customer_address: string | null;
  contact_name: string | null; contact_email: string | null; contact_phone: string | null; employment_type: string | null; headcount: number | null;
  contract_start: string | null; contract_end: string | null; start_on: string | null; start_note: string | null; unit_ids: string[]; responsible_note: string | null; details: string | null;
  security: Record<string, Answer>; risk_level: 'low' | 'medium' | 'high' | null; status: 'draft' | 'in_review' | 'approved' | 'commenced' | 'cancelled';
  commenced_on: string | null; commenced_by_name: string | null; created_by_name: string | null; customer_code: string | null; contract_ref: string | null; unit_names: string[];
  last_request_id: string | null; created_at: string };
type Req = { id: string; doc_no: string; project_id: string; kind: 'open' | 'change' | 'cancel' | 'reinstate'; note: string | null; snapshot: Partial<Project>; stage: number;
  status: 'in_review' | 'sent_back' | 'approved' | 'withdrawn'; submitted_by: string; submitted_by_name: string | null; submitted_at: string; decided_at: string | null;
  project_code: string; project_name: string; customer_name: string };
type Review = { id: string; request_id: string; dept_key: string; stage: number; sort: number; checklist: CheckItem[]; answers: Record<string, boolean>; details: string | null;
  status: 'pending' | 'approved' | 'sent_back'; decided_by_name: string | null; decided_at: string | null; dept_name: string; dept_name_th: string | null; mine: boolean; open_now: boolean };
type Comment = { id: string; request_id: string; dept_key: string | null; dept_name: string | null; body: string; created_by_name: string | null; created_at: string };
type Person = { id: string; full_name: string; employee_no: string | null; unit_name: string | null; position: string | null };
type Unit = { id: string; code: string; name: string };
type Contract = { id: string; ref: string; title: string; customer_id: string; customer_name: string; start_on: string | null; end_on: string | null; handover_notes: string | null; handover_at: string | null };

const TABS = ['dashboard', 'work', 'projects', 'requests', 'settings'] as const;
type Tab = typeof TABS[number];

const root = document.getElementById('app')!;
let me: Whoami;
/** The page in the address: Self/Team in the menu opens the overview, shown as #team (old #dashboard links still work). */
const hashKey = () => { const k = location.hash.slice(1); return k === 'team' ? 'dashboard' : k; };
let tab: Tab = (TABS as readonly string[]).includes(hashKey()) ? hashKey() as Tab : 'dashboard';
let depts: Dept[] = [], questions: Question[] = [], projects: Project[] = [], reqs: Req[] = [], reviews: Review[] = [], comments: Comment[] = [];
let people: Person[] = [], units: Unit[] = [], contracts: Contract[] = [];
let open: Project | null = null;
let fStatus = 'active', fq = '';

const role = () => (me.access.admin ? 'admin' : me.access.projects ?? '');
// what the person may do here (Admin > Users Management > Roles & rights)
const may = (r: string) => can(me, 'projects', r);
const canPrep = () => may('project.edit');
const isAdmin = () => may('settings');
const canStart = () => may('commence') || ['implementation', 'head'].includes(me.access.bizdev ?? '');
const myId = () => me.employee!.id;
const myDepts = () => depts.filter((d) => d.reviewer_id === myId() || d.backup_id === myId());
const opt = (v: string, label: string, sel = false) => h('option', { value: v, selected: sel || undefined }, label);
const d = (iso: string | null | undefined) => (iso ? fmtDate(iso.slice(0, 10), lang) : '');
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const kpi = (v: string | number, l: string, tone = '', go?: () => void) =>
  h(go ? 'button' : 'div', { class: `kpi ${tone}`, onclick: go }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l));
const dName = (x: { name?: string; name_th?: string | null; dept_name?: string; dept_name_th?: string | null }) =>
  (lang === 'th' && (x.name_th ?? x.dept_name_th)) || x.name || x.dept_name || '';
const qText = (x: { q: string; q_th?: string | null }) => (lang === 'th' && x.q_th ? x.q_th : x.q);
const lastReq = (p: Project) => reqs.filter((r) => r.project_id === p.id).sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))[0];
const pPill = (s: string) => h('span', { class: `pill ${s === 'commenced' ? 'grn' : s === 'approved' ? 'grn' : s === 'in_review' ? 'amb' : s === 'cancelled' ? 'red' : ''}` }, tx(('ps_' + s) as TKey));
const rPill = (s: string) => h('span', { class: `pill ${s === 'approved' ? 'grn' : s === 'in_review' || s === 'pending' ? 'amb' : s === 'sent_back' ? 'red' : ''}` }, tx(('rs_' + s) as TKey));
const riskPill = (r: string | null) => (r ? h('span', { class: `pill ${r === 'high' ? 'red' : r === 'medium' ? 'amb' : 'grn'}` }, `${tx('risk')}: ${tx(('risk_' + r) as TKey)}`) : null);
const goTab = (k: Tab) => { tab = k; open = null; history.replaceState(null, '', '#' + k); render(); };

// What waits for me: reviews whose turn it is, requests sent back to me, approved projects to start.
const myReviews = () => reviews.filter((v) => v.mine && v.open_now);
const sentBack = () => (may('request.manage') ? reqs.filter((r) => r.status === 'sent_back') : []);
const toStart = () => (canStart() ? projects.filter((p) => p.status === 'approved') : []);
const workCount = () => myReviews().length + sentBack().length + toStart().length;

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) { toast(errText(error), 'err'); throw error; }
  return data as T;
}

async function start() {
  await requireSession(root);
  try { me = await whoami(); } catch (e) { notice(root, tx('title'), errText(e)); return; }
  if (!me.employee) { notice(root, tx('title'), t('notLinked'), h('button', { class: 'go', onclick: signOut }, t('signOut'))); return; }
  try { await loadAll(); } catch (e) { notice(root, tx('title'), errText(e), h('a', { class: 'go', href: '../' }, '← ' + t('appName'))); return; }
  if (!role() && !myDepts().length && !canStart()) { notice(root, tx('title'), tx('noAccess'), h('a', { class: 'go', href: '../' }, '← ' + t('appName'))); return; }
  if (tab === 'settings' && !isAdmin()) tab = 'dashboard';
  const ph = location.hash.match(/^#p-([0-9a-f-]{36})$/);
  if (ph) { open = projects.find((p) => p.id === ph[1]) ?? null; tab = 'projects'; }
  render();
}

async function loadAll() {
  const [dp, qs, pr, rq, rv, cm, pp, un, ct] = await Promise.all([
    sb.from('pm_departments').select('*').order('stage').order('sort'),
    sb.from('pm_questions').select('*').order('sort'),
    sb.from('pm_projects').select('*').order('created_at', { ascending: false }).limit(2000),
    sb.from('pm_requests').select('*').order('submitted_at', { ascending: false }).limit(5000),
    sb.from('pm_reviews').select('*').limit(50000),
    sb.from('pm_comments').select('*').order('created_at').limit(20000),
    sb.rpc('pm_people'),
    sb.from('units').select('id, code, name').eq('active', true).order('code'),
    sb.from('bd_contracts').select('id, ref, title, customer_id, customer_name, start_on, end_on, handover_notes, handover_at').not('handover_at', 'is', null).order('handover_at', { ascending: false }).limit(500),
  ]);
  for (const x of [dp, qs, pr, rq, rv, cm, pp, un]) if (x.error) throw x.error;
  depts = dp.data as Dept[]; questions = qs.data as Question[]; projects = pr.data as Project[]; reqs = rq.data as Req[]; reviews = rv.data as Review[];
  comments = cm.data as Comment[]; people = pp.data as Person[]; units = un.data as Unit[]; contracts = (ct.error ? [] : ct.data) as Contract[];
  if (open) open = projects.find((p) => p.id === open!.id) ?? null;
}
async function refresh() { await loadAll(); render(); }

function render() {
  const tabs = TABS.filter((k) => !['dashboard', 'work'].includes(k) && (k !== 'settings' || isAdmin()));
  const view = shell({
    root, active: tab === 'dashboard' ? 'dash' : tab === 'work' ? 'work' : 'pm', brand: tx('title'),
    groups: navGroups(me, '../', { dash: { href: undefined, onclick: () => goTab('dashboard') }, work: { href: undefined, onclick: () => goTab('work'), count: workCount() || undefined } }),
    title: open ? `${open.code} · ${open.name}` : tx(tab), crumb: tx('title'), user: me.employee?.email ?? '', onLang: render, tab,
    acts: tab === 'projects' && !open && canPrep() ? [h('button', { class: 'btn p', onclick: () => newProject() }, '+ ' + tx('newProject'))] : [],
    tabs: tabs.map((k) => ({ key: k, label: tx(k), onclick: () => goTab(k) })),
  });
  mount(view, open ? projectView(open) : tab === 'dashboard' ? dashboardView() : tab === 'work' ? workView() : tab === 'projects' ? projectsView()
    : tab === 'requests' ? requestsView() : settingsView());
}

// ---------- lists ----------
function projectRow(p: Project) {
  const r = lastReq(p);
  return h('li', { class: 'r', onclick: () => { open = p; history.replaceState(null, '', '#p-' + p.id); render(); } },
    h('div', { class: 'grow' }, h('div', null, h('b', null, p.code), ' · ', p.name),
      h('div', { class: 'xs mut' }, [p.customer_name, p.headcount != null ? `${p.headcount} ${tx('people')}` : null, p.contract_start ? `${d(p.contract_start)} – ${d(p.contract_end)}` : null,
        r ? `${r.doc_no} · ${tx(('rk_' + r.kind) as TKey)} · ${tx(('rs_' + r.status) as TKey)}` : null].filter(Boolean).join(' · '))),
    riskPill(p.risk_level), pPill(p.status));
}
function dashboardView() {
  const by = (s: string) => projects.filter((p) => p.status === s).length;
  const waiting = reqs.filter((r) => r.status === 'in_review');
  return [
    h('div', { class: 'kpis' }, kpi(by('commenced'), tx('ps_commenced'), 'grn', () => { fStatus = 'commenced'; goTab('projects'); }),
      kpi(by('approved'), tx('ps_approved'), by('approved') ? 'amb' : '', () => { fStatus = 'approved'; goTab('projects'); }),
      kpi(waiting.length, tx('inReview'), waiting.length ? 'amb' : '', () => goTab('requests')),
      kpi(by('draft'), tx('ps_draft'), '', () => { fStatus = 'draft'; goTab('projects'); }),
      kpi(workCount(), tx('forYou'), workCount() ? 'red' : '', () => goTab('work'))),
    waiting.length ? card(`${tx('inReview')} (${waiting.length})`, reqList(waiting), { flush: true }) : null,
    card(tx('recentProjects'), projects.length ? h('ul', { class: 'list' }, projects.slice(0, 10).map(projectRow)) : h('div', { class: 'empty' }, tx('noProjects')), { flush: true }),
  ];
}
function reqList(list: Req[]) {
  return h('ul', { class: 'list' }, list.map((r) => {
    const vs = reviews.filter((v) => v.request_id === r.id), done = vs.filter((v) => v.status === 'approved').length;
    const now = vs.filter((v) => v.stage === r.stage && v.status === 'pending').map((v) => dName(v));
    return h('li', { class: 'r', onclick: () => { const p = projects.find((x) => x.id === r.project_id); if (p) { open = p; tab = 'projects'; render(); } } },
      h('div', { class: 'grow' }, h('div', null, h('b', null, r.doc_no), ` · ${tx(('rk_' + r.kind) as TKey)} · ${r.project_code} · ${r.project_name}`),
        h('div', { class: 'xs mut' }, [`${done}/${vs.length} ${tx('approvedN')}`, r.status === 'in_review' && now.length ? `${tx('waitingOn')} ${now.slice(0, 4).join(', ')}${now.length > 4 ? '…' : ''}` : null,
          `${r.submitted_by_name ?? ''} · ${fmtDateTime(r.submitted_at, lang)}`].filter(Boolean).join(' · '))),
      rPill(r.status));
  }));
}
function workView() {
  const mr = myReviews(), sb2 = sentBack(), ts = toStart();
  if (!mr.length && !sb2.length && !ts.length) return [h('div', { class: 'empty' }, tx('nothingForYou'))];
  return [
    mr.length ? card(`${tx('toReview')} (${mr.length})`, h('ul', { class: 'list' }, mr.map((v) => {
      const r = reqs.find((x) => x.id === v.request_id)!;
      return h('li', { class: 'r', onclick: () => { const p = projects.find((x) => x.id === r.project_id); if (p) { open = p; tab = 'projects'; render(); reviewSheet(r, v); } } },
        h('div', { class: 'grow' }, h('div', null, h('b', null, r.doc_no), ` · ${r.project_code} · ${r.project_name}`), h('div', { class: 'xs mut' }, `${dName(v)} · ${tx(('rk_' + r.kind) as TKey)} · ${fmtDateTime(r.submitted_at, lang)}`)),
        h('span', { class: 'pill amb' }, tx('yourTurn')));
    })), { flush: true }) : null,
    sb2.length ? card(`${tx('sentBackTitle')} (${sb2.length})`, reqList(sb2), { flush: true }) : null,
    ts.length ? card(`${tx('toStartTitle')} (${ts.length})`, h('ul', { class: 'list' }, ts.map(projectRow)), { flush: true }) : null,
  ];
}
function projectsView() {
  const search = h('input', { type: 'search', placeholder: tx('searchProjects'), value: fq }) as HTMLInputElement;
  search.addEventListener('change', () => { fq = search.value; render(); });
  const st = h('select', { onchange: (e: Event) => { fStatus = (e.target as HTMLSelectElement).value; render(); } },
    ['active', 'draft', 'in_review', 'approved', 'commenced', 'cancelled', 'all'].map((s) => opt(s, s === 'active' ? tx('f_active') : s === 'all' ? tx('f_all') : tx(('ps_' + s) as TKey), s === fStatus)));
  const list = projects.filter((p) => (fStatus === 'all' || (fStatus === 'active' ? p.status !== 'cancelled' : p.status === fStatus))
    && (!fq || `${p.code} ${p.name} ${p.customer_name}`.toLowerCase().includes(fq.toLowerCase())));
  return [h('div', { class: 'filters' }, search, st),
    card(null, list.length ? h('ul', { class: 'list' }, list.map(projectRow)) : h('div', { class: 'empty' }, tx('noProjects')), { flush: true })];
}
function requestsView() {
  return [card(null, reqs.length ? reqList(reqs.slice(0, 300)) : h('div', { class: 'empty' }, tx('noRequests')), { flush: true })];
}

// ---------- project ----------
function profileRows(p: Partial<Project>): [string, string | null | undefined][] {
  return [[tx('code'), p.code], [tx('projectName'), p.name], [tx('customer'), p.customer_name], [tx('address'), p.customer_address],
    [tx('contact'), [p.contact_name, p.contact_email, p.contact_phone].filter(Boolean).join(' · ') || null], [tx('employmentType'), p.employment_type],
    [tx('headcount'), p.headcount != null ? String(p.headcount) : null], [tx('contractPeriod'), p.contract_start ? `${d(p.contract_start)} – ${d(p.contract_end)}` : null],
    [tx('startOn'), [p.start_on ? d(p.start_on) : null, p.start_note].filter(Boolean).join(' · ') || null],
    [tx('responsible'), [...(p.unit_ids ?? []).map((id) => units.find((u) => u.id === id)?.name).filter(Boolean), p.responsible_note].filter(Boolean).join(', ') || null],
    [tx('details'), p.details]];
}
const dl = (rows: [string, string | null | undefined][]) => h('dl', { class: 'dl' }, rows.filter(([, v]) => v).flatMap(([k, v]) => [h('dt', null, k), h('dd', { class: 'pre' }, v as string)]));

function projectView(p: Project) {
  const rs = reqs.filter((r) => r.project_id === p.id).sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
  const cur = rs.find((r) => r.status === 'in_review' || r.status === 'sent_back') ?? rs[0];
  const busy = rs.some((r) => r.status === 'in_review');
  const answered = questions.filter((q) => q.active && q.kind === 'yesno').every((q) => ['yes', 'no'].includes(p.security?.[q.key]?.a ?? ''));
  const acts: Node[] = [h('button', { class: 'btn', onclick: () => { open = null; history.replaceState(null, '', '#projects'); render(); } }, '← ' + tx('projects'))];
  if (canPrep() && !busy && p.status !== 'cancelled') acts.push(h('button', { class: 'btn', onclick: () => editProject(p) }, t('edit')));
  if (may('security.edit') && !busy && p.status !== 'cancelled') acts.push(h('button', { class: 'btn', onclick: () => securitySheet(p) }, tx('securityQs')));
  if (may('request.submit') && !busy) {
    if (p.status === 'draft' && !rs.some((r) => r.status === 'sent_back')) acts.push(h('button', { class: 'btn p', onclick: () => submitSheet(p, 'open', answered) }, tx('sendOpen')));
    if (['approved', 'commenced'].includes(p.status)) acts.push(h('button', { class: 'btn', onclick: () => submitSheet(p, 'change', answered) }, tx('sendChange')), h('button', { class: 'btn d', onclick: () => submitSheet(p, 'cancel', true) }, tx('sendCancel')));
    if (p.status === 'cancelled') acts.push(h('button', { class: 'btn', onclick: () => submitSheet(p, 'reinstate', answered) }, tx('sendReinstate')));
  }
  if (canStart() && p.status === 'approved') acts.push(h('button', { class: 'btn p', onclick: () => commenceSheet(p) }, tx('confirmStart')));
  if (cur) acts.push(h('button', { class: 'btn ghost', onclick: () => printForm(p, cur) }, tx('print')));
  return [
    h('div', { class: 'filters' }, acts),
    p.status === 'approved' ? h('div', { class: 'banner info' }, tx('approvedBanner')) : null,
    card(tx('profile'), [h('div', { class: 'row' }, pPill(p.status), riskPill(p.risk_level), p.contract_ref ? h('span', { class: 'xs mut' }, `${tx('contract')} ${p.contract_ref}`) : null,
      p.commenced_on ? h('span', { class: 'xs mut' }, `${tx('startedOn')} ${d(p.commenced_on)}${p.commenced_by_name ? ' · ' + p.commenced_by_name : ''}`) : null), dl(profileRows(p))] as Node[]),
    card(tx('securityQs'), securityList(p), { acts: myDepts().some((x) => x.key === 'gov_comp') || may('risk.set') ? [h('button', { class: 'btn sm', onclick: () => riskSheet(p) }, tx('setRisk'))] : [] }),
    cur ? requestCard(p, cur) : null,
    rs.length > 1 ? card(tx('history'), h('ul', { class: 'list' }, rs.filter((r) => r !== cur).map((r) => h('li', null,
      h('div', { class: 'grow' }, h('div', null, h('b', null, r.doc_no), ` · ${tx(('rk_' + r.kind) as TKey)}`), h('div', { class: 'xs mut' }, [r.note, fmtDateTime(r.submitted_at, lang)].filter(Boolean).join(' · '))),
      rPill(r.status), h('button', { class: 'btn sm ghost', onclick: () => printForm(p, r) }, tx('print'))))), { flush: true }) : null,
  ];
}
function securityList(p: Project) {
  const qs = questions.filter((q) => q.active);
  if (!qs.length) return h('div', { class: 'empty' }, tx('noQuestions'));
  return h('ul', { class: 'list' }, qs.map((q) => { const a = p.security?.[q.key];
    const raised = q.kind === 'yesno' && ((a?.a === 'yes' && q.risk_if_yes) || (a?.a === 'no' && q.risk_if_no));
    return h('li', null, h('div', { class: 'grow' }, h('div', null, qText(q)), h('div', { class: 'xs mut' }, [q.dept_key ? `${tx('checkedBy')} ${dName(depts.find((x) => x.key === q.dept_key) ?? { name: q.dept_key })}` : null, a?.note].filter(Boolean).join(' · '))),
      a?.a ? h('span', { class: `pill ${raised ? (raised === 'high' ? 'red' : 'amb') : ''}` }, q.kind === 'yesno' ? tx(a.a === 'yes' ? 'yes' : 'no') : a.a) : h('span', { class: 'pill' }, tx('notAnswered')));
  }));
}

function requestCard(p: Project, r: Req) {
  const vs = reviews.filter((v) => v.request_id === r.id).sort((a, b) => a.stage - b.stage || a.sort - b.sort);
  const cs = comments.filter((c) => c.request_id === r.id);
  const stages = [...new Set(vs.map((v) => v.stage))];
  const changed = r.kind === 'change' ? diffRows(r.snapshot, p) : [];
  return card(`${r.doc_no} · ${tx(('rk_' + r.kind) as TKey)}`, [
    h('div', { class: 'row' }, rPill(r.status), h('span', { class: 'xs mut' }, `${tx('sentBy')} ${r.submitted_by_name ?? ''} · ${fmtDateTime(r.submitted_at, lang)}`)),
    r.note ? h('p', { class: 'pre' }, r.note) : null,
    changed.length ? h('div', { class: 'banner info' }, `${tx('changedSince')}: ${changed.join(', ')}`) : null,
    ...stages.map((s) => h('div', null, h('div', { class: 'dsec' }, s === stages[0] ? tx('stageDepts') : tx('stageSign')),
      h('ul', { class: 'list' }, vs.filter((v) => v.stage === s).map((v) => h('li', null,
        h('div', { class: 'grow' }, h('div', null, h('b', null, dName(v))),
          h('div', { class: 'xs mut' }, [v.decided_by_name ? `${v.decided_by_name} · ${fmtDateTime(v.decided_at!, lang)}` : reviewerText(v.dept_key), v.details].filter(Boolean).join(' · ')),
          v.status !== 'pending' && v.checklist.length ? h('div', { class: 'xs' }, v.checklist.map((i) => `${v.answers?.[i.key] ? '☑' : '☐'} ${qText(i)}`).join('   ')) : null),
        rPill(v.status === 'pending' && !v.open_now && r.status === 'in_review' ? 'waiting' : v.status),
        v.mine && v.open_now ? h('button', { class: 'btn sm p', onclick: () => reviewSheet(r, v) }, tx('review')) : null))))),
    h('div', { class: 'dsec' }, `${tx('comments')} (${cs.length})`),
    cs.length ? h('ul', { class: 'list' }, cs.map((c) => h('li', null, h('div', { class: 'grow' },
      h('div', { class: 'pre' }, c.body), h('div', { class: 'xs mut' }, [c.created_by_name, c.dept_name, fmtDateTime(c.created_at, lang)].filter(Boolean).join(' · ')))))) : null,
    h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => commentSheet(r) }, '+ ' + tx('addComment')),
      may('request.manage') && r.status === 'sent_back' ? h('button', { class: 'btn sm p', onclick: () => resubmitSheet(r) }, tx('sendAgain')) : null,
      may('request.manage') && ['in_review', 'sent_back'].includes(r.status) ? h('button', { class: 'btn sm ghost', onclick: () => withdrawSheet(r) }, tx('withdraw')) : null),
  ] as Node[]);
}
function reviewerText(key: string) {
  const x = depts.find((y) => y.key === key);
  return x ? [x.reviewer_name, x.backup_name ? `${tx('backupWord')} ${x.backup_name}` : null].filter(Boolean).join(' · ') || tx('noReviewer') : '';
}
function diffRows(a: Partial<Project>, b: Project) {
  const keys: [keyof Project, TKey][] = [['name', 'projectName'], ['customer_name', 'customer'], ['customer_address', 'address'], ['contact_name', 'contact'], ['employment_type', 'employmentType'],
    ['headcount', 'headcount'], ['contract_start', 'contractPeriod'], ['contract_end', 'contractPeriod'], ['start_on', 'startOn'], ['details', 'details']];
  return [...new Set(keys.filter(([k]) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)).map(([, l]) => tx(l)))];
}

// ---------- forms ----------
function newProject() {
  if (!contracts.length) { editProject(); return; }
  const pick = h('select', null, opt('', tx('byHand')), contracts.filter((k) => !projects.some((p) => p.contract_id === k.id)).map((k) => opt(k.id, `${k.ref} · ${k.customer_name} · ${k.title}`))) as HTMLSelectElement;
  const { close } = sheet(tx('newProject'), [field(tx('fromContract'), pick, { full: true, help: tx('fromContractHelp') })], [h('button', { type: 'submit', class: 'btn p' }, tx('next'))], () => {
    close(); const k = contracts.find((x) => x.id === pick.value); editProject(undefined, k);
  });
}
function editProject(p?: Project, k?: Contract) {
  const inp = (v: string | number | null | undefined, attrs: Record<string, unknown> = {}) => h('input', { value: v ?? '', ...attrs }) as HTMLInputElement;
  const code = inp(p?.code, { required: true, maxlength: 30 }), name = inp(p?.name ?? k?.title, { required: true });
  const cust = inp(p?.customer_name ?? k?.customer_name, { required: true }), addr = h('textarea', { rows: 2 }, p?.customer_address ?? '') as HTMLTextAreaElement;
  const cn = inp(p?.contact_name), ce = inp(p?.contact_email, { type: 'email' }), cp = inp(p?.contact_phone, { type: 'tel' });
  const et = inp(p?.employment_type, { list: 'pm-et' }), hc = inp(p?.headcount, { type: 'number', min: 0 });
  const cs = inp(p?.contract_start ?? k?.start_on, { type: 'date' }), cend = inp(p?.contract_end ?? k?.end_on, { type: 'date' });
  const so = inp(p?.start_on, { type: 'date' }), sn = inp(p?.start_note, { placeholder: tx('startNoteHint') });
  const ul = h('select', { multiple: true, size: 5 }, units.map((u) => opt(u.id, `${u.code} · ${u.name}`, p?.unit_ids.includes(u.id)))) as HTMLSelectElement;
  const rn = inp(p?.responsible_note, { placeholder: tx('responsibleHint') });
  const det = h('textarea', { rows: 3 }, p?.details ?? k?.handover_notes ?? '') as HTMLTextAreaElement;
  const etl = h('datalist', { id: 'pm-et' }, [tx('et_monthly'), tx('et_daily'), tx('et_contract'), tx('et_service')].map((v) => h('option', { value: v })));
  const { close } = sheet(p ? `${t('edit')} · ${p.code}` : tx('newProject'), [etl,
    h('div', { class: 'fg' }, field(tx('code'), code, { help: tx('codeHelp') }), field(tx('projectName'), name), field(tx('customer'), cust), field(tx('address'), addr, { full: true }),
      field(tx('contactName'), cn), field(tx('contactEmail'), ce), field(tx('contactPhone'), cp), field(tx('employmentType'), et), field(tx('headcount'), hc),
      field(tx('contractStart'), cs), field(tx('contractEnd'), cend), field(tx('startOn'), so), field(tx('startNote'), sn),
      field(tx('responsible'), ul, { help: tx('responsibleUnitsHelp') }), field(tx('responsibleNote'), rn), field(tx('details'), det, { full: true }))] as Node[],
  [h('button', { type: 'submit', class: 'btn p' }, t('save'))], async () => {
    if (!(await ensureMfa(root, render))) return;
    try {
      const x = await rpc<Project>('pm_project_save', { p: { id: p?.id ?? '', contract_id: p?.contract_id ?? k?.id ?? '', customer_id: p?.customer_id ?? k?.customer_id ?? '',
        code: code.value, name: name.value, customer_name: cust.value, customer_address: addr.value, contact_name: cn.value, contact_email: ce.value, contact_phone: cp.value,
        employment_type: et.value, headcount: hc.value, contract_start: cs.value, contract_end: cend.value, start_on: so.value, start_note: sn.value,
        unit_ids: Array.from(ul.selectedOptions).map((o) => o.value), responsible_note: rn.value, details: det.value } });
      close(); toast(tx('saved')); await loadAll(); open = projects.find((y) => y.id === x.id) ?? null; tab = 'projects'; render();
      if (!p && open) securitySheet(open);
    } catch { /* shown */ }
  });
}
function securitySheet(p: Project) {
  const qs = questions.filter((q) => q.active);
  const rows = qs.map((q) => {
    const a = p.security?.[q.key] ?? {};
    const ctl = q.kind === 'yesno'
      ? h('select', null, opt('', '—', !a.a), opt('yes', tx('yes'), a.a === 'yes'), opt('no', tx('no'), a.a === 'no')) as HTMLSelectElement
      : h('input', { value: a.a ?? '' }) as HTMLInputElement;
    const note = h('input', { value: a.note ?? '', placeholder: tx('noteHint') }) as HTMLInputElement;
    return { q, ctl, note, el: h('div', { class: 'qrow' }, h('div', null, h('b', null, qText(q)), q.help ? h('div', { class: 'xs mut' }, q.help) : null,
      q.dept_key ? h('div', { class: 'xs mut' }, `${tx('checkedBy')} ${dName(depts.find((x) => x.key === q.dept_key) ?? { name: q.dept_key })}`) : null), h('div', { class: 'fg' }, field(tx('answer'), ctl), field(tx('note'), note))) };
  });
  const { close } = sheet(`${tx('securityQs')} · ${p.code}`, [h('div', { class: 'mut sm' }, tx('securityHelp')), ...rows.map((r) => r.el)] as Node[],
  [h('button', { type: 'submit', class: 'btn p' }, t('save'))], async () => {
    const answers: Record<string, Answer> = {};
    for (const r of rows) if (r.ctl.value || r.note.value) answers[r.q.key] = { a: r.ctl.value, note: r.note.value.trim() || undefined };
    if (!(await ensureMfa(root, render))) return;
    try { const x = await rpc<Project>('pm_security_save', { p_project: p.id, p_answers: answers }); close(); toast(`${tx('saved')} ${tx('risk')}: ${tx(('risk_' + x.risk_level) as TKey)}`); await refresh(); } catch { /* shown */ }
  });
}
function riskSheet(p: Project) {
  const lvl = h('select', null, ['low', 'medium', 'high'].map((k) => opt(k, tx(('risk_' + k) as TKey), k === p.risk_level))) as HTMLSelectElement;
  const note = h('input', { placeholder: tx('riskWhy') }) as HTMLInputElement;
  const { close } = sheet(`${tx('setRisk')} · ${p.code}`, [h('div', { class: 'fg' }, field(tx('risk'), lvl), field(tx('note'), note, { full: true }))] as Node[],
  [h('button', { type: 'submit', class: 'btn p' }, t('save'))], async () => {
    if (!(await ensureMfa(root, render))) return;
    try { await rpc('pm_risk_set', { p_project: p.id, p_level: lvl.value, p_note: note.value }); close(); toast(tx('saved')); await refresh(); } catch { /* shown */ }
  });
}
function submitSheet(p: Project, kind: Req['kind'], answered: boolean) {
  if (!answered) { toast(tx('answerFirst'), 'err'); securitySheet(p); return; }
  const missing = depts.filter((x) => x.active && !x.reviewer_id && !x.backup_id);
  if (missing.length) { toast(`${tx('needReviewers')}: ${missing.map((x) => dName(x)).join(', ')}`, 'err'); return; }
  const note = h('textarea', { rows: 3, required: kind !== 'open' }) as HTMLTextAreaElement;
  const { close } = sheet(`${tx(('rk_' + kind) as TKey)} · ${p.code}`, [h('div', { class: 'mut sm' }, tx(('help_' + kind) as TKey)), field(kind === 'open' ? tx('noteOptional') : tx('whatChanges'), note, { full: true }),
    h('div', { class: 'xs mut' }, `${tx('goesTo')}: ${depts.filter((x) => x.active).map((x) => dName(x)).join(', ')}`)] as Node[],
  [h('button', { type: 'submit', class: kind === 'cancel' ? 'btn d' : 'btn p' }, tx('send'))], async () => {
    if (!(await ensureMfa(root, render))) return;
    try { const r = await rpc<Req>('pm_request_submit', { p_project: p.id, p_kind: kind, p_note: note.value }); close(); toast(`${tx('sent')} ${r.doc_no}`); await refresh(); } catch { /* shown */ }
  });
}
function reviewSheet(r: Req, v: Review) {
  const p = projects.find((x) => x.id === r.project_id);
  const boxes = v.checklist.map((i) => ({ i, box: h('input', { type: 'checkbox' }) as HTMLInputElement }));
  const details = h('textarea', { rows: 3, placeholder: tx('detailsHint') }) as HTMLTextAreaElement;
  const answers = () => Object.fromEntries(boxes.map((b) => [b.i.key, b.box.checked]));
  const send = async (decision: 'approve' | 'send_back') => {
    if (decision === 'approve' && boxes.some((b) => !b.box.checked)) { toast(tx('tickAll'), 'err'); return; }
    if (decision === 'send_back' && !details.value.trim()) { toast(tx('sayWhatChange'), 'err'); return; }
    if (!(await ensureMfa(root, render))) return;
    try { await rpc('pm_review_decide', { p_request: r.id, p_dept: v.dept_key, p_decision: decision, p_answers: answers(), p_details: details.value }); close(); toast(tx('saved')); await refresh(); } catch { /* shown */ }
  };
  const ownQs = questions.filter((q) => q.active && q.dept_key === v.dept_key);
  const { close } = sheet(`${dName(v)} · ${r.doc_no}`, [
    p ? dl(profileRows(r.snapshot as Project).slice(0, 9)) : null,
    ownQs.length && p ? h('div', null, h('div', { class: 'dsec' }, tx('securityForYou')), h('ul', { class: 'list' }, ownQs.map((q) => h('li', null, h('div', { class: 'grow' }, qText(q), p.security?.[q.key]?.note ? h('div', { class: 'xs mut' }, p.security[q.key].note!) : null),
      h('span', { class: 'pill' }, p.security?.[q.key]?.a ? (q.kind === 'yesno' ? tx(p.security[q.key].a === 'yes' ? 'yes' : 'no') : p.security[q.key].a!) : '—'))))) : null,
    h('div', { class: 'dsec' }, tx('yourChecklist')),
    boxes.length ? h('div', null, boxes.map((b) => h('label', { class: 'chk' }, b.box, ' ', qText(b.i)))) : h('div', { class: 'mut sm' }, tx('noChecklist')),
    field(tx('detailsF'), details, { full: true })] as Node[],
  [h('button', { type: 'button', class: 'btn p', onclick: () => send('approve') }, tx('approve')), h('button', { type: 'button', class: 'btn d', onclick: () => send('send_back') }, tx('sendBack'))]);
}
function commentSheet(r: Req) {
  const mine = myDepts();
  const dep = h('select', null, opt('', tx('generalComment')), mine.map((x) => opt(x.key, dName(x)))) as HTMLSelectElement;
  const body = h('textarea', { rows: 3, required: true }) as HTMLTextAreaElement;
  const { close } = sheet(`${tx('addComment')} · ${r.doc_no}`, [mine.length ? field(tx('asDept'), dep) : null, field(tx('comment'), body, { full: true })] as Node[],
  [h('button', { type: 'submit', class: 'btn p' }, tx('send'))], async () => {
    try { await rpc('pm_comment', { p_request: r.id, p_dept: dep.value, p_body: body.value }); close(); await refresh(); } catch { /* shown */ }
  });
}
function resubmitSheet(r: Req) {
  const note = h('textarea', { rows: 2 }) as HTMLTextAreaElement;
  const { close } = sheet(`${tx('sendAgain')} · ${r.doc_no}`, [h('div', { class: 'mut sm' }, tx('sendAgainHelp')), field(tx('whatFixed'), note, { full: true })] as Node[],
  [h('button', { type: 'submit', class: 'btn p' }, tx('sendAgain'))], async () => {
    if (!(await ensureMfa(root, render))) return;
    try { await rpc('pm_request_resubmit', { p_request: r.id, p_note: note.value }); close(); toast(tx('sent')); await refresh(); } catch { /* shown */ }
  });
}
function withdrawSheet(r: Req) {
  const note = h('input', { placeholder: tx('whyHint') }) as HTMLInputElement;
  const { close } = sheet(`${tx('withdraw')} · ${r.doc_no}`, [field(tx('whyHint'), note, { full: true })], [h('button', { type: 'submit', class: 'btn d' }, tx('withdraw'))], async () => {
    if (!(await ensureMfa(root, render))) return;
    try { await rpc('pm_request_withdraw', { p_request: r.id, p_note: note.value }); close(); toast(tx('saved')); await refresh(); } catch { /* shown */ }
  });
}
function commenceSheet(p: Project) {
  const on = h('input', { type: 'date', required: true, value: today(), max: today() }) as HTMLInputElement;
  const note = h('input', { placeholder: tx('startedNoteHint') }) as HTMLInputElement;
  const { close } = sheet(`${tx('confirmStart')} · ${p.code}`, [h('div', { class: 'mut sm' }, tx('confirmStartHelp')), h('div', { class: 'fg' }, field(tx('actualStart'), on), field(tx('note'), note))] as Node[],
  [h('button', { type: 'submit', class: 'btn p' }, tx('confirmStart'))], async () => {
    if (!(await ensureMfa(root, render))) return;
    try { await rpc('pm_commence', { p_project: p.id, p_on: on.value, p_note: note.value }); close(); toast(tx('startedToast')); await refresh(); } catch { /* shown */ }
  });
}

// ---------- printout (FM-BDD-01 layout, names and dates in place of signatures) ----------
function printForm(p: Project, r: Req) {
  const s = (r.snapshot ?? p) as Project;
  const vs = reviews.filter((v) => v.request_id === r.id).sort((a, b) => a.stage - b.stage || a.sort - b.sort);
  const sign = (v?: Review) => (v && v.status === 'approved' ? `${v.decided_by_name ?? ''} · ${d(v.decided_at)}` : v?.status === 'sent_back' ? tx('rs_sent_back') : '');
  const kinds: Req['kind'][] = ['open', 'change', 'cancel', 'reinstate'];
  const doc = h('div', { class: 'printdoc pmform' },
    h('div', { class: 'pmhead' }, h('div', null, h('b', null, tx('formTitle')), h('div', { class: 'xs' }, `${tx('docNo')} ${r.doc_no}`)),
      h('div', { class: 'xs' }, kinds.map((k) => h('div', null, `${k === r.kind ? '●' : '○'} ${tx(('rk_' + k) as TKey)}`)))),
    dl(profileRows(s)),
    r.note ? h('p', { class: 'pre' }, `${tx('noteF')}: ${r.note}`) : null,
    h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, tx('department')), h('th', null, tx('detailsF')), h('th', null, tx('signedBy')))),
      h('tbody', null, vs.map((v) => h('tr', null, h('td', null, dName(v)),
        h('td', { class: 'pre' }, [v.checklist.map((i) => `${v.answers?.[i.key] ? '☑' : '☐'} ${qText(i)}`).join('\n'), v.details].filter(Boolean).join('\n')), h('td', null, sign(v)))))),
    h('div', { class: 'xs mut' }, `${tx('preparedBy')} ${r.submitted_by_name ?? ''} · ${d(r.submitted_at)} · ${tx('printedNote')}`));
  document.querySelectorAll('.printdoc').forEach((x) => x.remove());
  document.body.append(doc);
  window.print();
  setTimeout(() => doc.remove(), 1000);
}

// ---------- settings ----------
function settingsView() {
  return [
    h('div', { class: 'banner info' }, tx('settingsHelp')),
    card(tx('departments'), h('ul', { class: 'list' }, depts.map((x) => h('li', { class: 'r', onclick: () => editDept(x) },
      h('div', { class: 'grow' }, h('div', null, h('b', null, dName(x)), !x.active ? h('span', { class: 'pill' }, tx('inactive')) : null),
        h('div', { class: 'xs mut' }, [x.stage === 1 ? tx('stageDepts') : `${tx('stepN')} ${x.stage}`, reviewerText(x.key), `${x.checklist.length} ${tx('checkItems')}`].join(' · '))),
      !x.reviewer_id && !x.backup_id && x.active ? h('span', { class: 'pill red' }, tx('noReviewer')) : null))), { flush: true, acts: [h('button', { class: 'btn sm', onclick: () => editDept() }, '+ ' + tx('department'))] }),
    card(tx('securityQs'), h('ul', { class: 'list' }, questions.map((q) => h('li', { class: 'r', onclick: () => editQuestion(q) },
      h('div', { class: 'grow' }, h('div', null, qText(q), !q.active ? h('span', { class: 'pill' }, tx('inactive')) : null),
        h('div', { class: 'xs mut' }, [q.kind === 'yesno' ? tx('kindYesNo') : tx('kindText'), q.risk_if_yes ? `${tx('yes')} → ${tx(('risk_' + q.risk_if_yes) as TKey)}` : null,
          q.risk_if_no ? `${tx('no')} → ${tx(('risk_' + q.risk_if_no) as TKey)}` : null, q.dept_key ? `${tx('checkedBy')} ${dName(depts.find((x) => x.key === q.dept_key) ?? { name: q.dept_key })}` : null].filter(Boolean).join(' · ')))))),
    { flush: true, acts: [h('button', { class: 'btn sm', onclick: () => editQuestion() }, '+ ' + tx('question'))] }),
  ];
}
function personSelect(sel: string | null) {
  return h('select', null, opt('', '—', !sel), people.map((p) => opt(p.id, `${p.full_name}${p.unit_name ? ' · ' + p.unit_name : ''}`, p.id === sel))) as HTMLSelectElement;
}
function editDept(x?: Dept) {
  const key = h('input', { value: x?.key ?? '', required: true, pattern: '[a-z_]{2,30}', disabled: x ? true : undefined }) as HTMLInputElement;
  const name = h('input', { value: x?.name ?? '', required: true }) as HTMLInputElement, nameTh = h('input', { value: x?.name_th ?? '' }) as HTMLInputElement;
  const stage = h('select', null, [1, 2, 3, 4, 5].map((s) => opt(String(s), s === 1 ? tx('stageDepts') : `${tx('stepN')} ${s}`, s === (x?.stage ?? 1)))) as HTMLSelectElement;
  const sort = h('input', { type: 'number', value: x?.sort ?? depts.length + 1 }) as HTMLInputElement;
  const rev = personSelect(x?.reviewer_id ?? null), bak = personSelect(x?.backup_id ?? null);
  const active = h('input', { type: 'checkbox', checked: x ? x.active : true }) as HTMLInputElement;
  const items: CheckItem[] = [...(x?.checklist ?? [])];
  const box = h('div', null);
  const draw = () => box.replaceChildren(...items.map((it, i) => {
    const q = h('input', { value: it.q, placeholder: tx('checkQ') }) as HTMLInputElement, qt = h('input', { value: it.q_th ?? '', placeholder: tx('checkQTh') }) as HTMLInputElement;
    q.addEventListener('input', () => { it.q = q.value; }); qt.addEventListener('input', () => { it.q_th = qt.value; });
    return h('div', { class: 'row' }, h('div', { class: 'grow fg' }, q, qt), h('button', { type: 'button', class: 'btn sm ghost', onclick: () => { items.splice(i, 1); draw(); } }, '×'));
  }));
  draw();
  const { close } = sheet(x ? `${t('edit')} · ${dName(x)}` : tx('department'), [
    h('div', { class: 'fg' }, field(tx('deptKey'), key, { help: tx('deptKeyHelp') }), field(tx('deptName'), name), field(tx('deptNameTh'), nameTh), field(tx('when'), stage, { help: tx('stageHelp') }), field(tx('order'), sort),
      field(tx('reviewer'), rev, { help: tx('reviewerHelp') }), field(tx('backup'), bak, { help: tx('backupHelp') })),
    h('div', { class: 'dsec' }, tx('checklist')), box, h('button', { type: 'button', class: 'btn sm', onclick: () => { items.push({ key: 'c' + Math.random().toString(36).slice(2, 8), q: '' }); draw(); } }, '+ ' + tx('checkItem')),
    h('label', { class: 'chk' }, active, ' ', tx('deptActive'))] as Node[],
  [h('button', { type: 'submit', class: 'btn p' }, t('save'))], async () => {
    if (!(await ensureMfa(root, render))) return;
    try { await rpc('pm_department_save', { p: { key: x?.key ?? key.value, name: name.value, name_th: nameTh.value, stage: stage.value, sort: sort.value, reviewer_id: rev.value, backup_id: bak.value,
      checklist: items.filter((i) => i.q.trim()).map((i) => ({ key: i.key, q: i.q.trim(), q_th: i.q_th?.trim() || null })), active: active.checked } }); close(); toast(tx('saved')); await refresh(); } catch { /* shown */ }
  });
}
function editQuestion(q?: Question) {
  const qq = h('input', { value: q?.q ?? '', required: true }) as HTMLInputElement, qt = h('input', { value: q?.q_th ?? '' }) as HTMLInputElement, help = h('input', { value: q?.help ?? '' }) as HTMLInputElement;
  const kind = h('select', null, opt('yesno', tx('kindYesNo'), q?.kind !== 'text'), opt('text', tx('kindText'), q?.kind === 'text')) as HTMLSelectElement;
  const lv = (v: string | null) => h('select', null, opt('', tx('noChange'), !v), opt('medium', tx('risk_medium'), v === 'medium'), opt('high', tx('risk_high'), v === 'high')) as HTMLSelectElement;
  const ry = lv(q?.risk_if_yes ?? null), rn = lv(q?.risk_if_no ?? null);
  const dep = h('select', null, opt('', '—', !q?.dept_key), depts.map((x) => opt(x.key, dName(x), x.key === q?.dept_key))) as HTMLSelectElement;
  const sort = h('input', { type: 'number', value: q?.sort ?? questions.length + 1 }) as HTMLInputElement;
  const active = h('input', { type: 'checkbox', checked: q ? q.active : true }) as HTMLInputElement;
  const { close } = sheet(q ? t('edit') : tx('question'), [h('div', { class: 'fg' }, field(tx('questionF'), qq, { full: true }), field(tx('questionTh'), qt, { full: true }), field(tx('helpF'), help, { full: true }),
    field(tx('answerKind'), kind), field(tx('ifYes'), ry), field(tx('ifNo'), rn), field(tx('checkedByF'), dep, { help: tx('checkedByHelp') }), field(tx('order'), sort)),
    h('label', { class: 'chk' }, active, ' ', tx('qActive'))] as Node[],
  [h('button', { type: 'submit', class: 'btn p' }, t('save'))], async () => {
    if (!(await ensureMfa(root, render))) return;
    try { await rpc('pm_question_save', { p: { id: q?.id ?? '', key: q?.key ?? '', q: qq.value, q_th: qt.value, help: help.value, kind: kind.value, risk_if_yes: ry.value, risk_if_no: rn.value,
      dept_key: dep.value, sort: sort.value, active: active.checked } }); close(); toast(tx('saved')); await refresh(); } catch { /* shown */ }
  });
}

start().catch((e) => notice(root, tx('title'), errText(e)));
