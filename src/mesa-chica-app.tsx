import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import SiApplemusic from '@icons-pack/react-simple-icons/icons/SiApplemusic';
import SiMax from '@icons-pack/react-simple-icons/icons/SiMax';
import SiMercadopago from '@icons-pack/react-simple-icons/icons/SiMercadopago';
import SiMovistar from '@icons-pack/react-simple-icons/icons/SiMovistar';
import SiNetflix from '@icons-pack/react-simple-icons/icons/SiNetflix';
import SiSpotify from '@icons-pack/react-simple-icons/icons/SiSpotify';
import SiYoutube from '@icons-pack/react-simple-icons/icons/SiYoutube';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CreditCard,
  BriefcaseBusiness,
  Home,
  Landmark,
  List,
  LogOut,
  Moon,
  Pencil,
  Plus,
  Receipt,
  Search,
  Sun,
  UserRound,
  Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  correctEntry,
  deleteEntry,
  formatMoney,
  formatTimestamp,
  getInitialState,
  recordEntry,
  recordTransfer,
  setCommitmentPaid,
  saveCommitments,
  saveCommitmentAdjustment,
  totalBalanceCents,
  type Commitment,
  type EntryKind,
  type HouseholdAccount,
  type HouseholdState,
  type LedgerEntry,
} from './ledger';
import { useSharedHousehold, type SharedHousehold } from './shared-household';
import { supabase } from './supabase-client';

const MOTION_VARIANTS = {
  enter: { opacity: 0, y: 14 },
  center: { opacity: 1, y: 0 },
};

type AppTab = 'home' | 'activity' | 'agenda';
type ThemeMode = 'light' | 'dark';
type HorizonId = '7days' | 'month' | 'tomorrow' | 'custom';
type Horizon = { id: HorizonId; label: string; days: number };
type CommitmentSaveState = 'idle' | 'sending' | 'saved';
type ScheduledCommitment = Commitment & { dueDays: number; detail: string; cycle: string };

function daysToMonthEnd() {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate() - today.getDate();
}
function dateInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function nextDueDate(dayOfMonth: number) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dueThisMonth = new Date(today.getFullYear(), today.getMonth(), Math.min(dayOfMonth, new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()));
  if (dueThisMonth >= today) return dateInputValue(dueThisMonth);
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const dueNextMonth = new Date(nextMonth.getFullYear(), nextMonth.getMonth(), Math.min(dayOfMonth, new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate()));
  return dateInputValue(dueNextMonth);
}
function daysUntilDate(dateValue: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${dateValue}T00:00:00`);
  return Math.max(0, Math.round((target.getTime() - today.getTime()) / 86_400_000));
}
function cycleLabel(cycle: string) {
  return new Date(`${cycle}-01T12:00:00`).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
}

const horizons: Horizon[] = [
  { id: '7days', label: 'Próximos 7 días', days: 7 },
  { id: 'month', label: 'Fin de mes', days: 30 },
  { id: 'tomorrow', label: 'Hasta mañana', days: 1 },
  { id: 'custom', label: 'Elegir fecha', days: 30 },
];

function commitmentAmountCents(commitment: Commitment, exchangeRate?: number) {
  if (commitment.currency !== 'USD' || !commitment.usdAmountCents) return commitment.amountCents;
  const rate = exchangeRate ?? (commitment.arsPerUsdCents ?? 0) / 100;
  if (!rate) return commitment.amountCents;
  return Math.round(commitment.usdAmountCents * rate * (1 + ((commitment.taxPercent ?? 0) + (commitment.ivaPercent ?? 0)) / 100));
}

function occurrencesFor(commitment: Commitment, daysAhead: number, exchangeRate?: number): ScheduledCommitment[] {
  const today = new Date();
  const estimateCents = commitmentAmountCents(commitment, exchangeRate);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const lastMonth = new Date(today.getFullYear(), today.getMonth() + Math.ceil(daysAhead / 28) + 1, 1);
  const occurrences: ScheduledCommitment[] = [];
  for (let month = new Date(today.getFullYear(), today.getMonth(), 1); month <= lastMonth; month = new Date(month.getFullYear(), month.getMonth() + 1, 1)) {
    const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const dueDate = new Date(month.getFullYear(), month.getMonth(), Math.min(commitment.dayOfMonth, daysInMonth));
    const dueDays = Math.ceil((dueDate.getTime() - start.getTime()) / 86_400_000);
    if (dueDays < 0 || dueDays > daysAhead) continue;
    const detail = commitment.category === 'Círculo de ahorro'
      ? (() => {
          const people = commitment.participants ?? [];
          const order = commitment.payoutOrder ?? [];
          const start = commitment.startsOn ?? `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
          const [startYear, startMonth] = start.split('-').map(Number);
          const offset = (month.getFullYear() - startYear) * 12 + month.getMonth() - (startMonth - 1);
          const receiver = order.length && offset >= 0 ? order[offset % order.length] : '';
          return `Círculo · ${people.length} integrantes · fondo ${formatMoney(estimateCents * people.length)}${receiver ? ` · cobra ${receiver}` : ''}`;
        })()
      : `${commitment.category} · ${commitment.note ?? 'Mensual'}`;
    occurrences.push({
      ...commitment,
      amountCents: estimateCents,
      dueDays,
      cycle: `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`,
      detail,
    });
  }
  return occurrences;
}

const currencyInput = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const amountToInput = (amountCents: number) => currencyInput.format(amountCents / 100);

type BrandIcon = typeof SiNetflix;
type ServiceOption = { name: string; category: string; keywords: string; mark: string; color: string; logo?: BrandIcon };
const serviceCatalog: ServiceOption[] = [
  { name: 'Edenor', category: 'Servicios', keywords: 'luz electricidad energía', mark: 'e', color: '#0086c9' },
  { name: 'Edesur', category: 'Servicios', keywords: 'luz electricidad energía', mark: 'E', color: '#ed1c24' },
  { name: 'AySA', category: 'Servicios', keywords: 'agua servicio sanitario', mark: 'AySA', color: '#1689c7' },
  { name: 'Metrogas', category: 'Servicios', keywords: 'gas factura', mark: 'MG', color: '#00a5df' },
  { name: 'Personal Flow', category: 'Servicios', keywords: 'internet cable teléfono celular', mark: 'flow', color: '#7146df' },
  { name: 'Claro', category: 'Servicios', keywords: 'internet teléfono celular', mark: 'claro', color: '#e30613' },
  { name: 'Movistar', category: 'Servicios', keywords: 'internet teléfono celular', mark: 'M', color: '#019df4', logo: SiMovistar },
  { name: 'Netflix', category: 'Suscripciones', keywords: 'películas series streaming', mark: 'N', color: '#e50914', logo: SiNetflix },
  { name: 'Spotify', category: 'Suscripciones', keywords: 'música audio streaming', mark: 'S', color: '#1ed760', logo: SiSpotify },
  { name: 'YouTube Premium', category: 'Suscripciones', keywords: 'youtube música videos', mark: '▶', color: '#ff0033', logo: SiYoutube },
  { name: 'Disney+', category: 'Suscripciones', keywords: 'películas series streaming', mark: 'D+', color: '#113ccf' },
  { name: 'Prime Video', category: 'Suscripciones', keywords: 'amazon películas series streaming', mark: 'prime', color: '#00a8e1' },
  { name: 'Max', category: 'Suscripciones', keywords: 'hbo películas series streaming', mark: 'M', color: '#5825d2', logo: SiMax },
  { name: 'Apple Music', category: 'Suscripciones', keywords: 'música audio', mark: '♫', color: '#fa243c', logo: SiApplemusic },
  { name: 'Mercado Pago', category: 'Otros', keywords: 'billetera pago', mark: 'MP', color: '#00a6e8', logo: SiMercadopago },
];

function normalizeSearch(value: string) {
  return value.toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function ServiceBrand({ serviceName, size = 26 }: { serviceName: string; size?: number }) {
  const service = serviceCatalog.find((item) => normalizeSearch(item.name) === normalizeSearch(serviceName));
  const Logo = service?.logo;
  const mark = service?.mark ?? serviceName.trim().slice(0, 1).toLocaleUpperCase('es-AR');
  return <span className="mc-service-brand" style={{ color: service?.color ?? '#805b69', backgroundColor: `${service?.color ?? '#805b69'}18`, width: size, height: size }} aria-hidden="true">
    {Logo ? <Logo size={Math.round(size * 0.62)} color="default" /> : <span>{mark || '?'}</span>}
  </span>;
}

function ServiceSearch({ selectedName, category, query, onQueryChange, onSelect }: { selectedName: string; category: string; query: string; onQueryChange: (value: string) => void; onSelect: (service: ServiceOption) => void }) {
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const search = normalizeSearch(query);
  const matches = serviceCatalog.filter((service) => {
    if (!search) return service.category === category;
    return normalizeSearch(`${service.name} ${service.category} ${service.keywords}`).includes(search);
  }).slice(0, 6);

  return <div className="mc-service-search">
    <label className="mc-field" htmlFor="service-search"><span>Buscar servicio <small>Opcional</small></span>
      <span className="mc-service-search-input"><Search size={16} /><input id="service-search" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls="service-results" autoComplete="off" value={query} placeholder="Netflix, Edenor, internet…" onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onChange={(event) => { onQueryChange(event.target.value); setOpen(true); }} onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); if (event.key === 'Enter' && matches.length === 1) { event.preventDefault(); onSelect(matches[0]); onQueryChange(matches[0].name); setOpen(false); } }} /></span>
    </label>
    <AnimatePresence initial={false}>
      {open && <motion.div id="service-results" className="mc-service-results" role="listbox" aria-label="Servicios sugeridos" initial={reduceMotion ? false : { opacity: 0, y: -4, height: 0 }} animate={{ opacity: 1, y: 0, height: 'auto' }} exit={reduceMotion ? undefined : { opacity: 0, y: -4, height: 0 }} transition={{ duration: reduceMotion ? 0 : 0.15 }}>
        {matches.map((service) => <button type="button" role="option" aria-selected={normalizeSearch(selectedName) === normalizeSearch(service.name)} key={service.name} onPointerDown={(event) => event.preventDefault()} onClick={() => { onSelect(service); onQueryChange(service.name); setOpen(false); }}><ServiceBrand serviceName={service.name} /><span><strong>{service.name}</strong><small>{service.category}</small></span><ChevronRight size={15} /></button>)}
        {matches.length === 0 && <p>No encontramos ese servicio. Podés escribirlo abajo y guardar su nombre.</p>}
      </motion.div>}
    </AnimatePresence>
  </div>;
}

function parseAmountToCents(value: string) {
  const normalized = value.trim().replace(/\s/g, '');
  const hasDecimalComma = /,[0-9]{1,2}$/.test(normalized);
  const canonical = hasDecimalComma
    ? normalized.replace(/\./g, '').replace(',', '.')
    : normalized.replace(/[.,]/g, '');
  const amount = Number(canonical);
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

function dateAfter(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }).replace('.', '');
}

