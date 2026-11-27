const path = require('node:path'), crypto = require('node:crypto');
const {Readable} = require('node:stream');
const {pipeline} = require('node:stream/promises');
const {get} = require('@vercel/blob');
const {dispatch} = require('../routes');
const {initialize, run} = require('../database/turso');
const TursoStore = require('../database/session-store');
const root = path.resolve(__dirname,'..');
const prod = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
const secret = process.env.SESSION_SECRET;
if (!secret || secret.length < 32) throw Error('Set SESSION_SECRET to at least 32 random characters.');
const token = () => crypto.randomBytes(32).toString('hex');
const viewData = (view,data) => ({...data,view});
function standard() {

    const express = require('express'), session = require('express-session'), multer = require('multer');
    const app = express();
    if (prod) app.set('trust proxy', 1);
    app.disable('x-powered-by');
    app.set('view engine', 'ejs');
    app.set('views', path.join(root, 'views'));
    app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); res.set('Referrer-Policy', 'same-origin'); next(); });
    app.use(express.static(path.join(root, 'public')));
    app.use(async (req,res,next) => {
        await initialize();
        if (Math.random() < 0.005) {
            await run('DELETE FROM web_sessions WHERE expires<=?',Date.now());
            await run('DELETE FROM login_attempts WHERE expires<=?',Date.now());
        }
        next();
    });
    app.use(express.urlencoded({ extended: false, limit: '32kb', parameterLimit: 40 }));
    app.use(session({ name: 'fmc.sid', store: new TursoStore(), secret, resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: 'lax', secure: prod, maxAge: 8 * 3600000 } }));
    const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1, fields: 20, fieldSize: 8000, parts: 22 } }).single('photo');
    app.post('/student/report', (req, res, next) => { if (!req.session.userId)
        return res.redirect(303, '/login'); upload(req, res, next); });
    app.use(async (req, res, next) => {
        try {
            if (!['GET', 'POST'].includes(req.method))
                return res.sendStatus(405);
            res.set('Cache-Control', 'no-store');
            const s = req.session;
            s.token ||= token();
            const notice = s.flash;
            delete s.flash;
            const login = id => new Promise((resolve, reject) => s.regenerate(e => { if (e)
                return reject(e); req.session.userId = id; req.session.token = token(); resolve(); }));
            const logout = () => new Promise((resolve, reject) => s.destroy(e => { res.clearCookie('fmc.sid'); e ? reject(e) : resolve(); }));
            const out = await dispatch({ url: req.path, method: req.method, query: req.query, body: req.body || {}, file: req.file, session: s, notice, ip: req.ip, login, logout });
            if (out.location && req.session) {
                // Persist the new login session before the browser follows the redirect.
                await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
            }
            if (out.location)
                return res.redirect(303, out.location);
            if (out.photo) {
                const photo = await get('complaints/' + out.photo, {access: 'private'});
                if (!photo || photo.statusCode !== 200) return res.sendStatus(404);
                res.set('Cache-Control', 'private, no-store');
                res.type(photo.blob.contentType || 'application/octet-stream');
                return await pipeline(Readable.fromWeb(photo.stream), res);
            }
            if (out.csv !== undefined)
                return res.attachment('complaints.csv').type('text/csv').send(out.csv);
            res.status(out.status || 200).render('layout', viewData(out.view, out.data));
        }
        catch (e) {
            next(e);
        }
    });
    app.use((error, req, res, next) => {
        if (res.headersSent || res.writableEnded) return next(error);
        const invalid = error instanceof multer.MulterError || error.status === 413;
        // Avoid a second session-store write when handling an infrastructure failure.
        if (!invalid) req.session = null;
        res.status(invalid ? 400 : 503).set('Cache-Control', 'no-store').type('text').send(
            invalid ? 'Invalid upload. Choose one image up to 4 MB.'
                    : 'FixMyCampus is temporarily unavailable. Please try again in a moment.'
        );
    });
    return app;
}
module.exports = standard();
