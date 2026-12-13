// Route manifest of the Human Language Exchange (contract section 12). App.tsx mounts it like journeyRoutes:
//   exchangeRoutes.map((r) => <Route key={r.path} path={r.path} element={<Gate>{r.element}</Gate>} />)
// Every screen loads on demand and checks GET /api/features itself: with exchange off it shows a plain "Not available yet" card.
import { lazy, Suspense, type ReactElement } from 'react';

const ExchangeHome = lazy(() => import('./ExchangeHome'));
const ExchangeProfile = lazy(() => import('./ExchangeProfile'));
const Matches = lazy(() => import('./Matches'));
const Invitations = lazy(() => import('./Invitations'));
const InviteStatus = lazy(() => import('./InviteStatus'));
const ExchangeCall = lazy(() => import('./ExchangeCall'));
const ExchangeReport = lazy(() => import('./ExchangeReport'));
const Safety = lazy(() => import('./Safety'));

const at = (el: ReactElement) => <Suspense fallback={null}>{el}</Suspense>;

export const exchangeRoutes: { path: string; element: ReactElement }[] = [
  { path: '/exchange', element: at(<ExchangeHome />) },
  { path: '/exchange/profile', element: at(<ExchangeProfile />) },
  { path: '/exchange/matches', element: at(<Matches />) },
  { path: '/exchange/invitations', element: at(<Invitations />) },
  { path: '/exchange/invite/:id', element: at(<InviteStatus />) },
  { path: '/exchange/call', element: at(<ExchangeCall />) },           // the live talk (the call id is only known once it starts, so it is not in the path)
  { path: '/exchange/report/:callId', element: at(<ExchangeReport />) },
  { path: '/exchange/safety', element: at(<Safety />) },
];
export default exchangeRoutes;
