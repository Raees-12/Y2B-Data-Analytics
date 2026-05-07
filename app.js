/* ============================================================
   YES2BROKER LEAD ANALYTICS DASHBOARD — app.js
   Google Sheets Live Data | Chart.js | Full Analytics
   ============================================================ */

// ── CONFIG ────────────────────────────────────────────────────
const WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbzzMkCR_ERPU5hnrYdc_49P-gkXog6hXkZjBi-Jk1kKMZDlI8P_RILnmErlp79aVEaM/exec';

const CHART_COLORS = [
  '#2563eb','#10b981','#f59e0b','#ef4444','#8b5cf6',
  '#0891b2','#d97706','#7c3aed','#059669','#dc2626',
  '#0284c7','#ca8a04','#7c3aed','#16a34a','#b91c1c'
];

// ── STATE ─────────────────────────────────────────────────────
let rawData      = [];
let filteredData = [];
let visitRecords = [];   // from VisitRecords sheet
let chartInstances = {};
let currentPage  = 1;
const PAGE_SIZE  = 20;

// Google Sheet tab GIDs (get from URL when tab is open)
// MasterData tab GID — update if needed (0 = first sheet, or check URL)
const SHEET_ID       = '1CJqmyHedVuJR1cycYYkdK9D5ovdXwQz8GMkDHTdZdGM';
const GID_MASTER     = '0';        // MasterData sheet GID — set to actual GID if wrong
const GID_VISITS     = '1';        // VisitRecords sheet GID — set to actual GID

// ── INIT ──────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  Chart.register(ChartDataLabels);
  setupNavigation();
  loadData();
});

// ── NAVIGATION ────────────────────────────────────────────────
function setupNavigation() {
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', e => {
      e.preventDefault();
      const section = item.dataset.section;
      switchSection(section);
      // close sidebar on mobile
      if (window.innerWidth <= 900) {
        document.getElementById('sidebar').classList.remove('open');
      }
    });
  });
}

function switchSection(section) {
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.section === section));
  document.querySelectorAll('.section').forEach(s => s.classList.toggle('active', s.id === `section-${section}`));
  const titles = {
    overview: 'Overview', platform: 'Platform / Source', owner: 'Owner-wise Leads',
    status: 'Lead Status', calls: 'Call Analytics', visits: 'Site Visits',
    budget: 'Budget & Property', 'leads-table': 'All Leads'
  };
  document.getElementById('pageTitle').textContent = titles[section] || section;
  window.scrollTo(0, 0);
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
}

// ── DATA LOADING ──────────────────────────────────────────────
async function loadData() {
  showLoading();
  const btn = document.getElementById('refreshBtn');
  btn.classList.add('spinning');

  try {
    // ── Try Web App first (passes sheet name as param) ─────────
    let masterData  = null;
    let visitData   = null;

    try {
      const [r1, r2] = await Promise.all([
        fetch(WEB_APP_URL + '?sheet=MasterData',  { mode: 'cors' }),
        fetch(WEB_APP_URL + '?sheet=VisitRecords', { mode: 'cors' }),
      ]);
      if (r1.ok) { const j = await r1.json(); if (Array.isArray(j) && j.length) masterData = j; }
      if (r2.ok) { const j = await r2.json(); if (Array.isArray(j) && j.length) visitData  = j; }
    } catch(e) { /* fall through to CSV */ }

    // ── CSV fallback for MasterData ────────────────────────────
    if (!masterData) {
      const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=MasterData`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('Could not load MasterData sheet. Make sure the sheet is shared publicly.');
      masterData = parseCSV(await res.text());
    }

    // ── CSV fallback for VisitRecords ──────────────────────────
    if (!visitData) {
      const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=VisitRecords`;
      try {
        const res = await fetch(url);
        if (res.ok) visitData = parseCSV(await res.text());
      } catch(e) { visitData = []; }
    }

    rawData      = normalizeData(masterData);
    filteredData = [...rawData];
    visitRecords = normalizeVisitRecords(visitData || []);

    populateFilterDropdowns();
    renderAll();
    showDashboard();
    document.getElementById('lastUpdated').textContent = 'Updated: ' + new Date().toLocaleTimeString();

  } catch (err) {
    showError('Failed to load data: ' + err.message);
    console.error(err);
  } finally {
    btn.classList.remove('spinning');
  }
}

