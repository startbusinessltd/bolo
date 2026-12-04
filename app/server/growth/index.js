// Phase 4 (growth and revenue) front door: mounts the certificate, tracks and friends routes and the switches answer.
import { limit } from '../auth.js';
import { friendsWaitingForGate, growthFlags } from './common.js';
import { mountCerts } from './cert.js';
import { mountFriends } from './friends.js';
import { mountTracks } from './tracks.js';

export { noteAssessment } from './cert.js';

export function mountGrowth(app, deps) {
  if (friendsWaitingForGate()) console.warn('growth: FRIENDS=1 is set but AGE_GATE is off, so friends stay OFF (no minor protection without the age gate). Set AGE_GATE=1 to use friends.');
  // which growth features this server has switched on (public: no account data)
  app.get('/api/growth', limit('growth', 120), (_req, res) => res.json(growthFlags()));
  mountCerts(app);
  mountTracks(app, deps);
  mountFriends(app);
}