function AccountBrand({ account }: { account: HouseholdAccount }) {
  if (account.kind === 'banco' && account.institution === 'Banco Provincia') {
    return (
      <span className="mc-account-icon mc-brand-provincia" role="img" aria-label="Logo Banco Provincia">
        <img className="mc-provincia-logo" src={`${import.meta.env.BASE_URL}logos/banco-provincia.svg`} alt="" />
      </span>
    );
  }
  const walletProvider = normalizeSearch(account.institution ?? account.name);
  const defaultFamilyWallet = !account.institution && account.id === 'wallet' && walletProvider === 'billetera familiar';
  if (account.kind === 'billetera' && (walletProvider.includes('mercado pago') || defaultFamilyWallet)) {
    return <span className="mc-account-icon mc-account-icon-billetera mc-account-icon-mercado-pago" role="img" aria-label="Logo Mercado Pago"><SiMercadopago size={15} color="default" /></span>;
  }
  const Icon = account.kind === 'billetera' ? Wallet : account.kind === 'efectivo' ? Banknote : Landmark;
  return <span className={`mc-account-icon mc-account-icon-${account.kind}`}><Icon size={15} aria-hidden="true" /></span>;
}

function MovementOrigin({ entry }: { entry: LedgerEntry }) {
  if (entry.kind === 'transfer') return <ArrowRight size={16} aria-label="Transferencia" />;
  if (entry.creditCardPurchase) return <CreditCard size={16} aria-label={`Compra con tarjeta ${entry.cardLabel ?? ''}`} />;
  if (entry.kind === 'income' && entry.source?.toLocaleLowerCase('es-AR') === 'uber') {
    return <span className="mc-uber-mark" role="img" aria-label="Ingreso de Uber">Uber</span>;
  }
  if (entry.kind === 'income') return <BriefcaseBusiness size={16} aria-label={`Ingreso de ${entry.source ?? 'trabajo'}`} />;
  return <CreditCard size={16} aria-label="Gasto" />;
}

export function App() {
  const cloud = useSharedHousehold();
  if (cloud.configured && cloud.loading && !cloud.session) return <CloudGate cloud={cloud} />;
  if (cloud.configured && !cloud.session) return <CloudGate cloud={cloud} />;
  if (cloud.configured && cloud.session && !cloud.householdInfo) return <CloudGate cloud={cloud} />;
  return <HouseholdApp cloud={cloud} />;
}

function CloudGate({ cloud }: { cloud: SharedHousehold }) {
  const [houseName, setHouseName] = useState('Mi hogar');
  const [inviteCode, setInviteCode] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    await action();
    setBusy(false);
  }
  return <div className="mc-gate-wrap"><section className="mc-gate-card">
    <img className="mc-logo" src={`${import.meta.env.BASE_URL}icon.svg`} alt="" />
    <p className="mc-eyebrow">Mesa Chica · hogar compartido</p>
    {!cloud.configured ? <>
      <h1>Un solo fondo, a la vista de todos.</h1>
      <p>El modo local está listo para probar en este dispositivo. Para compartir datos entre personas hay que conectar el proyecto de Google y Supabase.</p>
      <p className="mc-gate-help">Copiá <code>.env.example</code> a <code>.env.local</code>, cargá las claves públicas de Supabase y aplicá la migración indicada en <code>GOOGLE_Y_MULTIUSUARIO.md</code>.</p>
    </> : !cloud.session ? <>
      <h1>El dinero de la casa, transparente.</h1>
      <p>Entrá con Google para ver y registrar los mismos movimientos que el resto del hogar.</p>
      <button className="mc-primary-cta" disabled={busy} onClick={() => void run(cloud.signInWithGoogle)} type="button">Continuar con Google <ArrowRight size={17} /></button>
    </> : <>
      <h1>Conectá tu hogar</h1>
      <p>Creá un hogar nuevo o ingresá el código que te compartió otra persona. Se admiten hasta cinco integrantes.</p>
      <form className="mc-entry-form" onSubmit={(event) => { event.preventDefault(); void run(() => cloud.createHousehold(houseName)); }}>
        <label className="mc-field"><span>Nombre del hogar</span><input className="mc-text-input" required minLength={2} maxLength={60} value={houseName} onChange={(event) => setHouseName(event.target.value)} /></label>
        <button className="mc-primary-cta" disabled={busy} type="submit">Crear hogar <ArrowRight size={17} /></button>
      </form>
      <form className="mc-entry-form mc-gate-join" onSubmit={(event) => { event.preventDefault(); void run(() => cloud.joinHousehold(inviteCode)); }}>
        <label className="mc-field"><span>Código de invitación</span><input className="mc-text-input" value={inviteCode} onChange={(event) => setInviteCode(event.target.value.toUpperCase())} placeholder="Ej. A1B2C3D4" /></label>
        <button className="mc-secondary-button" disabled={busy || inviteCode.length < 4} type="submit">Unirme al hogar</button>
      </form>
    </>}
    {cloud.error && <p className="mc-error" role="alert">{cloud.error}</p>}
  </section></div>;
}

