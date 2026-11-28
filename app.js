const JOBS = window.__workJobs ? Object.fromEntries(window.__workJobs.map(job=>[job.id,job])) : {
    booster: { name: 'Booster Juice', tips: true, suffix: '' },
    iron: { name: 'Iron peak Auto Repair', tips: false, suffix: 'IronPeak' }
};
const requestedJob = new URLSearchParams(window.location.search).get('job') || localStorage.getItem('weeklySheetJob');
const activeJobId = Object.hasOwn(JOBS, requestedJob) ? requestedJob : Object.keys(JOBS)[0];
const activeJob = JOBS[activeJobId];
localStorage.setItem('weeklySheetJob', activeJobId);
const STORAGE_SHIFTS = `weeklySheetShifts${activeJob.suffix}`;
const STORAGE_PAYOUTS = `weeklySheetPayouts${activeJob.suffix}`;
const STORAGE_SETTINGS = `weeklySheetSettings${activeJob.suffix}`;

function normalizeSettings(raw = {}) {
    const oldIronAnchors = ['2026-07-31', '2026-09-14', '2026-09-28'];
    const periodAnchor = activeJobId === 'iron' && (!raw.periodAnchor || !raw.payrollScheduleVersion && oldIronAnchors.includes(raw.periodAnchor))
        ? '2026-10-05' : (raw.periodAnchor || '2026-07-31');
    return {
        hourlyRate: Number(raw.hourlyRate ?? 15),
        defaultBreakMode: ['none','30min'].includes(raw.defaultBreakMode)?raw.defaultBreakMode:'auto',
        breakPolicyVersion: Number(raw.breakPolicyVersion??(raw.defaultBreakMode?1:0)),
        holidayMultiplier: Number(raw.holidayMultiplier ?? 1.5),
        payFrequency: raw.payFrequency==='monthly'?'monthly':'biweekly',
        monthlyPayDay: raw.monthlyPayDay==='last'?'last':String(Math.max(1,Math.min(31,Number(raw.monthlyPayDay)||1))),
        monthlyPayMonth: Number(raw.monthlyPayMonth)===1?1:0,
        periodAnchor,
        // Migrate the previous default once; later manual settings remain editable.
        payoutDelay: activeJobId === 'iron' && !raw.payrollScheduleVersion && (raw.payoutDelay == null || Number(raw.payoutDelay) === 7)
            ? 5 : Number(raw.payoutDelay ?? (activeJobId === 'iron' ? 5 : 7)),
        payrollScheduleVersion: 1
    };
}

const authApi = window.__ledgerAuth || {};
const requireAuthRef = authApi.requireAuth;
const dbRef = authApi.db;

let currentUser = null;
let shifts = [];
let payouts = [];
let paystubBusy = false;
let settings = normalizeSettings();
let shiftUnsub = null;
let payoutUnsub = null;
let settingsUnsub = null;
let otherPayoutUnsub = null;
let otherJobPayouts = {};
let combinedPayoutsReady = true;
let combinedPayoutsError = false;
let combinedPayoutMonth = isoDate(new Date()).slice(0, 7);
let weekBlockOffset = 0;
let currentCalendarMonth = new Date();
let selectedCalendarDate = null;
const openToday = new URLSearchParams(window.location.search).get('date') === 'today';
function selectWidgetToday() {
    const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Edmonton',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const part = type => parts.find(p => p.type === type).value;
    selectedCalendarDate = `${part('year')}-${part('month')}-${part('day')}`;
    currentCalendarMonth = new Date(selectedCalendarDate + 'T12:00:00');
    weekBlockOffset = 0;
}
if (openToday) selectWidgetToday();
window.addEventListener('pageshow', event => {
    if (openToday && event.persisted) { selectWidgetToday(); renderAll(); }
});
let isEditingRate = false;
let editingPayoutId = null;
let regularPayManual = false;
let shiftImportBusy = false;

const currentHourlyRate = document.getElementById('currentHourlyRate');
const currentHolidayRate = document.getElementById('currentHolidayRate');
const hourlyRateInput = document.getElementById('hourlyRateInput');
const holidayMultiplierInput = document.getElementById('holidayMultiplierInput');
const editRateBtn = document.getElementById('editRateBtn');
const saveRateBtn = document.getElementById('saveRateBtn');
const cancelRateEditBtn = document.getElementById('cancelRateEditBtn');
const rateForm = document.getElementById('rateForm');
const periodAnchorInput = document.getElementById('periodAnchorInput');
const payoutDelayInput = document.getElementById('payoutDelayInput');
const payFrequencyInput=document.getElementById('payFrequencyInput');
const monthlyPayDayInput=document.getElementById('monthlyPayDayInput');
const monthlyPayMonthInput=document.getElementById('monthlyPayMonthInput');
for(const value of ['last',...Array.from({length:31},(_,i)=>String(i+1))]){
    const option=document.createElement('option');option.value=value;option.textContent=value==='last'?'Last day of month':`Day ${value}`;monthlyPayDayInput.append(option);
}
function updatePayFields(){
    const monthly=payFrequencyInput.value==='monthly';
    for(const [selector,hidden] of [['[data-biweekly-pay]',monthly],['[data-monthly-pay]',!monthly]]){
        rateForm.querySelectorAll(selector).forEach(element=>{element.hidden=hidden;if(element.matches('input,select'))element.disabled=hidden;});
    }
}
payFrequencyInput.addEventListener('change',updatePayFields);
const twoWeekHours = document.getElementById('twoWeekHours');
const twoWeekIncome = document.getElementById('twoWeekIncome');
const actualPayoutTotal = document.getElementById('actualPayoutTotal');
const nextPayoutDate = document.getElementById('nextPayoutDate');
const followingPayoutDate = document.getElementById('followingPayoutDate');
const payoutCompareTitle = document.getElementById('payoutCompareTitle');
const payoutCompareValue = document.getElementById('payoutCompareValue');
const sheetRangeTitle = document.getElementById('sheetRangeTitle');
const prevWeekBlockBtn = document.getElementById('prevWeekBlockBtn');
const nextWeekBlockBtn = document.getElementById('nextWeekBlockBtn');
const todayWeekBlockBtn = document.getElementById('todayWeekBlockBtn');
const weekCardOne = document.getElementById('weekCardOne');
const weekCardTwo = document.getElementById('weekCardTwo');
const payoutForm = document.getElementById('payoutForm');
const payoutDateInput = document.getElementById('payoutDate');
const payoutPeriodStartInput = document.getElementById('payoutPeriodStart');
const payoutPeriodEndInput = document.getElementById('payoutPeriodEnd');
const payoutHoursInput = document.getElementById('payoutHours');
const payoutRegularPayInput = document.getElementById('payoutRegularPay');
const payoutRegularPayMode = document.getElementById('payoutRegularPayMode');
const payoutHolidayWorkPayInput = document.getElementById('payoutHolidayWorkPay');
const payoutStatHolidayPayInput = document.getElementById('payoutStatHolidayPay');
const payoutTipsInput = document.getElementById('payoutTips');
const payoutVacationInput = document.getElementById('payoutVacation');
const payoutDeductionsInput = document.getElementById('payoutDeductions');
const payoutGrossInput = document.getElementById('payoutGross');
const payoutAmountInput = document.getElementById('payoutAmount');
const savePayoutBtn = document.getElementById('savePayoutBtn');
const payoutList = document.getElementById('payoutList');
const payoutTrendStats = document.getElementById('payoutTrendStats');
const payoutTrendChart = document.getElementById('payoutTrendChart');
const prevCalendarMonthBtn = document.getElementById('prevCalendarMonthBtn');
const nextCalendarMonthBtn = document.getElementById('nextCalendarMonthBtn');
const calendarMonthLabel = document.getElementById('calendarMonthLabel');
const sheetCalendarGrid = document.getElementById('sheetCalendarGrid');
const sheetCalendar = document.getElementById('sheetCalendar');
const selectedDayCard = document.getElementById('selectedDayCard');
const selectedDayTitle = document.getElementById('selectedDayTitle');
const selectedDayMeta = document.getElementById('selectedDayMeta');
const selectedDayDetail = document.getElementById('selectedDayDetail');

function isRemoteEnabled() {
    return !!(currentUser && dbRef);
}

function shiftsCollection(user) {
    return dbRef.collection('users').doc(user.uid).collection(`weeklyWorkShifts${activeJob.suffix}`);
}

function payoutsCollection(user, jobId = activeJobId) {
    return dbRef.collection('users').doc(user.uid).collection(`weeklyWorkPayouts${JOBS[jobId].suffix}`);
}

function settingsDoc(user) {
    return dbRef.collection('users').doc(user.uid).collection('weeklyWorkMeta').doc(`settings${activeJob.suffix}`);
}

function isoDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function parseISODate(value) {
    if (!value) return null;
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day);
}

