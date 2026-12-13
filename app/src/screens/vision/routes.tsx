// Route manifest of Smart Vision (replaces the empty stub). The app mounts these inside its signed-in layout (App.tsx, owned by the journey milestone):
//   visionRoutes.map((r) => <Route key={r.path} path={r.path} element={<Gate>{r.element}</Gate>} />)
import { lazy, Suspense, type ReactElement } from 'react';

const Camera = lazy(() => import('./Camera'));
export const visionRoutes: { path: string; element: ReactElement }[] = [
  { path: '/camera', element: <Suspense fallback={null}><Camera /></Suspense> },
];
export default visionRoutes;
