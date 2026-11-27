const {Store} = require('express-session');
const {one, run} = require('./turso');
class TursoStore extends Store {
  get(sid, cb) {
    one('SELECT data FROM web_sessions WHERE sid=? AND expires>?', sid, Date.now())
      .then(row => row ? JSON.parse(row.data) : null).then(data => cb(null,data), cb);
  }
  set(sid, session, cb) {
    const expires = new Date(session.cookie.expires).getTime();
    run('INSERT INTO web_sessions(sid,data,expires) VALUES(?,?,?) ON CONFLICT(sid) DO UPDATE SET data=excluded.data, expires=excluded.expires',
      sid, JSON.stringify(session), expires).then(() => cb(null), cb);
  }
  destroy(sid, cb) {
    run('DELETE FROM web_sessions WHERE sid=?', sid).then(() => cb(null), cb);
  }
}
module.exports = TursoStore;