function formatCurrency(value) {
    return new Intl.NumberFormat('en-CA', {
        style: 'currency',
        currency: 'CAD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(Number(value || 0));
}

function formatCompactDate(date) {
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function addDays(date, days) {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
}

function computeGrossPay(regularPay, holidayWorkPay, statHolidayPay, tips, vacationPayout) {
    return Number((
        Number(regularPay || 0) +
        Number(holidayWorkPay || 0) +
        Number(statHolidayPay || 0) +
        Number(tips || 0) +
        Number(vacationPayout || 0)
    ).toFixed(2));
}

function computeNetPay(grossPay, deductions) {
    return Number((Number(grossPay || 0) - Number(deductions || 0)).toFixed(2));
}

function computeRegularPay(hours, hourlyRate) {
    return Number((Number(hours || 0) * Number(hourlyRate || 0)).toFixed(2));
}

function safeText(value) {
    const div = document.createElement('div');
    div.textContent = value == null ? '' : String(value);
    return div.innerHTML;
}

function weekdayLabel(date) {
    return date.toLocaleDateString('en-US', { weekday: 'short' });
}

function getMonthLabel(date) {
    return date.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
}

function toMinutes(timeString) {
    if (!timeString || !timeString.includes(':')) return null;
    const [hours, minutes] = timeString.split(':').map(Number);
    if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
    return hours * 60 + minutes;
}

function normalizePastedTime(rawValue) {
    if (!rawValue) return null;
    let value = String(rawValue).trim().toLowerCase();
    if (!value) return null;

    const isAm = value.includes('am') || value.includes('a.m') || value.includes('오전');
    const isPm = value.includes('pm') || value.includes('p.m') || value.includes('오후');
    value = value
        .replace(/a\.?m\.?/g, '')
        .replace(/p\.?m\.?/g, '')
        .replace(/오전/g, '')
        .replace(/오후/g, '')
        .trim();

    let hours;
    let minutes;

    if (value.includes(':')) {
        const [hourPart, minutePart] = value.split(':');
        hours = Number(hourPart);
        minutes = Number((minutePart || '0').slice(0, 2));
    } else if (/^\d{3,4}$/.test(value)) {
        const padded = value.padStart(4, '0');
        hours = Number(padded.slice(0, 2));
        minutes = Number(padded.slice(2, 4));
    } else if (/^\d{1,2}$/.test(value)) {
        hours = Number(value);
        minutes = 0;
    } else {
        return null;
    }

    if (Number.isNaN(hours) || Number.isNaN(minutes) || minutes < 0 || minutes > 59) {
        return null;
    }

    if (isAm && hours === 12) hours = 0;
    if (isPm && hours < 12) hours += 12;
    if (hours < 0 || hours > 23) return null;

    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function computeShiftDurationHours(checkIn, checkOut) {
    const startMinutes = toMinutes(checkIn);
    const endMinutes = toMinutes(checkOut);
    if (startMinutes == null || endMinutes == null) return 0;
    let minutes = endMinutes - startMinutes;
    if (minutes < 0) minutes += 24 * 60;
    return Number((minutes / 60).toFixed(2));
}

function computeBreakHours(shift,policy=typeof settings==='undefined'?{}:settings) {
    if(!computeShiftDurationHours(shift.checkIn,shift.checkOut))return 0;
    const mode=Number(shift.breakPolicyVersion||0)<Number(policy.breakPolicyVersion??(policy.defaultBreakMode?1:0))?policy.defaultBreakMode:shift.breakMode;
    if(mode==='none')return 0;
    if(mode==='30min')return 0.5;
    return computeShiftDurationHours(shift.checkIn, shift.checkOut) >= 5.5 ? 0.5 : 0;
}

function computeTotalHours(shift) {
    const durationHours = computeShiftDurationHours(shift.checkIn, shift.checkOut);
    const breakHours = computeBreakHours(shift);
    if (!durationHours) return 0;
    return Math.max(0, Number((durationHours - breakHours).toFixed(2)));
}

function normalizeShift(raw) {
    const shift = {
        id: String(raw.id || raw.date || Date.now()),
        date: raw.date || isoDate(new Date()),
        checkIn: raw.checkIn || '',
        checkOut: raw.checkOut || '',
        breakHours: 0,
        breakMode: ['none','30min'].includes(raw.breakMode)?raw.breakMode:'auto',
        breakPolicyVersion:Number(raw.breakPolicyVersion||0),
        isHoliday: Boolean(raw.isHoliday),
        note: String(raw.note || ''),
        createdAt: raw.createdAt || new Date().toISOString()
    };
    if(typeof settings!=='undefined'&&shift.breakPolicyVersion<Number(settings.breakPolicyVersion??(settings.defaultBreakMode?1:0)))shift.breakMode=settings.defaultBreakMode;
    shift.breakHours = computeBreakHours(shift);
    shift.totalHours = computeTotalHours(shift);
    return shift;
}

function normalizePayout(raw) {
    const regularPay = Number(raw.regularPay || 0);
    const holidayWorkPay = Number(raw.holidayWorkPay || 0);
    const statHolidayPay = Number(raw.statHolidayPay || 0);
    const tips = Number(raw.tips || 0);
    const vacationPayout = Number(raw.vacationPayout || 0);
    const grossPay = Number(raw.grossPay || computeGrossPay(regularPay, holidayWorkPay, statHolidayPay, tips, vacationPayout));
    const deductions = Number(raw.deductions || 0);
    const amount = Number(raw.amount || computeNetPay(grossPay, deductions));
    return {
        id: String(raw.id || Date.now()),
        date: raw.date || isoDate(new Date()),
        payPeriodStart: raw.payPeriodStart || '',
        payPeriodEnd: raw.payPeriodEnd || '',
        hours: Number(raw.hours || 0),
        regularPay,
        holidayWorkPay,
        statHolidayPay,
        tips,
        vacationPayout,
        grossPay,
        deductions,
        amount,
        note: String(raw.note || ''),
        paystubs: Array.isArray(raw.paystubs) ? raw.paystubs : [],
        createdAt: raw.createdAt || new Date().toISOString()
    };
}

function loadLocalState() {
    try {
        otherJobPayouts = Object.fromEntries(Object.entries(JOBS).filter(([id])=>id!==activeJobId).map(([id,job])=>
            [id,JSON.parse(localStorage.getItem(`weeklySheetPayouts${job.suffix}`)||'[]').map(normalizePayout)]));
    } catch (error) {
        otherJobPayouts = {};
    }
    try {
        shifts = JSON.parse(localStorage.getItem(STORAGE_SHIFTS) || '[]').map(normalizeShift);
        payouts = JSON.parse(localStorage.getItem(STORAGE_PAYOUTS) || '[]').map(normalizePayout);
        settings = normalizeSettings(JSON.parse(localStorage.getItem(STORAGE_SETTINGS) || '{}'));
        shifts=shifts.map(normalizeShift);
    } catch (error) {
        shifts = [];
        payouts = [];
        settings = normalizeSettings();
    }
}

function saveLocalState() {
    // Shift writes have their own fresh-read lock; settings/payout saves must not overwrite them.
    localStorage.setItem(STORAGE_PAYOUTS, JSON.stringify(payouts));
    localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
}

function getFriday(date = new Date()) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = d.getDay();
    const diff = (day - 5 + 7) % 7;
    d.setDate(d.getDate() - diff);
    return d;
}

function getPayPeriodAnchor() {
    return parseISODate(settings.periodAnchor);
}

function getPayPeriodStart(offset = 0, referenceDate = new Date()) {
    if(settings.payFrequency==='monthly')return new Date(referenceDate.getFullYear(),referenceDate.getMonth()+offset,1);
    const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
    const anchor = getPayPeriodAnchor();
    const dayDiff = (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
        - Date.UTC(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())) / 86400000;
    const completedBlocks = Math.floor(dayDiff / 14);
    const start = new Date(anchor);
    start.setDate(anchor.getDate() + (completedBlocks + offset) * 14);
    return start;
}

function getWeekStart(offset = 0) {
    return getPayPeriodStart(offset);
}

function getWeekDates(offset = 0) {
    const start = getWeekStart(offset);
    return Array.from({ length: 7 }, (_, index) => {
        const date = new Date(start);
        date.setDate(start.getDate() + index);
        return date;
    });
}

function getPayPeriodDates(offset = 0) {
    const start = getPayPeriodStart(offset);
    const count=settings.payFrequency==='monthly'?new Date(start.getFullYear(),start.getMonth()+1,0).getDate():14;
    return Array.from({ length: count }, (_, index) => {
        const date = new Date(start);
        date.setDate(start.getDate() + index);
        return date;
    });
}

function getBlockWeeks(offset = 0) {
    const blockDates = getPayPeriodDates(offset);
    return {
        weekOne: blockDates.slice(0, 7),
        weekTwo: blockDates.slice(7, 14),
        blockDates
    };
}

function getShiftByDate(dateString) {
    return shifts.find(item => item.date === dateString) || null;
}

function getOrCreateShift(dateString) {
    return getShiftByDate(dateString) || normalizeShift({ date: dateString, id: dateString,breakMode:settings.defaultBreakMode,breakPolicyVersion:settings.breakPolicyVersion });
}

function sortPayouts(list) {
    return list.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
}

function getWeekHours(weekDates) {
    return weekDates.reduce((sum, date) => sum + getOrCreateShift(isoDate(date)).totalHours, 0);
}

function getWeekExpectedIncome(weekDates) {
    return Number(weekDates.reduce((sum, date) => {
        const shift = getOrCreateShift(isoDate(date));
        const multiplier = shift.isHoliday ? Number(settings.holidayMultiplier || 1.5) : 1;
        return sum + shift.totalHours * Number(settings.hourlyRate || 0) * multiplier;
    }, 0).toFixed(2));
}

function getWeekHolidayHours(weekDates) {
    return Number(weekDates.reduce((sum, date) => {
        const shift = getOrCreateShift(isoDate(date));
        return sum + (shift.isHoliday ? shift.totalHours : 0);
    }, 0).toFixed(2));
}

function getBlockExpectedIncome(blockDates) {
    return Number(blockDates.reduce((sum, date) => {
        const shift = getOrCreateShift(isoDate(date));
        const multiplier = shift.isHoliday ? Number(settings.holidayMultiplier || 1.5) : 1;
        return sum + shift.totalHours * Number(settings.hourlyRate || 0) * multiplier;
    }, 0).toFixed(2));
}

function getBlockPayoutDate(blockDates) {
    if(settings.payFrequency==='monthly'){
        const start=blockDates[0],month=start.getMonth()+settings.monthlyPayMonth;
        const last=new Date(start.getFullYear(),month+1,0).getDate();
        return isoDate(new Date(start.getFullYear(),month,settings.monthlyPayDay==='last'?last:Math.min(Number(settings.monthlyPayDay),last)));
    }
    return isoDate(addDays(blockDates[blockDates.length-1], settings.payoutDelay));
}

function getBlockPayoutTotal(blockDates) {
    const blockStart = isoDate(blockDates[0]);
    const blockEnd = isoDate(blockDates[blockDates.length-1]);
    const payoutDate = getBlockPayoutDate(blockDates);
    return Number(payouts
        .filter(item => (
            item.payPeriodStart === blockStart && item.payPeriodEnd === blockEnd
        ) || item.date === payoutDate)
        .reduce((sum, item) => sum + Number(item.amount || 0), 0)
        .toFixed(2));
}

function renderRate() {
    currentHourlyRate.textContent = `${formatCurrency(settings.hourlyRate)} / hr`;
    currentHolidayRate.textContent = `Holiday: ${Number(settings.holidayMultiplier || 1.5).toFixed(1)}x`;
    hourlyRateInput.value = Number(settings.hourlyRate).toFixed(2);
    holidayMultiplierInput.value = Number(settings.holidayMultiplier || 1.5).toFixed(1);
    periodAnchorInput.value = settings.periodAnchor;
    payoutDelayInput.value = settings.payoutDelay;
    payFrequencyInput.value=settings.payFrequency;monthlyPayDayInput.value=settings.monthlyPayDay;monthlyPayMonthInput.value=String(settings.monthlyPayMonth);updatePayFields();
    rateForm.classList.toggle('hidden', !isEditingRate);
}

function buildWeekTableMarkup(weekDates) {
    const monthLabel = getMonthLabel(weekDates[0]);
    const weekHours = getWeekHours(weekDates);
    const weekIncome = getWeekExpectedIncome(weekDates);

    const rows = weekDates.map(date => {
        const dateString = isoDate(date);
        const shift = getOrCreateShift(dateString);
        const dayIndex = date.getDay();
        const weekendClass = dayIndex === 0 || dayIndex === 6 ? 'weekend' : '';
        return `
            <tr data-date="${safeText(dateString)}">
                <td class="sheet-date-cell ${weekendClass}">${date.getDate()}</td>
                <td class="sheet-day-cell ${weekendClass}">${safeText(weekdayLabel(date))}</td>
                <td><input class="sheet-time-input" data-field="checkIn" type="time" aria-label="Check-in time" value="${safeText(shift.checkIn)}" /><button class="mobile-time-trigger" type="button" data-time-field="checkIn" aria-label="Edit check-in time for ${dateString}">${safeText(shift.checkIn || 'Set time')}</button></td>
                <td><input class="sheet-time-input" data-field="checkOut" type="time" aria-label="Check-out time" value="${safeText(shift.checkOut)}" /><button class="mobile-time-trigger" type="button" data-time-field="checkOut" aria-label="Edit check-out time for ${dateString}">${safeText(shift.checkOut || 'Set time')}</button></td>
                <td><select class="sheet-break-input" data-field="breakMode" aria-label="Break for ${dateString}"><option value="auto" ${shift.breakMode==='auto'?'selected':''}>자동 (${computeBreakHours({...shift,breakMode:'auto',breakPolicyVersion:settings.breakPolicyVersion})*60}분)</option><option value="30min" ${shift.breakMode==='30min'?'selected':''}>30분</option><option value="none" ${shift.breakMode==='none'?'selected':''}>없음</option></select></td>
                <td class="sheet-holiday-cell"><label class="sheet-holiday-toggle" aria-label="Holiday"><input data-field="isHoliday" type="checkbox" ${shift.isHoliday ? 'checked' : ''} /></label></td>
                <td class="sheet-total-cell">${shift.totalHours.toFixed(2)}</td>
            </tr>
        `;
    }).join('');

    return `
        <div class="sheet-card-header">
            <span class="sheet-month-tag">${safeText(monthLabel)}</span>
            <span class="sheet-range-tag">${safeText(formatCompactDate(weekDates[0]))} - ${safeText(formatCompactDate(weekDates[weekDates.length-1]))}</span>
        </div>
        <div class="sheet-table-wrap">
            <table class="weekly-sheet-table">
                <colgroup>
                    <col class="sheet-col-date" />
                    <col class="sheet-col-day" />
                    <col class="sheet-col-time" />
                    <col class="sheet-col-time" />
                    <col class="sheet-col-break" />
                    <col class="sheet-col-holiday" />
                    <col class="sheet-col-total" />
                </colgroup>
                <thead>
                    <tr>
                        <th></th>
                        <th>Day</th>
                        <th>In</th>
                        <th>Out</th>
                        <th>Break</th>
                        <th>Holiday</th>
                        <th>Hours</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows}
                </tbody>
                <tfoot>
                    <tr>
                        <td></td>
                        <td colspan="5" class="sheet-summary-label-row">TOTAL HOURS</td>
                        <td class="sheet-summary-value-row">${weekHours.toFixed(2)}</td>
                    </tr>
                    <tr>
                        <td></td>
                        <td colspan="5" class="sheet-summary-label-row muted-line">HOLIDAY HOURS</td>
                        <td class="sheet-summary-value-row">${getWeekHolidayHours(weekDates).toFixed(2)}</td>
                    </tr>
                    <tr>
                        <td></td>
                        <td colspan="5" class="sheet-summary-label-row income-line">EXPECTED INCOME</td>
                        <td class="sheet-summary-value-row">${formatCurrency(weekIncome)}</td>
                    </tr>
                </tfoot>
            </table>
        </div>
    `;
}

function attachWeekTableHandlers(container) {
    container.querySelectorAll('tbody tr').forEach(row => {
        row.querySelectorAll('input').forEach(input => {
            input.addEventListener('change', () => handleShiftInput(row));
            input.addEventListener('blur', () => handleShiftInput(row));
        });
        row.querySelector('[data-field="breakMode"]').addEventListener('change',()=>handleShiftInput(row));
        row.querySelectorAll('.sheet-time-input').forEach(input => {
            input.addEventListener('paste', event => {
                const pastedValue = event.clipboardData?.getData('text');
                const normalized = normalizePastedTime(pastedValue);
                if (!normalized) return;
                event.preventDefault();
                input.value = normalized;
                handleShiftInput(row);
            });
        });
    });
}

async function mutateLocalShifts(change) {
    const save=()=>{
        const latest=JSON.parse(localStorage.getItem(STORAGE_SHIFTS)||'[]');
        const next=change(latest);
        localStorage.setItem(STORAGE_SHIFTS,JSON.stringify(next));shifts=next.map(normalizeShift);
    };
    if(navigator.locks?.request)await navigator.locks.request('work-shifts-'+activeJobId,save);else save();
    renderAll();
}

async function persistShift(shift) {
    if (isRemoteEnabled()) {
        await shiftsCollection(currentUser).doc(String(shift.id)).set(shift);
        return;
    }
    await mutateLocalShifts(latest=>[...latest.filter(item=>String(item.id||item.date)!==String(shift.id)),shift]);
}

async function deleteShift(id) {
    if (isRemoteEnabled()) {
        await shiftsCollection(currentUser).doc(String(id)).delete();
        return;
    }
    await mutateLocalShifts(latest=>latest.filter(item=>String(item.id||item.date)!==String(id)));
}

function previewShiftImport(){
    const input=document.getElementById('shiftImportText'),preview=document.getElementById('shiftImportPreview'),status=document.getElementById('shiftImportStatus'),button=document.getElementById('shiftImportSave');
    preview.replaceChildren();button.disabled=true;status.dataset.state='';
    if(!input.value.trim()){status.textContent='';return null;}
    try{
        const rows=ShiftImport.parse(input.value);ShiftImport.ensureNew(rows,shifts);
        for(const row of rows.slice(0,31)){
            const shift=normalizeShift({...row,breakMode:settings.defaultBreakMode,breakPolicyVersion:settings.breakPolicyVersion}),line=document.createElement('div');
            line.textContent=`${row.date} · ${row.checkIn}–${row.checkOut} · ${shift.totalHours.toFixed(2)}h (휴게 ${shift.breakHours*60}분)`;preview.append(line);
        }
        status.textContent=`${activeJob.name} · ${rows.length}일 가져오기 준비${rows.length>31?' · 미리보기는 첫 31일':''}`;
        button.disabled=shiftImportBusy;return rows;
    }catch(error){status.textContent=error.message;status.dataset.state='error';return null;}
}

async function importShiftsFromText(){
    if(shiftImportBusy||paystubBusy)return;
    const rows=previewShiftImport();if(!rows)return;
    if(!confirm(`${activeJob.name}에 ${rows.length}일의 근무를 가져올까요?\n기존 근무는 변경하지 않습니다.`))return;
    shiftImportBusy=true;
    const status=document.getElementById('shiftImportStatus'),controls=['shiftImportText','shiftImportFile','shiftImportSave','switchJobBtn','manageJobsBtn'].map(id=>document.getElementById(id));
    const disabled=controls.map(control=>control.disabled);controls.forEach(control=>control.disabled=true);
    status.textContent='근무를 가져오는 중입니다…';
    try{
        if(requireAuthRef&&!currentUser)throw Error('계정 정보를 불러오는 중입니다. 잠시 후 다시 시도해 주세요.');
        const entries=rows.map(row=>normalizeShift({...row,id:row.date,isHoliday:false,note:'',breakMode:settings.defaultBreakMode,breakPolicyVersion:settings.breakPolicyVersion}));
        if(isRemoteEnabled()){
            const user=currentUser,collection=shiftsCollection(user);
            const checkAccount=()=>{if(currentUser?.uid!==user.uid||authApi.auth?.currentUser?.uid!==user.uid)throw Error('계정이 변경됐습니다. 새로고침 후 다시 시도해 주세요.');};
            checkAccount();const latest=await collection.get({source:'server'});checkAccount();
            ShiftImport.ensureNew(rows,latest.docs.map(doc=>doc.data()));
            await dbRef.runTransaction(async transaction=>{
                checkAccount();
                for(const entry of entries){const doc=await transaction.get(collection.doc(entry.id));if(doc.exists)throw Error(`${entry.date}에 근무가 추가됐습니다. 새로고침 후 다시 확인해 주세요.`);}
                checkAccount();for(const entry of entries)transaction.set(collection.doc(entry.id),entry);
            });
        }else{
            if(!navigator.locks?.request)throw Error('이 브라우저에서는 안전한 TXT 가져오기를 지원하지 않습니다. 최신 브라우저를 사용하거나 로그인해 주세요.');
            await mutateLocalShifts(latest=>{ShiftImport.ensureNew(rows,latest);return [...latest,...entries];});
        }
        document.getElementById('shiftImportText').value='';document.getElementById('shiftImportFile').value='';
        document.getElementById('shiftImportPreview').replaceChildren();status.dataset.state='success';status.textContent=`${activeJob.name}에 ${rows.length}일의 근무를 저장했습니다.`;
    }catch(error){status.dataset.state='error';status.textContent=error.code?'저장하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.':error.message;}
    finally{shiftImportBusy=false;controls.forEach((control,index)=>control.disabled=disabled[index]);if(paystubBusy)document.getElementById('switchJobBtn').disabled=true;document.getElementById('shiftImportSave').disabled=!document.getElementById('shiftImportText').value.trim();}
}

async function handleShiftInput(row) {
    const date = row.dataset.date;
    const checkIn = row.querySelector('[data-field="checkIn"]').value;
    const checkOut = row.querySelector('[data-field="checkOut"]').value;
    const isHoliday = row.querySelector('[data-field="isHoliday"]').checked;
    const draft = normalizeShift({
        ...getOrCreateShift(date),
        id: date,
        date,
        checkIn,
        checkOut,
        breakMode: row.querySelector('[data-field="breakMode"]').value,
        breakPolicyVersion:settings.breakPolicyVersion,
        isHoliday,
        note: '',
        createdAt: new Date().toISOString()
    });
    const automatic=computeBreakHours({...draft,breakMode:'auto',breakPolicyVersion:settings.breakPolicyVersion});
    row.querySelector('[data-field="breakMode"] option[value="auto"]').textContent=`자동 (${automatic*60}분)`;
    row.querySelector('.sheet-total-cell').textContent = draft.totalHours.toFixed(2);

    const hasData = Boolean(checkIn || checkOut || isHoliday);
    if (!hasData && !draft.totalHours) {
        await deleteShift(date);
        return;
    }
    await persistShift(draft);
}

function renderWeekSheets() {
    const { blockDates } = getBlockWeeks(weekBlockOffset);
    const board=weekCardOne.closest('.sheet-board');
    board.querySelectorAll('[data-extra-pay-week]').forEach(card=>card.remove());
    const containers=[weekCardOne,weekCardTwo];
    for(let index=2;index<Math.ceil(blockDates.length/7);index++){
        const card=document.createElement('article');card.className='sheet-card';card.dataset.extraPayWeek='true';board.append(card);containers.push(card);
    }
    containers.forEach((container,index)=>{container.innerHTML=buildWeekTableMarkup(blockDates.slice(index*7,index*7+7));attachWeekTableHandlers(container);});
    const rangeText = `${formatCompactDate(blockDates[0])} - ${formatCompactDate(blockDates[blockDates.length-1])}`;
    sheetRangeTitle.textContent = rangeText;
}

function getShiftHoursByDate(dateString) {
    return shifts
        .filter(item => item.date === dateString)
        .reduce((sum, item) => sum + item.totalHours, 0);
}

function renderShiftCalendar() {
    const year = currentCalendarMonth.getFullYear();
    const month = currentCalendarMonth.getMonth();
    const firstDay = (new Date(year, month, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = isoDate(new Date());
    const headers = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    calendarMonthLabel.textContent = currentCalendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    sheetCalendar.innerHTML = '';

    headers.forEach(day => {
        const head = document.createElement('div');
        head.className = 'calendar-day-header';
        head.textContent = day;
        sheetCalendar.appendChild(head);
    });

    for (let i = 0; i < firstDay; i += 1) {
        const empty = document.createElement('div');
        empty.className = 'calendar-day empty';
        sheetCalendar.appendChild(empty);
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
        const date = new Date(year, month, day);
        const dateString = isoDate(date);
        const hours = getShiftHoursByDate(dateString);
        const shift = getShiftByDate(dateString);
        const isWeekend = date.getDay() === 0 || date.getDay() === 6;
        const isHoliday = Boolean(shift?.isHoliday);
        const isFutureDate = dateString > today;
        const hoursLabel = hours ? (isFutureDate ? 'scheduled' : 'worked') : '';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'calendar-day work-calendar-day';
        button.setAttribute('aria-label', `${dateString}${dateString === today ? ', today' : ''}${hours ? `, ${hours.toFixed(2)} hours ${hoursLabel}` : ', no saved hours'}`);
        button.setAttribute('aria-pressed', String(dateString === selectedCalendarDate));
        if (dateString === today) button.classList.add('today');
        if (dateString === selectedCalendarDate) button.classList.add('selected');
        if (isWeekend || isHoliday) button.classList.add('accent-day');
        button.innerHTML = `
            <span class="day-number">${day}</span>
            <span class="work-calendar-hours">${hours ? `${Number(hours.toFixed(2))}<span class="calendar-hour-unit">h</span>` : ''}</span>
            <span class="work-calendar-count">${hoursLabel}</span>
        `;
        button.addEventListener('click', () => {
            selectedCalendarDate = selectedCalendarDate === dateString ? null : dateString;
            renderShiftCalendar();
            renderSelectedDayDetail();
        });
        sheetCalendar.appendChild(button);
    }

    const totalSlots = firstDay + daysInMonth;
    const trailingEmptySlots = (7 - (totalSlots % 7)) % 7;
    for (let i = 0; i < trailingEmptySlots; i += 1) {
        const empty = document.createElement('div');
        empty.className = 'calendar-day empty';
        sheetCalendar.appendChild(empty);
    }
}

function renderSelectedDayDetail() {
    if (!selectedCalendarDate) {
        sheetCalendarGrid.classList.remove('detail-open');
        selectedDayCard.classList.remove('open');
        selectedDayTitle.textContent = 'Selected Day';
        selectedDayMeta.textContent = 'Choose a day on the calendar to review saved time.';
        selectedDayDetail.innerHTML = '';
        return;
    }

    const date = parseISODate(selectedCalendarDate);
    const shift = getShiftByDate(selectedCalendarDate);
    sheetCalendarGrid.classList.add('detail-open');
    selectedDayCard.classList.add('open');
    selectedDayTitle.textContent = date ? formatCompactDate(date) : 'Selected Day';

    if (!shift || !shift.totalHours) {
        selectedDayMeta.textContent = 'No saved shift for this day.';
        selectedDayDetail.innerHTML = '<div class="work-empty">No hours saved for this date yet.</div>';
        return;
    }

    selectedDayMeta.textContent = `${weekdayLabel(date)} • ${shift.totalHours.toFixed(2)} total hours`;
    selectedDayDetail.innerHTML = `
        <article class="work-item-card">
            <div class="work-item-main">
                <div class="work-item-title-row">
                    <strong>${safeText(shift.checkIn || '--:--')} - ${safeText(shift.checkOut || '--:--')}</strong>
                    <span class="sheet-payout-amount">${shift.totalHours.toFixed(2)}h</span>
                </div>
                <div class="work-item-stats">
                    <span>Break ${Number(shift.breakHours || 0).toFixed(2)}h</span>
                    <span>${shift.isHoliday ? 'Holiday' : 'Regular'}</span>
                    <span>Expected ${formatCurrency(shift.totalHours * Number(settings.hourlyRate || 0) * (shift.isHoliday ? Number(settings.holidayMultiplier || 1.5) : 1))}</span>
                </div>
            </div>
        </article>
    `;
}

function renderTopSummary() {
    const { blockDates } = getBlockWeeks(weekBlockOffset);
    const payoutDate = parseISODate(getBlockPayoutDate(blockDates));
    const followingDate = parseISODate(getBlockPayoutDate(getPayPeriodDates(weekBlockOffset+1)));
    const totalHours = blockDates.reduce((sum, date) => sum + getOrCreateShift(isoDate(date)).totalHours, 0);
    const totalIncome = getBlockExpectedIncome(blockDates);
    const payoutTotal = getBlockPayoutTotal(blockDates);
    const difference = Number((payoutTotal - totalIncome).toFixed(2));

    twoWeekHours.textContent = totalHours.toFixed(2);
    twoWeekIncome.textContent = formatCurrency(totalIncome);
    const monthly=settings.payFrequency==='monthly';
    twoWeekHours.previousElementSibling.textContent=monthly?'Monthly total hours':'2-week total hours';
    twoWeekIncome.previousElementSibling.textContent=monthly?'Monthly expected income':'2-week expected income';
    actualPayoutTotal.textContent = formatCurrency(payoutTotal);
    if (nextPayoutDate) {
        nextPayoutDate.textContent = payoutDate ? formatCompactDate(payoutDate) : '--';
    }
    if (followingPayoutDate) {
        followingPayoutDate.textContent = followingDate ? `Next: ${formatCompactDate(followingDate)}` : '';
    }
    if (payoutCompareTitle) {
        payoutCompareTitle.textContent = `${formatCompactDate(blockDates[0])} - ${formatCompactDate(blockDates[blockDates.length-1])}`;
    }
    if (payoutCompareValue) {
        const absDifference = formatCurrency(Math.abs(difference));
        payoutCompareValue.textContent = difference === 0
            ? 'Expected = actual'
            : (difference > 0 ? `${absDifference} over expected` : `${absDifference} left to hit expected`);
        payoutCompareValue.className = `sheet-compare-value ${difference === 0 ? 'neutral' : (difference > 0 ? 'positive' : 'negative')}`;
    }
}

function buildPayoutMarkup(item) {
    const periodText = item.payPeriodStart && item.payPeriodEnd
        ? `${formatCompactDate(parseISODate(item.payPeriodStart))} - ${formatCompactDate(parseISODate(item.payPeriodEnd))}`
        : '';
    return `
        <article class="work-item-card payout-record" data-payout-id="${safeText(item.id)}">
            <div class="work-item-main">
                <div class="payout-record-header">
                    <div class="payout-record-heading">
                        <strong>${safeText(formatCompactDate(parseISODate(item.date)))}</strong>
                        ${periodText ? `<div class="work-item-subline">Pay period: ${safeText(periodText)}</div>` : ''}
                    </div>
                    <div class="payout-record-tools">
                        <span class="sheet-payout-amount">${formatCurrency(item.amount)}</span>
                        <div class="work-item-actions">
                            <button type="button" class="icon-btn activity-icon-btn" data-action="edit-payout" title="Edit payout" aria-label="Edit payout">&#9998;</button>
                            <button type="button" class="icon-btn activity-icon-btn activity-delete-btn" data-action="delete-payout" title="Delete payout" aria-label="Delete payout">&#128465;</button>
                        </div>
                    </div>
                </div>
                <div class="work-item-stats payouts">
                    <span>${item.hours ? `${item.hours.toFixed(2)}h` : '0.00h'}</span>
                    <span>Gross ${formatCurrency(item.grossPay || item.amount)}</span>
                    <span class="negative">Deduct ${formatCurrency(item.deductions || 0)}</span>
                </div>
                <div class="work-item-stats payouts">
                    <span>Regular ${formatCurrency(item.regularPay || 0)}</span>
                    <span>Holiday work ${formatCurrency(item.holidayWorkPay || 0)}</span>
                    <span>Stat holiday ${formatCurrency(item.statHolidayPay || 0)}</span>
                </div>
                <div class="work-item-stats payouts">
                    ${activeJob.tips ? `<span>Tips ${formatCurrency(item.tips || 0)}</span>` : ''}
                    <span>Vacation ${formatCurrency(item.vacationPayout || 0)}</span>
                </div>
                ${buildPaystubsMarkup(item)}
            </div>
        </article>
    `;
}

function paystubUploadDate(value) {
    const date = new Date(value);
    return Number.isNaN(+date) ? '' : date.toLocaleDateString('en-CA', { timeZone: 'America/Edmonton', year: 'numeric', month: 'short', day: 'numeric' });
}

function buildPaystubsMarkup(item) {
    const files = item.paystubs || [];
    return `<details class="paystub-section">
        <summary>Paystubs (${files.length})</summary>
        <div class="paystub-files">${files.map((file, index) => `<div class="paystub-file">
            <div class="paystub-info"><strong class="paystub-name">${safeText(file.name)}</strong>
            <span class="paystub-meta">${Math.max(1, Math.ceil(file.size / 1024))} KB · ${safeText(paystubUploadDate(file.uploadedAt))} · Original file</span></div>
            <div class="paystub-controls">
                <button type="button" data-paystub-action="open" data-file-index="${index}" title="Open paystub" aria-label="Open paystub">Open</button>
                <button type="button" data-paystub-action="download" data-file-index="${index}" title="Download original" aria-label="Download original">Download</button>
                <button type="button" class="paystub-delete" data-paystub-action="remove" data-file-index="${index}" title="Delete paystub" aria-label="Delete paystub">Delete</button>
            </div></div>`).join('')}</div>
        ${files.length < Paystubs.MAX_FILES ? `<label class="paystub-add">＋ Attach PDF / photo<input class="paystub-picker" type="file" multiple accept="${Paystubs.ACCEPT}" aria-label="Attach paystub"></label>` : ''}
        <p class="paystub-help">${isRemoteEnabled() ? 'Private to your account.' : 'Saved only in this browser. Download a copy to keep it safe.'} Up to 5 files, 4 MB each.</p>
        <div class="paystub-status" role="status" aria-live="polite"></div>
    </details>`;
}

function paystubStore(id) {
    const uid = currentUser?.uid;
    const remote = isRemoteEnabled();
    return new Paystubs.Store({ db: dbRef, ref: remote ? payoutsCollection(currentUser).doc(String(id)) : null,
        localKey: activeJobId + ':' + id,
        assertActive() {
            if (uid !== currentUser?.uid || (remote && authApi.auth && authApi.auth.currentUser?.uid !== uid)) throw Error('Your account changed. Please reload the page.');
        },
        readLocal: () => payouts.find(item => item.id === id),
        writeLocal(entry) {
            const next = payouts.map(item => item.id === id ? entry : item);
            localStorage.setItem(STORAGE_PAYOUTS, JSON.stringify(next));
            payouts = next;
            renderAll();
        }
    });
}

function setPaystubBusy(busy) {
    paystubBusy = busy;
    savePayoutBtn.disabled = busy;
    document.getElementById('switchJobBtn').disabled = busy;
    document.getElementById('payoutFiles').disabled = busy;
    payoutList.querySelectorAll('button, input').forEach(control => { control.disabled = busy; });
}

function paystubStatus(id, message) {
    const card = Array.from(payoutList.querySelectorAll('[data-payout-id]')).find(card => card.dataset.payoutId === id);
    if (!card) return;
    card.querySelector('.paystub-section').open = true;
    card.querySelector('.paystub-status').textContent = message;
}

async function attachPaystubs(id, files) {
    if (!files.length) return;
    const existing = payouts.find(item => item.id === id)?.paystubs.length || 0;
    if (existing + files.length > Paystubs.MAX_FILES) throw Error('You can attach up to 5 paystubs per payout.');
    const store = paystubStore(id);
    for (let i = 0; i < files.length; i++) {
        paystubStatus(id, `Saving file ${i + 1} of ${files.length}…`);
        await store.add(files[i]);
    }
    paystubStatus(id, 'Original files saved.');
}

payoutList.addEventListener('change', async event => {
    if (!event.target.matches('.paystub-picker') || paystubBusy) return;
    const id = event.target.closest('[data-payout-id]').dataset.payoutId;
    const files = Array.from(event.target.files);
    event.target.value = '';
    if (!files.length) return;
    setPaystubBusy(true);
    try { await attachPaystubs(id, files); }
    catch (error) { paystubStatus(id, error.code ? 'Could not save the file. Check your connection and try again.' : error.message); }
    finally { setPaystubBusy(false); }
});

payoutList.addEventListener('click', async event => {
    const button = event.target.closest('[data-paystub-action]');
    if (!button || paystubBusy) return;
    const id = button.closest('[data-payout-id]').dataset.payoutId;
    const file = payouts.find(item => item.id === id)?.paystubs[Number(button.dataset.fileIndex)];
    if (!file) return;
    const action = button.dataset.paystubAction;
    if (action === 'remove' && !confirm('Delete this original paystub file?')) return;
    // Reserve the tab during the tap so iPhone popup blocking does not stop the preview.
    const preview = action === 'open' ? window.open('about:blank', '_blank') : null;
    if (preview) preview.opener = null;
    setPaystubBusy(true);
    try {
        const store = paystubStore(id);
        if (action === 'remove') { await store.remove(file); paystubStatus(id, 'Paystub deleted.'); }
        else {
            paystubStatus(id, 'Loading and verifying original…');
            const blob = await store.get(file);
            const url = URL.createObjectURL(blob);
            if (preview) preview.location.replace(url);
            else {
                const link = document.createElement('a'); link.href = url; link.download = file.name;
                document.body.append(link); link.click(); link.remove();
            }
            setTimeout(() => URL.revokeObjectURL(url), 300000);
            paystubStatus(id, 'Original file verified.');
        }
    } catch (error) {
        if (preview) preview.close();
        paystubStatus(id, error.code ? 'Could not load the file. Check your connection and try again.' : error.message);
    } finally { setPaystubBusy(false); }
});

function getChronologicalPayouts() {
    return payouts.slice().sort((a, b) => {
        if (a.date === b.date) return a.createdAt > b.createdAt ? 1 : -1;
        return a.date > b.date ? 1 : -1;
    });
}

function buildCombinedTrendChartMarkup({ ordered, payoutValues, tipValues, showTips = activeJob.tips }) {
    const hasPayoutData = payoutValues.some(value => value !== 0);
    const hasTipData = showTips && tipValues.some(value => value !== 0);
    if (!ordered.length || (!hasPayoutData && !hasTipData)) {
        return '<div class="work-empty">No payout data to chart yet.</div>';
    }

    const width = Math.max(480, ordered.length * 112 + 16);
    const height = 300;
    const paddingX = 64;
    const paddingTop = 40;
    const paddingBottom = 64;
    const chartWidth = width - paddingX * 2;
    const chartHeight = height - paddingTop - paddingBottom;
    const allValues = [...payoutValues, ...tipValues, 0];
    const maxValue = Math.max(...allValues, 1);
    const minValue = Math.min(...allValues, 0);
    const valueRange = Math.max(maxValue - minValue, 1);
    const baselineY = paddingTop + ((maxValue - 0) / valueRange) * chartHeight;

    const payoutPoints = ordered.map((item, index) => {
        const x = ordered.length === 1
            ? width / 2
            : paddingX + (chartWidth * index) / (ordered.length - 1);
        return {
            x,
            y: paddingTop + ((maxValue - payoutValues[index]) / valueRange) * chartHeight,
            value: payoutValues[index],
            label: item.label || formatCompactDate(parseISODate(item.date))
        };
    });
    const tipPoints = ordered.map((item, index) => {
        const x = ordered.length === 1
            ? width / 2
            : paddingX + (chartWidth * index) / (ordered.length - 1);
        return {
            x,
            y: paddingTop + ((maxValue - tipValues[index]) / valueRange) * chartHeight,
            value: tipValues[index],
            label: item.label || formatCompactDate(parseISODate(item.date))
        };
    });

    const payoutPointString = payoutPoints.map(point => `${point.x},${point.y}`).join(' ');
    const payoutAreaString = `${payoutPoints[0].x},${baselineY} ${payoutPointString} ${payoutPoints[payoutPoints.length - 1].x},${baselineY}`;
    const tipPointString = tipPoints.map(point => `${point.x},${point.y}`).join(' ');
    const guides = [0.25, 0.5, 0.75].map(ratio => {
        const y = paddingTop + chartHeight * ratio;
        return `<line x1="${paddingX}" y1="${y}" x2="${width - paddingX}" y2="${y}" class="payout-guide-line" />`;
    }).join('');
    const labels = payoutPoints.map(point => `
        <text x="${point.x}" y="${height - 14}" text-anchor="middle" class="payout-axis-label">${safeText(point.label)}</text>
    `).join('');
    const payoutDots = payoutPoints.map((point, index) => `
        <g class="payout-point-group">
            <title>${safeText(point.label)}: Payout ${safeText(formatCurrency(point.value))}${showTips ? `, Tips ${safeText(formatCurrency(tipPoints[index].value))}` : ''}</title>
            <circle cx="${point.x}" cy="${point.y}" r="5.5" class="payout-point payout-point-main" />
            <text x="${point.x}" y="${point.y - 15}" text-anchor="middle" class="trend-value trend-value-payout">${safeText(formatCurrency(point.value))}</text>
        </g>
    `).join('');
    const tipDots = tipPoints.map(point => `
        <g class="payout-point-group">
            <circle cx="${point.x}" cy="${point.y}" r="5" class="payout-point payout-point-tip" />
            <text x="${point.x}" y="${point.y + 25}" text-anchor="middle" class="trend-value trend-value-tip">${safeText(formatCurrency(point.value))}</text>
        </g>
    `).join('');

    return `
        <section class="payout-chart-block payout-chart-combined">
            <div class="payout-chart-title-row">
                <strong>Trend</strong>
                <div class="payout-chart-legend">
                    <span class="payout-legend-item"><i class="legend-line payout-legend-line"></i>Payout</span>
                    ${showTips ? '<span class="payout-legend-item"><i class="legend-line tip-legend-line"></i>Tips</span>' : ''}
                </div>
            </div>
            <div class="payout-chart-shell numbered-trend" tabindex="0" role="region" aria-label="Recent payouts. Scroll horizontally to view all dates.">
                <svg viewBox="0 0 ${width} ${height}" style="min-width:${width}px" class="payout-chart-svg" role="img" aria-label="Payout trend line chart">
                    <desc>${ordered.map((item, index) => safeText(`${item.date}: Payout ${formatCurrency(payoutValues[index])}${showTips ? `, Tips ${formatCurrency(tipValues[index])}` : ''}`)).join('; ')}</desc>
                    ${guides}
                    <line x1="${paddingX}" y1="${baselineY}" x2="${width - paddingX}" y2="${baselineY}" class="payout-base-line" />
                    ${hasPayoutData ? `<polygon points="${payoutAreaString}" class="payout-area" />` : ''}
                    ${hasPayoutData ? `<polyline points="${payoutPointString}" class="payout-line" />` : ''}
                    ${hasTipData ? `<polyline points="${tipPointString}" class="tip-line" />` : ''}
                    ${labels}
                    ${hasPayoutData ? payoutDots : ''}
                    ${hasTipData ? tipDots : ''}
                </svg>
            </div>
        </section>
    `;
}

function renderPayoutTrend() {
    const ordered = getChronologicalPayouts();
    if (!ordered.length) {
        payoutTrendStats.innerHTML = `
            <div class="payout-trend-stat">
                <span>Latest payout</span>
                <strong>$0.00</strong>
            </div>
            <div class="payout-trend-stat">
                <span>Average payout</span>
                <strong>$0.00</strong>
            </div>
            <div class="payout-trend-stat">
                <span>Highest payout</span>
                <strong>$0.00</strong>
            </div>
            <div class="payout-trend-stat tip-stat">
                <span>Latest tips</span>
                <strong>$0.00</strong>
            </div>
            <div class="payout-trend-stat tip-stat">
                <span>Average tips</span>
                <strong>$0.00</strong>
            </div>
            <div class="payout-trend-stat tip-stat">
                <span>Highest tips</span>
                <strong>$0.00</strong>
            </div>
        `;
        payoutTrendChart.innerHTML = '<div class="work-empty">No payout data to chart yet.</div>';
        return;
    }

    const values = ordered.map(item => Number(item.amount || 0));
    const tipValues = ordered.map(item => Number(item.tips || 0));
    const latest = values[values.length - 1] || 0;
    const average = values.reduce((sum, value) => sum + value, 0) / values.length;
    const highest = Math.max(...values, 0);
    const latestTips = tipValues[tipValues.length - 1] || 0;
    const averageTips = tipValues.reduce((sum, value) => sum + value, 0) / tipValues.length;
    const highestTips = Math.max(...tipValues, 0);

    payoutTrendStats.innerHTML = `
        <div class="payout-trend-stat">
            <span>Latest payout</span>
            <strong>${formatCurrency(latest)}</strong>
        </div>
        <div class="payout-trend-stat">
            <span>Average payout</span>
            <strong>${formatCurrency(average)}</strong>
        </div>
        <div class="payout-trend-stat">
            <span>Highest payout</span>
            <strong>${formatCurrency(highest)}</strong>
        </div>
        <div class="payout-trend-stat tip-stat">
            <span>Latest tips</span>
            <strong>${formatCurrency(latestTips)}</strong>
        </div>
        <div class="payout-trend-stat tip-stat">
            <span>Average tips</span>
            <strong>${formatCurrency(averageTips)}</strong>
        </div>
        <div class="payout-trend-stat tip-stat">
            <span>Highest tips</span>
            <strong>${formatCurrency(highestTips)}</strong>
        </div>
    `;

    payoutTrendChart.innerHTML = buildCombinedTrendChartMarkup({
        ordered: ordered.slice(-10),
        payoutValues: values.slice(-10),
        tipValues: tipValues.slice(-10)
    });
}

function getCombinedPayoutMonths() {
    const byMonth = new Map();
    const jobEntries = {...otherJobPayouts,[activeJobId]:payouts};
    Object.entries(jobEntries).forEach(([jobId, entries]) => {
        entries.forEach(entry => {
            if (!entry.date) return;
            const month = entry.date.slice(0, 7);
            if (!byMonth.has(month)) byMonth.set(month, Object.fromEntries(Object.keys(JOBS).map(id=>[id,0])));
            // Use deposit month and integer cents, independently of each job's pay period.
            byMonth.get(month)[jobId] += Math.round(Number(entry.amount || 0) * 100);
        });
    });
    const selected = parseISODate(`${combinedPayoutMonth}-01`);
    return Array.from({ length: 10 }, (_, index) => {
        const date = new Date(selected.getFullYear(), selected.getMonth() - 9 + index, 1);
        const key = isoDate(date).slice(0, 7);
        const item = byMonth.get(key) || Object.fromEntries(Object.keys(JOBS).map(id=>[id,0]));
        return { date: `${key}-01`, label: date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
            ...Object.fromEntries(Object.entries(item).map(([id,cents])=>[id,cents/100])), amount: Object.values(item).reduce((sum,cents)=>sum+cents,0)/100 };
    });
}

function renderCombinedPayoutTrend() {
    const stats = document.getElementById('combinedPayoutStats');
    const chart = document.getElementById('combinedPayoutChart');
    if (!stats || !chart) return;
    document.getElementById('combinedPayoutMonth').value = combinedPayoutMonth;
    stats.innerHTML = '';
    if (combinedPayoutsError || !combinedPayoutsReady) {
        chart.innerHTML = `<div class="work-empty">${combinedPayoutsError
            ? 'Could not load workplaces. Please reload to try again.' : 'Loading workplaces...'}</div>`;
        return;
    }
    const ordered = getCombinedPayoutMonths();
    const selected = ordered[ordered.length - 1];
    const monthLabel = parseISODate(selected.date).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    stats.innerHTML = [
        ...Object.entries(JOBS).map(([id,job])=>[job.name,selected[id]]),
        ['Combined net pay', selected.amount]
    ].map(([label, amount]) => `<div class="payout-trend-stat"><span>${safeText(label)}</span><strong>${formatCurrency(amount)}</strong><small>${safeText(monthLabel)}</small></div>`).join('');
    chart.innerHTML = buildCombinedTrendChartMarkup({ ordered,
        payoutValues: ordered.map(item => item.amount), tipValues: ordered.map(() => 0), showTips: false });
}

function renderPayouts() {
    const openPaystubs = new Set(Array.from(payoutList.querySelectorAll('[data-payout-id]'))
        .filter(card => card.querySelector('.paystub-section')?.open).map(card => card.dataset.payoutId));
    const ordered = sortPayouts(payouts);
    if (!ordered.length) {
        payoutList.innerHTML = '<div class="work-empty">No payout entries yet.</div>';
        return;
    }
    payoutList.innerHTML = ordered.map(buildPayoutMarkup).join('');
    payoutList.querySelectorAll('[data-payout-id]').forEach(card => {
        if (openPaystubs.has(card.dataset.payoutId)) card.querySelector('.paystub-section').open = true;
    });
    payoutList.querySelectorAll('[data-action="edit-payout"]').forEach(button => {
        button.addEventListener('click', event => {
            const card = event.currentTarget.closest('[data-payout-id]');
            if (card) startEditPayout(card.dataset.payoutId);
        });
    });
    payoutList.querySelectorAll('[data-action="delete-payout"]').forEach(button => {
        button.addEventListener('click', event => {
            const card = event.currentTarget.closest('[data-payout-id]');
            if (card) deletePayout(card.dataset.payoutId);
        });
    });
    if (paystubBusy) setPaystubBusy(true);
}

async function persistPayout(entry) {
    if (isRemoteEnabled()) {
        // Attachment metadata is managed independently, including from other devices.
        const { paystubs, ...fields } = entry;
        await payoutsCollection(currentUser).doc(String(entry.id)).set(fields, { merge: true });
        return;
    }
    const existing = payouts.find(item => item.id === entry.id);
    const next = [{ ...entry, paystubs: existing?.paystubs || entry.paystubs }, ...payouts.filter(item => item.id !== entry.id)];
    localStorage.setItem(STORAGE_PAYOUTS, JSON.stringify(next));
    payouts = next;
    saveLocalState();
    renderAll();
}

async function deletePayout(id) {
    if (paystubBusy || !confirm('Delete this payout entry and its attached paystubs?')) return;
    setPaystubBusy(true);
    try {
        const store = paystubStore(String(id));
        // Read the latest file list so attachments added on another device are also removed.
        const item = isRemoteEnabled() ? (await payoutsCollection(currentUser).doc(String(id)).get()).data()
            : payouts.find(item => item.id === String(id));
        for (const file of item?.paystubs || []) await store.remove(file);
        if (isRemoteEnabled()) await store.deleteEmptyPayout();
        else {
            const next = payouts.filter(item => item.id !== String(id));
            localStorage.setItem(STORAGE_PAYOUTS, JSON.stringify(next));
            payouts = next;
            renderAll();
        }
    } catch (error) { alert('Could not delete the payout. Please try again.'); }
    finally { setPaystubBusy(false); }
}

function resetPayoutForm() {
    editingPayoutId = null;
    regularPayManual = false;
    const { blockDates } = getBlockWeeks(weekBlockOffset);
    payoutForm.reset();
    payoutDateInput.value = getBlockPayoutDate(blockDates);
    payoutPeriodStartInput.value = isoDate(blockDates[0]);
    payoutPeriodEndInput.value = isoDate(blockDates[blockDates.length-1]);
    savePayoutBtn.textContent = 'Save payout';
    refreshPayoutTotals();
}

function startEditPayout(id) {
    if (paystubBusy) return;
    const item = payouts.find(entry => entry.id === String(id));
    if (!item) return;
    editingPayoutId = item.id;
    document.getElementById('payoutFiles').value = '';
    payoutDateInput.value = item.date || isoDate(new Date());
    payoutPeriodStartInput.value = item.payPeriodStart || '';
    payoutPeriodEndInput.value = item.payPeriodEnd || '';
    payoutHoursInput.value = item.hours ? String(item.hours) : '';
    // Editing a stored payout must not recalculate its historical pay at today's rate.
    regularPayManual = true;
    payoutRegularPayInput.value = Number(item.regularPay || 0).toFixed(2);
    payoutHolidayWorkPayInput.value = item.holidayWorkPay ? String(item.holidayWorkPay) : '';
    payoutStatHolidayPayInput.value = item.statHolidayPay ? String(item.statHolidayPay) : '';
    payoutTipsInput.value = item.tips ? String(item.tips) : '';
    payoutVacationInput.value = item.vacationPayout ? String(item.vacationPayout) : '';
    payoutDeductionsInput.value = item.deductions ? String(item.deductions) : '';
    savePayoutBtn.textContent = 'Update payout';
    refreshPayoutTotals();
    payoutForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function refreshPayoutTotals() {
    const hours = Number(payoutHoursInput.value || 0);
    const regularPay = regularPayManual ? Number(payoutRegularPayInput.value || 0) : computeRegularPay(hours, settings.hourlyRate);
    if(!regularPayManual)payoutRegularPayInput.value = regularPay.toFixed(2);
    payoutRegularPayMode.textContent = regularPayManual ? '직접 입력 · Hours/시급 변경 시 유지' : '자동 계산 · Hours × 시급';
    const holidayWorkPay = Number(payoutHolidayWorkPayInput.value || 0);
    const statHolidayPay = Number(payoutStatHolidayPayInput.value || 0);
    const tips = activeJob.tips ? Number(payoutTipsInput.value || 0) : 0;
    const vacationPayout = Number(payoutVacationInput.value || 0);
    const deductions = Number(payoutDeductionsInput.value || 0);
    const grossPay = computeGrossPay(regularPay, holidayWorkPay, statHolidayPay, tips, vacationPayout);
    const netPay = computeNetPay(grossPay, deductions);
    payoutGrossInput.value = grossPay.toFixed(2);
    payoutAmountInput.value = netPay.toFixed(2);
}

async function saveHourlyRate() {
    if (!rateForm.reportValidity()) return;
    const hourlyRate = Number(hourlyRateInput.value || 15);
    const holidayMultiplier = Number(holidayMultiplierInput.value || 1.5);
    settings.hourlyRate = hourlyRate;
    settings.holidayMultiplier = holidayMultiplier;
    settings.periodAnchor = periodAnchorInput.value;
    settings.payoutDelay = Number(payoutDelayInput.value);
    settings.payFrequency=payFrequencyInput.value;
    settings.monthlyPayDay=monthlyPayDayInput.value;
    settings.monthlyPayMonth=Number(monthlyPayMonthInput.value);
    weekBlockOffset=0;
    if (isRemoteEnabled()) {
        await settingsDoc(currentUser).set(settings);
    } else {
        saveLocalState();
    }
    isEditingRate = false;
    if (!editingPayoutId) {
        const { blockDates } = getBlockWeeks(weekBlockOffset);
        payoutPeriodStartInput.value = isoDate(blockDates[0]);
        payoutPeriodEndInput.value = isoDate(blockDates[blockDates.length-1]);
        payoutDateInput.value = getBlockPayoutDate(blockDates);
    }
    refreshPayoutTotals();
    renderAll();
}

function openRateEditor() {
    isEditingRate = true;
    renderRate();
}

function closeRateEditor() {
    isEditingRate = false;
    renderRate();
}

function isTypingTarget(element) {
    if (!element) return false;
    const tagName = element.tagName;
    return tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT' || element.isContentEditable;
}

async function handleSavePayout() {
    if (paystubBusy || !payoutForm.reportValidity()) return;
    refreshPayoutTotals();
    const date = payoutDateInput.value;
    const payPeriodStart = payoutPeriodStartInput.value;
    const payPeriodEnd = payoutPeriodEndInput.value;
    const hours = Number(payoutHoursInput.value || 0);
    const regularPay = Number(payoutRegularPayInput.value);
    const holidayWorkPay = Number(payoutHolidayWorkPayInput.value || 0);
    const statHolidayPay = Number(payoutStatHolidayPayInput.value || 0);
    const tips = activeJob.tips ? Number(payoutTipsInput.value || 0) : 0;
    const vacationPayout = Number(payoutVacationInput.value || 0);
    const deductions = Number(payoutDeductionsInput.value || 0);
    const grossPay = computeGrossPay(regularPay, holidayWorkPay, statHolidayPay, tips, vacationPayout);
    const amount = computeNetPay(grossPay, deductions);
    if (!date || !payPeriodStart || !payPeriodEnd || ![hours,regularPay,holidayWorkPay,statHolidayPay,tips,vacationPayout,deductions,grossPay,amount].every(value=>Number.isFinite(value)&&value>=0) || amount <= 0) {
        alert('Please enter a pay date, pay period, and valid paystub amounts.');
        return;
    }
    if (payPeriodStart > payPeriodEnd) {
        alert('Pay period start must be on or before pay period end.');
        return;
    }
    const files = Array.from(document.getElementById('payoutFiles').files);
    const previous = payouts.find(item => item.id === editingPayoutId);
    if (files.length + (previous?.paystubs.length || 0) > Paystubs.MAX_FILES) {
        alert('You can attach up to 5 paystubs per payout.');
        return;
    }
    setPaystubBusy(true);
    const id = editingPayoutId || `${date}-${Date.now()}`;
    let payoutSaved = false;
    try {
        // Validate before saving the payout so unsupported files do not create partial entries.
        for (const file of files) await Paystubs.prepare(file);
        await persistPayout(normalizePayout({
            id,
            date,
            payPeriodStart,
            payPeriodEnd,
            hours,
            regularPay,
            holidayWorkPay,
            statHolidayPay,
            tips,
            vacationPayout,
            grossPay,
            deductions,
            amount,
            createdAt: previous?.createdAt || new Date().toISOString()
        }));
        payoutSaved = true;
        await attachPaystubs(id, files);
        resetPayoutForm();
    } catch (error) {
        if (payoutSaved) resetPayoutForm();
        alert(payoutSaved ? 'Payout saved, but some files could not be attached. Check Paystubs in Payout History and retry the missing files.'
            : (error.code ? 'Could not save the payout. Check your connection and try again.' : error.message));
    } finally { setPaystubBusy(false); }
}

function renderAll() {
    shifts=shifts.map(normalizeShift);
    renderRate();
    renderTopSummary();
    renderWeekSheets();
    renderShiftCalendar();
    renderSelectedDayDetail();
    renderPayouts();
    renderPayoutTrend();
    renderCombinedPayoutTrend();
}

function initializeDefaults() {
    resetPayoutForm();
}

function startRemoteSync(user) {
    if (!dbRef) return;
    if (shiftUnsub) shiftUnsub();
    if (payoutUnsub) payoutUnsub();
    if (settingsUnsub) settingsUnsub();
    if (otherPayoutUnsub) otherPayoutUnsub();
    combinedPayoutsReady = false;
    combinedPayoutsError = false;
    let activeLoaded = false;
    const remaining=new Set(Object.keys(JOBS).filter(id=>id!==activeJobId));
    const handlePayoutError = () => {
        combinedPayoutsError = true;
        renderCombinedPayoutTrend();
    };
    renderCombinedPayoutTrend();

    shiftUnsub = shiftsCollection(user).onSnapshot(snapshot => {
        shifts = snapshot.docs.map(doc => normalizeShift({ id: doc.id, ...doc.data() }));
        renderAll();
    });

    payoutUnsub = payoutsCollection(user).onSnapshot(snapshot => {
        payouts = snapshot.docs.map(doc => normalizePayout({ id: doc.id, ...doc.data() }));
        activeLoaded = true;
        combinedPayoutsReady = remaining.size===0;
        renderAll();
    }, handlePayoutError);

    otherJobPayouts = {};
    const otherSubscriptions=[...remaining].map(id=>payoutsCollection(user,id).onSnapshot(snapshot=>{
        otherJobPayouts[id]=snapshot.docs.map(doc=>normalizePayout({id:doc.id,...doc.data()}));
        remaining.delete(id);combinedPayoutsReady=activeLoaded&&remaining.size===0;
        renderCombinedPayoutTrend();
    },handlePayoutError));
    otherPayoutUnsub=()=>otherSubscriptions.forEach(unsubscribe=>unsubscribe());

    settingsUnsub = settingsDoc(user).onSnapshot(async doc => {
        if (!doc.exists) {
            settings = normalizeSettings();
            await settingsDoc(user).set(settings);
        } else {
            settings = normalizeSettings(doc.data());
        }
        shifts=shifts.map(normalizeShift);
        if (!editingPayoutId && !payoutHoursInput.value && !regularPayManual) resetPayoutForm();
        refreshPayoutTotals();
        renderAll();
    });
}

document.getElementById('combinedPayoutMonth').addEventListener('change', event => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) {
        event.target.value = combinedPayoutMonth;
        return;
    }
    combinedPayoutMonth = event.target.value;
    renderCombinedPayoutTrend();
});
document.querySelectorAll('[data-combined-month-step]').forEach(button => {
    button.addEventListener('click', () => {
        const date = parseISODate(`${combinedPayoutMonth}-01`);
        date.setMonth(date.getMonth() + Number(button.dataset.combinedMonthStep));
        combinedPayoutMonth = isoDate(date).slice(0, 7);
        renderCombinedPayoutTrend();
    });
});

rateForm.addEventListener('submit', saveHourlyRate);
editRateBtn.addEventListener('click', openRateEditor);
cancelRateEditBtn.addEventListener('click', closeRateEditor);
payoutForm.addEventListener('submit', handleSavePayout);
payoutRegularPayInput.addEventListener('input',()=>{regularPayManual=true;refreshPayoutTotals();});
[payoutHoursInput, payoutHolidayWorkPayInput, payoutStatHolidayPayInput, payoutTipsInput, payoutVacationInput, payoutDeductionsInput].forEach(input => {
    input.addEventListener('input', refreshPayoutTotals);
});
prevCalendarMonthBtn.addEventListener('click', () => {
    currentCalendarMonth.setMonth(currentCalendarMonth.getMonth() - 1);
    renderShiftCalendar();
});
nextCalendarMonthBtn.addEventListener('click', () => {
    currentCalendarMonth.setMonth(currentCalendarMonth.getMonth() + 1);
    renderShiftCalendar();
});
prevWeekBlockBtn.addEventListener('click', () => {
    weekBlockOffset -= 1;
    renderAll();
});
nextWeekBlockBtn.addEventListener('click', () => {
    weekBlockOffset += 1;
    renderAll();
});
todayWeekBlockBtn.addEventListener('click', () => {
    weekBlockOffset = 0;
    renderAll();
});
document.addEventListener('keydown', event => {
    if (isTypingTarget(document.activeElement)) return;
    if (event.key === 'ArrowLeft') {
        event.preventDefault();
        weekBlockOffset -= 1;
        renderAll();
    }
    if (event.key === 'ArrowRight') {
        event.preventDefault();
        weekBlockOffset += 1;
        renderAll();
    }
});

const ledgerBtn = document.getElementById('ledgerBtn');
if (ledgerBtn) {
    ledgerBtn.addEventListener('click', () => {
        window.location.href = 'ledger.html';
    });
}

document.body.dataset.job = activeJobId;
document.getElementById('currentJobName').textContent = activeJob.name;
const switchJobBtn = document.getElementById('switchJobBtn');
const jobIds=Object.keys(JOBS),otherJobId=jobIds[(jobIds.indexOf(activeJobId)+1)%jobIds.length];
switchJobBtn.hidden=jobIds.length<2;
switchJobBtn.textContent = jobIds.length===2?`Switch to ${JOBS[otherJobId].name}`:'Next workplace';
async function switchWorkplace(jobId,setup=false) {
    if(shiftImportBusy||paystubBusy)return;
    switchJobBtn.disabled = true;
    try {
        // Finish autosaved shift writes before unloading this job's page.
        if (isRemoteEnabled()) await dbRef.waitForPendingWrites();
        const url = new URL(window.location.href);
        url.searchParams.set('job', jobId);
        if(setup)url.searchParams.set('setup','jobs');
        window.location.assign(url.href);
    } catch (error) {
        switchJobBtn.disabled = false;
        alert('Could not finish saving. Please try switching jobs again.');
    }
}
switchJobBtn.addEventListener('click',()=>switchWorkplace(otherJobId));
document.getElementById('manageJobsBtn').addEventListener('click',()=>switchWorkplace(activeJobId,true));
let shiftImportFileVersion=0;
document.getElementById('shiftImportText').addEventListener('input',()=>{++shiftImportFileVersion;previewShiftImport();});
document.getElementById('shiftImportSave').addEventListener('click',importShiftsFromText);
document.getElementById('shiftImportFile').addEventListener('change',async event=>{
    const version=++shiftImportFileVersion,file=event.target.files[0];if(!file)return;
    try{
        if(file.size>100000||!file.name.toLowerCase().endsWith('.txt'))throw Error('100KB 이하의 TXT 파일을 선택해 주세요.');
        const text=await file.text();if(version!==shiftImportFileVersion||shiftImportBusy)return;
        document.getElementById('shiftImportText').value=text;previewShiftImport();
    }catch(error){if(version!==shiftImportFileVersion)return;document.getElementById('shiftImportText').value='';document.getElementById('shiftImportPreview').replaceChildren();document.getElementById('shiftImportSave').disabled=true;document.getElementById('shiftImportStatus').textContent=error.message;document.getElementById('shiftImportStatus').dataset.state='error';}
});
payoutTipsInput.disabled = !activeJob.tips;
payoutTipsInput.closest('.field').hidden = !activeJob.tips;
if(!window.__workUser)loadLocalState();
initializeDefaults();
renderAll();

if (requireAuthRef) {
    Promise.resolve(window.__workUser||requireAuthRef()).then(user => {
        currentUser = user;
        startRemoteSync(user);
    });
}