// ── VISIT RECORDS NORMALIZER ──────────────────────────────────
function normalizeVisitRecords(rows) {
  return rows.map(r => {
    const get = (...keys) => {
      for (const k of keys) {
        if (r[k] !== undefined && r[k] !== null && String(r[k]).trim() !== '') return String(r[k]).trim();
      }
      return '';
    };
    return {
      date:     get('Date','date'),
      month:    get('Month','month'),
      name:     get('NAME','name','Name'),
      client:   get('CLIENT','client','Client'),
      contact:  get('CONTACT','contact','Contact'),
      location: get('LOCATION','location','Location'),
      project:  get('PROJECT NAME','project','Project Name','ProjectName'),
    };
  }).filter(r => r.client || r.contact);
}

// ── CSV PARSER ────────────────────────────────────────────────
function parseCSV(text) {
  const lines = text.trim().split('\n');
  const headers = parseCSVLine(lines[0]);
  return lines.slice(1).map(line => {
    const vals = parseCSVLine(line);
    const obj = {};
    headers.forEach((h, i) => { obj[h.trim()] = (vals[i] || '').trim(); });
    return obj;
  }).filter(row => Object.values(row).some(v => v));
}

function parseCSVLine(line) {
  const result = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i+1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (ch === ',' && !inQ) {
      result.push(cur); cur = '';
    } else cur += ch;
  }
  result.push(cur);
  return result;
}

// ── DATA NORMALIZER ────────────────────────────────────────────
function normalizeData(rows) {
  return rows.map(r => {
    // Support both JSON from Apps Script and CSV column names
    const get = (...keys) => {
      for (const k of keys) {
        if (r[k] !== undefined && r[k] !== null && r[k] !== '') return String(r[k]).trim();
      }
      return '';
    };
    return {
      firstName:    get('FirstName','first_name','firstname'),
      lastName:     get('LastName','last_name','lastname'),
      mobile:       get('Mobile No.','mobile','phone'),
      email:        get('Email Id','email'),
      project:      get('Project Name','project'),
      propertyFor:  get('Property For','propertyFor'),
      property:     get('Property','propertyType'),
      bhk:          get('Property Type','bhk','configuration'),
      carpetArea:   get('CarpetArea','carpet_area'),
      minBudget:    get('Min Budget','min_budget'),
      maxBudget:    get('Max Budget','max_budget'),
      location:     get('Property Location','location'),
      status:       get('Status Name','status'),
      source:       get('Source Name','source'),
      cpName:       get('Channel Partner Name','cp_name'),
      cpCompany:    get('Channel Company Name','cp_company'),
      owner:        get('Owner Name','owner'),
      createdDate:  get('Created Date','created_date'),
      reminderDate: get('Next Reminder Date','reminder_date'),
      siteVisitDate:get('Latest Site Visit Done Date','site_visit_date'),
      visitedProjects:get('Total Visited Projects Name','visited_projects'),
      visitCount:   parseInt(get('Site Visit Done Count','visit_count')) || 0,
      isSiteVisit:  get('IsSiteVisitDone','is_site_visit'),
      call1Details: get('Latest 1st Call Details','call1_details'),
      call1Date:    get('Latest 1st Call Date','call1_date'),
      call2Details: get('Latest 2nd Call Details','call2_details'),
      call2Date:    get('Latest 2nd Call Date','call2_date'),
      call3Details: get('Latest 3rd Call Details','call3_details'),
      call3Date:    get('Latest 3rd Call Date','call3_date'),
      callCount:    parseInt(get('Make Call Count','call_count')) || 0,
    };
  });
}