function HouseholdApp({ cloud }: { cloud: SharedHousehold }) {
  const reduceMotion = useReducedMotion();
  const [toastMessage, setToastMessage] = useState('');
  const household = cloud.household;
  const setHousehold = cloud.updateHousehold;
  const [editingCommitment, setEditingCommitment] = useState<ScheduledCommitment | Commitment | null>(null);
  const [commitmentSaveState, setCommitmentSaveState] = useState<CommitmentSaveState>('idle');
  const [commitmentArrowDistance, setCommitmentArrowDistance] = useState(0);
  const commitmentSaveTimer = useRef<number | null>(null);
  const [serviceQuery, setServiceQuery] = useState('');
  const [commitmentCurrency, setCommitmentCurrency] = useState<'ARS' | 'USD'>('ARS');
  const [commitmentAmountText, setCommitmentAmountText] = useState('');
  const [commitmentApplyPerception, setCommitmentApplyPerception] = useState(false);
  const [commitmentApplyDigitalIva, setCommitmentApplyDigitalIva] = useState(false);
  const [commitmentDueDate, setCommitmentDueDate] = useState(() => nextDueDate(1));
  const [commitmentDay, setCommitmentDay] = useState(1);
  const [adjustingCommitment, setAdjustingCommitment] = useState<ScheduledCommitment | null>(null);
  const [agendaDate, setAgendaDate] = useState(() => {
    const today = new Date();
    return dateInputValue(new Date(today.getFullYear(), today.getMonth() + 1, 0));
  });
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try { return localStorage.getItem('mesa-chica-theme') === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
  });
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const [horizonId, setHorizonId] = useState<HorizonId>('month');
  const [sheetMode, setSheetMode] = useState<'new' | 'correct' | null>(null);
  const [targetEntryId, setTargetEntryId] = useState<string | null>(null);
  const [kind, setKind] = useState<EntryKind>('expense');
  const [isTransfer, setIsTransfer] = useState(false);
  const [toAccountId, setToAccountId] = useState(household.accounts[1]?.id ?? '');
  const [deleteTarget, setDeleteTarget] = useState<LedgerEntry | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [isCardPurchase, setIsCardPurchase] = useState(false);
  const [applyUsdTax, setApplyUsdTax] = useState(true);
  const [applyDigitalIva, setApplyDigitalIva] = useState(false);
  const [cardCommitmentId, setCardCommitmentId] = useState('');
  const [usdText, setUsdText] = useState('');
  const [dailyRate, setDailyRate] = useState<{ arsPerUsd: number; date: string; source: string } | null>(null);
  const [commitmentError, setCommitmentError] = useState('');
  const [showSetupIntro, setShowSetupIntro] = useState(() => !household.setupCompleted && !(household.commitments?.length));
  const [incomeSource, setIncomeSource] = useState('Trabajo');
  const [amountText, setAmountText] = useState('');
  const [concept, setConcept] = useState('');
  const [accountId, setAccountId] = useState(household.accounts[0]?.id ?? '');
  const [paymentAccountId, setPaymentAccountId] = useState(household.accounts[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedCustomDate, setSelectedCustomDate] = useState(() => {
    const today = new Date();
    today.setDate(today.getDate() + 30);
    return dateInputValue(today);
  });
  useEffect(() => {
    if (!toastMessage) return;
    const timeout = window.setTimeout(() => setToastMessage(''), 2200);
    return () => window.clearTimeout(timeout);
  }, [toastMessage]);
  function showToast(message: string) {
    setToastMessage(message);
  }
  function openCommitmentEditor(commitment: ScheduledCommitment | Commitment) {
    if (commitmentSaveTimer.current !== null) window.clearTimeout(commitmentSaveTimer.current);
    commitmentSaveTimer.current = null;
    setCommitmentSaveState('idle');
    setCommitmentError('');
    setServiceQuery(serviceCatalog.find((service) => normalizeSearch(service.name) === normalizeSearch(commitment.name))?.name ?? '');
    setCommitmentCurrency(commitment.currency ?? 'ARS');
    const amountToEdit = commitment.currency === 'USD' ? commitment.usdAmountCents ?? 0 : commitment.amountCents;
    setCommitmentAmountText(amountToEdit ? amountToInput(amountToEdit) : '');
    setCommitmentApplyPerception((commitment.taxPercent ?? 0) > 0);
    setCommitmentApplyDigitalIva((commitment.ivaPercent ?? 0) > 0);
    setCommitmentDueDate(nextDueDate(commitment.dayOfMonth));
    setCommitmentDay(commitment.dayOfMonth);
    setEditingCommitment(commitment);
  }
  function closeCommitmentEditor() {
    if (commitmentSaveTimer.current !== null) window.clearTimeout(commitmentSaveTimer.current);
    commitmentSaveTimer.current = null;
    setCommitmentSaveState('idle');
    setCommitmentError('');
    setServiceQuery('');
    setCommitmentCurrency('ARS');
    setCommitmentAmountText('');
    setCommitmentApplyPerception(false);
    setCommitmentApplyDigitalIva(false);
    setCommitmentDay(1);
    setEditingCommitment(null);
  }
  const familyBalance = totalBalanceCents(household);
  const commitments = household.commitments ?? [];
  const selectedCommitmentService = editingCommitment ? serviceCatalog.find((service) => normalizeSearch(service.name) === normalizeSearch(editingCommitment.name)) : undefined;
  const openingAccountIds = new Set(household.entries.filter((entry) => !entry.deletedAt && entry.kind === 'income' && entry.source === 'Saldo de apertura').map((entry) => entry.accountId));
  const openingBalanceOnly = household.entries.every((entry) => entry.deletedAt || (entry.kind === 'income' && entry.source === 'Saldo de apertura'));
  const nextOpeningAccount = household.accounts.find((account) => !openingAccountIds.has(account.id));
  const showOpeningBalanceAction = openingBalanceOnly && Boolean(nextOpeningAccount);
  const cardCommitments = commitments.filter((item) => item.category === 'Tarjetas');
  const reservationSchedule = commitments.flatMap((item) => occurrencesFor(item, 730, dailyRate?.arsPerUsd));
  const latestAdjustment = (commitmentId: string, cycle: string) => [...(household.commitmentAdjustments ?? [])]
    .reverse().find((adjustment) => adjustment.commitmentId === commitmentId && adjustment.cycle === cycle);
  const cardChargesFor = (commitmentId: string, cycle: string) => household.entries.filter((entry) => !entry.deletedAt && entry.creditCardPurchase && entry.cardCommitmentId === commitmentId && entry.cardCycle === cycle).reduce((sum, entry) => {
    if (!entry.usdAmountCents) return sum + entry.amountCents;
    const rate = dailyRate?.arsPerUsd ?? (entry.arsPerUsdCents ?? 0) / 100;
    return sum + Math.round(entry.usdAmountCents * rate * (1 + ((entry.taxPercent ?? 30) + (entry.ivaPercent ?? 0)) / 100));
  }, 0);
  const reservationAmount = (commitment: Commitment, cycle: string) => (latestAdjustment(commitment.id, cycle)?.amountCents ?? commitmentAmountCents(commitment, dailyRate?.arsPerUsd)) + cardChargesFor(commitment.id, cycle);
  const isPaid = (commitmentId: string, cycle: string) => (household.commitmentPayments ?? []).some((payment) => payment.commitmentId === commitmentId && payment.cycle === cycle && payment.paid);
  const agendaDays = daysUntilDate(agendaDate);
  const agendaReservations = reservationSchedule
    .filter((reservation) => reservation.dueDays <= agendaDays && !isPaid(reservation.id, reservation.cycle))
    .reduce((total, reservation) => total + reservationAmount(reservation, reservation.cycle), 0);
  const horizon = horizons.find((option) => option.id === horizonId) ?? horizons[1];
  const selectedDays = horizonId === 'custom'
    ? daysUntilDate(selectedCustomDate)
    : horizonId === 'month' ? daysToMonthEnd() : horizon.days;
  const currentReservations = useMemo(
    () => reservationSchedule
      .filter((reservation) => reservation.dueDays <= selectedDays && !isPaid(reservation.id, reservation.cycle))
      .reduce((total, reservation) => total + reservationAmount(reservation, reservation.cycle), 0),
    [selectedDays, household.commitments, household.commitmentAdjustments, household.commitmentPayments, household.entries, dailyRate],
  );
  const availableBalance = Math.max(0, familyBalance - currentReservations);
  const selectedEntry = household.entries.find((entry) => entry.id === targetEntryId) ?? null;
  const userMetadata = cloud.session?.user.user_metadata ?? {};
  const profileName = String(userMetadata.full_name ?? userMetadata.name ?? cloud.session?.user.email?.split('@')[0] ?? household.activeMember ?? 'Invitado').trim() || 'Invitado';
  const avatarCandidate = userMetadata.avatar_url ?? userMetadata.picture ?? userMetadata.avatar;
  const profileImage = typeof avatarCandidate === 'string' ? avatarCandidate : '';
  const profileInitials = profileName.split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toLocaleUpperCase('es-AR');

  useEffect(() => {
    try { localStorage.setItem('mesa-chica-theme', themeMode); } catch { /* El tema sigue funcionando en esta sesión. */ }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeMode === 'dark' ? '#1d191d' : '#fef9ed');
  }, [themeMode]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!profileMenuRef.current?.contains(event.target as Node)) setProfileMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [profileMenuOpen]);

  useEffect(() => () => {
    if (commitmentSaveTimer.current !== null) window.clearTimeout(commitmentSaveTimer.current);
  }, []);

  useEffect(() => {
    if (!sheetMode) return;
    document.body.classList.add('mc-sheet-open');
    return () => document.body.classList.remove('mc-sheet-open');
  }, [sheetMode]);

  function showEntryForm(nextKind: EntryKind, entry?: LedgerEntry) {
    setIsTransfer(entry?.kind === 'transfer');
    setIsCardPurchase(Boolean(entry?.creditCardPurchase));
    setApplyUsdTax(entry?.taxPercent !== 0);
    setApplyDigitalIva(Boolean(entry?.ivaPercent));
    setCardCommitmentId('');
    setUsdText(entry?.usdAmountCents ? amountToInput(entry.usdAmountCents) : '');
    setKind(entry?.kind ?? nextKind);
    setIncomeSource(entry?.source ?? 'Trabajo');
    setAmountText(entry ? amountToInput(entry.amountCents) : '');
    setConcept(entry?.concept ?? '');
    setCardCommitmentId(entry?.cardCommitmentId ?? '');
    setAccountId(entry?.accountId ?? household.accounts[0]?.id ?? '');
    setToAccountId(entry?.transferToAccountId ?? household.accounts[1]?.id ?? '');
    setReason('');
    setSubmitError('');
    setTargetEntryId(entry?.id ?? null);
    setSheetMode(entry ? 'correct' : 'new');
  }

  function showTransferForm() {
    setIsTransfer(true);
    setKind('expense');
    setAmountText('');
    setConcept('Transferencia entre cuentas');
    setAccountId(household.accounts[0]?.id ?? '');
    setToAccountId(household.accounts[1]?.id ?? '');
    setReason('');
    setSubmitError('');
    setTargetEntryId(null);
    setSheetMode('new');
  }

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        type DailyRateQuote = { arsPerUsd: number; date: string; source: string };
        let quote: DailyRateQuote | null = null;
        if (supabase) {
          const { data, error } = await supabase.functions.invoke('bna-rate');
          if (error) throw error;
          quote = data as DailyRateQuote;
        } else {
          const response = await fetch('/.netlify/functions/bna-rate');
          if (!response.ok) return;
          quote = await response.json() as DailyRateQuote;
        }
        if (active && quote && Number.isFinite(quote.arsPerUsd) && quote.arsPerUsd > 0) setDailyRate(quote);
      } catch { /* La carga de moneda extranjera indica que la cotización no está disponible. */ }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 86_400_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  function closeSheet() {
    setSheetMode(null);
    setTargetEntryId(null);
    setSubmitError('');
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError('');
    let amountCents = parseAmountToCents(amountText);
    const usdAmountCents = isCardPurchase ? parseAmountToCents(usdText) : 0;
    if (isCardPurchase && !cardCommitmentId) { setSubmitError('Elegí a qué resumen de tarjeta se suma esta cuota.'); return; }
    if (isCardPurchase && usdAmountCents > 0) {
      if (!dailyRate) { setSubmitError('No tenemos una cotización diaria disponible. Probá nuevamente más tarde.'); return; }
      amountCents = Math.round(usdAmountCents * dailyRate.arsPerUsd * (1 + (applyUsdTax ? 0.30 : 0) + (applyDigitalIva ? 0.21 : 0)));
    }
    const selectedCardCommitment = cardCommitments.find((item) => item.id === cardCommitmentId);
    const cardCycle = selectedCardCommitment ? occurrencesFor(selectedCardCommitment, 90, dailyRate?.arsPerUsd)[0]?.cycle : undefined;

    try {
      const next = sheetMode === 'correct' && targetEntryId
        ? correctEntry(household, targetEntryId, { amountCents, concept, reason, accountId, transferToAccountId: isTransfer ? toAccountId : undefined, usdAmountCents: usdAmountCents || undefined, arsPerUsdCents: usdAmountCents && dailyRate ? Math.round(dailyRate.arsPerUsd * 100) : undefined })
        : isTransfer
          ? recordTransfer(household, { amountCents, concept, fromAccountId: accountId, toAccountId })
          : recordEntry(household, { kind: kind === 'income' ? 'income' : 'expense', amountCents, concept, accountId, source: incomeSource,
              creditCardPurchase: isCardPurchase, cardCommitmentId: isCardPurchase ? cardCommitmentId : undefined,
              cardCycle: isCardPurchase ? cardCycle ?? dateInputValue(new Date()).slice(0, 7) : undefined,
              cardLabel: isCardPurchase ? cardCommitments.find((item) => item.id === cardCommitmentId)?.name : undefined,
              usdAmountCents: usdAmountCents || undefined, arsPerUsdCents: usdAmountCents && dailyRate ? Math.round(dailyRate.arsPerUsd * 100) : undefined, taxPercent: usdAmountCents ? (applyUsdTax ? 30 : 0) : undefined, ivaPercent: usdAmountCents && applyDigitalIva ? 21 : 0 });
      setHousehold(next);
      showToast(sheetMode === 'correct' ? 'Movimiento actualizado' : isTransfer ? 'Transferencia anotada' : kind === 'income' ? 'Ingreso anotado' : 'Gasto anotado');
      closeSheet();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'No pudimos guardar el movimiento.');
    }
  }

  function handleDeleteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!deleteTarget) return;
    try {
      setHousehold(deleteEntry(household, deleteTarget.id, deleteReason));
      showToast('Movimiento eliminado');
      setDeleteTarget(null);
      setDeleteReason('');
      setSubmitError('');
    } catch (error) { setSubmitError(error instanceof Error ? error.message : 'No se pudo eliminar el movimiento.'); }
  }

  function handleCommitmentSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCommitmentError('');
    const form = event.currentTarget;
    const data = new FormData(form);
    const enteredAmountCents = parseAmountToCents(String(data.get('commitment-amount') ?? ''));
    const currency = String(data.get('commitment-currency') ?? 'ARS') === 'USD' ? 'USD' : 'ARS';
    const dayText = String(data.get('commitment-day') ?? '').trim();
    const dayOfMonth = Number(dayText);
    const name = String(data.get('commitment-name') ?? '').trim();
    const category = String(data.get('commitment-category') ?? 'Otros');
    const isCircle = category === 'Círculo de ahorro';
    const taxPercent = currency === 'USD' && commitmentApplyPerception ? 30 : 0;
    const ivaPercent = currency === 'USD' && category === 'Suscripciones' && commitmentApplyDigitalIva ? 21 : 0;
    const amount = currency === 'USD' && dailyRate
      ? Math.round(enteredAmountCents * dailyRate.arsPerUsd * (1 + (taxPercent + ivaPercent) / 100))
      : enteredAmountCents;
    const participants = String(data.get('circle-participants') ?? '').split(/[\n,]/).map((name) => name.trim()).filter(Boolean);
    const payoutOrder = String(data.get('circle-order') ?? '').split(/[\n,]/).map((name) => name.trim()).filter(Boolean);
    if (!name) { setCommitmentError('Escribí el nombre del pago o elegí uno de la búsqueda.'); form.querySelector<HTMLInputElement>('[name="commitment-name"]')?.focus(); return; }
    if (enteredAmountCents <= 0) { setCommitmentError('Ingresá un importe mayor que cero.'); form.querySelector<HTMLInputElement>('[name="commitment-amount"]')?.focus(); return; }
    if (currency === 'USD' && !dailyRate) { setCommitmentError('Esperá a que cargue la cotización diaria para estimar el importe en pesos.'); form.querySelector<HTMLSelectElement>('[name="commitment-currency"]')?.focus(); return; }
    if (!dayText || !Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
      setCommitmentError('Elegí un vencimiento entre el día 1 y el 31. Si ese día no existe en el mes, se toma el último día.');
      form.querySelector<HTMLButtonElement>('.mc-monthly-due-button')?.focus();
      return;
    }
    if (isCircle && participants.length > 5) { setCommitmentError('El piloto admite hasta cinco integrantes en el círculo.'); return; }
    if (isCircle && (!participants.length || participants.length !== payoutOrder.length || new Set(participants).size !== participants.length || new Set(payoutOrder).size !== payoutOrder.length || participants.some((person) => !payoutOrder.includes(person)))) {
      setCommitmentError('El orden debe incluir una sola vez a cada integrante del círculo.');
      return;
    }
    const startsOn = String(data.get('circle-start') ?? '').trim();
    if (isCircle && !/^\d{4}-(0[1-9]|1[0-2])$/.test(startsOn)) { setCommitmentError('Indicá el primer mes del círculo con el formato AAAA-MM.'); form.querySelector<HTMLInputElement>('[name="circle-start"]')?.focus(); return; }
    const circleFields = isCircle ? { participants, payoutOrder, startsOn } : { participants: undefined, payoutOrder: undefined, startsOn: undefined };
    const savedCommitment = {
      id: editingCommitment?.id ?? crypto.randomUUID(), name, amountCents: amount, dayOfMonth,
      category, currency,
      usdAmountCents: currency === 'USD' ? enteredAmountCents : undefined,
      arsPerUsdCents: currency === 'USD' && dailyRate ? Math.round(dailyRate.arsPerUsd * 100) : undefined,
      taxPercent: currency === 'USD' ? taxPercent : undefined,
      ivaPercent: currency === 'USD' ? ivaPercent : undefined,
      note: String(data.get('commitment-note') ?? ''),
      ...circleFields,
    } satisfies Commitment;
    const next = commitments.some((item) => item.id === editingCommitment?.id)
      ? commitments.map((item) => item.id === editingCommitment?.id ? savedCommitment : item)
      : [...commitments, savedCommitment];
    const savedHousehold = saveCommitments(household, next);
    setHousehold({ ...savedHousehold, setupCompleted: true });
    const saveButton = form.querySelector<HTMLButtonElement>('.mc-save-button');
    setCommitmentArrowDistance(Math.max(0, (saveButton?.clientWidth ?? 280) - 50));
    setCommitmentSaveState('sending');
    if (commitmentSaveTimer.current !== null) window.clearTimeout(commitmentSaveTimer.current);
    commitmentSaveTimer.current = window.setTimeout(() => {
      setCommitmentSaveState('saved');
      commitmentSaveTimer.current = window.setTimeout(() => {
        commitmentSaveTimer.current = null;
        showToast('Pago mensual guardado');
        setEditingCommitment(null);
        setCommitmentSaveState('idle');
        setShowSetupIntro(false);
      }, 360);
    }, reduceMotion ? 0 : 370);
  }

  function handleAdjustmentSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!adjustingCommitment) return;
    const data = new FormData(event.currentTarget);
    const amountCents = parseAmountToCents(String(data.get('actual-amount') ?? ''));
    const reason = String(data.get('actual-reason') ?? '').trim();
    if (amountCents <= 0 || !reason) return;
    const next = saveCommitmentAdjustment(household, { commitmentId: adjustingCommitment.id, cycle: adjustingCommitment.cycle, amountCents, reason });
    setHousehold(next);
    showToast('Ajuste guardado para este mes');
    setAdjustingCommitment(null);
  }

  function togglePaid(reservation: ScheduledCommitment, paid: boolean, amountCents: number) {
    setHousehold(setCommitmentPaid(household, reservation.id, reservation.cycle, !paid, amountCents, paymentAccountId));
    showToast(paid ? 'Pago marcado como pendiente' : 'Pago marcado como realizado');
  }

  const orderedEntries = [...household.entries].sort(
    (first, second) => new Date(second.createdAt).getTime() - new Date(first.createdAt).getTime(),
  );

  return (
    <div className="mc-app" data-concept="pulso" data-theme={themeMode}>
      <div className="mc-workspace">
        <div className="mc-phone">
          <header className="mc-header">
            <div className="mc-brand">
              <img className="mc-logo" src={`${import.meta.env.BASE_URL}icon.svg`} alt="" />
              <div className="mc-brand-copy">
                <div className="mc-brand-name">Mesa Chica</div>
              </div>
            </div>
            <div className="mc-header-actions">
              {cloud.session ? <div className="mc-profile-wrap" ref={profileMenuRef}>
                <button className="mc-profile-button" type="button" aria-expanded={profileMenuOpen} aria-label={`Perfil de ${profileName}`} onClick={() => setProfileMenuOpen((open) => !open)}>
                  {profileImage ? <img className="mc-profile-avatar" src={profileImage} alt="" referrerPolicy="no-referrer" /> : <span className="mc-profile-avatar mc-profile-initials">{profileInitials || <UserRound size={15} />}</span>}
                  <span className="mc-profile-name">{profileName}</span><ChevronDown size={13} />
                </button>
                <AnimatePresence initial={false}>{profileMenuOpen && <motion.div key="profile-menu" className="mc-profile-menu" initial={reduceMotion ? false : { opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={reduceMotion ? undefined : { opacity: 0, y: -4 }} transition={{ duration: reduceMotion ? 0 : 0.14 }}><small>{cloud.session.user.email}</small><button type="button" onClick={() => { setProfileMenuOpen(false); void cloud.signOut(); }}><LogOut size={14} />Cerrar sesión</button></motion.div>}</AnimatePresence>
              </div> : <div className="mc-profile-static"><span className="mc-profile-avatar mc-profile-initials"><UserRound size={15} /></span><span>Invitado</span></div>}
              <button className="mc-theme-toggle" type="button" onClick={() => setThemeMode((current) => current === 'light' ? 'dark' : 'light')} aria-label={themeMode === 'light' ? 'Activar tema oscuro' : 'Activar tema claro'} title={themeMode === 'light' ? 'Modo oscuro' : 'Modo claro'}>
                {themeMode === 'light' ? <Moon size={17} /> : <Sun size={17} />}
              </button>
            </div>
          </header>

          <motion.main
            className="mc-scroll-area"
            key={activeTab}
            initial="enter"
            animate="center"
            variants={MOTION_VARIANTS}
            transition={{ duration: reduceMotion ? 0 : 0.16, ease: [0.2, 0.7, 0.2, 1] }}
          >
            {activeTab === 'home' && (
              <section className="mc-view">
                {cloud.configured && cloud.error && <p className="mc-error" role="alert">{cloud.error}</p>}
                <HouseholdSummary accounts={household.accounts} entries={household.entries} totalCents={familyBalance} reduceMotion={Boolean(reduceMotion)} householdName={household.householdName} shared={cloud.configured} />
                {cloud.configured && cloud.householdInfo?.invite_code && <div className="mc-invite-code"><span>Invitá al hogar · hasta 5 personas</span><strong>{cloud.householdInfo.invite_code}</strong><button type="button" onClick={() => void navigator.clipboard?.writeText(cloud.householdInfo!.invite_code)}>Copiar código</button></div>}
                {commitments.length === 0 && <button className="mc-first-setup" type="button" onClick={() => setActiveTab('agenda')}><strong>Empezá cargando los compromisos de la casa</strong><span>Servicios, colegio, tarjetas y círculos de ahorro →</span></button>}
                {dailyRate && <p className="mc-daily-rate">Dólar vendedor BNA · {dailyRate.arsPerUsd.toLocaleString('es-AR')} ARS/USD · actualizado {dailyRate.date}</p>}
                {showOpeningBalanceAction && nextOpeningAccount && <button className="mc-opening-start-button" type="button" onClick={() => { showEntryForm('income'); setIncomeSource('Saldo de apertura'); setConcept('Saldo al empezar'); setAccountId(nextOpeningAccount.id); }}><Banknote size={17} /><span><strong>Cargar saldo inicial</strong><small>Una vez por cuenta; después, anotá los ingresos nuevos abajo.</small></span><ArrowRight size={15} /></button>}
                <HorizonSelector
                  horizonId={horizonId}
                  selectedCustomDate={selectedCustomDate}
                  selectedDays={selectedDays}
                  onSelect={setHorizonId}
                  onCustomDate={setSelectedCustomDate}
                />
                <AvailableBalance
                  balanceCents={availableBalance}
                  totalCents={familyBalance}
                  reserveCents={currentReservations}
                  horizonDays={selectedDays}
                  reservations={reservationSchedule.map((item) => ({ ...item, amountCents: reservationAmount(item, item.cycle) }))}
                  drawerOpen={drawerOpen}
                  onToggleDrawer={() => setDrawerOpen((open) => !open)}
                />
                <div className="mc-action-deck" aria-label="Acciones del hogar">
                  <button className="mc-action-option mc-action-primary" onClick={() => showEntryForm('expense')} type="button"><span className="mc-action-icon"><Plus size={18} strokeWidth={2.5} /></span><span><strong>Anotar</strong><small>Gasto o ingreso</small></span></button>
                  <button className="mc-action-option mc-action-transfer" onClick={showTransferForm} type="button"><span className="mc-action-icon"><ArrowRight size={17} /></span><span><strong>Transferir</strong><small>Entre cuentas</small></span></button>
                </div>
                <EntryPreview
                  entries={orderedEntries.filter((entry) => !entry.deletedAt)}
                  accounts={household.accounts}
                  onShowAll={() => setActiveTab('activity')}
                  onCorrect={showEntryForm}
                  onDelete={setDeleteTarget}
                  exchangeRate={dailyRate?.arsPerUsd}
                />
              </section>
            )}

            {activeTab === 'activity' && (
              <section className="mc-view">
                <p className="mc-eyebrow">Registro común</p>
                <h1>Movimientos</h1>
                <p className="mc-lead">Cada ingreso, gasto y corrección a la vista del hogar.</p>
                <EntryList entries={orderedEntries} accounts={household.accounts} onCorrect={showEntryForm} onDelete={setDeleteTarget} exchangeRate={dailyRate?.arsPerUsd} />
                {(household.auditEvents?.length ?? 0) > 0 && <section className="mc-adjustment-history"><h2>Registro de acciones</h2>{[...(household.auditEvents ?? [])].reverse().map((event) => <article key={event.id}><div><strong>{event.action === 'deleted' ? 'Movimiento eliminado' : event.action === 'edited' ? 'Movimiento corregido' : event.action === 'paid' ? 'Pago marcado' : event.action === 'unpaid' ? 'Pago reabierto' : event.action === 'transferred' ? 'Transferencia' : 'Movimiento registrado'}</strong><small>{event.author} · {formatTimestamp(event.at)}{event.reason ? ` · ${event.reason}` : ''} · {event.snapshot.concept}</small></div><b>{formatMoney(event.snapshot.amountCents)}</b></article>)}</section>}
                {(household.commitmentAdjustments?.length ?? 0) > 0 && <section className="mc-adjustment-history"><h2>Ajustes de pagos del hogar</h2>{[...(household.commitmentAdjustments ?? [])].reverse().map((adjustment) => <article key={adjustment.id}><div><strong>{commitments.find((item) => item.id === adjustment.commitmentId)?.name ?? 'Pago mensual'}</strong><small>{adjustment.cycle} · {adjustment.author} · {adjustment.reason}</small></div><b>{formatMoney(adjustment.amountCents)}</b></article>)}</section>}
              </section>
            )}

            {activeTab === 'agenda' && (
              <section className="mc-view">
                <p className="mc-eyebrow">Compromisos de la casa</p>
                <h1>Próximos pagos</h1>
                <p className="mc-lead">Cargá los pagos que se repiten. La agenda los incluye en el disponible hasta su vencimiento.</p>
                <div className="mc-agenda-toolbar">
                  <button className="mc-agenda-add" type="button" onClick={() => openCommitmentEditor({ id: '', name: '', amountCents: 0, dayOfMonth: 1, category: 'Servicios', note: '' })}><Plus size={16} />Agregar pago mensual</button>
                  <span>{commitments.length} pagos configurados</span>
                </div>
                <label className="mc-payment-account"><span>Al marcar pagado, descontar de</span><select value={paymentAccountId} onChange={(event) => setPaymentAccountId(event.target.value)}>{household.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
                <div className="mc-agenda-card">
                  <div className="mc-agenda-total">
                    <div><span>Pendiente hasta {new Date(`${agendaDate}T12:00:00`).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })}</span><strong>{formatMoney(agendaReservations)}</strong></div>
                    <DatePicker value={agendaDate} onChange={setAgendaDate} className="mc-agenda-date-button" label="Cambiar fecha" />
                  </div>
                  <p className="mc-agenda-range-hint">Próximo vencimiento de cada pago · la fecha elegida solo cambia el total reservado</p>
                  <div className="mc-agenda-list">
                    {commitments.map((commitment) => occurrencesFor(commitment, 730, dailyRate?.arsPerUsd)[0]).filter((item): item is ScheduledCommitment => Boolean(item)).sort((a, b) => a.dueDays - b.dueDays).map((reservation, index) => {
                      const paid = isPaid(reservation.id, reservation.cycle);
                      const actual = reservationAmount(reservation, reservation.cycle);
                      const dollarCharges = household.entries.filter((entry) => !entry.deletedAt && entry.creditCardPurchase && entry.cardCommitmentId === reservation.id && entry.cardCycle === reservation.cycle && entry.usdAmountCents).reduce((sum, entry) => sum + (entry.usdAmountCents ?? 0), 0);
                      return (
                      <motion.div className="mc-agenda-row" key={reservation.id} layout={!reduceMotion} initial={reduceMotion ? false : { opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion ? 0 : 0.18, delay: reduceMotion ? 0 : Math.min(index * 0.025, 0.12) }}>
                        <div className="mc-due-date"><span>{dateAfter(reservation.dueDays)}</span></div>
                        <div className="mc-agenda-name"><ServiceBrand serviceName={reservation.name} size={24} /><strong>{reservation.name}</strong><small>{reservation.detail}</small>{reservation.currency === 'USD' && <small>USD {amountToInput(reservation.usdAmountCents ?? 0)} · cambia con el dólar diario{reservation.taxPercent ? ' · percepción 30%' : ''}{reservation.ivaPercent ? ' · IVA digital 21%' : ''}</small>}{dollarCharges > 0 && <small>Consumos del resumen: USD {amountToInput(dollarCharges)} · estimado al cambio diario</small>}<span className="mc-agenda-tools"><button type="button" onClick={() => setAdjustingCommitment(reservation)}>Ajustar importe</button><button type="button" onClick={() => openCommitmentEditor(reservation)}>Editar pago</button></span></div>
                        <div className="mc-agenda-value"><strong className="mc-agenda-amount">{formatMoney(actual)}</strong>{reservation.dueDays > agendaDays && <small>Fuera del período elegido</small>}{latestAdjustment(reservation.id, reservation.cycle) && <small>Ajustado · {latestAdjustment(reservation.id, reservation.cycle)?.reason}</small>}<motion.button className={`mc-paid-toggle ${paid ? 'paid' : ''}`} type="button" whileTap={reduceMotion ? undefined : { scale: 0.96 }} transition={{ type: 'spring', stiffness: 500, damping: 28 }} onClick={() => togglePaid(reservation, paid, actual)}>{paid ? '✓ Pagado · volver a pendiente' : 'Marcar pagado'}</motion.button></div>
                      </motion.div>
                    ); })}
                    {commitments.length === 0 && <div className="mc-empty-state">Todavía no configuraron pagos mensuales. Tocá “Agregar pago mensual” para empezar.</div>}
                  </div>
                </div>
                <div className="mc-agenda-note"><Clock3 size={16} /><span>Los valores se repiten mes a mes. “Ajustar importe” modifica solo el ciclo elegido y registra el motivo en Movimientos.</span></div>
              </section>
            )}
          </motion.main>

          <BottomNavigation activeTab={activeTab} onSelect={setActiveTab} onAdd={() => showEntryForm('expense')} />
        </div>
      </div>

      <AnimatePresence>
        {toastMessage && <motion.div key="toast" className="mc-toast" role="status" aria-live="polite" initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 7 }} transition={{ duration: reduceMotion ? 0 : 0.18 }}><Check size={16} />{toastMessage}</motion.div>}
        {showSetupIntro && <motion.div key="setup-intro" className="mc-modal-backdrop" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : 0.14 }}><motion.section className="mc-entry-sheet mc-setup-sheet" role="dialog" aria-modal="true" aria-labelledby="setup-title" initial={reduceMotion ? false : { y: '20%', opacity: 0.8 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '15%', opacity: 0 }} transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 30 }}><img className="mc-logo" src={`${import.meta.env.BASE_URL}icon.svg`} alt="" /><p className="mc-eyebrow">Primer ingreso al hogar</p><h2 id="setup-title">Primero, hagamos visibles los compromisos.</h2><p>Agregá servicios, colegio, tarjetas y otros pagos. Los vamos a reservar en el disponible y después podés ajustar cada mes con un motivo.</p><button className="mc-primary-cta" type="button" onClick={() => { setActiveTab('agenda'); setShowSetupIntro(false); openCommitmentEditor({ id: '', name: '', amountCents: 0, dayOfMonth: 1, category: 'Servicios', note: '' }); }}>Cargar el primer compromiso<ArrowRight size={17} /></button><button className="mc-secondary-button" type="button" onClick={() => { setHousehold({ ...household, setupCompleted: true }); setShowSetupIntro(false); }}>Continuar y configurarlo después</button></motion.section></motion.div>}
        {adjustingCommitment && (
          <motion.div key="commitment-adjustment" className="mc-modal-backdrop" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : 0.14 }} onClick={() => setAdjustingCommitment(null)}>
            <motion.section className="mc-entry-sheet" role="dialog" aria-modal="true" aria-labelledby="adjust-title" initial={reduceMotion ? false : { y: '30%', opacity: 0.8 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '20%', opacity: 0 }} transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 30 }} onClick={(event) => event.stopPropagation()}>
              <div className="mc-sheet-grabber" />
              <div className="mc-sheet-header"><div><p className="mc-eyebrow">Importe de {cycleLabel(adjustingCommitment.cycle)}</p><h2 id="adjust-title">{adjustingCommitment.name}</h2></div><button className="mc-icon-button" type="button" onClick={() => setAdjustingCommitment(null)} aria-label="Cerrar">×</button></div>
              <p className="mc-adjust-current">Estimado: <strong>{formatMoney(adjustingCommitment.amountCents)}</strong>. El cambio no altera los próximos meses.</p>
              <form className="mc-entry-form" onSubmit={handleAdjustmentSubmit}>
                <label className="mc-field"><span>Importe real</span><input className="mc-text-input" name="actual-amount" required defaultValue={amountToInput(latestAdjustment(adjustingCommitment.id, adjustingCommitment.cycle)?.amountCents ?? adjustingCommitment.amountCents)} inputMode="decimal" /></label>
                <label className="mc-field"><span>Motivo del cambio</span><textarea className="mc-text-input mc-reason-input" name="actual-reason" required rows={2} placeholder="Ej. La factura vino más alta por el consumo" defaultValue={latestAdjustment(adjustingCommitment.id, adjustingCommitment.cycle)?.reason ?? ''} /></label>
                <button className="mc-primary-cta mc-save-button" type="submit"><Check size={18} />Guardar ajuste de este mes<ArrowRight size={17} /></button>
              </form>
            </motion.section>
          </motion.div>
        )}
        {editingCommitment && (
          <motion.div key="commitment-editor" className="mc-modal-backdrop" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : 0.14 }} onClick={closeCommitmentEditor}>
            <motion.section className="mc-entry-sheet" role="dialog" aria-modal="true" aria-labelledby="commitment-title" initial={reduceMotion ? false : { y: '30%', opacity: 0.8 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '20%', opacity: 0 }} transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 30 }} onClick={(event) => event.stopPropagation()}>
              <div className="mc-sheet-grabber" />
              <div className="mc-sheet-header"><div><p className="mc-eyebrow">Agenda del hogar</p><h2 id="commitment-title">{editingCommitment.id ? 'Editar pago mensual' : 'Nuevo pago mensual'}</h2></div><button className="mc-icon-button" type="button" onClick={closeCommitmentEditor} aria-label="Cerrar">×</button></div>
              <form className="mc-entry-form" noValidate onSubmit={handleCommitmentSubmit}>
                <AnimatePresence initial={false}>{commitmentError && <motion.p key={commitmentError} className="mc-form-alert" role="alert" initial={reduceMotion ? false : { opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={reduceMotion ? undefined : { opacity: 0, y: -4 }} transition={{ duration: reduceMotion ? 0 : 0.16 }}><AlertCircle size={16} />{commitmentError}</motion.p>}</AnimatePresence>
                <label className="mc-field"><span>Tipo de pago</span><select className="mc-text-input" name="commitment-category" value={editingCommitment.category} onChange={(event) => { const category = event.target.value; setEditingCommitment({ ...editingCommitment, category, name: selectedCommitmentService && selectedCommitmentService.category !== category ? '' : editingCommitment.name }); setServiceQuery(''); if (commitmentCurrency === 'USD') setCommitmentApplyDigitalIva(category === 'Suscripciones'); setCommitmentError(''); }}><option>Servicios</option><option>Educación</option><option>Tarjetas</option><option>Suscripciones</option><option>Vivienda</option><option>Círculo de ahorro</option><option>Otros</option></select></label>
                {selectedCommitmentService ? <div className="mc-selected-service"><ServiceBrand serviceName={selectedCommitmentService.name} size={38} /><span><small>Servicio seleccionado</small><strong>{selectedCommitmentService.name}</strong><em>{selectedCommitmentService.category}</em></span><button type="button" onClick={() => { setEditingCommitment({ ...editingCommitment, name: '' }); setServiceQuery(''); }}>Cambiar</button><input type="hidden" name="commitment-name" value={selectedCommitmentService.name} /></div> : <>
                  <ServiceSearch selectedName={editingCommitment.name} category={editingCommitment.category} query={serviceQuery} onQueryChange={setServiceQuery} onSelect={(service) => { setEditingCommitment({ ...editingCommitment, name: service.name, category: service.category }); if (commitmentCurrency === 'USD') setCommitmentApplyDigitalIva(service.category === 'Suscripciones'); setCommitmentError(''); }} />
                  <label className="mc-field"><span>Nombre del pago</span><input className="mc-text-input" name="commitment-name" required autoComplete="off" value={editingCommitment.name} onChange={(event) => { const value = event.target.value; const match = serviceCatalog.find((service) => normalizeSearch(service.name) === normalizeSearch(value)); setEditingCommitment({ ...editingCommitment, name: value, category: match?.category ?? editingCommitment.category }); setServiceQuery(match?.name ?? ''); }} placeholder="Ej. Luz, alquiler, colegio" /></label>
                </>}
                <label className="mc-field"><span>Moneda del servicio</span><select className="mc-text-input" name="commitment-currency" value={commitmentCurrency} onChange={(event) => { const currency = event.target.value as 'ARS' | 'USD'; setCommitmentCurrency(currency); setCommitmentAmountText(''); setCommitmentApplyPerception(currency === 'USD'); setCommitmentApplyDigitalIva(currency === 'USD' && editingCommitment.category === 'Suscripciones'); setCommitmentError(''); }}><option value="ARS">ARS · Pesos</option><option value="USD">USD · Dólares</option></select></label>
                <label className="mc-field"><span>Importe mensual ({commitmentCurrency})</span><input className="mc-text-input" name="commitment-amount" required value={commitmentAmountText} onChange={(event) => { setCommitmentAmountText(event.target.value); setCommitmentError(''); }} placeholder={commitmentCurrency === 'USD' ? 'Ej. 12,99' : 'Ej. 42.000'} inputMode="decimal" /></label>
                {commitmentCurrency === 'USD' && <>
                  <div className="mc-commitment-taxes" aria-label="Impuestos estimados">
                    <label><input type="checkbox" checked={commitmentApplyPerception} onChange={(event) => setCommitmentApplyPerception(event.target.checked)} /><span><strong>Percepción RG 5617 · 30%</strong><small>Se estima si el resumen se cancela en pesos.</small></span></label>
                    {editingCommitment.category === 'Suscripciones' && <label><input type="checkbox" checked={commitmentApplyDigitalIva} onChange={(event) => setCommitmentApplyDigitalIva(event.target.checked)} /><span><strong>IVA de servicios digitales · 21%</strong><small>Para prestaciones digitales del exterior.</small></span></label>}
                  </div>
                  <p className="mc-fx-preview">{dailyRate ? <>Estimado al cambio de hoy: <strong>{formatMoney(Math.round(parseAmountToCents(commitmentAmountText) * dailyRate.arsPerUsd * (1 + ((commitmentApplyPerception ? 30 : 0) + (editingCommitment.category === 'Suscripciones' && commitmentApplyDigitalIva ? 21 : 0)) / 100)))}</strong> · USD {commitmentAmountText || '0'} × {dailyRate.arsPerUsd.toLocaleString('es-AR')} ARS/USD · {dailyRate.date}.</> : 'Cargando la cotización diaria del Banco Nación…'}</p>
                </>}
                <div className="mc-field" role="group" aria-labelledby="commitment-day-label"><span id="commitment-day-label">¿Cuándo vence?</span><input type="hidden" name="commitment-day" value={commitmentDay} /><DatePicker value={commitmentDueDate} monthlyDay={commitmentDay} inlineCalendar onChange={(value) => { setCommitmentDueDate(value); setCommitmentDay(Number(value.slice(-2))); setCommitmentError(''); }} className="mc-monthly-due-button" label="Vencimiento mensual" /><small id="commitment-day-help" className="mc-field-hint">Elegí la próxima fecha; el día se repetirá todos los meses. Si ese día no existe, tomamos el último.</small></div>
                {editingCommitment.category === 'Círculo de ahorro' && <>
                  <label className="mc-field"><span>Integrantes del círculo</span><textarea className="mc-text-input mc-reason-input" name="circle-participants" required rows={3} defaultValue={(editingCommitment.participants ?? []).join('\n')} placeholder="Un nombre por línea" /></label>
                  <label className="mc-field"><span>Orden en que reciben el fondo</span><textarea className="mc-text-input mc-reason-input" name="circle-order" required rows={3} defaultValue={(editingCommitment.payoutOrder ?? []).join('\n')} placeholder="Un nombre por línea" /></label>
                  <label className="mc-field"><span>Primer mes del círculo (AAAA-MM)</span><input className="mc-text-input" type="text" inputMode="numeric" pattern="[0-9]{4}-(0[1-9]|1[0-2])" name="circle-start" required defaultValue={editingCommitment.startsOn ?? dateInputValue(new Date()).slice(0, 7)} placeholder="2026-11" /></label>
                  <p className="mc-gate-help">El importe es el aporte mensual de cada integrante. El orden queda visible para el hogar; este prototipo todavía no cobra ni liquida aportes automáticamente.</p>
                </>}
                <label className="mc-field"><span>Nota</span><input className="mc-text-input" name="commitment-note" defaultValue={editingCommitment.note} placeholder="Opcional" /></label>
                <motion.button className={`mc-primary-cta mc-save-button ${commitmentSaveState !== 'idle' ? `mc-save-${commitmentSaveState}` : ''}`} type="submit" disabled={commitmentSaveState !== 'idle'} whileTap={commitmentSaveState === 'idle' && !reduceMotion ? { scale: 0.98 } : undefined}>
                  {commitmentSaveState === 'idle' && <><Check size={18} />Guardar pago<ArrowRight size={17} /></>}
                  {commitmentSaveState === 'sending' && <><span className="mc-saving-caption">Guardando pago…</span><motion.span className="mc-save-arrow-flight" initial={{ x: 0 }} animate={{ x: commitmentArrowDistance }} transition={{ duration: reduceMotion ? 0 : 0.34, ease: 'easeInOut' }}><ArrowRight size={18} /></motion.span></>}
                  {commitmentSaveState === 'saved' && <motion.span className="mc-save-success-icon" initial={reduceMotion ? false : { scale: 0, opacity: 0 }} animate={{ scale: reduceMotion ? 1 : [0, 1.22, 1], opacity: 1 }} transition={{ duration: reduceMotion ? 0 : 0.34, ease: 'easeOut' }}><Check size={18} /></motion.span>}
                </motion.button>
              </form>
            </motion.section>
          </motion.div>
        )}
        {sheetMode && (
          <motion.div
            key="entry-sheet"
            className="mc-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.14 }}
            onClick={closeSheet}
          >
            <motion.section
              aria-labelledby="entry-sheet-title"
              aria-modal="true"
              className="mc-entry-sheet"
              initial={{ y: '35%', opacity: 0.8 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: '24%', opacity: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.2, ease: [0.2, 0.75, 0.25, 1] }}
              onClick={(event) => event.stopPropagation()}
              role="dialog"
            >
              <div className="mc-sheet-grabber" />
              <div className="mc-sheet-header">
                <div>
                  <p className="mc-eyebrow">{sheetMode === 'correct' ? 'Historial compartido' : 'Registro del hogar'}</p>
                  <h2 id="entry-sheet-title">{sheetMode === 'correct' ? 'Corregir movimiento' : isTransfer ? 'Transferir entre cuentas' : 'Anotar movimiento'}</h2>
                </div>
                  <button className="mc-icon-button" onClick={closeSheet} type="button" aria-label="Cerrar">
                  <span aria-hidden="true">×</span>
                </button>
              </div>

              {sheetMode === 'new' && !isTransfer && (
                <div className="mc-kind-switch" role="group" aria-label="Tipo de movimiento">
                  <button type="button" className={kind === 'expense' ? 'active' : ''} onClick={() => setKind('expense')}>
                    <ArrowUpRight size={16} /> Gasto
                  </button>
                  <button type="button" className={kind === 'income' ? 'active' : ''} onClick={() => setKind('income')}>
                    <ArrowDownLeft size={16} /> Ingreso
                  </button>
                </div>
              )}

              <form className="mc-entry-form" onSubmit={handleSubmit}>
                <label className="mc-field mc-amount-field">
                  <span>{isCardPurchase ? 'Cuota en pesos (opcional si cargás USD)' : 'Importe'}</span>
                  <span className="mc-money-input">
                    <span>$</span>
                    <input
                      autoFocus
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="0"
                      value={amountText}
                      onChange={(event) => setAmountText(event.target.value)}
                      aria-label="Importe en pesos argentinos"
                    />
                  </span>
                </label>
                <label className="mc-field">
                  <span>¿Qué fue?</span>
                  <input
                    className="mc-text-input"
                    autoComplete="off"
                    placeholder={isTransfer ? 'Ej. Paso a billetera' : kind === 'expense' ? 'Ej. Almacén del barrio' : 'Ej. Cobro del trabajo'}
                    value={concept}
                    onChange={(event) => setConcept(event.target.value)}
                    maxLength={80}
                  />
                </label>
                {sheetMode === 'new' && !isTransfer && kind === 'income' && (
                  <label className="mc-field">
                    <span>Origen del ingreso</span>
                    <span className="mc-select-wrap">
                      <select value={incomeSource} onChange={(event) => setIncomeSource(event.target.value)}>
                        <option>Trabajo</option><option>Uber</option><option>Venta</option><option>Reintegro</option><option>Saldo de apertura</option><option>Otro</option>
                      </select>
                      <ChevronDown size={16} />
                    </span>
                  </label>
                )}
                {sheetMode === 'new' && kind === 'expense' && !isTransfer && cardCommitments.length > 0 && <fieldset className="mc-card-purchase-field"><label><input type="checkbox" checked={isCardPurchase} onChange={(event) => { setIsCardPurchase(event.target.checked); setUsdText(''); }} />Compra con tarjeta de crédito</label>{isCardPurchase && <>
                  <label className="mc-field"><span>Tarjeta / resumen</span><span className="mc-select-wrap"><select required value={cardCommitmentId} onChange={(event) => setCardCommitmentId(event.target.value)}><option value="">Elegir tarjeta</option>{cardCommitments.map((card) => <option key={card.id} value={card.id}>{card.name}</option>)}</select><ChevronDown size={16} /></span></label>
                  <label className="mc-field"><span>Si el consumo fue en dólares, ingresá el importe (USD)</span><input className="mc-text-input" inputMode="decimal" value={usdText} onChange={(event) => setUsdText(event.target.value)} placeholder="Opcional" /></label>
                  <label className="mc-field mc-tax-check"><span><input type="checkbox" checked={applyUsdTax} onChange={(event) => setApplyUsdTax(event.target.checked)} /> Estimar percepción ARCA del 30% (si el resumen se paga en pesos)</span></label>
                  <label className="mc-field mc-tax-check"><span><input type="checkbox" checked={applyDigitalIva} onChange={(event) => setApplyDigitalIva(event.target.checked)} /> Sumar IVA de servicios digitales (21%, si corresponde)</span></label>
                  {usdText && <p className="mc-fx-preview">{dailyRate ? <>Estimado al cierre: <strong>{formatMoney(Math.round(parseAmountToCents(usdText) * dailyRate.arsPerUsd * (1 + (applyUsdTax ? 0.30 : 0) + (applyDigitalIva ? 0.21 : 0))))}</strong> · USD {amountToInput(parseAmountToCents(usdText))} · cotización vendedor BNA {dailyRate.arsPerUsd.toLocaleString('es-AR')} del {dailyRate.date}{applyUsdTax ? ' + percepción ARCA 30%' : ''}{applyDigitalIva ? ' + IVA servicios digitales 21%' : ''}.</> : 'Esperando la cotización diaria del Banco Nación…'}</p>}
                </>}</fieldset>}
                {sheetMode === 'correct' && selectedEntry?.creditCardPurchase && <label className="mc-field"><span>Importe de esta cuota (USD)</span><input className="mc-text-input" inputMode="decimal" value={usdText} onChange={(event) => setUsdText(event.target.value)} />{dailyRate && <small>Estimación actual: {formatMoney(Math.round(parseAmountToCents(usdText) * dailyRate.arsPerUsd * (1 + ((selectedEntry.taxPercent ?? 30) + (selectedEntry.ivaPercent ?? 0)) / 100)))}</small>}</label>}
                <label className="mc-field">
                  <span>{isTransfer ? 'Cuenta de origen' : kind === 'expense' ? '¿De dónde salió?' : '¿Dónde entró?'}</span>
                  <span className="mc-select-wrap">
                    <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                      {household.accounts.map((account) => (
                        <option key={account.id} value={account.id}>{account.name}{account.institution ? ` · ${account.institution}` : ''}</option>
                      ))}
                    </select>
                    <ChevronDown size={16} />
                  </span>
                </label>
                {isTransfer && <label className="mc-field"><span>Cuenta de destino</span><span className="mc-select-wrap"><select value={toAccountId} onChange={(event) => setToAccountId(event.target.value)}>{household.accounts.filter((account) => account.id !== accountId).map((account) => <option key={account.id} value={account.id}>{account.name}{account.institution ? ` · ${account.institution}` : ''}</option>)}</select><ChevronDown size={16} /></span><small>La transferencia cambia los saldos de cada cuenta, no el fondo total del hogar.</small></label>}
                {sheetMode === 'correct' && selectedEntry && (
                  <div className="mc-revision-preview">
                    <span>Lo cargó {selectedEntry.author} por {formatMoney(selectedEntry.amountCents)}</span>
                    <span>La corrección quedará registrada con tu nombre.</span>
                  </div>
                )}
                {sheetMode === 'correct' && (
                  <label className="mc-field">
                    <span>Motivo de la corrección</span>
                    <textarea
                      className="mc-text-input mc-reason-input"
                      placeholder="Ej. El total del ticket era otro"
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      maxLength={160}
                      rows={2}
                    />
                  </label>
                )}
                {submitError && <p className="mc-error" role="alert">{submitError}</p>}
                <button className="mc-primary-cta mc-save-button" type="submit">
                  <Check size={18} />
                  {sheetMode === 'correct' ? 'Guardar corrección' : isTransfer ? 'Confirmar transferencia' : 'Guardar movimiento'}
                  <ArrowRight size={17} />
                </button>
                <p className="mc-local-notice">{cloud.configured ? 'Se comparte con las personas del hogar.' : 'Se guarda en este dispositivo.'}</p>
              </form>
            </motion.section>
          </motion.div>
        )}
        {deleteTarget && <motion.div key="delete-entry" className="mc-modal-backdrop" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : 0.14 }} onClick={() => { setDeleteTarget(null); setSubmitError(''); }}><motion.section className="mc-entry-sheet" role="dialog" aria-modal="true" aria-labelledby="delete-title" initial={reduceMotion ? false : { y: '25%', opacity: 0.8 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '20%', opacity: 0 }} transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 30 }} onClick={(event) => event.stopPropagation()}><div className="mc-sheet-grabber" /><div className="mc-sheet-header"><div><p className="mc-eyebrow">Quedará en el historial</p><h2 id="delete-title">Eliminar movimiento</h2></div><button className="mc-icon-button" type="button" onClick={() => { setDeleteTarget(null); setSubmitError(''); }} aria-label="Cerrar">×</button></div><p className="mc-adjust-current">{deleteTarget.concept} · {formatMoney(deleteTarget.amountCents)}. El saldo de la cuenta se revertirá.</p><form className="mc-entry-form" onSubmit={handleDeleteSubmit}><label className="mc-field"><span>¿Por qué lo eliminás?</span><textarea className="mc-text-input mc-reason-input" required rows={3} value={deleteReason} onChange={(event) => setDeleteReason(event.target.value)} placeholder="Explicá el motivo para que quede en el registro" /></label>{submitError && <p className="mc-error" role="alert">{submitError}</p>}<button className="mc-primary-cta mc-save-button" type="submit">Eliminar con registro<ArrowRight size={17} /></button></form></motion.section></motion.div>}
      </AnimatePresence>
    </div>
  );
}

