import { AnimatePresence, MotionConfig, PresenceContext, useIsPresent, usePresence } from 'framer-motion';
import { Suspense, lazy, useContext, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { PLAY_BUILD, onSessionExpired } from '@/lib/config';
import { useStore } from '@/lib/store';

import Splash from '@/screens/Splash';
import Welcome from '@/screens/Welcome';
import Login from '@/screens/Login';
/* Route screens load on demand; Splash, Welcome and Login stay in the first bundle so the first screen is instant. */
const LanguagePick = lazy(() => import('@/screens/LanguagePick'));
const Goal = lazy(() => import('@/screens/Goal'));
const Permission = lazy(() => import('@/screens/Permission'));
const Assessment = lazy(() => import('@/screens/Assessment'));
const LearningDna = lazy(() => import('@/screens/LearningDna'));
const Account = lazy(() => import('@/screens/Account'));
const CompanionSelect = lazy(() => import('@/screens/CompanionSelect'));
const Rhythm = lazy(() => import('@/screens/Rhythm'));
const Home = lazy(() => import('@/screens/Home'));
const Live = lazy(() => import('@/screens/Live'));
const Recap = lazy(() => import('@/screens/Recap'));
const Vocab = lazy(() => import('@/screens/Vocab'));
const Explore = lazy(() => import('@/screens/Explore'));
const CompanionProfile = lazy(() => import('@/screens/CompanionProfile'));
const ScenarioBrief = lazy(() => import('@/screens/ScenarioBrief'));
const GameArena = lazy(() => import('@/screens/GameArena'));
const Story = lazy(() => import('@/screens/Story'));
const Progress = lazy(() => import('@/screens/Progress'));
const Timeline = lazy(() => import('@/screens/Timeline'));
const Galaxy = lazy(() => import('@/screens/Galaxy'));
const Profile = lazy(() => import('@/screens/Profile'));
const Membership = lazy(() => import('@/screens/Membership'));
const IncomingCall = lazy(() => import('@/screens/IncomingCall'));
const Celebration = lazy(() => import('@/screens/Celebration'));
const Identity = lazy(() => import('@/screens/Identity'));
const VoiceSelect = lazy(() => import('@/screens/VoiceSelect'));
const Privacy = lazy(() => import('@/screens/Privacy'));
const Tutor = lazy(() => import('@/screens/Tutor'));
const Plan = lazy(() => import('@/screens/Plan'));
const CallLobby = lazy(() => import('@/screens/CallLobby'));
const CallRoom = lazy(() => import('@/screens/CallRoom'));
const Games = lazy(() => import('@/screens/Games'));
const Quiz = lazy(() => import('@/screens/Quiz'));
const Leaderboard = lazy(() => import('@/screens/Leaderboard'));
const Rewards = lazy(() => import('@/screens/Rewards'));

import { clearAccount, useServerSync } from '@/lib/sync';
import { ErrorBoundary } from '@/components/Safety';
import { applyNativeTheme } from '@/lib/nativeTheme';
import { startReminders } from '@/lib/notify';
import { useRouteEvents } from '@/lib/events';
import { ONBOARD_ROUTES, goToLogin } from '@/components/ui';

function useTheme() {
  const theme = useStore((s) => s.settings.theme);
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

/** Screens that need a signed-in user AND a finished onboarding. */
function Gate({ children }: { children: JSX.Element }) {
  const onboarded = useStore((s) => s.onboarded);
  const token = useStore((s) => s.token);
  const to = useWhilePresent(!token ? '/login' : onboarded ? '' : '/welcome');
  return to ? <Navigate to={to} replace /> : children;
}

/** Onboarding steps after sign-in: need a session token only. */
function Authed({ children }: { children: JSX.Element }) {
  const token = useStore((s) => s.token);
  return useWhilePresent(!!token) ? children : <Navigate to="/login" replace />;
}

export default function App() {
  useTheme();
  useRouteEvents();                                          // onboarding funnel events (FEAT-003, privacy-safe)
  useServerSync();
  useEffect(() => { startReminders(); }, []);                 // daily "Kai is ready to talk" reminders (local, FEAT-005)
  const location = useLocation();
  const navigate = useNavigate();
  // The server rejected the session (401): sign out locally and ask for the number again.
  useEffect(() => onSessionExpired(() => { if (!useStore.getState().token) return; clearAccount(); goToLogin(navigate); }), [navigate]);
  // Remember the setup step a signed-in learner has reached, so closing the app does not send them back to step 1.
  const token = useStore((s) => s.token); const onboarded = useStore((s) => s.onboarded);
  useEffect(() => { if (token && !onboarded && ONBOARD_ROUTES.includes(location.pathname) && useStore.getState().onboardAt !== location.pathname) useStore.getState().set({ onboardAt: location.pathname }); }, [token, onboarded, location.pathname]);
  const visitKey = useVisitKey(location.pathname);
  return (
    <MotionConfig reducedMotion="user">
      <div className="h-full w-full grid place-items-center bg-[radial-gradient(circle_at_50%_0%,rgb(var(--surface2)/0.6),transparent_60%)]">
        {/* Phone-sized stage on desktop, full screen on mobile */}
        <div id="stage" className="relative w-full h-full sm:w-[412px] sm:h-[min(880px,96vh)] sm:rounded-[44px] sm:border sm:border-ink/10 sm:shadow-[0_40px_120px_rgb(0_0_0/0.55)] overflow-hidden bg-bg page-bg isolate">
          <AnimatePresence initial={false}>
            <RouteLayer key={visitKey}>
            <ErrorBoundary key={visitKey} onHome={() => navigate(useStore.getState().token && useStore.getState().onboarded && location.pathname !== '/home' ? '/home' : '/', { replace: true })}>
            <Suspense fallback={<div className="absolute inset-0 bg-bg" />}>
            <Routes location={location}>
              <Route path="/" element={<Splash />} />
              <Route path="/welcome" element={<Welcome />} />
              <Route path="/login" element={<Login />} />
              <Route path="/language" element={<Authed><LanguagePick /></Authed>} />
              <Route path="/goal" element={<Authed><Goal /></Authed>} />
              <Route path="/permission" element={<Authed><Permission /></Authed>} />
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
              <Route path="/membership" element={PLAY_BUILD ? <Navigate to="/home" replace /> : <Gate><Membership /></Gate>} />
              <Route path="/call" element={<Gate><IncomingCall /></Gate>} />
              <Route path="/identity" element={<Authed><Identity /></Authed>} />
              <Route path="/voices" element={<Authed><VoiceSelect /></Authed>} />
              <Route path="/privacy" element={<Gate><Privacy /></Gate>} />
              <Route path="/tutor" element={<Gate><Tutor /></Gate>} />
              <Route path="/plan" element={<Gate><Plan /></Gate>} />
              <Route path="/community" element={<Gate><CallLobby /></Gate>} />
              <Route path="/community/call" element={<Gate><CallRoom /></Gate>} />
              <Route path="/games" element={<Gate><Games /></Gate>} />
              <Route path="/quiz/:id" element={<Gate><Quiz /></Gate>} />
              <Route path="/leaderboard" element={<Gate><Leaderboard /></Gate>} />
              <Route path="/rewards" element={<Gate><Rewards /></Gate>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </Suspense>
            </ErrorBoundary>
            </RouteLayer>
          </AnimatePresence>
          <ErrorBoundary onHome={() => useStore.getState().celebrate(null)}><Celebration /></ErrorBoundary>
        </div>
      </div>
    </MotionConfig>
  );
}
