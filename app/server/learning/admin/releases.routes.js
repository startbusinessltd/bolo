// Admin: content releases (contract 8.4, 8.9). A release is one pinned set of content for one language and one path.
//   GET  /api/admin/learning/releases?lang=
//   POST /api/admin/learning/releases/:id/status     { to: 'reviewed' | 'published' | 'retired', note? }
//   POST /api/admin/learning/releases/:id/rollback   { note? }   the PUBLISHED release goes to retired and the release published before it is published again
// Chain: draft -> reviewed -> published -> retired. Reviewed and published need a stored validator report with ok = true (POST .../content/validate).
// A published release never goes back to draft. Only one release per language and path is published: the older one becomes retired (learners already
// enrolled keep their own release_id). Every change writes learning_admin_audit (no mobile number, ever). Each change is one transaction.
import { all, query, tx } from '../repo/db.js';
import { now } from '../clock.js';
import { HttpError, idOf, wrap } from '../programs/common.js';
import { audit, isoOrNull, oneLine } from './common.js';

const reportOk = (r) => { const v = typeof r.validator_report === 'string' ? (() => { try { return JSON.parse(r.validator_report); } catch { return null; } })() : r.validator_report; return v && v.ok === true; };
const view = (r, pinned) => ({
  id: r.id, language: r.language, program: r.program_code, releaseNo: r.release_no, status: r.status, programVersion: r.program_version, daysVersion: r.days_version, rulesVersion: r.rules_version, bankVersion: r.bank_version,
  checksum: r.manifest_checksum, reportOk: r.validator_report ? reportOk(r) : null, createdAt: isoOrNull(r.created_at), reviewedAt: isoOrNull(r.reviewed_at), publishedAt: isoOrNull(r.published_at), enrolled: pinned ?? 0,
});

export function mount(router, deps) {
  const { adminGate, learningAdminOn } = deps;
  const base = [adminGate, learningAdminOn];

  router.get('/learning/releases', ...base, wrap(async (req, res) => {
    const lang = typeof req.query.lang === 'string' && /^[a-z]{2}$/.test(req.query.lang) ? req.query.lang : null;
    const rows = await all(`SELECT r.*, (SELECT COUNT(*) FROM enrollments e WHERE e.release_id = r.id) AS pinned FROM content_releases r ${lang ? 'WHERE r.language = ?' : ''} ORDER BY r.language, r.program_code, r.release_no DESC`, lang ? [lang] : []);
    res.json({ releases: rows.map((r) => view(r, Number(r.pinned))) });
  }));

  router.post('/learning/releases/:id/status', ...base, wrap(async (req, res) => {
    const id = idOf(req.params.id);
    const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    if (!id || !['reviewed', 'published', 'retired'].includes(b.to)) throw new HttpError(400, 'BAD_INPUT');
    const note = oneLine(b.note, 300);
    const out = await tx(async (t) => {
      const [[r]] = await t.query('SELECT * FROM content_releases WHERE id = ? FOR UPDATE', [id]);
      if (!r) throw new HttpError(404, 'NOT_FOUND');
      const ok = { reviewed: r.status === 'draft', published: r.status === 'reviewed', retired: r.status === 'published' }[b.to];
      if (!ok) throw new HttpError(409, 'BAD_TRANSITION', { from: r.status, to: b.to });
      if (b.to !== 'retired' && !reportOk(r)) throw new HttpError(409, 'VALIDATION_REQUIRED');
      const at = new Date(now());
      const changed = [];
      if (b.to === 'published') {
        const [olds] = await t.query("SELECT id, release_no FROM content_releases WHERE language = ? AND program_code = ? AND status = 'published' AND id <> ? FOR UPDATE", [r.language, r.program_code, id]);
        for (const o of olds) { await t.query("UPDATE content_releases SET status = 'retired' WHERE id = ?", [o.id]); changed.push({ id: o.id, no: o.release_no }); }
        await t.query("UPDATE content_releases SET status = 'published', published_at = ? WHERE id = ?", [at, id]);
      } else if (b.to === 'reviewed') await t.query("UPDATE content_releases SET status = 'reviewed', reviewed_at = ? WHERE id = ?", [at, id]);
      else await t.query("UPDATE content_releases SET status = 'retired' WHERE id = ?", [id]);
      return { r, retired: changed };
    });
    const tag = `${out.r.language}/${out.r.program_code}#${out.r.release_no}`;
    await audit('admin', 'release_status', tag, { from: out.r.status, to: b.to, releaseId: id, note });
    for (const o of out.retired) await audit('admin', 'release_status', `${out.r.language}/${out.r.program_code}#${o.no}`, { from: 'published', to: 'retired', releaseId: o.id, because: `release ${out.r.release_no} published` });
    res.json({ ok: true, id, status: b.to, retired: out.retired.map((o) => o.id) });
  }));

  router.post('/learning/releases/:id/rollback', ...base, wrap(async (req, res) => {
    const id = idOf(req.params.id);
    if (!id) throw new HttpError(400, 'BAD_INPUT');
    const note = oneLine(req.body?.note, 300);
    const out = await tx(async (t) => {
      const [[cur]] = await t.query('SELECT * FROM content_releases WHERE id = ? FOR UPDATE', [id]);
      if (!cur) throw new HttpError(404, 'NOT_FOUND');
      if (cur.status !== 'published') throw new HttpError(409, 'BAD_TRANSITION', { from: cur.status, to: 'retired' });
      const [prevs] = await t.query("SELECT * FROM content_releases WHERE language = ? AND program_code = ? AND release_no < ? AND published_at IS NOT NULL AND status = 'retired' ORDER BY release_no DESC LIMIT 1 FOR UPDATE", [cur.language, cur.program_code, cur.release_no]);
      const prev = prevs[0];
      if (!prev) throw new HttpError(409, 'NO_PREVIOUS');
      if (!reportOk(prev)) throw new HttpError(409, 'VALIDATION_REQUIRED');
      await t.query("UPDATE content_releases SET status = 'retired' WHERE id = ?", [cur.id]);
      await t.query("UPDATE content_releases SET status = 'published', published_at = ? WHERE id = ?", [new Date(now()), prev.id]);
      return { cur, prev };
    });
    await audit('admin', 'release_rollback', `${out.cur.language}/${out.cur.program_code}#${out.cur.release_no}`, { from: 'published', to: 'retired', backTo: out.prev.release_no, releaseId: out.cur.id, note });
    await audit('admin', 'release_status', `${out.prev.language}/${out.prev.program_code}#${out.prev.release_no}`, { from: 'retired', to: 'published', releaseId: out.prev.id, because: 'rollback', note });
    res.json({ ok: true, retired: out.cur.id, published: out.prev.id });
  }));
}