function HouseholdSummary({
  accounts,
  totalCents,
  entries,
  reduceMotion,
  householdName,
  shared,
}: {
  accounts: HouseholdAccount[];
  totalCents: number;
  entries: LedgerEntry[];
  reduceMotion: boolean;
  householdName: string;
  shared: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="mc-household-card">
      <div className="mc-household-top">
        <div>
          <div className="mc-household-name-row">
            <strong>{householdName}</strong>
            <span className="mc-member-count">Hasta 5</span>
          </div>
          <p>{new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())} · Ciclo activo</p>
        </div>
        <span className="mc-online-status"><i />{shared ? 'Hogar compartido' : 'Solo este dispositivo'}</span>
      </div>
      <button className="mc-household-total" type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <span><span className="mc-total-label">Fondo común</span><strong>{formatMoney(totalCents)}</strong></span>
        <span className="mc-total-action">{open ? 'Ocultar' : 'Ver cuentas'}<ChevronDown className={open ? 'rotate' : ''} size={15} /></span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="mc-accounts-list"
            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.17 }}
          >
            {accounts.map((account) => {
              const calculated = entries.filter((entry) => !entry.deletedAt).reduce((sum, entry) => {
                if (entry.creditCardPurchase) return sum;
                if (entry.kind === 'transfer') return sum + (entry.accountId === account.id ? -entry.amountCents : 0) + (entry.transferToAccountId === account.id ? entry.amountCents : 0);
                return sum + (entry.accountId === account.id ? (entry.kind === 'income' ? entry.amountCents : -entry.amountCents) : 0);
              }, 0);
              const isReconciled = calculated === account.balanceCents;
              return (
                <div className="mc-account-row" key={account.id}>
                  <AccountBrand account={account} />
                  <span>{account.institution ?? account.name}</span>
                  {!isReconciled && <small title="Saldo aún no conciliado con las operaciones del registro">Revisar saldo</small>}
                  <strong>{formatMoney(account.balanceCents)}</strong>
                </div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function HorizonSelector({
  horizonId,
  selectedCustomDate,
  selectedDays,
  onSelect,
  onCustomDate,
}: {
  horizonId: HorizonId;
  selectedCustomDate: string;
  selectedDays: number;
  onSelect: (value: HorizonId) => void;
  onCustomDate: (value: string) => void;
}) {
  return (
    <section className="mc-horizon-section">
      <div className="mc-horizon-caption">
        <span><CalendarDays size={14} />Reservar pagos con vencimiento hasta</span>
        <span>{dateAfter(selectedDays)} · {selectedDays} {selectedDays === 1 ? 'día' : 'días'}</span>
      </div>
      <div className="mc-horizon-pills">
        {horizons.filter((option) => option.id !== 'custom').map((horizon) => (
            <button
              className={`mc-horizon-pill ${horizonId === horizon.id ? 'active' : ''}`}
              type="button"
              key={horizon.id}
              onClick={() => onSelect(horizon.id)}
            >
              {horizon.id === 'month' ? 'Fin de mes' : horizon.id === 'tomorrow' ? 'Mañana' : '7 días'}
            </button>
        ))}
        <DatePicker
          value={selectedCustomDate}
          onChange={(value) => { onCustomDate(value); onSelect('custom'); }}
          className={`mc-horizon-pill ${horizonId === 'custom' ? 'active' : ''}`}
          label="Fecha límite"
          onOpen={() => onSelect('custom')}
        />
      </div>
    </section>
  );
}

function DatePicker({
  value,
  onChange,
  className,
  label,
  onOpen,
  monthlyDay,
  inlineCalendar = false,
}: {
  value: string;
  onChange: (value: string) => void;
  className: string;
  label: string;
  onOpen?: () => void;
  monthlyDay?: number;
  inlineCalendar?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [popoverPosition, setPopoverPosition] = useState({ top: 0, left: 0 });
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selected = new Date(`${value}T12:00:00`);
  const [shownMonth, setShownMonth] = useState(() => new Date(selected.getFullYear(), selected.getMonth(), 1));
  const startOffset = (new Date(shownMonth.getFullYear(), shownMonth.getMonth(), 1).getDay() + 6) % 7;
  const daysInMonth = new Date(shownMonth.getFullYear(), shownMonth.getMonth() + 1, 0).getDate();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const maxDate = new Date(today.getTime() + 730 * 86_400_000);
  const dayLabel = selected.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }).replace('.', '');

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnWindowScroll = () => setOpen(false);
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    if (!inlineCalendar) window.addEventListener('scroll', closeOnWindowScroll);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      if (!inlineCalendar) window.removeEventListener('scroll', closeOnWindowScroll);
    };
  }, [open, inlineCalendar]);

  function toggleCalendar() {
    onOpen?.();
    if (!inlineCalendar) {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (rect) {
        const width = Math.min(300, window.innerWidth - 28);
        const height = 355;
        setPopoverPosition({
          left: Math.max(14, Math.min(rect.right - width, window.innerWidth - width - 14)),
          top: rect.bottom + 8 + height < window.innerHeight ? rect.bottom + 8 : Math.max(12, rect.top - height - 8),
        });
      }
    }
    setOpen((current) => !current);
  }

  function choose(day: number) {
    const date = new Date(shownMonth.getFullYear(), shownMonth.getMonth(), day);
    if (date < today || date > maxDate) return;
    onChange(dateInputValue(date));
    setOpen(false);
  }

  const calendarPopover = (
    <motion.div className={`mc-calendar-popover${inlineCalendar ? ' mc-calendar-popover-inline' : ''}`} style={inlineCalendar ? undefined : popoverPosition} role="dialog" aria-label="Elegir fecha" initial={reduceMotion ? false : { opacity: 0, y: -5, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduceMotion ? undefined : { opacity: 0, y: -4 }} transition={{ duration: reduceMotion ? 0 : .13 }} onPointerDown={(event) => event.stopPropagation()}>
      <div className="mc-calendar-heading">
        <button type="button" aria-label="Mes anterior" onClick={() => setShownMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft size={17} /></button>
        <strong>{shownMonth.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' })}</strong>
        <button type="button" aria-label="Mes siguiente" onClick={() => setShownMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight size={17} /></button>
      </div>
      <div className="mc-calendar-grid mc-calendar-weekdays">{'LMMJVSD'.split('').map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}</div>
      <div className="mc-calendar-grid">
        {Array.from({ length: startOffset }, (_, index) => <span className="mc-calendar-blank" key={`blank-${index}`} />)}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const day = index + 1;
          const date = new Date(shownMonth.getFullYear(), shownMonth.getMonth(), day);
          const isSelected = date.toDateString() === selected.toDateString();
          const disabled = date < today || date > maxDate;
          return <button type="button" key={day} className={isSelected ? 'selected' : ''} disabled={disabled} aria-pressed={isSelected} onClick={() => choose(day)}>{day}</button>;
        })}
      </div>
      <div className="mc-calendar-footer"><span>{inlineCalendar ? 'Este día se repetirá cada mes' : 'Elegí un día hasta 2 años adelante'}</span><button type="button" onClick={() => setOpen(false)}>Listo</button></div>
    </motion.div>
  );

  return (
    <div className="mc-date-picker" ref={wrapperRef}>
      <button ref={triggerRef} type="button" className={className} aria-label={label === 'Fecha límite' ? `Elegir fecha límite, seleccionada ${dayLabel}` : label === 'Vencimiento mensual' ? `Elegir vencimiento mensual, día ${monthlyDay ?? selected.getDate()}` : label} aria-expanded={open} onClick={toggleCalendar}>
        <CalendarDays size={15} /><span>{label === 'Cambiar fecha' ? dayLabel : label === 'Fecha límite' ? `Hasta ${dayLabel}` : label === 'Vencimiento mensual' ? `Día ${monthlyDay ?? selected.getDate()} · todos los meses` : label}</span>{label !== 'Cambiar fecha' && <ChevronDown size={13} />}
      </button>
      <AnimatePresence>
        {open && (inlineCalendar ? calendarPopover : createPortal(calendarPopover, document.body))}
      </AnimatePresence>
    </div>
  );
}

function AvailableBalance({
  balanceCents,
  totalCents,
  reserveCents,
  horizonDays,
  reservations,
  drawerOpen,
  onToggleDrawer,
}: {
  balanceCents: number;
  totalCents: number;
  reserveCents: number;
  horizonDays: number;
  reservations: Array<Commitment & { dueDays: number; detail: string }>;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.section className="mc-balance-card" layout={!reduceMotion} transition={{ duration: reduceMotion ? 0 : 0.18 }}>
      <div className="mc-balance-title-row">
        <div className="mc-balance-title"><i />Disponible hasta {dateAfter(horizonDays)}</div>
        <span className="mc-balance-badge">Estimado</span>
      </div>
      <div className="mc-balance-amount" aria-live="polite">
        <span className="mc-currency">$</span>
        <motion.span
          key={balanceCents}
          initial={reduceMotion ? false : { y: 7, opacity: 0.25 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: reduceMotion ? 0 : 0.2 }}
        >
          {new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(balanceCents / 100)}
        </motion.span>
      </div>
      <p className="mc-balance-hint">Saldo actual − pagos pendientes que vencen hasta esta fecha. Los ingresos futuros no se suman.</p>
      <div className="mc-balance-details">
        <div className="mc-current-total">
          <span><Wallet size={15} />En el fondo común</span>
          <strong>{formatMoney(totalCents)}</strong>
        </div>
        <button className="mc-reservation-button" onClick={onToggleDrawer} type="button" aria-expanded={drawerOpen}>
          <span className="mc-reservation-label"><ChevronDown className={drawerOpen ? 'rotate' : ''} size={15} />Ver qué pagos se restan hasta {dateAfter(horizonDays)}</span>
          <strong>−{formatMoney(reserveCents)}</strong>
        </button>
        <AnimatePresence>
          {drawerOpen && (
            <motion.div
              className="mc-reservation-list"
              initial={reduceMotion ? false : { height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.16 }}
            >
              {reservations.filter((reservation) => reservation.dueDays <= horizonDays).map((reservation) => (
                <div className="mc-reservation-item" key={reservation.id}>
                  <span>{reservation.name}<small> · vence {dateAfter(reservation.dueDays)}</small></span>
                  <strong>{formatMoney(reservation.amountCents)}</strong>
                </div>
              ))}
              {reserveCents === 0 && <p className="mc-empty-reservations">No hay vencimientos dentro de esta fecha.</p>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.section>
  );
}

function EntryPreview({
  entries,
  accounts,
  onShowAll,
  onCorrect,
  onDelete,
  exchangeRate,
}: {
  entries: LedgerEntry[];
  accounts: HouseholdAccount[];
  onShowAll: () => void;
  onCorrect: (kind: EntryKind, entry: LedgerEntry) => void;
  onDelete: (entry: LedgerEntry) => void;
  exchangeRate?: number;
}) {
  return (
    <section className="mc-recent-section">
      <div className="mc-section-header">
        <h2><Receipt size={16} />Últimos movimientos</h2>
        <button type="button" onClick={onShowAll}>Ver todos<ArrowRight size={15} /></button>
      </div>
      <EntryList entries={entries.slice(0, 4)} accounts={accounts} onCorrect={onCorrect} onDelete={onDelete} exchangeRate={exchangeRate} compact />
    </section>
  );
}

function EntryList({
  entries,
  accounts,
  onCorrect,
  onDelete,
  exchangeRate,
  compact = false,
}: {
  entries: LedgerEntry[];
  accounts: HouseholdAccount[];
  onCorrect: (kind: EntryKind, entry: LedgerEntry) => void;
  onDelete: (entry: LedgerEntry) => void;
  exchangeRate?: number;
  compact?: boolean;
}) {
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  const reduceMotion = useReducedMotion();
  return (
    <div className="mc-entry-list">
      <AnimatePresence initial={false}>
      {entries.map((entry, index) => {
        const isExpense = entry.kind === 'expense';
        const account = accountsById.get(entry.accountId);
        const displayAmount = entry.creditCardPurchase && entry.usdAmountCents && exchangeRate
          ? Math.round(entry.usdAmountCents * exchangeRate * (1 + ((entry.taxPercent ?? 30) + (entry.ivaPercent ?? 0)) / 100))
          : entry.amountCents;
        return (
          <motion.article className={`mc-entry-row ${entry.deletedAt ? 'mc-entry-deleted' : ''}`} key={entry.id} layout={!reduceMotion} initial={reduceMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={reduceMotion ? undefined : { opacity: 0, x: -8 }} transition={{ duration: reduceMotion ? 0 : 0.18, delay: reduceMotion ? 0 : Math.min(index * 0.025, 0.12) }}>
            <div className={`mc-entry-icon ${isExpense ? 'expense' : 'income'}`}>
              <MovementOrigin entry={entry} />
            </div>
            <div className="mc-entry-info">
              <strong>{entry.deletedAt ? `${entry.concept} · Eliminado` : entry.concept}</strong>
              <span><b>{entry.author}</b> · {formatTimestamp(entry.createdAt)}</span>
              {entry.deletedAt && <span className="mc-correction-note">Eliminó {entry.deletedBy} · {entry.deletionReason}</span>}
              {entry.revision && (
                <span className="mc-correction-note" title={entry.revision.reason}>
                  <Pencil size={11} />Corregido por {entry.revision.author}: {entry.revision.reason}
                </span>
              )}
              {entry.usdAmountCents && <span className="mc-correction-note">USD {amountToInput(entry.usdAmountCents)} · estimado con cotización diaria{entry.cardLabel ? ` · ${entry.cardLabel}` : ''}</span>}
            </div>
            <div className="mc-entry-amount-wrap">
              <strong className={isExpense ? 'negative' : 'positive'}>
                {entry.kind === 'transfer' ? '⇄' : isExpense ? '−' : '+'}{formatMoney(displayAmount)}
              </strong>
              <span className="mc-entry-account">{entry.kind === 'transfer' ? `${account?.name ?? 'Cuenta'} → ${accountsById.get(entry.transferToAccountId ?? '')?.name ?? 'Cuenta'}` : entry.revision ? 'Corregido' : account && <><AccountBrand account={account} /><span>{account.institution ?? account.name}</span></>}</span>
              {!entry.deletedAt && <button
                className="mc-correct-button"
                onClick={() => onCorrect(entry.kind, entry)}
                aria-label={`Corregir ${entry.concept}`}
                title="Corregir con motivo"
                type="button"
              >
                <Pencil size={13} />
              </button>}
              {!entry.deletedAt && <button className="mc-correct-button mc-delete-entry" onClick={() => onDelete(entry)} aria-label={`Eliminar ${entry.concept}`} title="Eliminar con motivo" type="button">×</button>}
            </div>
          </motion.article>
        );
      })}
      </AnimatePresence>
      {entries.length === 0 && <p className="mc-empty-state">Todavía no hay movimientos.</p>}
    </div>
  );
}

function BottomNavigation({
  activeTab,
  onSelect,
  onAdd,
}: {
  activeTab: AppTab;
  onSelect: (tab: AppTab) => void;
  onAdd: () => void;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <nav className="mc-bottom-nav" aria-label="Secciones de la aplicación">
      <motion.button className={activeTab === 'home' ? 'active' : ''} onClick={() => onSelect('home')} type="button" whileTap={reduceMotion ? undefined : { scale: 0.92 }}>
        {activeTab === 'home' && <motion.i className="mc-nav-indicator" layoutId="mc-active-nav" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
        <Home size={20} />
        <span>Casa</span>
      </motion.button>
      <motion.button className={activeTab === 'activity' ? 'active' : ''} onClick={() => onSelect('activity')} type="button" whileTap={reduceMotion ? undefined : { scale: 0.92 }}>
        {activeTab === 'activity' && <motion.i className="mc-nav-indicator" layoutId="mc-active-nav" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
        <List size={20} />
        <span>Movimientos</span>
      </motion.button>
      <motion.button className="mc-nav-add" onClick={onAdd} type="button" aria-label="Anotar un movimiento" whileTap={reduceMotion ? undefined : { scale: 0.94 }}>
        <Plus size={22} />
        <span>Anotar</span>
      </motion.button>
      <motion.button className={activeTab === 'agenda' ? 'active' : ''} onClick={() => onSelect('agenda')} type="button" whileTap={reduceMotion ? undefined : { scale: 0.92 }}>
        {activeTab === 'agenda' && <motion.i className="mc-nav-indicator" layoutId="mc-active-nav" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
        <CalendarDays size={20} />
        <span>Agenda</span>
      </motion.button>
    </nav>
  );
}

