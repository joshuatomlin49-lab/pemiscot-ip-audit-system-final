const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const APP_PASSCODE = process.env.APP_PASSCODE || 'change-me';
const DATA_FILE = path.join(__dirname, 'data', 'store.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const emptyStore = {
  handHygiene: [],
  cultures: [],
  icRounds: [],
  environmentalRounds: [],
  sessions: {}
};

let writeQueue = Promise.resolve();

ensureDataFile();

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === 'POST' && url.pathname === '/api/login') {
      return handleLogin(req, res);
    }

    if (url.pathname.startsWith('/api/')) {
      if (!isAuthorized(req)) {
        return sendJson(res, 401, { error: 'Not signed in.' });
      }
      return handleApi(req, res, url);
    }

    return serveStatic(res, url.pathname);
  } catch (error) {
    console.error(error);
    return sendJson(res, 500, { error: 'Something went wrong.' });
  }
});

server.listen(PORT, () => {
  console.log(`IP website running on port ${PORT}`);
});

async function handleLogin(req, res) {
  const body = await readJson(req);
  if (!body.passcode || String(body.passcode) !== APP_PASSCODE) {
    return sendJson(res, 401, { error: 'Incorrect code.' });
  }

  const token = crypto.randomBytes(32).toString('hex');
  const store = readStore();
  store.sessions[token] = {
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString()
  };
  await writeStore(store);

  res.setHeader('Set-Cookie', cookie('ip_session', token));
  return sendJson(res, 200, { ok: true });
}

