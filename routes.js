const { client, all, one, run, transaction } = require('./database/turso');
const { opts, transitions, field, choice, demand, password, submit, update, findComplaint, complaints } = require('./domain');
const bcrypt = require('bcryptjs');

const safeUser = id => one('SELECT id,full_name,roll_number,email,department,academic_year,role FROM users WHERE id=?', id);
function redirect(location) { return { location }; }
function csv(rows) {
    const keys = ['reference_id', 'full_name', 'roll_number', 'title', 'category', 'building', 'floor', 'room', 'priority', 'status', 'assigned_department', 'created_at', 'updated_at'];
    const cell = value => { let s = String(value ?? ''); if (/^[\s]*[=+@-]|^[\t\r\n]/.test(s))
        s = "'" + s; return '"' + s.replaceAll('"', '""') + '"'; };
    return '\uFEFF' + [keys, ...rows.map(row => keys.map(key => row[key]))].map(row => row.map(cell).join(',')).join('\r\n');
}
async function dashboardRows(user) {
    const admin = user.role === 'admin';
    const args = admin ? [] : [user.id];
    const filter = admin ? '' : ' WHERE c.user_id=?';
    const queries = [
        { sql: 'SELECT status,count(*) n FROM complaints c' + filter + ' GROUP BY status', args },
        { sql: 'SELECT c.*,u.full_name,u.roll_number,u.department,u.academic_year,u.email FROM complaints c JOIN users u ON u.id=c.user_id' + filter + ' ORDER BY c.created_at DESC,c.id DESC LIMIT 5', args }
    ];
    if (admin) queries.push(
        'SELECT category,count(*) n FROM complaints GROUP BY category ORDER BY n DESC,category',
        "WITH RECURSIVE days(d) AS (SELECT date('now','-6 days') UNION ALL SELECT date(d,'+1 day') FROM days WHERE d<date('now')) SELECT d,count(c.id) n FROM days LEFT JOIN complaints c ON date(c.created_at)=d GROUP BY d ORDER BY d",
        "SELECT (SELECT count(*) FROM users WHERE role='student') students,(SELECT count(*) FROM admin_requests WHERE status='Pending') pending",
        "SELECT id,title,reference_id,created_at FROM complaints WHERE priority='High' AND status IN ('Pending','In Progress') ORDER BY created_at,id"
    );
    try {
        return (await client.batch(queries, 'read')).map(result => result.rows);
    } catch (error) {
        if (!['UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','ECONNRESET'].includes(error.cause?.code || error.code)) throw error;
        return (await client.batch(queries, 'read')).map(result => result.rows);
    }
}
async function dispatch(ctx) {
    const { url, method, body: b, session: s, query: q, file } = ctx;
    let user = s.userId ? await safeUser(s.userId) : null;
    const role = user?.role, home = '/' + role + '/dashboard', post = method === 'POST';
    const render = (view, title, extra = {}) => ({ view, data: { title, user, opts, transitions, csrf: s.token, q, values: {}, error: '', notice: ctx.notice || '', url, ...extra } });
    const success = (msg, link) => { s.flash = msg; return redirect(link); };
    const profile = () => [field(b, 'full_name', 2, 100), choice(b, 'department'), choice(b, 'academic_year')];
    let retry = null;
    try {
        if (post)
            demand(s.token && b._csrf === s.token, 'Your form expired. Reload the page and try again.', 403);
        if (url === '/' && !post)
            return render('landing', 'FixMyCampus');
        if (url === '/admin/request') {
            if (role === 'admin') return redirect('/admin/requests');
            if (user) {
                const previous = await one('SELECT status FROM admin_requests WHERE email=?', user.email);
                if (!post) return render('student_request', 'Request admin access', { state: previous?.status });
                if (previous?.status === 'Pending') return redirect('/admin/request');
                // An empty credential marks a request submitted by the authenticated account owner.
                await run("INSERT INTO admin_requests(full_name,email,password_hash) VALUES(?,?,'') ON CONFLICT(email) DO UPDATE SET full_name=excluded.full_name,password_hash='',status='Pending',reviewed_by=NULL,reviewed_at=NULL,created_at=CURRENT_TIMESTAMP WHERE status='Rejected'", user.full_name, user.email);
                return success('Your request is pending administrator review.', '/admin/request');
            }
            retry = () => render('admin-request', 'Request admin access', { values: { full_name: b.full_name || '', email: b.email || '' } });
            if (!post)
                return retry();
            const name = field(b, 'full_name', 2, 100);
            const email = String(b.email || '').trim().toLowerCase();
            const p = password(b);
            demand(email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email address.');
            demand(!await one('SELECT 1 FROM users WHERE email=? UNION SELECT 1 FROM admin_requests WHERE email=? AND status=\'Pending\'', email, email), 'This email is already registered or has a pending request.');
            const hash = await bcrypt.hash(p, 10);
            const saved = await run("INSERT INTO admin_requests(full_name,email,password_hash) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET full_name=excluded.full_name,password_hash=excluded.password_hash,status='Pending',reviewed_by=NULL,reviewed_at=NULL,created_at=CURRENT_TIMESTAMP WHERE status='Rejected'", name, email, hash);
            demand(saved.changes, 'A request already exists for this email.');
            return success('Your admin access request has been sent to the administrators for review.', '/login');
        }
        if (['/register', '/login'].includes(url)) {
            if (user)
                return redirect(home);
            const register = url === '/register';
            retry = () => render('account', register ? 'Create an account' : 'Welcome back', { register, values: Object.fromEntries(['email', 'full_name', 'roll_number', 'department', 'academic_year'].map(k => [k, b[k] || ''])) });
            if (!post)
                return retry();
            const email = String(b.email || '').trim().toLowerCase();
            if (register) {
                const [name, dept, year] = profile(), roll = field(b, 'roll_number', 1, 60), p = password(b);
                demand(email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email address.');
                const hash = await bcrypt.hash(p, 10);
                const created = await run("INSERT INTO users(full_name,roll_number,email,department,academic_year,password_hash,role) VALUES(?,?,?,?,?,?,'student') ON CONFLICT DO NOTHING", name, roll, email, dept, year, hash);
                demand(created.changes === 1, 'This email or roll number is already registered.');
                return success('Account created. Sign in to report an issue.', '/login');
            }
            const now = Date.now();
            const bucket = await one(`INSERT INTO login_attempts(ip,n,expires) VALUES(?,1,?)
                ON CONFLICT(ip) DO UPDATE SET n=CASE WHEN expires<=? THEN 1 ELSE n+1 END,
                expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING n`,
                ctx.ip, now+900000, now, now);
            demand(bucket.n <= 15, 'Too many attempts. Try again in 15 minutes.', 429);
            const acct = await one('SELECT id,password_hash,role FROM users WHERE email=?', email);
            demand(acct && await bcrypt.compare(String(b.password || ''), acct.password_hash), 'Invalid email address or password.');
            await run('DELETE FROM login_attempts WHERE ip=?',ctx.ip);
            await ctx.login(acct.id);
            return redirect('/' + acct.role + '/dashboard');
        }
        if (url === '/logout' && post) {
            await ctx.logout();
            return redirect('/login');
        }
        const prefix = url.split('/')[1];
        demand(['student', 'admin', 'complaints'].includes(prefix), 'Page not found.', 404);
        if (!user)
            return redirect('/login');
        if (prefix !== 'complaints')
            demand(role === prefix, 'This page is restricted to the other account role.', 403);
        const admin = role === 'admin';
        const photo = url.match(/^\/complaints\/(\d+)\/image$/);
        if (photo && !post) {
            const c = await findComplaint(user, photo[1]);
            demand(c.image_path, 'Photograph not found.', 404);
            return { photo: c.image_path };
        }
        if (url === home && !post) {
            const [groups, rows, cats, days, metrics, urgent = []] = await dashboardRows(user);
            const counts = Object.fromEntries(opts.status.map(k => [k, groups.find(g => g.status === k)?.n || 0]));
            const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
            const charts = [{ title: 'Status distribution', type: 'doughnut', labels: opts.status, values: Object.values(counts) }];
            if (admin) {
                charts.push({ title: 'Reports by category', type: 'bar', labels: cats.map(c => c.category), values: cats.map(c => c.n) });
                charts.push({ title: 'Reports in the last 7 days (UTC)', type: 'line', labels: days.map(d => d.d.slice(5)), values: days.map(d => d.n) });
                return render('dashboard', 'Campus Maintenance Overview', { counts, total, students: metrics[0].students, urgent, pendingAdminRequests: metrics[0].pending, charts, rows });
            }
            return render('dashboard', admin ? 'Campus Maintenance Overview' : 'Student dashboard', { counts, total, students: 0, urgent, charts, rows });
        }
        if (url === '/student/report') {
            retry = () => render('report', 'Report an issue', { values: b });
            if (!post)
                return retry();
            const id = await submit(user, b, file);
            return success('Your complaint ' + (await findComplaint(user, id)).reference_id + ' has been successfully submitted.', '/student/complaints/' + id);
        }
        if (url === '/student/profile' || (url === '/student/change-password' && post)) {
            retry = () => render('profile', 'My profile', { values: { ...user } });
            if (!post)
                return retry();
            if (url.endsWith('change-password')) {
                const old = (await one('SELECT password_hash FROM users WHERE id=?', user.id)).password_hash;
                demand(await bcrypt.compare(b.current_password || '', old), 'Current password is incorrect.');
                const p = password(b);
                demand(p !== b.current_password, 'Choose a different new password.');
                await run('UPDATE users SET password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=?', await bcrypt.hash(p, 10), user.id);
                await ctx.login(user.id);
                return redirect('/student/profile?changed=1');
            }
            const [name, dept, year] = profile();
            await run('UPDATE users SET full_name=?,department=?,academic_year=?,updated_at=CURRENT_TIMESTAMP WHERE id=?', name, dept, year, user.id);
            return success('Profile updated.', '/student/profile');
        }
        if (url === '/admin/complaints/export' && !post)
            return { csv: csv((await complaints(user, q, true)).rows) };
        if (url === '/admin/requests' && !post) {
            const requests = await all("SELECT id,full_name,email,created_at FROM admin_requests WHERE status='Pending' ORDER BY created_at,id");
            return render('admin-requests', 'Admin access requests', { requests });
        }
        const requestAction = url.match(/^\/admin\/requests\/(\d+)\/(approve|reject)$/);
        if (requestAction && post) {
            return await transaction(async ({one,run}) => {
            const request = await one("SELECT * FROM admin_requests WHERE id=? AND status='Pending'", Number(requestAction[1]));
            demand(request, 'This request has already been reviewed or does not exist.', 404);
            if (requestAction[2] === 'approve') {
                if (request.password_hash === '') {
                    const result = await run("UPDATE users SET role='admin', updated_at=CURRENT_TIMESTAMP WHERE email=? AND role='student'", request.email);
                    demand(result.changes === 1, 'Student account unavailable for approval.');
                } else {
                demand(!await one('SELECT id FROM users WHERE email=?', request.email), 'That email already belongs to an account. Reject this request and ask the person to submit another email.');
                await run("INSERT INTO users(full_name,email,password_hash,role) VALUES(?,?,?,'admin')", request.full_name, request.email, request.password_hash);
                }
                await run("UPDATE admin_requests SET status='Approved',password_hash='',reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?", user.id, request.id);
                return success('Admin account approved and created.', '/admin/requests');
            }
            await run("UPDATE admin_requests SET status='Rejected',password_hash='',reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?", user.id, request.id);
            return success('Admin access request rejected.', '/admin/requests');
            });
        }
        if (url === '/' + role + '/complaints' && !post)
            return render('list', admin ? 'Manage complaints' : 'My complaints', { ...await complaints(user, q), buildings: admin ? (await all('SELECT DISTINCT building FROM complaints ORDER BY building')).map(r => r.building) : [] });
        const detail = url.match(/^\/(student|admin)\/complaints\/(\d+)(\/update)?$/);
        if (detail && ((!post && !detail[3]) || (post && detail[3] && admin))) {
            const c = await findComplaint(user, detail[2]);
            if (post) {
                await update(c.id, user.id, b);
                return success('Complaint updated.', '/admin/complaints/' + c.id);
            }
            return render('detail', c.reference_id, { c, events: await all('SELECT h.*,u.full_name FROM complaint_history h LEFT JOIN users u ON u.id=h.updated_by WHERE complaint_id=? ORDER BY h.created_at,h.id', c.id) });
        }
        if (url === '/admin/students' && !post) {
            const terms = ['1=1'], args = [];
            if (q.q) {
                terms.push("(instr(lower(u.full_name||' '||coalesce(u.roll_number,'')||' '||u.email),lower(?))>0)");
                args.push(q.q);
            }
            for (const k of ['department', 'academic_year'])
                if (q[k]) {
                    terms.push('u.' + k + '=?');
                    args.push(q[k]);
                }
            if (q.role && ['student', 'admin'].includes(q.role)) {
                terms.push('u.role=?');
                args.push(q.role);
            }
            const base = ' FROM users u WHERE ' + terms.join(' AND ');
            const count = (await one('SELECT count(*) n' + base, ...args)).n, page = Math.min(Math.max(1, parseInt(q.page) || 1), Math.max(1, Math.ceil(count / 10)));
            const rows = await all('SELECT u.full_name,u.roll_number,u.email,u.department,u.academic_year,u.role,u.created_at,(SELECT count(*) FROM complaints c WHERE c.user_id=u.id) n' + base + ' ORDER BY u.role,u.full_name,u.id LIMIT 10 OFFSET ?', ...args, (page - 1) * 10);
            return render('students', 'Registered users', { rows, count, page });
        }
        demand(false, 'Page not found.', 404);
    }
    catch (e) {
        const status = e.status || 500;
        if (!e.status)
            console.error(e);
        const message = e.status ? e.message : 'Something went wrong while saving or loading this page.';
        if (retry && status === 400) {
            const out = retry();
            out.status = status;
            out.data.error = message;
            return out;
        }
        return { ...render('error', String(status), { error: message }), status };
    }
}
module.exports = { dispatch, csv };
