const { all, one, run, transaction } = require('./database/turso');
const { put, del } = require('@vercel/blob');
const path = require('node:path');
const crypto = require('node:crypto');

const split = s => s.split('|');
const opts = {
    department: split('CSE|CSE (IoT)|CSE (AI & ML)|CSE (Data Science)|Information Technology|Electronics and Communication Engineering|Electrical Engineering|Mechanical Engineering|Civil Engineering|Other'),
    academic_year: split('First Year|Second Year|Third Year|Fourth Year'),
    category: split('Electrical|Furniture|Wi-Fi and Internet|Computer Laboratory|Water Supply|Washroom|Cleanliness|Library|Hostel|Security|Infrastructure|Other'),
    building: split('Academic Block|Administration Block|Computer Laboratory|Library|Hostel|Cafeteria|Auditorium|Sports Area|Parking Area|Other'),
    floor: split('Ground Floor|First Floor|Second Floor|Third Floor|Fourth Floor|Fifth Floor|Basement|Not Applicable'),
    priority: split('Low|Medium|High'), status: split('Pending|In Progress|Resolved|Rejected'),
    assigned_department: split('Unassigned|Electrical Maintenance|IT Support|Housekeeping|Plumbing|Furniture Maintenance|Laboratory Maintenance|Infrastructure Maintenance|Security Department|General Administration')
};
const transitions = { 'Pending': ['In Progress', 'Resolved', 'Rejected'], 'In Progress': ['Resolved', 'Rejected'], Resolved: ['In Progress'], Rejected: [] };
function demand(condition, message, status = 400) {
    if (!condition)
        throw Object.assign(new Error(message), { status });
}
function field(body, key, min, max) {
    const value = String(body[key] ?? '').trim();
    demand(value.length >= min && value.length <= max, key.replaceAll('_', ' ') + ' must contain ' + min + '–' + max + ' characters.');
    return value;
}
function choice(body, key) { demand(opts[key].includes(body[key]), 'Choose a valid ' + key.replaceAll('_', ' ') + '.'); return body[key]; }
function password(body) {
    const p = body.password || '';
    demand(p.length >= 8 && Buffer.byteLength(p) <= 72 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /[0-9]/.test(p), 'Use 8 or more characters with uppercase, lowercase and a number (maximum 72 bytes).');
    demand(p === body.confirm, 'Passwords do not match.');
    return p;
}
function photoExtension(file) {
    if (!file)
        return null;
    const b = file.buffer;
    demand(b.length <= 4 * 1024 * 1024, 'Photograph exceeds 4 MB.');
    const ext = b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'png' :
        b.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ? 'jpg' :
            b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : '';
    const suffix = path.extname(file.originalname).slice(1).toLowerCase().replace(/^jpeg$/, 'jpg');
    demand(ext && ext === suffix && file.mimetype === ('image/' + (ext === 'jpg' ? 'jpeg' : ext)), 'Choose a JPG, PNG or WebP with a matching file signature.');
    return ext;
}
async function history(tx, id, actor, action, prev, next, remarks, time) {
    await tx.run('INSERT INTO complaint_history(complaint_id,updated_by,action_type,previous_status,new_status,remarks,created_at) VALUES(?,?,?,?,?,?,COALESCE(?,CURRENT_TIMESTAMP))', id, actor, action, prev, next, remarks, time ?? null);
}
async function submit(user, body, file) {
    const title = field(body, 'title', 5, 120), category = choice(body, 'category'), selected = choice(body, 'building');
    const building = selected === 'Other' ? field(body, 'custom_building', 2, 100) : selected;
    const floor = choice(body, 'floor'), room = field(body, 'room', 0, 100), description = field(body, 'description', 15, 1500), priority = choice(body, 'priority');
    const extension = photoExtension(file);
    const name = extension ? crypto.randomUUID() + '.' + extension : null;
    if (name)
        await put('complaints/' + name, file.buffer, { access: 'private', addRandomSuffix: false, contentType: file.mimetype });
    try {
        return await transaction(async (tx) => {
            const id = Number((await tx.run('INSERT INTO complaints(user_id,title,category,building,floor,room,description,priority,image_path) VALUES(?,?,?,?,?,?,?,?,?)', user.id, title, category, building, floor, room, description, priority, name)).lastInsertRowid);
            await history(tx, id, user.id, 'Complaint submitted', null, 'Pending', '');
            return id;
        });
    }
    catch (e) {
        if (name)
            await del('complaints/' + name);
        throw e;
    }
}
async function update(id, actor, body) {
    const next = choice(body, 'status'), dept = choice(body, 'assigned_department'), remarks = field(body, 'admin_remarks', 0, 1000);
    return await transaction(async (tx) => {
        const c = await tx.one('SELECT * FROM complaints WHERE id=?', id);
        demand(c, 'Complaint not found.', 404);
        demand(String(c.revision) === String(body.revision), 'Another administrator updated this complaint. Reload before saving.', 409);
        const changed = c.status !== next;
        if (changed)
            demand(transitions[c.status].includes(next), 'This status transition is unavailable.');
        if (next === 'Rejected' || (changed && c.status === 'Resolved'))
            demand(remarks, 'Enter a reason for rejecting or reopening this complaint.');
        if (!changed && dept === c.assigned_department && remarks === c.admin_remarks)
            return;
        await tx.run("UPDATE complaints SET status=?,assigned_department=?,admin_remarks=?,updated_at=CURRENT_TIMESTAMP,revision=revision+1,resolved_at=CASE WHEN ?='Resolved' THEN COALESCE(resolved_at,CURRENT_TIMESTAMP) ELSE NULL END WHERE id=?", next, dept, remarks, next, id);
        if (dept !== c.assigned_department)
            await history(tx, id, actor, 'Department changed', null, null, dept);
        if (changed)
            await history(tx, id, actor, 'Status changed', c.status, next, remarks);
        else if (remarks !== c.admin_remarks)
            await history(tx, id, actor, 'Remarks updated', null, null, remarks);
    });
}
const joined = ' FROM complaints c JOIN users u ON u.id=c.user_id ';
const columns = 'c.*,u.full_name,u.roll_number,u.department,u.academic_year,u.email';
async function findComplaint(user, id) {
    demand(/^[1-9]\d{0,14}$/.test(String(id)), 'Complaint not found.', 404);
    const c = await one('SELECT ' + columns + joined + 'WHERE c.id=? AND (?=\'admin\' OR c.user_id=?)', id, user.role, user.id);
    demand(c, 'Complaint not found.', 404);
    return c;
}
async function complaints(user, q = {}, exportAll = false) {
    const admin = user.role === 'admin', where = ['1=1'], args = [];
    if (!admin) {
        where.push('c.user_id=?');
        args.push(user.id);
    }
    if (q.q) {
        const keys = ['c.reference_id', 'c.title', 'c.description', ...(admin ? ['u.full_name', 'u.roll_number'] : [])];
        where.push('(' + keys.map(k => 'instr(lower(' + k + '),lower(?))>0').join(' OR ') + ')');
        args.push(...keys.map(() => q.q));
    }
    for (const key of ['category', 'status', 'priority', ...(admin ? ['building', 'assigned_department'] : [])])
        if (q[key]) {
            where.push('c.' + key + '=?');
            args.push(q[key]);
        }
    if (admin && q.date) {
        where.push('date(c.created_at)=?');
        args.push(q.date);
    }
    const sorts = { oldest: 'c.created_at ASC,c.id ASC', updated: 'c.updated_at DESC,c.id DESC', priority: "CASE c.priority WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END,c.created_at ASC" };
    const base = joined + 'WHERE ' + where.join(' AND ');
    const count = (await one('SELECT count(*) AS n' + base, ...args)).n;
    const page = Math.min(Math.max(1, parseInt(q.page) || 1), Math.max(1, Math.ceil(count / 10)));
    const order = Object.hasOwn(sorts, q.sort) ? sorts[q.sort] : 'c.created_at DESC,c.id DESC';
    const rows = await all('SELECT ' + columns + base + ' ORDER BY ' + order + (exportAll ? '' : ' LIMIT 10 OFFSET ?'), ...args, ...(exportAll ? [] : [(page - 1) * 10]));
    return { rows, count, page };
}
module.exports = { opts, transitions, demand, field, choice, password, submit, update, history, findComplaint, complaints, photoExtension };
