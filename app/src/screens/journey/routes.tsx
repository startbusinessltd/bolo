// Route manifest of the learning journey (contract section 12). App.tsx mounts it like this (inside the signed-in layout):
//   journeyRoutes.map((r) => <Route key={r.path} path={r.path} element={<Gate>{r.element}</Gate>} />)
// Every screen loads on demand. M7-B owns the screens marked (M7-B); until it fills them they show a plain "Not available yet" card.
import { lazy, Suspense, type ReactElement } from 'react';

const JourneyHome = lazy(() => import('./JourneyHome'));
const StartFlow = lazy(() => import('./StartFlow'));
const InitialAssessment = lazy(() => import('./InitialAssessment'));
const ProgramPicker = lazy(() => import('./ProgramPicker'));
const LevelRoadmap = lazy(() => import('./LevelJourney'));          // the level journey; the old day roadmap when GET levels is 404
const LevelPage = lazy(() => import('./LevelPage'));
const LevelCheckpoint = lazy(() => import('./LevelCheckpoint'));
const DayLesson = lazy(() => import('./DayLesson'));                 // (M7-B) pre-start, block runner, wrap-up
const BlockRunner = lazy(() => import('./BlockRunner'));             // (M7-B)
const Milestone = lazy(() => import('./Milestone'));                 // (M7-B)
const CatchUp = lazy(() => import('./CatchUp'));                     // (M7-B)
const RevisionPractice = lazy(() => import('./RevisionPractice'));   // (M7-B)
const Report = lazy(() => import('./Report'));                       // (M7-B)
const SwitchPath = lazy(() => import('./SwitchPath'));               // (M7-B)
const ManagePath = lazy(() => import('./ManagePath'));               // (M7-B) pause, resume, stop, change minutes (the "dashboard")
const LearnerSummary = lazy(() => import('./LearnerSummary'));       // (M7-B) data from the learner-intelligence routes

const at = (el: ReactElement) => <Suspense fallback={null}>{el}</Suspense>;

export const journeyRoutes: { path: string; element: ReactElement }[] = [
  { path: '/journey', element: at(<JourneyHome />) },
  { path: '/journey/start', element: at(<StartFlow />) },
  { path: '/journey/assessment', element: at(<InitialAssessment />) },
  { path: '/journey/choose', element: at(<ProgramPicker />) },
  { path: '/journey/roadmap', element: at(<LevelRoadmap />) },
  { path: '/journey/level/:n', element: at(<LevelPage />) },
  { path: '/journey/level/:n/checkpoint', element: at(<LevelCheckpoint />) },
  { path: '/journey/day/:seq', element: at(<DayLesson />) },
  { path: '/journey/day/:seq/block/:key', element: at(<BlockRunner />) },
  { path: '/journey/milestone/:key', element: at(<Milestone />) },
  { path: '/journey/catchup', element: at(<CatchUp />) },
  { path: '/journey/revision', element: at(<RevisionPractice />) },
  { path: '/journey/report', element: at(<Report />) },
  { path: '/journey/switch', element: at(<SwitchPath />) },
  { path: '/journey/manage', element: at(<ManagePath />) },
  { path: '/learner', element: at(<LearnerSummary />) },
];
export default journeyRoutes;