// ── FILTERS ───────────────────────────────────────────────────
function populateFilterDropdowns() {
  const owners   = [...new Set(rawData.map(r => r.owner).filter(Boolean))].sort();
  const sources  = [...new Set(rawData.map(r => r.source).filter(Boolean))].sort();
  const statuses = [...new Set(rawData.map(r => r.status).filter(Boolean))].sort();

  fillSelect('filterOwner',  owners,   'All Owners');
  fillSelect('filterSource', sources,  'All Sources');
  fillSelect('filterStatus', statuses, 'All Statuses');
}

function fillSelect(id, options, defaultText) {
  const sel = document.getElementById(id);
  const cur = sel.value;
  sel.innerHTML = `<option value="">${defaultText}</option>` +
    options.map(o => `<option value="${o}"${o===cur?' selected':''}>${o}</option>`).join('');
}

function applyFilters() {
  const from   = document.getElementById('filterFrom').value;
  const to     = document.getElementById('filterTo').value;
  const owner  = document.getElementById('filterOwner').value;
  const source = document.getElementById('filterSource').value;
  const status = document.getElementById('filterStatus').value;

  filteredData = rawData.filter(r => {
    if (owner  && r.owner  !== owner)  return false;
    if (source && r.source !== source) return false;
    if (status && r.status !== status) return false;
    if (from || to) {
      const d = parseDate(r.createdDate);
      if (!d) return false;
      if (from && d < new Date(from)) return false;
      if (to   && d > new Date(to + 'T23:59:59')) return false;
    }
    return true;
  });

  currentPage = 1;
  renderAll();
}

function clearFilters() {
  document.getElementById('filterFrom').value  = '';
  document.getElementById('filterTo').value    = '';
  document.getElementById('filterOwner').value  = '';
  document.getElementById('filterSource').value = '';
  document.getElementById('filterStatus').value = '';
  document.getElementById('tableSearch').value  = '';
  filteredData = [...rawData];
  currentPage  = 1;
  renderAll();
}

// ── RENDER ALL SECTIONS ───────────────────────────────────────
function renderAll() {
  renderOverview();
  renderPlatform();
  renderOwner();
  renderStatus();
  renderCalls();
  renderVisits();
  renderBudget();
  renderLeadsTable();
}

// ── HELPERS ───────────────────────────────────────────────────
function parseDate(str) {
  if (!str) return null;
  // DD/MM/YYYY HH:MM:SS or ISO
  const m = str.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return new Date(`${m[3]}-${m[2]}-${m[1]}`);
  const d = new Date(str);
  return isNaN(d) ? null : d;
}

function groupBy(arr, key) {
  return arr.reduce((acc, item) => {
    const k = item[key] || 'Unknown';
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});
}

// Same as groupBy but for visitRecords array (identical signature, kept separate for clarity)
function groupByArr(arr, key) {
  return arr.reduce((acc, item) => {
    const k = item[key] || 'Unknown';
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});
}

function makeChart(id, type, labels, data, opts={}) {
  if (chartInstances[id]) { chartInstances[id].destroy(); }
  const ctx = document.getElementById(id);
  if (!ctx) return;
  chartInstances[id] = new Chart(ctx, {
    type,
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: CHART_COLORS.slice(0, labels.length),
        borderColor: type === 'line' ? '#2563eb' : CHART_COLORS.slice(0, labels.length),
        borderWidth: type === 'bar' ? 0 : (type === 'line' ? 2 : 2),
        fill: type === 'line',
        tension: .4,
        pointRadius: 5,
        ...opts.dataset
      }, ...(opts.extraDatasets || [])],
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      plugins: {
        legend: { position: opts.legendPos || 'bottom', labels: { font: { family: 'DM Sans', size: 12 }, padding: 16 } },
        datalabels: opts.datalabels || { display: false },
        tooltip: { bodyFont: { family: 'DM Sans' }, titleFont: { family: 'Syne' } },
      },
      scales: (type === 'bar' || type === 'line') ? {
        x: { grid: { display: false }, ticks: { font: { family: 'DM Sans', size: 11 } } },
        y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { font: { family: 'DM Sans', size: 11 } } }
      } : {},
      ...opts.extra
    }
  });
}

