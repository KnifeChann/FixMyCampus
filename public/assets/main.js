document.addEventListener('DOMContentLoaded', () => {
    window.lucide?.createIcons();
    const menu = document.querySelector('[data-menu]');
    menu?.addEventListener('click', () => { const open = document.querySelector('#menu').classList.toggle('open'); menu.setAttribute('aria-expanded', String(open)); });
    for (const button of document.querySelectorAll('.toggle'))
        button.onclick = () => { const input = button.previousElementSibling; input.type = input.type === 'password' ? 'text' : 'password'; button.textContent = input.type === 'password' ? 'Show' : 'Hide'; };
    for (const form of document.forms) {
        const confirm = form.elements.namedItem('confirm');
        if (confirm)
            form.addEventListener('input', () => confirm.setCustomValidity(confirm.value !== form.elements.password.value ? 'Passwords do not match.' : ''));
        form.addEventListener('submit', () => { const button = form.querySelector('button:not([type=button])'); if (button) {
            button.disabled = true;
            button.setAttribute('aria-busy', 'true');
        } });
    }
    window.addEventListener('pageshow', () => document.querySelectorAll('button[aria-busy]').forEach(b => { b.disabled = false; b.removeAttribute('aria-busy'); }));
    const building = document.querySelector('[name=building]'), custom = document.querySelector('#custom');
    if (custom) {
        const sync = () => { custom.hidden = building.value !== 'Other'; custom.querySelector('input').required = !custom.hidden; };
        building.onchange = sync;
        sync();
    }
    const description = document.querySelector('[name=description]');
    if (description) {
        const sync = () => document.querySelector('#counter').textContent = description.value.length + ' / 1500 characters';
        description.oninput = sync;
        sync();
    }
    const file = document.querySelector('[name=photo]');
    if (file) {
        const drop = file.closest('.drop'), preview = document.querySelector('#preview');
        let last;
        const show = () => {
            if (last)
                URL.revokeObjectURL(last);
            preview.replaceChildren();
            file.setCustomValidity('');
            const f = file.files[0];
            if (!f)
                return;
            if (f.size > 4194304 || !['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) {
                file.setCustomValidity('Choose a JPG, PNG or WebP up to 4 MB.');
                file.reportValidity();
            }
            else {
                const img = new Image();
                last = URL.createObjectURL(f);
                img.src = last;
                img.alt = 'Selected photograph preview';
                preview.append(img);
            }
            const info = document.createElement('p');
            info.textContent = f.name + ' · ' + Math.ceil(f.size / 1024) + ' KB';
            const clear = document.createElement('button');
            clear.type = 'button';
            clear.textContent = 'Remove image';
            clear.onclick = () => { file.value = ''; show(); };
            preview.append(info, clear);
        };
        file.onchange = show;
        drop.ondragover = e => { e.preventDefault(); drop.classList.add('drag'); };
        drop.ondragleave = () => drop.classList.remove('drag');
        drop.ondrop = e => { e.preventDefault(); drop.classList.remove('drag'); if (e.dataTransfer.files.length === 1) {
            file.files = e.dataTransfer.files;
            show();
        } };
    }
    for (const t of document.querySelectorAll('time[datetime]')) {
        const raw = t.dateTime;
        const d = new Date(raw.includes('T') ? raw : raw.replace(' ', 'T') + 'Z');
        if (!isNaN(d))
            t.textContent = t.closest('table') ? d.toLocaleDateString() : d.toLocaleString();
    }
    for (const canvas of document.querySelectorAll('[data-chart]')) {
        const chart = JSON.parse(canvas.dataset.chart), colors = ['#d69438', '#4478cc', '#3a9570', '#c35a60'];
        if (window.Chart) {
            new Chart(canvas, { type: chart.type, data: { labels: chart.labels, datasets: [{ label: 'Complaints', data: chart.values, backgroundColor: chart.type === 'doughnut' ? colors : '#4480cb', borderColor: '#3867a4' }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: chart.type === 'doughnut', position: 'bottom' } }, scales: chart.type === 'doughnut' ? {} : { y: { beginAtZero: true, ticks: { precision: 0 } } } } });
            continue;
        }
        // Offline charts draw the same series. The data table remains available to screen readers.
        const draw = () => {
            const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
            canvas.width = w * dpr;
            canvas.height = h * dpr;
            const c = canvas.getContext('2d');
            c.scale(dpr, dpr);
            c.font = '12px system-ui';
            const { labels, values } = chart;
            if (chart.type === 'doughnut') {
                const total = values.reduce((a, b) => a + b, 0);
                let angle = -Math.PI / 2;
                values.forEach((v, i) => { if (v) {
                    const end = angle + 2 * Math.PI * v / total;
                    c.beginPath();
                    c.arc(w / 2, 75, 50, angle, end);
                    c.lineWidth = 23;
                    c.strokeStyle = colors[i];
                    c.stroke();
                    angle = end;
                } c.fillStyle = colors[i]; const x = 8 + i % 2 * w / 2, y = 167 + Math.floor(i / 2) * 22; c.fillRect(x, y - 8, 8, 8); c.fillStyle = '#334961'; c.fillText(labels[i] + ' ' + v, x + 12, y); });
            }
            else if (chart.type === 'bar') {
                const row = Math.min(22, (h - 9) / Math.max(labels.length, 1)), max = Math.max(...values, 1);
                labels.forEach((l, i) => { c.fillStyle = '#334961'; c.fillText(l, 2, 12 + i * row); c.fillStyle = '#4478cc'; const width = (w - 150) * values[i] / max; c.fillRect(116, 3 + i * row, width, row * .55); c.fillText(values[i], 120 + width, 12 + i * row); });
            }
            else {
                const max = Math.max(...values, 1), points = values.map((v, i) => [18 + (w - 46) * i / 6, h - 32 - v * (h - 60) / max]);
                c.beginPath();
                points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
                c.strokeStyle = '#4478cc';
                c.lineWidth = 2;
                c.stroke();
                points.forEach(([x, y], i) => { c.fillStyle = '#244c87'; c.beginPath(); c.arc(x, y, 3, 0, 2 * Math.PI); c.fill(); c.fillText(values[i], x - 3, y - 8); c.fillText(labels[i], x - 13, h - 8); });
            }
        };
        draw();
        new ResizeObserver(draw).observe(canvas.parentElement);
    }
});