async function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/options') {
    return sendJson(res, 200, getOptions());
  }

  if (req.method === 'GET' && url.pathname === '/api/dashboard') {
    return sendJson(res, 200, getDashboard());
  }

  if (req.method === 'POST' && url.pathname === '/api/hand-hygiene') {
    const body = await readJson(req);
    requireField(body.department, 'Department is required.');
    requireField(body.hhPerformed, 'HH Performed is required.');
    return addEntry(res, 'handHygiene', {
      date: new Date().toISOString(),
      department: body.department,
      unit: body.unit || '',
      shift: body.shift || '',
      employeeType: body.employeeType || '',
      whoMoment: body.whoMoment || '',
      hhPerformed: body.hhPerformed,
      method: body.method || '',
      glovesAppropriate: body.glovesAppropriate || '',
      patientCareArea: body.patientCareArea || '',
      isolationRoom: body.isolationRoom || 'No',
      coachingProvided: body.coachingProvided || 'No',
      riskLevel: body.riskLevel || 'Low',
      observer: body.observer || '',
      comments: body.comments || ''
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/culture') {
    const body = await readJson(req);
    requireField(body.patient, 'Patient is required.');
    requireField(body.organism, 'Organism is required.');
    return addEntry(res, 'cultures', {
      date: new Date().toISOString(),
      patient: body.patient,
      mrn: body.mrn || '',
      organism: body.organism,
      source: body.source || '',
      collectionDate: body.collectionDate || '',
      reportDate: body.reportDate || '',
      isolationPrecautions: body.isolationPrecautions || '',
      providerContacted: body.providerContacted || 'No',
      patientContacted: body.patientContacted || 'No',
      stewardshipNotified: body.stewardshipNotified || 'No',
      reportableConcern: body.reportableConcern || 'No',
      followUpNeeded: body.followUpNeeded || 'Yes',
      owner: body.owner || '',
      dueDate: body.dueDate || '',
      status: body.status || 'Open',
      notes: body.notes || '',
      initials: body.initials || ''
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/ic-round') {
    const body = await readJson(req);
    requireField(body.month, 'Month is required.');
    requireField(body.department, 'Department is required.');
    return addEntry(res, 'icRounds', {
      date: new Date().toISOString(),
      month: body.month,
      department: body.department,
      auditArea: body.auditArea || '',
      roundCompleted: body.roundCompleted || 'No',
      findings: body.findings || 'No',
      followUpRequired: body.followUpRequired || 'No',
      followUpCompleted: body.followUpCompleted || 'No',
      riskLevel: body.riskLevel || 'Low',
      dueDate: body.dueDate || '',
      isolationSignage: body.isolationSignage || 'N/A',
      ppeAvailable: body.ppeAvailable || 'N/A',
      sharpsSafe: body.sharpsSafe || 'N/A',
      handHygieneSupply: body.handHygieneSupply || 'N/A',
      cleaningLogCurrent: body.cleaningLogCurrent || 'N/A',
      surveyor: body.surveyor || '',
      notes: body.notes || ''
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/environmental-round') {
    const body = await readJson(req);
    requireField(body.quarter, 'Quarter is required.');
    requireField(body.department, 'Department is required.');
    const store = readStore();
    const existing = store.environmentalRounds.find(entry =>
      entry.quarter === body.quarter && entry.department === body.department
    );
    const next = {
      date: new Date().toISOString(),
      quarter: body.quarter,
      department: body.department,
      auditArea: body.auditArea || '',
      roundCompleted: body.roundCompleted || 'No',
      findings: body.findings || 'No',
      followUpRequired: body.followUpRequired || 'No',
      followUpCompleted: body.followUpCompleted || 'No',
      riskLevel: body.riskLevel || 'Low',
      dueDate: body.dueDate || '',
      cleanStorage: body.cleanStorage || 'N/A',
      dirtyUtility: body.dirtyUtility || 'N/A',
      expiredSupplies: body.expiredSupplies || 'N/A',
      equipmentClean: body.equipmentClean || 'N/A',
      environmentSafe: body.environmentSafe || 'N/A',
      surveyor: body.surveyor || '',
      notes: body.notes || ''
    };
    if (existing) Object.assign(existing, next);
    else store.environmentalRounds.push(next);
    await writeStore(store);
    return sendJson(res, 200, getDashboard());
  }

  if (req.method === 'GET' && url.pathname === '/api/export.csv') {
    return sendCsv(res, buildCsv());
  }

  return sendJson(res, 404, { error: 'Not found.' });
}

async function addEntry(res, collection, entry) {
  const store = readStore();
  store[collection].push(entry);
  await writeStore(store);
  return sendJson(res, 200, getDashboard());
}

function getDashboard() {
  const store = readStore();
  const now = new Date();
  const month = months[now.getMonth()];
  const quarter = `Q${Math.floor(now.getMonth() / 3) + 1}`;

  const hhTotal = store.handHygiene.length;
  const hhPerformed = store.handHygiene.filter(entry => yes(entry.hhPerformed)).length;
  const hhMissed = hhTotal - hhPerformed;
  const hhRate = hhTotal ? hhPerformed / hhTotal : 0;
  const hhCoaching = store.handHygiene.filter(entry => yes(entry.coachingProvided)).length;
  const highRiskHh = store.handHygiene.filter(entry => highRisk(entry.riskLevel) || !yes(entry.hhPerformed)).length;

  const cultures = store.cultures;
  const outstandingCultures = cultures.filter(entry => {
    const complete = isClosed(entry.status) || (yes(entry.providerContacted) && yes(entry.patientContacted) && Boolean(entry.initials));
    return yes(entry.followUpNeeded) && !complete;
  }).length;
  const reportableConcerns = cultures.filter(entry => yes(entry.reportableConcern)).length;
  const overdueCultures = cultures.filter(entry => isOverdue(entry.dueDate) && !isClosed(entry.status)).length;

  const icMonth = store.icRounds.filter(entry => entry.month === month);
  const icCompleted = icMonth.filter(entry => yes(entry.roundCompleted)).length;
  const icFollowUpOpen = icMonth.filter(entry => yes(entry.followUpRequired) && !yes(entry.followUpCompleted)).length;
  const icHighRisk = icMonth.filter(entry => highRisk(entry.riskLevel)).length;

  const envQuarter = store.environmentalRounds.filter(entry => entry.quarter === quarter);
  const envCompleted = envQuarter.filter(entry => yes(entry.roundCompleted)).length;
  const envFollowUpOpen = envQuarter.filter(entry => yes(entry.followUpRequired) && !yes(entry.followUpCompleted)).length;
  const envHighRisk = envQuarter.filter(entry => highRisk(entry.riskLevel)).length;
  const attention = buildAttentionQueue(store, month, quarter);

  const recent = [
    ...store.handHygiene.map(entry => ({ type: 'Hand Hygiene', date: entry.date, title: entry.department, detail: `${entry.hhPerformed}${entry.riskLevel ? ` | ${entry.riskLevel}` : ''}` })),
    ...store.cultures.map(entry => ({ type: 'Culture', date: entry.date, title: entry.patient, detail: `${entry.organism}${entry.status ? ` | ${entry.status}` : ''}` })),
    ...store.icRounds.map(entry => ({ type: 'IC Round', date: entry.date, title: entry.department, detail: `${entry.roundCompleted}${entry.riskLevel ? ` | ${entry.riskLevel}` : ''}` })),
    ...store.environmentalRounds.map(entry => ({ type: 'Environmental', date: entry.date, title: entry.department, detail: `${entry.roundCompleted}${entry.riskLevel ? ` | ${entry.riskLevel}` : ''}` }))
  ]
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, 10);

  return {
    generatedAt: new Date().toISOString(),
    handHygiene: {
      total: hhTotal,
      performed: hhPerformed,
      missed: hhMissed,
      coaching: hhCoaching,
      highRisk: highRiskHh,
      complianceRate: hhRate,
      complianceLabel: `${(hhRate * 100).toFixed(1)}%`
    },
    cultures: {
      total: cultures.length,
      outstanding: outstandingCultures,
      reportableConcerns,
      overdue: overdueCultures
    },
    icRounds: {
      month,
      total: icMonth.length,
      completed: icCompleted,
      followUpOpen: icFollowUpOpen,
      highRisk: icHighRisk,
      goal: 9
    },
    environmental: {
      quarter,
      total: envQuarter.length,
      completed: envCompleted,
      followUpOpen: envFollowUpOpen,
      highRisk: envHighRisk,
      goal: 9
    },
    attention,
    recent
  };
}

function getOptions() {
  const now = new Date();
  return {
    departments,
    yesNo: ['Yes', 'No'],
    yesNoNa: ['Yes', 'No', 'N/A'],
    months,
    quarters: ['Q1', 'Q2', 'Q3', 'Q4'],
    defaults: {
      month: months[now.getMonth()],
      quarter: `Q${Math.floor(now.getMonth() / 3) + 1}`
    },
    employeeTypes: ['Nurse', 'Provider', 'CNA', 'Therapy', 'EVS', 'Dietary', 'Visitor', 'Other'],
    whoMoments: [
      'Before touching a patient',
      'Before clean/aseptic procedure',
      'After body fluid exposure risk',
      'After touching a patient',
      'After touching patient surroundings'
    ],
    patientAreas: ['Patient Room', 'Nursing Station', 'Procedure Area', 'Lab', 'Radiology', 'Other']
    ,
    shifts: ['Days', 'Evenings', 'Nights', 'Weekend'],
    riskLevels: ['Low', 'Medium', 'High', 'Immediate Action'],
    methods: ['Soap and water', 'Alcohol-based hand rub', 'Not performed', 'Other'],
    auditAreas: ['Patient Care Area', 'Clean Supply', 'Dirty Utility', 'Medication Room', 'Nursing Station', 'Public Area', 'Other'],
    isolationPrecautions: ['None', 'Contact', 'Droplet', 'Airborne', 'Enhanced Barrier', 'Other'],
    cultureStatuses: ['Open', 'Awaiting Provider', 'Awaiting Patient', 'In Progress', 'Complete', 'Closed']
  };
}

function serveStatic(res, pathname) {
  const cleanPath = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.normalize(path.join(PUBLIC_DIR, cleanPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    return sendText(res, 403, 'Forbidden');
  }
  fs.readFile(filePath, (error, content) => {
    if (error) {
      return sendText(res, 404, 'Not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(content);
  });
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1_000_000) {
        req.destroy();
        reject(new Error('Request too large.'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(new Error('Invalid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

function isAuthorized(req) {
  if (APP_PASSCODE === 'change-me') return true;
  const cookies = parseCookies(req.headers.cookie || '');
  const token = cookies.ip_session;
  if (!token) return false;
  const store = readStore();
  const session = store.sessions[token];
  if (!session) return false;
  return new Date(session.expiresAt).getTime() > Date.now();
}

function cookie(name, value) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`;
}

function parseCookies(header) {
  return Object.fromEntries(header.split(';').map(part => {
    const [key, ...rest] = part.trim().split('=');
    return [key, rest.join('=')];
  }).filter(([key]) => key));
}

function ensureDataFile() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(emptyStore, null, 2));
  }
}

function readStore() {
  ensureDataFile();
  return { ...emptyStore, ...JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) };
}

function writeStore(store) {
  writeQueue = writeQueue.then(() =>
    fs.promises.writeFile(DATA_FILE, JSON.stringify(store, null, 2))
  );
  return writeQueue;
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

function sendCsv(res, csv) {
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="ip-management-export.csv"'
  });
  res.end(csv);
}

function requireField(value, message) {
  if (!String(value || '').trim()) throw new Error(message);
}

function yes(value) {
  return ['yes', 'y', 'true', 'complete', 'completed', 'done', '1'].includes(String(value || '').trim().toLowerCase());
}

function isClosed(value) {
  return ['complete', 'completed', 'closed', 'done', 'resolved'].includes(String(value || '').trim().toLowerCase());
}

function highRisk(value) {
  return ['high', 'immediate action'].includes(String(value || '').trim().toLowerCase());
}

function isOverdue(value) {
  if (!value) return false;
  const due = new Date(value);
  if (Number.isNaN(due.getTime())) return false;
  due.setHours(23, 59, 59, 999);
  return due.getTime() < Date.now();
}

function buildAttentionQueue(store, month, quarter) {
  const items = [];

  store.handHygiene.forEach(entry => {
    if (!yes(entry.hhPerformed) || highRisk(entry.riskLevel)) {
      items.push({
        priority: highRisk(entry.riskLevel) ? 'High' : 'Medium',
        section: 'Hand Hygiene',
        title: entry.department || 'Unassigned department',
        detail: !yes(entry.hhPerformed) ? 'Missed hand hygiene opportunity' : `${entry.riskLevel} risk observation`,
        owner: entry.observer || '',
        dueDate: ''
      });
    }
  });

  store.cultures.forEach(entry => {
    const open = yes(entry.followUpNeeded) && !isClosed(entry.status);
    if (open || yes(entry.reportableConcern) || isOverdue(entry.dueDate)) {
      items.push({
        priority: yes(entry.reportableConcern) || isOverdue(entry.dueDate) ? 'High' : 'Medium',
        section: 'Culture',
        title: entry.patient || 'Patient follow-up',
        detail: entry.organism || entry.status || 'Follow-up needed',
        owner: entry.owner || entry.initials || '',
        dueDate: entry.dueDate || ''
      });
    }
  });

  store.icRounds
    .filter(entry => entry.month === month)
    .forEach(entry => {
      const open = yes(entry.followUpRequired) && !yes(entry.followUpCompleted);
      if (open || highRisk(entry.riskLevel) || isOverdue(entry.dueDate)) {
        items.push({
          priority: highRisk(entry.riskLevel) || isOverdue(entry.dueDate) ? 'High' : 'Medium',
          section: 'IC Rounds',
          title: entry.department || 'Department',
          detail: entry.auditArea || 'Follow-up required',
          owner: entry.surveyor || '',
          dueDate: entry.dueDate || ''
        });
      }
    });

  store.environmentalRounds
    .filter(entry => entry.quarter === quarter)
    .forEach(entry => {
      const open = yes(entry.followUpRequired) && !yes(entry.followUpCompleted);
      if (open || highRisk(entry.riskLevel) || isOverdue(entry.dueDate)) {
        items.push({
          priority: highRisk(entry.riskLevel) || isOverdue(entry.dueDate) ? 'High' : 'Medium',
          section: 'Environmental',
          title: entry.department || 'Department',
          detail: entry.auditArea || 'Follow-up required',
          owner: entry.surveyor || '',
          dueDate: entry.dueDate || ''
        });
      }
    });

  return items
    .sort((a, b) => priorityWeight(b.priority) - priorityWeight(a.priority))
    .slice(0, 12);
}

function priorityWeight(priority) {
  return priority === 'High' ? 2 : 1;
}

function buildCsv() {
  const store = readStore();
  const rows = [['Section', 'Date', 'Location', 'Subject', 'Result', 'Risk', 'Owner', 'Due Date', 'Notes']];
  store.handHygiene.forEach(entry => rows.push(['Hand Hygiene', entry.date, entry.department, entry.employeeType, entry.hhPerformed, entry.riskLevel, entry.observer, '', entry.comments]));
  store.cultures.forEach(entry => rows.push(['Culture', entry.date, entry.source, entry.patient, entry.organism, entry.status, entry.owner || entry.initials, entry.dueDate, entry.notes]));
  store.icRounds.forEach(entry => rows.push(['IC Round', entry.date, entry.department, entry.auditArea, entry.roundCompleted, entry.riskLevel, entry.surveyor, entry.dueDate, entry.notes]));
  store.environmentalRounds.forEach(entry => rows.push(['Environmental', entry.date, entry.department, entry.auditArea, entry.roundCompleted, entry.riskLevel, entry.surveyor, entry.dueDate, entry.notes]));
  return rows.map(row => row.map(csvCell).join(',')).join('\n');
}

function csvCell(value) {
  const text = String(value || '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const months = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

const departments = [
  'ER',
  'Outpatient Surgery',
  'Lab',
  'Radiology',
  'Respiratory Therapy',
  'Physical Therapy',
  'Central Supply',
  'Dietary',
  'Registration',
  'Administration',
  'EVS'
];