function buildTableHTML(headers, rows) {
  if (!rows.length) return '<p style="padding:16px;color:#94a3b8">No data available</p>';
  return `<table><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function statusBadge(s) {
  const s2 = (s||'').toLowerCase();
  if (s2.includes('visit')) return `<span class="badge badge-green">${s}</span>`;
  if (s2.includes('inactive')) return `<span class="badge badge-red">${s}</span>`;
  if (s2.includes('not received') || s2.includes('cnr')) return `<span class="badge badge-amber">${s}</span>`;
  if (s2.includes('active')) return `<span class="badge badge-blue">${s}</span>`;
  return `<span class="badge badge-grey">${s}</span>`;
}

// ── OVERVIEW ──────────────────────────────────────────────────
function renderOverview() {
  const d = filteredData;
  const totalLeads   = d.length;
  const siteVisited  = d.filter(r => r.isSiteVisit === 'Yes').length;
  const totalCalls   = d.reduce((s, r) => s + r.callCount, 0);
  const uniqueOwners = new Set(d.map(r => r.owner).filter(Boolean)).size;
  const uniqueProj   = new Set(d.map(r => r.project).filter(Boolean)).size;
  const inactive     = d.filter(r => (r.status||'').toLowerCase().includes('inactive')).length;

  document.getElementById('kpiGrid').innerHTML = [
    { icon:'🎯', val: totalLeads,  label:'Total Leads',     cls:''},
    { icon:'📞', val: totalCalls,  label:'Total Calls Made', cls:'green'},
    { icon:'🏠', val: siteVisited, label:'Site Visits Done', cls:'amber'},
    { icon:'👤', val: uniqueOwners,label:'Active Owners',    cls:'purple'},
    { icon:'🏗️', val: uniqueProj,  label:'Projects',         cls:''},
    { icon:'❌', val: inactive,    label:'Inactive Leads',   cls:'red'},
  ].map(k => `
    <div class="kpi-card ${k.cls}">
      <div class="kpi-icon">${k.icon}</div>
      <div class="kpi-value">${k.val}</div>
      <div class="kpi-label">${k.label}</div>
    </div>`).join('');

  // Timeline chart — group by date
  const byDate = {};
  d.forEach(r => {
    const dt = parseDate(r.createdDate);
    if (!dt) return;
    const key = dt.toLocaleDateString('en-IN', { day:'2-digit', month:'short' });
    byDate[key] = (byDate[key] || 0) + 1;
  });
  const tLabels = Object.keys(byDate);
  const tVals   = Object.values(byDate);
  makeChart('timelineChart', 'line', tLabels, tVals, {
    dataset: { backgroundColor: 'rgba(37,99,235,0.08)', borderColor:'#2563eb', pointBackgroundColor:'#2563eb' }
  });

  // Source mix donut
  const srcGrp = groupBy(d, 'source');
  makeChart('overviewSourceChart', 'doughnut', Object.keys(srcGrp), Object.values(srcGrp), {
    datalabels: { display: true, formatter: (v,c) => v, color:'#fff', font:{weight:'bold',size:11} }
  });
}

// ── PLATFORM ──────────────────────────────────────────────────
function renderPlatform() {
  const d   = filteredData;
  const grp = groupBy(d, 'source');
  const labels = Object.keys(grp);
  const vals   = Object.values(grp);

  makeChart('sourceBarChart', 'bar', labels, vals, {
    datalabels: { display: true, anchor:'end', align:'end', color:'#1e293b', font:{weight:'bold', size:11} }
  });
  makeChart('sourcePieChart', 'pie', labels, vals, {
    datalabels: { display: true, formatter: (v,c) => `${v} (${Math.round(v/d.length*100)}%)`, color:'#fff', font:{weight:'bold',size:11} }
  });

  // Source table
  const rows = labels.map((l, i) => [
    l || 'Unknown',
    vals[i],
    Math.round(vals[i] / d.length * 100) + '%',
    d.filter(r => r.source === l && (r.status||'').toLowerCase().includes('visit')).length,
    d.filter(r => r.source === l && (r.status||'').toLowerCase().includes('inactive')).length,
  ]);
  document.querySelector('#sourceTable').outerHTML = buildTableHTML(
    ['Source / Platform','Total Leads','Share %','Site Visits','Inactive'], rows
  );
  // Re-attach since outerHTML replaces
  const st = document.querySelector('.table-card table');
  if(st) st.id = 'sourceTable';
}

// ── OWNER ─────────────────────────────────────────────────────
function renderOwner() {
  const d   = filteredData;
  const grp = groupBy(d, 'owner');
  const labels = Object.keys(grp).sort((a,b) => grp[b]-grp[a]);
  const vals   = labels.map(l => grp[l]);

  makeChart('ownerBarChart', 'bar', labels, vals, {
    datalabels: { display: true, anchor:'end', align:'end', color:'#1e293b', font:{weight:'bold',size:12} }
  });
  makeChart('ownerPieChart', 'doughnut', labels, vals, {
    datalabels: { display: true, formatter: v => v, color:'#fff', font:{weight:'bold',size:12} }
  });

  // Owner table
  const rows = labels.map(l => {
    const ownerLeads = d.filter(r => r.owner === l);
    const visited    = ownerLeads.filter(r => r.isSiteVisit === 'Yes').length;
    const calls      = ownerLeads.reduce((s, r) => s + r.callCount, 0);
    const inactive   = ownerLeads.filter(r => (r.status||'').toLowerCase().includes('inactive')).length;
    return [l, ownerLeads.length, visited, calls, inactive, Math.round(ownerLeads.length/d.length*100)+'%'];
  });
  replaceTable('ownerTable', ['Owner','Total Leads','Site Visits','Calls Made','Inactive','Share %'], rows);
}

// ── STATUS ────────────────────────────────────────────────────
function renderStatus() {
  const d   = filteredData;
  const grp = groupBy(d, 'status');
  const labels = Object.keys(grp);
  const vals   = Object.values(grp);

  makeChart('statusDoughnutChart', 'doughnut', labels, vals, {
    datalabels: { display: true, formatter: v => v, color:'#fff', font:{weight:'bold',size:12} }
  });

  // Stacked bar: status by owner
  const owners  = [...new Set(d.map(r => r.owner).filter(Boolean))];
  const statuses= [...new Set(d.map(r => r.status).filter(Boolean))];
  const datasets = statuses.map((s, i) => ({
    label: s,
    data: owners.map(o => d.filter(r => r.owner === o && r.status === s).length),
    backgroundColor: CHART_COLORS[i % CHART_COLORS.length],
    borderWidth: 0,
  }));

  if (chartInstances['statusOwnerChart']) chartInstances['statusOwnerChart'].destroy();
  const ctx = document.getElementById('statusOwnerChart');
  if (ctx) {
    chartInstances['statusOwnerChart'] = new Chart(ctx, {
      type: 'bar',
      data: { labels: owners, datasets },
      options: {
        responsive: true, maintainAspectRatio: true,
        plugins: {
          legend: { position:'bottom', labels:{ font:{family:'DM Sans',size:11}, padding:12 }},
          datalabels: { display: false },
          tooltip: { bodyFont:{family:'DM Sans'} }
        },
        scales: {
          x: { stacked:true, grid:{display:false} },
          y: { stacked:true, beginAtZero:true, grid:{color:'#f1f5f9'} }
        }
      }
    });
  }

  const rows = labels.map((l, i) => [
    statusBadge(l), vals[i], Math.round(vals[i]/d.length*100)+'%'
  ]);
  replaceTable('statusTable', ['Status','Count','% of Total'], rows);
}

// ── CALLS ─────────────────────────────────────────────────────
function renderCalls() {
  const d = filteredData;
  const totalCalls = d.reduce((s,r) => s + r.callCount, 0);
  const leadsWithCalls = d.filter(r => r.callCount > 0).length;
  const leadsNoCalls   = d.filter(r => r.callCount === 0).length;
  const maxCalls = Math.max(...d.map(r => r.callCount), 0);
  const avgCalls = leadsWithCalls ? (totalCalls / leadsWithCalls).toFixed(1) : 0;

  document.getElementById('callKpiGrid').innerHTML = [
    {icon:'📞', val: totalCalls,     label:'Total Calls',        cls:''},
    {icon:'✅', val: leadsWithCalls, label:'Leads Contacted',    cls:'green'},
    {icon:'❌', val: leadsNoCalls,   label:'Not Contacted',      cls:'red'},
    {icon:'📊', val: avgCalls,       label:'Avg Calls/Lead',     cls:'amber'},
    {icon:'🔝', val: maxCalls,       label:'Max Calls on 1 Lead',cls:'purple'},
  ].map(k => `<div class="kpi-card ${k.cls}"><div class="kpi-icon">${k.icon}</div><div class="kpi-value">${k.val}</div><div class="kpi-label">${k.label}</div></div>`).join('');

  // Call count distribution
  const countDist = {};
  d.forEach(r => { const c = r.callCount; countDist[c] = (countDist[c]||0)+1; });
  const cdLabels = Object.keys(countDist).sort((a,b)=>+a-+b).map(k => `${k} call${k!='1'?'s':''}`);
  const cdVals   = Object.keys(countDist).sort((a,b)=>+a-+b).map(k => countDist[k]);
  makeChart('callCountChart', 'bar', cdLabels, cdVals, {
    datalabels: { display:true, anchor:'end', align:'end', color:'#1e293b', font:{weight:'bold',size:12} }
  });

  // Call outcomes from call1Details
  const outcomes = {};
  d.forEach(r => {
    const det = (r.call1Details || '').toLowerCase().trim();
    if (!det) { outcomes['No Call'] = (outcomes['No Call']||0)+1; return; }
    if (det.includes('not interested')) outcomes['Not Interested'] = (outcomes['Not Interested']||0)+1;
    else if (det.includes('cnr') || det.includes('not received')) outcomes['Not Received'] = (outcomes['Not Received']||0)+1;
    else if (det.includes('out of service') || det.includes('switched off')) outcomes['Not Reachable'] = (outcomes['Not Reachable']||0)+1;
    else if (det.includes('visit') || det.includes('will come') || det.includes('sat') || det.includes('sun')) outcomes['Visit Scheduled'] = (outcomes['Visit Scheduled']||0)+1;
    else outcomes['Connected'] = (outcomes['Connected']||0)+1;
  });
  makeChart('callOutcomeChart', 'doughnut', Object.keys(outcomes), Object.values(outcomes), {
    datalabels: { display:true, formatter: v => v, color:'#fff', font:{weight:'bold',size:12} }
  });

  // Call log table
  const rows = d.map(r => [
    `${r.firstName} ${r.lastName}`.trim() || '—',
    r.mobile || '—',
    r.owner || '—',
    r.callCount,
    r.call1Details || '—',
    r.call1Date || '—',
  ]);
  replaceTable('callTable', ['Name','Mobile','Owner','# Calls','Last Call Note','Call Date'], rows);
}

// ── VISITS ────────────────────────────────────────────────────
function renderVisits() {
  const vr = visitRecords;  // from VisitRecords sheet

  // KPIs
  const totalVisits   = vr.length;
  const uniqueClients = new Set(vr.map(r => r.contact).filter(Boolean)).size;
  const uniqueOwners  = new Set(vr.map(r => r.name).filter(Boolean)).size;
  const uniqueMonths  = new Set(vr.map(r => r.month).filter(Boolean)).size;
  const withProject   = vr.filter(r => r.project).length;
  const noProject     = vr.filter(r => !r.project).length;

  document.getElementById('visitKpiGrid').innerHTML = [
    {icon:'🏠', val: totalVisits,   label:'Total Site Visits',    cls:'green'},
    {icon:'👥', val: uniqueClients, label:'Unique Clients',        cls:''},
    {icon:'👤', val: uniqueOwners,  label:'Staff Members',         cls:'purple'},
    {icon:'📅', val: uniqueMonths,  label:'Months of Data',        cls:'amber'},
    {icon:'✅', val: withProject,   label:'Project Identified',    cls:''},
    {icon:'❓', val: noProject,     label:'Project TBD',           cls:'red'},
  ].map(k => `<div class="kpi-card ${k.cls}"><div class="kpi-icon">${k.icon}</div><div class="kpi-value">${k.val}</div><div class="kpi-label">${k.label}</div></div>`).join('');

  // Visits by staff name (NAME column)
  const byName = groupByArr(vr, 'name');
  makeChart('visitStatusChart', 'doughnut', Object.keys(byName), Object.values(byName), {
    datalabels: { display:true, formatter: v => v, color:'#fff', font:{weight:'bold',size:13} }
  });

  // Visits by month (timeline bar)
  const byMonth = {};
  vr.forEach(r => { if (r.month) byMonth[r.month] = (byMonth[r.month]||0)+1; });
  // Sort months chronologically
  const monthOrder = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const sortedMonths = Object.keys(byMonth).sort((a,b) => {
    const ai = monthOrder.findIndex(m => a.includes(m));
    const bi = monthOrder.findIndex(m => b.includes(m));
    if (ai !== bi) return ai - bi;
    return a.localeCompare(b);
  });
  makeChart('visitProjectChart', 'bar', sortedMonths, sortedMonths.map(m => byMonth[m]), {
    datalabels: { display:true, anchor:'end', align:'end', color:'#1e293b', font:{weight:'bold',size:12} }
  });

  // Location breakdown chart (new)
  const byLoc = groupByArr(vr, 'location');
  const locLabels = Object.keys(byLoc).sort((a,b) => byLoc[b]-byLoc[a]).slice(0,10);
  makeChart('visitLocationChart', 'bar', locLabels, locLabels.map(l=>byLoc[l]), {
    datalabels: { display:true, anchor:'end', align:'end', color:'#1e293b', font:{weight:'bold',size:11} }
  });

  // Full visit records table
  const rows = vr.map(r => [
    r.date    || '—',
    r.month   || '—',
    r.name    || '—',
    r.client  || '—',
    r.contact || '—',
    r.location|| '—',
    r.project || '<span style="color:#94a3b8;font-style:italic">Not specified</span>',
  ]);
  replaceTable('visitTable', ['Date','Month','Staff','Client Name','Contact','Location','Project'], rows);
}

// ── BUDGET & PROPERTY ─────────────────────────────────────────
function renderBudget() {
  const d = filteredData;

  // Property type (flat/plot)
  const ptGrp = groupBy(d, 'property');
  makeChart('propTypeChart', 'doughnut', Object.keys(ptGrp), Object.values(ptGrp), {
    datalabels: { display:true, formatter: v => v, color:'#fff', font:{weight:'bold',size:13} }
  });

  // BHK
  const bhkGrp = groupBy(d, 'bhk');
  makeChart('bhkChart', 'pie', Object.keys(bhkGrp), Object.values(bhkGrp), {
    datalabels: { display:true, formatter:(v,c)=>`${v}`, color:'#fff', font:{weight:'bold',size:12} }
  });

  // Projects
  const projGrp = groupBy(d, 'project');
  const pLabels  = Object.keys(projGrp).sort((a,b) => projGrp[b]-projGrp[a]);
  makeChart('projectChart', 'bar', pLabels, pLabels.map(l=>projGrp[l]), {
    datalabels: { display:true, anchor:'end', align:'end', color:'#1e293b', font:{weight:'bold',size:12} }
  });
}

// ── ALL LEADS TABLE ───────────────────────────────────────────
function renderLeadsTable() {
  const search = (document.getElementById('tableSearch')?.value || '').toLowerCase();
  let data = filteredData.filter(r => {
    if (!search) return true;
    return (r.firstName+r.lastName+r.mobile+r.email+r.project+r.status+r.source).toLowerCase().includes(search);
  });

  const total = data.length;
  const pages = Math.ceil(total / PAGE_SIZE);
  if (currentPage > pages) currentPage = 1;
  const slice = data.slice((currentPage-1)*PAGE_SIZE, currentPage*PAGE_SIZE);

  const rows = slice.map(r => [
    `${r.firstName} ${r.lastName}`.trim()||'—',
    r.mobile||'—',
    r.email||'—',
    r.project||'—',
    r.bhk||'—',
    r.location||'—',
    statusBadge(r.status),
    r.source||'—',
    r.owner||'—',
    r.callCount,
    r.isSiteVisit==='Yes'?'<span class="badge badge-green">Yes</span>':'<span class="badge badge-red">No</span>',
    r.createdDate ? r.createdDate.split(' ')[0] : '—',
  ]);

  replaceTable('allLeadsTable', [
    'Name','Mobile','Email','Project','BHK','Location',
    'Status','Source','Owner','Calls','Visited','Created'
  ], rows);

  // Pagination
  const pg = document.getElementById('pagination');
  if (!pg) return;
  let btns = '';
  if (pages > 1) {
    btns += `<button onclick="gotoPage(${currentPage-1})" ${currentPage===1?'disabled':''}>‹</button>`;
    for (let i=1; i<=pages; i++) {
      btns += `<button class="${i===currentPage?'active':''}" onclick="gotoPage(${i})">${i}</button>`;
    }
    btns += `<button onclick="gotoPage(${currentPage+1})" ${currentPage===pages?'disabled':''}>›</button>`;
  }
  pg.innerHTML = `<span style="font-size:13px;color:#94a3b8;margin-right:8px">Showing ${Math.min((currentPage-1)*PAGE_SIZE+1,total)}–${Math.min(currentPage*PAGE_SIZE,total)} of ${total}</span>` + btns;
}

function gotoPage(p) {
  const pages = Math.ceil(filteredData.length / PAGE_SIZE);
  if (p < 1 || p > pages) return;
  currentPage = p;
  renderLeadsTable();
}

// ── TABLE HELPER ──────────────────────────────────────────────
function replaceTable(id, headers, rows) {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = '';
  const thead = el.createTHead();
  const hRow  = thead.insertRow();
  headers.forEach(h => { const th = document.createElement('th'); th.textContent = h; hRow.appendChild(th); });
  const tbody = el.createTBody();
  if (!rows.length) {
    const tr = tbody.insertRow();
    const td = tr.insertCell();
    td.colSpan = headers.length;
    td.style.cssText = 'padding:20px;text-align:center;color:#94a3b8';
    td.textContent = 'No data available';
    return;
  }
  rows.forEach(row => {
    const tr = tbody.insertRow();
    row.forEach(cell => {
      const td = tr.insertCell();
      td.innerHTML = cell != null ? String(cell) : '—';
    });
  });
}

// ── UI STATE HELPERS ──────────────────────────────────────────
function showLoading() {
  document.getElementById('loadingScreen').style.display  = 'flex';
  document.getElementById('errorScreen').style.display    = 'none';
  document.getElementById('dashboard').style.display      = 'none';
}

function showDashboard() {
  document.getElementById('loadingScreen').style.display  = 'none';
  document.getElementById('errorScreen').style.display    = 'none';
  document.getElementById('dashboard').style.display      = 'block';
}

function showError(msg) {
  document.getElementById('loadingScreen').style.display  = 'none';
  document.getElementById('errorScreen').style.display    = 'flex';
  document.getElementById('dashboard').style.display      = 'none';
  document.getElementById('errorMsg').textContent         = msg;
}