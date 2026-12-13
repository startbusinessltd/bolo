import { AnimatePresence, MotionConfig, PresenceContext, motion, useIsPresent, usePresence } from 'framer-motion';
import { Suspense, lazy, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { BEGINNER_PATH, PLAY_BUILD, onSessionExpired } from '@/lib/config';
import { useStore } from '@/lib/store';
import { ageRoute } from '@/lib/age';

import Splash from '@/screens/Splash';
import Welcome from '@/screens/Welcome';
import Login from '@/screens/Login';
/* Route screens load on demand; Splash, Welcome and Login stay in the first bundle so the first screen is instant. */
const LanguagePick = lazy(() => import('@/screens/LanguagePick'));
const Goal = lazy(() => import('@/screens/Goal'));
const Help = lazy(() => import('@/screens/Help'));
const Studio = lazy(() => import('@/screens/studio/Studio'));
const PathHome = lazy(() => import('@/screens/path/PathHome'));
const PathUnitScreen = lazy(() => import('@/screens/path/PathUnitScreen'));
const GrammarLab = lazy(() => import('@/screens/studio/GrammarLab'));
const ReadingLab = lazy(() => import('@/screens/studio/ReadingLab'));
const WritingCoach = lazy(() => import('@/screens/studio/WritingCoach'));
const Dictionary = lazy(() => import('@/screens/studio/Dictionary'));
const Permission = lazy(() => import('@/screens/Permission'));
const Assessment = lazy(() => import('@/screens/Assessment'));
const LearningDna = lazy(() => import('@/screens/LearningDna'));
const Account = lazy(() => import('@/screens/Account'));
const CompanionSelect = lazy(() => import('@/screens/CompanionSelect'));
const Rhythm = lazy(() => import('@/screens/Rhythm'));
const loadHome = () => import('@/screens/Home'); const Home = lazy(loadHome);
const Live = lazy(() => import('@/screens/Live'));
const Recap = lazy(() => import('@/screens/Recap'));
const Vocab = lazy(() => import('@/screens/Vocab'));
const loadExplore = () => import('@/screens/Explore'); const Explore = lazy(loadExplore);
const CompanionProfile = lazy(() => import('@/screens/CompanionProfile'));
const ScenarioBrief = lazy(() => import('@/screens/ScenarioBrief'));
const GameArena = lazy(() => import('@/screens/GameArena'));
const Story = lazy(() => import('@/screens/Story'));
const Progress = lazy(() => import('@/screens/Progress'));
const Timeline = lazy(() => import('@/screens/Timeline'));
const Galaxy = lazy(() => import('@/screens/Galaxy'));
const loadProfile = () => import('@/screens/Profile'); const Profile = lazy(loadProfile);
const Membership = lazy(() => import('@/screens/Membership'));
const IncomingCall = lazy(() => import('@/screens/IncomingCall'));
const Celebration = lazy(() => import('@/screens/Celebration'));
const Identity = lazy(() => import('@/screens/Identity'));
const VoiceSelect = lazy(() => import('@/screens/VoiceSelect'));
const Privacy = lazy(() => import('@/screens/Privacy'));
const PrivacyNotice = lazy(() => import('@/screens/PrivacyNotice'));   // DPDP notice: open without signing in
const Grievance = lazy(() => import('@/screens/Grievance'));           // DPDP complaints: asks to sign in itself
const Settings = lazy(() => import('@/screens/Settings'));
const loadTutor = () => import('@/screens/Tutor'); const Tutor = lazy(loadTutor);
const Plan = lazy(() => import('@/screens/Plan'));
const loadCallLobby = () => import('@/screens/CallLobby'); const CallLobby = lazy(loadCallLobby);
const CallRoom = lazy(() => import('@/screens/CallRoom'));
const loadGames = () => import('@/screens/Games'); const Games = lazy(loadGames);
const Quiz = lazy(() => import('@/screens/Quiz'));
const Leaderboard = lazy(() => import('@/screens/Leaderboard'));
const Rewards = lazy(() => import('@/screens/Rewards'));
/* Age gate (FEAT-007): shown only while the server's age gate asks for them. */
const AgeCheck = lazy(() => import('@/screens/AgeCheck'));
const ParentConsent = lazy(() => import('@/screens/ParentConsent'));
/* "Start from zero" beginner path (FEAT-021): only when the VITE_BEGINNER_PATH switch is on. */
const loadLearnPath = () => import('@/screens/LearnPath'); const LearnPath = lazy(loadLearnPath);
const Lesson = lazy(() => import('@/screens/Lesson'));
const UnitTalk = lazy(() => import('@/screens/UnitTalk'));
/* Phase 4 growth (FEAT-030..032): shown only when the server switches them on (GET /api/growth). */
const Certificate = lazy(() => import('@/screens/growth/Certificate'));
const Tracks = lazy(() => import('@/screens/growth/Tracks'));
const Track = lazy(() => import('@/screens/growth/Track'));
const IeltsMock = lazy(() => import('@/screens/growth/IeltsMock'));
const Friends = lazy(() => import('@/screens/growth/Friends'));
const FriendInvite = lazy(() => import('@/screens/growth/FriendInvite'));

import { clearAccount, useServerSync } from '@/lib/sync';
import { ErrorBoundary } from '@/components/Safety';
import { applyNativeTheme } from '@/lib/nativeTheme';
import { startReminders } from '@/lib/notify';
import { useRouteEvents } from '@/lib/events';
import ConsentSheet from '@/components/ConsentSheet';
import { listenForInviteLinks } from '@/lib/growth/links';
import { loadBilling } from '@/lib/billing';
import { BottomNav, ONBOARD_ROUTES, TABS, goToLogin } from '@/components/ui';
import { journeyRoutes } from '@/screens/journey/routes';       // adaptive learning journey (M7); lazy screens inside
import { exchangeRoutes } from '@/screens/exchange/routes';     // Human Language Exchange (M10); lazy screens inside
import { visionRoutes } from '@/screens/vision/routes';         // Smart Vision camera (M8); lazy screens inside

/** The tab screens' code, fetched in the background after sign-in so the first tap on a tab never flashes an empty screen. */
const TAB_LOADERS = [loadHome, loadExplore, loadTutor, loadCallLobby, loadGames, loadProfile, ...(BEGINNER_PATH ? [loadLearnPath] : [])];
/** Routes that show the bottom nav (the tab screens themselves, and the beginner path; a lesson and a unit talk have none). */
const NAV_ROUTES = new Set([...TABS.map((t) => t.to), ...(BEGINNER_PATH ? ['/learn'] : [])]);

function useTheme() {
  const theme = useStore((s) => s.settings.theme);
  // A8 text size: the whole app is scaled, so every screen (sized in px) grows the same way
  const textSize = useStore((s) => s.settings.textSize);
  useLayoutEffect(() => {
    const z = textSize === 'xl' ? '1.2' : textSize === 'large' ? '1.1' : '';
    (document.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = z;
  }, [textSize]);
  useLayoutEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const t = theme === 'auto' ? (mq.matches ? 'light' : 'dark') : theme;
      document.documentElement.setAttribute('data-theme', t);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#ECF3FF' : '#091024');
      applyNativeTheme(t === 'dark');                      // Android status/navigation bars follow the theme
    };
    apply(); mq.addEventListener('change', apply); return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

/** A leaving screen stays mounted this long for its fade-out (the `exit` of `Screen` takes 280 ms), then it is removed. */
const EXIT_MS = 320;
const noRegister = () => () => { /* nothing to undo */ };

/**
 * One visit to a route, as the direct child of AnimatePresence.
 * It alone decides when the leaving screen is removed (a timer), and gives the screen below it a presence context
 * that reports `isPresent` but does not collect registrations. Before, removal waited for every motion component that
 * had ever registered under the route; framer-motion never forgets a `layout` / `drag` component that unmounted
 * (a Toggle swapped out by a step change, or a whole screen swapped for <Navigate> at sign-out), so such a route
 * never finished leaving, stayed in the DOM under the next screens and came back to life at the next sign-in.
 */
function RouteLayer({ children }: { children: ReactNode }) {
  const [present, safeToRemove] = usePresence();
  const outer = useContext(PresenceContext);
  useEffect(() => {
    if (present) return;
    const t = window.setTimeout(() => safeToRemove?.(), EXIT_MS);
    return () => window.clearTimeout(t);
  }, [present, safeToRemove]);
  const id = outer?.id ?? 'route'; const initial = outer?.initial;
  const ctx = useMemo(() => ({ id, isPresent: present, initial, register: noRegister }), [id, present, initial]);
  return <PresenceContext.Provider value={ctx}>{children}</PresenceContext.Provider>;
}

/** A new key for every visit to a path, so coming back to a screen that is still fading out starts a fresh one instead of reviving the old instance with its old data. A change of the query string alone keeps the screen. */
function useVisitKey(pathname: string) {
  const visit = useRef({ pathname, n: 0 });
  if (visit.current.pathname !== pathname) visit.current = { pathname, n: visit.current.n + 1 };
  return `${pathname}#${visit.current.n}`;
}

/** The value while the screen is present; frozen once it is leaving, so a leaving screen never re-decides its gate (it would redirect again, or mount a screen that was never shown). */
function useWhilePresent<T>(value: T): T {
  const present = useIsPresent();
  const kept = useRef(value);
  if (present) kept.current = value;
  return kept.current;
}

/** Screens that need a signed-in user AND a finished onboarding. The age gate (FEAT-007) comes first; it is always null while the server's gate is off. */
function Gate({ children }: { children: JSX.Element }) {
  const onboarded = useStore((s) => s.onboarded);
  const token = useStore((s) => s.token);
  const age = useStore(ageRoute);
  const to = useWhilePresent(!token ? '/login' : age || (onboarded ? '' : '/welcome'));
  return to ? <Navigate to={to} replace /> : children;
}

/** Onboarding steps after sign-in: need a session token only (and the age gate's leave, when it is on). */
function Authed({ children }: { children: JSX.Element }) {
  const token = useStore((s) => s.token);
  const age = useStore(ageRoute);
  const to = useWhilePresent(!token ? '/login' : age || '');
  return to ? <Navigate to={to} replace /> : children;
}

/** The three setup steps (language, goal, microphone). Once set up, they are not a place to land again (Back from the
 *  first talk, an old link): go Home. `?later=1` opens one on purpose after setup. */
function SetupOnly({ children }: { children: JSX.Element }) {
  const token = useStore((s) => s.token);
  const age = useStore(ageRoute);
  // set up when the screen opened: finishing setup ON this screen (the mic step) is not a reason to leave it for Home
  const [wasSetUp] = useState(() => useStore.getState().onboarded);
  const later = new URLSearchParams(useLocation().search).has('later');
  const to = useWhilePresent(!token ? '/login' : age || (wasSetUp && !later ? '/home' : ''));
  return to ? <Navigate to={to} replace /> : children;
}

/**
 * The age and consent screens: only for a signed-in learner the age gate sends there. Anyone else moves on: to the
 * other age screen when that is the one needed, otherwise to where the app would have gone (home, or the setup step reached).
 */
function AgeOnly({ path, children }: { path: '/age' | '/consent'; children: JSX.Element }) {
  const token = useStore((s) => s.token);
  const age = useStore(ageRoute);
  const onboarded = useStore((s) => s.onboarded);
  const onboardAt = useStore((s) => s.onboardAt);
  const to = useWhilePresent(!token ? '/login' : age === path ? '' : age || (onboarded ? '/home' : onboardAt || '/language'));
  return to ? <Navigate to={to} replace /> : children;
}

export default function App() {
  useTheme();
  useRouteEvents();                                          // onboarding funnel events (FEAT-003, privacy-safe)
  useServerSync();
  useEffect(() => { startReminders(); }, []);                 // daily "Kai is ready to talk" reminders (local, FEAT-005)
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => listenForInviteLinks((to) => navigate(to)), [navigate]);   // FEAT-032: friend invite links open /f/:code
  // The server rejected the session (401): sign out locally and ask for the number again.
  useEffect(() => onSessionExpired(() => { if (!useStore.getState().token) return; clearAccount(); goToLogin(navigate); }), [navigate]);
  // Remember the setup step a signed-in learner has reached, so closing the app does not send them back to step 1.
  const token = useStore((s) => s.token); const onboarded = useStore((s) => s.onboarded);
  const ageTo = useStore(ageRoute);
  useEffect(() => { if (token) void loadBilling(); }, [token]);   // Part 1: the plan comes from the server (and Play prices in the Android app)
  useEffect(() => { if (token && !onboarded && ONBOARD_ROUTES.includes(location.pathname) && useStore.getState().onboardAt !== location.pathname) useStore.getState().set({ onboardAt: location.pathname }); }, [token, onboarded, location.pathname]);
  const visitKey = useVisitKey(location.pathname);
  // Once signed in, fetch the tab screens' code while the phone is idle.
  useEffect(() => {
    if (!token || !onboarded) return;
    const t = window.setTimeout(() => { for (const load of TAB_LOADERS) load().catch(() => { /* offline: loads on first tap instead */ }); }, 800);
    return () => window.clearTimeout(t);
  }, [token, onboarded]);
  // One bottom nav for all tab screens, outside the page transition: switching tabs changes only the page, the nav stays still.
  const showNav = !!token && onboarded && !ageTo && NAV_ROUTES.has(location.pathname);
  return (
    <MotionConfig reducedMotion="user">
      <div className="h-full w-full grid place-items-center bg-[radial-gradient(circle_at_50%_0%,rgb(var(--surface2)/0.6),transparent_60%)]">
        {/* Phone-sized stage on desktop, full screen on mobile */}
        <div id="stage" className="relative overflow-hidden bg-bg page-bg isolate">
          <AnimatePresence initial={false}>
            <RouteLayer key={visitKey}>
            <ErrorBoundary key={visitKey} onHome={() => navigate(useStore.getState().token && useStore.getState().onboarded && location.pathname !== '/home' ? '/home' : '/', { replace: true })}>
            <Suspense fallback={<div className="absolute inset-0 bg-bg" />}>
            <Routes location={location}>
              <Route path="/" element={<Splash />} />
              <Route path="/welcome" element={<Welcome />} />
              <Route path="/login" element={<Login />} />
              <Route path="/age" element={<AgeOnly path="/age"><AgeCheck /></AgeOnly>} />
              <Route path="/consent" element={<AgeOnly path="/consent"><ParentConsent /></AgeOnly>} />
              <Route path="/language" element={<SetupOnly><LanguagePick /></SetupOnly>} />
              <Route path="/goal" element={<SetupOnly><Goal /></SetupOnly>} />
              <Route path="/permission" element={<SetupOnly><Permission /></SetupOnly>} />
              <Route path="/assessment" element={<Authed><Assessment /></Authed>} />
              <Route path="/dna" element={<Authed><LearningDna /></Authed>} />
              <Route path="/account" element={<Authed><Account /></Authed>} />
              <Route path="/companion" element={<Authed><CompanionSelect /></Authed>} />
              <Route path="/rhythm" element={<Authed><Rhythm /></Authed>} />
              <Route path="/home" element={<Gate><Home /></Gate>} />
              <Route path="/live" element={<Gate><Live /></Gate>} />
              <Route path="/recap/:id" element={<Gate><Recap /></Gate>} />
              <Route path="/vocab" element={<Gate><Vocab /></Gate>} />
              <Route path="/explore" element={<Gate><Explore /></Gate>} />
              <Route path="/companion/:id" element={<Gate><CompanionProfile /></Gate>} />
              <Route path="/scenario/:id" element={<Gate><ScenarioBrief /></Gate>} />
              <Route path="/game/:id" element={<Gate><GameArena /></Gate>} />
              <Route path="/story" element={<Gate><Story /></Gate>} />
              <Route path="/progress" element={<Gate><Progress /></Gate>} />
              <Route path="/timeline" element={<Gate><Timeline /></Gate>} />
              <Route path="/galaxy" element={<Gate><Galaxy /></Gate>} />
              <Route path="/profile" element={<Gate><Profile /></Gate>} />
              <Route path="/membership" element={<Gate><Membership /></Gate>} />
              <Route path="/call" element={<Gate><IncomingCall /></Gate>} />
              <Route path="/identity" element={<Authed><Identity /></Authed>} />
              <Route path="/voices" element={<Authed><VoiceSelect /></Authed>} />
              <Route path="/privacy" element={<Gate><Privacy /></Gate>} />
              <Route path="/privacy-notice" element={<PrivacyNotice />} />
              <Route path="/grievance" element={<Grievance />} />
              <Route path="/help" element={<Gate><Help /></Gate>} />
              <Route path="/studio" element={<Gate><Studio /></Gate>} />
              <Route path="/path" element={<Gate><PathHome /></Gate>} />
              <Route path="/path/:id" element={<Gate><PathUnitScreen /></Gate>} />
              <Route path="/studio/grammar" element={<Gate><GrammarLab /></Gate>} />
              <Route path="/studio/grammar/:id" element={<Gate><GrammarLab /></Gate>} />
              <Route path="/studio/reading" element={<Gate><ReadingLab /></Gate>} />
              <Route path="/studio/reading/:id" element={<Gate><ReadingLab /></Gate>} />
              <Route path="/studio/writing" element={<Gate><WritingCoach /></Gate>} />
              <Route path="/studio/dictionary" element={<Gate><Dictionary /></Gate>} />
              <Route path="/settings" element={<Gate><Settings /></Gate>} />
              <Route path="/tutor" element={<Gate><Tutor /></Gate>} />
              <Route path="/plan" element={<Gate><Plan /></Gate>} />
              <Route path="/community" element={<Gate><CallLobby /></Gate>} />
              <Route path="/community/call" element={<Gate><CallRoom /></Gate>} />
              <Route path="/games" element={<Gate><Games /></Gate>} />
              <Route path="/quiz/:id" element={<Gate><Quiz /></Gate>} />
              <Route path="/leaderboard" element={<Gate><Leaderboard /></Gate>} />
              <Route path="/rewards" element={<Gate><Rewards /></Gate>} />
              {BEGINNER_PATH && <Route path="/learn" element={<Gate><LearnPath /></Gate>} />}
              {BEGINNER_PATH && <Route path="/learn/talk/:unitId" element={<Gate><UnitTalk /></Gate>} />}
              {BEGINNER_PATH && <Route path="/learn/:lessonId" element={<Gate><Lesson /></Gate>} />}
              <Route path="/certificate" element={<Gate><Certificate /></Gate>} />
              <Route path="/tracks" element={<Gate><Tracks /></Gate>} />
              <Route path="/track/ielts/mock" element={<Gate><IeltsMock /></Gate>} />
              <Route path="/track/:id" element={<Gate><Track /></Gate>} />
              <Route path="/friends" element={<Gate><Friends /></Gate>} />
              <Route path="/f/:code" element={<FriendInvite />} />
              {journeyRoutes.map((r) => <Route key={r.path} path={r.path} element={<Gate>{r.element}</Gate>} />)}
              {exchangeRoutes.map((r) => <Route key={r.path} path={r.path} element={<Gate>{r.element}</Gate>} />)}
              {visionRoutes.map((r) => <Route key={r.path} path={r.path} element={<Gate>{r.element}</Gate>} />)}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </Suspense>
            </ErrorBoundary>
            </RouteLayer>
          </AnimatePresence>
          <AnimatePresence initial={false}>
            {showNav && (
              <motion.div key="nav" className="absolute inset-0 z-30 pointer-events-none" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                <BottomNav />
              </motion.div>
            )}
          </AnimatePresence>
          <ErrorBoundary onHome={() => useStore.getState().celebrate(null)}><Celebration /></ErrorBoundary>
          {/* DPDP: an account from before the sign-in consent boxes is asked once, on a tab screen (src/components/ConsentSheet.tsx) */}
          <ErrorBoundary onHome={() => undefined}><ConsentSheet show={showNav} /></ErrorBoundary>
        </div>
      </div>
    </MotionConfig>
  );
}
