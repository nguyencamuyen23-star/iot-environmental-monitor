const SUPABASE_URL =
    "https://tpafdoegpbtxqljvhkmt.supabase.co";

const SUPABASE_KEY =
    "sb_publishable_rMtpSCL13e9gPuXo2Dp2uA_fjtKmdTd";

const db = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

const $ = id => document.getElementById(id);

const REFRESH_MS = 2000;
const MAX_RECORDS = 200;

let luxChart;
let pressureChart;

let refreshTimer = null;
let currentRecords = [];

let liveMode = true;
let loggedIn = false;
let liveBusy = false;
let requestVersion = 0;

/* Format UTC timestamp */

function formatTime(value) {
    return new Date(value)
        .toISOString()
        .replace("T", " ")
        .slice(0, 19);
}

/* Cloud status */

function setCloudStatus(message, online) {
    $("cloudStatus").textContent = message;
    $("cloudStatus").className =
        online ? "online" : "offline";
}

/* Create chart */

function createChart(id, label, color, unit) {

    return new Chart($(id), {
        type: "line",

        data: {
            labels: [],
            datasets: [{
                label,
                data: [],
                borderColor: color,
                backgroundColor: color + "18",
                borderWidth: 2,
                pointRadius: 1,
                tension: 0,
                fill: true,
                spanGaps: false
            }]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,

            plugins: {
                legend: {
                    display: false
                }
            },

            scales: {
                x: {
                    ticks: {
                        maxTicksLimit: 6
                    }
                },

                y: {
                    title: {
                        display: true,
                        text: unit
                    }
                }
            }
        }
    });
}

/* Initialize charts */

function initCharts() {

    if (!luxChart) {
        luxChart = createChart(
            "luxChart",
            "Light intensity",
            "#d97706",
            "lux"
        );
    }

    if (!pressureChart) {
        pressureChart = createChart(
            "pressureChart",
            "Air pressure",
            "#2563eb",
            "hPa"
        );
    }
}

/* Calculate statistics */

function calculateStats(values) {

    const valid = values.filter(
        value => Number.isFinite(value)
    );

    if (!valid.length)
        return null;

    const sum = valid.reduce(
        (total, value) => total + value, 0
    );

    return {
        min: Math.min(...valid),
        max: Math.max(...valid),
        avg: sum / valid.length
    };
}

/* Format statistics */

function statsText(stats, digits, unit) {

    if (!stats)
        return "MIN: --  MAX: --  AVG: --";

    return (
        `MIN: ${stats.min.toFixed(digits)}   ` +
        `MAX: ${stats.max.toFixed(digits)}   ` +
        `AVG: ${stats.avg.toFixed(2)} ${unit}`
    );
}

/* Initialize date filter */

function initDates() {

    const today = new Date()
        .toISOString()
        .slice(0, 10);

    $("fromDate").value = today;
    $("toDate").value = today;
}

/* Show dashboard */

function showDashboard(user) {

    loggedIn = true;
    liveMode = true;

    $("loginPage").hidden = true;
    $("dashboard").hidden = false;

    $("userEmail").textContent = user.email;

    initDates();
    initCharts();

    startLive();
}

/* Show login page */

function showLogin() {

    loggedIn = false;
    liveMode = false;

    requestVersion++;

    stopLive();

    currentRecords = [];

    if (luxChart && pressureChart)
        renderData([], 3);

    $("userEmail").textContent = "";

    $("dashboard").hidden = true;
    $("loginPage").hidden = false;
}

/* Supabase login */

async function login(event) {

    event.preventDefault();

    const email = $("email").value.trim();
    const password = $("password").value;

    $("loginButton").disabled = true;
    $("loginStatus").textContent = "Authenticating...";

    try {

        const { data, error } =
            await db.auth.signInWithPassword({
                email,
                password
            });

        if (error)
            throw error;

        $("password").value = "";
        $("loginStatus").textContent = "";

        showDashboard(data.user);

    } catch (error) {

        $("loginStatus").textContent =
            error.message;

    } finally {

        $("loginButton").disabled = false;
    }
}

/* Supabase logout */

async function logout() {

    stopLive();

    requestVersion++;

    const { error } = await db.auth.signOut();

    if (error) {

        setCloudStatus(error.message, false);

        if (loggedIn && liveMode)
            startLive();

        return;
    }

    showLogin();
}

/* Add history row */

function addRow(record, sensor) {

    const row = document.createElement("tr");

    const values = [
        formatTime(record.timestamp),

        record.device_id,

        record.sequence,

        sensor === 2
            ? "--"
            : record.lux ?? "--",

        sensor === 1 || record.pressure == null
            ? "--"
            : Number(record.pressure).toFixed(1),

        record.sample_ms,

        record.ble_ms,

        record.filter_mode === 1
            ? "EMA"
            : "None"
    ];

    for (const value of values) {

        const cell = document.createElement("td");

        cell.textContent = value ?? "--";

        row.appendChild(cell);
    }

    return row;
}

/* Update dashboard */

function renderData(records, sensor = 3) {

    currentRecords = records;
    renderedSensor = sensor;

    $("recordCount").textContent =
        records.length;

    const latest = records[0];

    if (latest) {

        $("luxValue").textContent =
            sensor === 2 || latest.lux == null
                ? "-- lux"
                : `${latest.lux} lux`;

        $("pressureValue").textContent =
            sensor === 1 || latest.pressure == null
                ? "-- hPa"
                : `${Number(latest.pressure).toFixed(1)} hPa`;

        $("sampleInterval").textContent =
            `${latest.sample_ms} ms`;

        $("bleInterval").textContent =
            `${latest.ble_ms} ms`;

        $("filterMode").textContent =
            latest.filter_mode === 1
                ? "EMA"
                : "None";

        $("lastUpdate").textContent =
            `Last sample: ${formatTime(latest.timestamp)} UTC`;

    } else {

        $("luxValue").textContent = "-- lux";
        $("pressureValue").textContent = "-- hPa";
        $("sampleInterval").textContent = "--";
        $("bleInterval").textContent = "--";
        $("filterMode").textContent = "--";
        $("lastUpdate").textContent = "Last sample: --";
    }

    const ordered = [...records].reverse();

    const labels = ordered.map(record =>
        formatTime(record.timestamp).slice(11)
    );

    const luxValues = ordered.map(record =>
        sensor === 2 ? null : record.lux
    );

    const pressureValues = ordered.map(record =>
        sensor === 1 ? null : record.pressure
    );

    $("luxStats").textContent = statsText(
        calculateStats(luxValues),
        0,
        "lux"
    );

    $("pressureStats").textContent = statsText(
        calculateStats(pressureValues),
        1,
        "hPa"
    );

    luxChart.data.labels = labels;
    luxChart.data.datasets[0].data = luxValues;

    pressureChart.data.labels = labels;
    pressureChart.data.datasets[0].data =
        pressureValues;

    luxChart.update();
    pressureChart.update();

    const fragment =
        document.createDocumentFragment();

    for (const record of records)
        fragment.appendChild(addRow(record, sensor));

    $("historyBody").replaceChildren(fragment);
}

/* Create base database query */

function baseQuery(device) {

    return db
        .from("measurements")
        .select(
            "id,device_id,timestamp,sequence," +
            "lux,pressure,sample_ms,ble_ms," +
            "filter_mode,sensor_mask"
        )
        .eq("device_id", device)
        .order("timestamp", { ascending: false })
        .order("id", { ascending: false });
}

/* Read latest records */

async function loadLiveData() {

    if (!loggedIn || !liveMode || liveBusy)
        return;

    liveBusy = true;

    const version = ++requestVersion;

    try {

        const device = $("device").value.trim();

        if (!device)
            throw new Error("Device ID is empty");

        const { data, error } =
            await baseQuery(device)
                .limit(MAX_RECORDS);

        if (!loggedIn ||
            !liveMode ||
            version !== requestVersion)
            return;

        if (error)
            throw error;

        renderData(data, 3);

        setCloudStatus(
            "Cloud connected | Live monitoring",
            true
        );

        $("queryStatus").textContent =
            `Latest ${data.length} records`;

    } catch (error) {

        if (version === requestVersion) {

            setCloudStatus(
                "Cloud error: " + error.message,
                false
            );
        }

    } finally {

        liveBusy = false;
    }
}

/* Start auto refresh */

function startLive() {

    stopLive();

    liveMode = true;

    requestVersion++;

    $("sensor").value = "3";

    loadLiveData();

    refreshTimer = setInterval(
        loadLiveData,
        REFRESH_MS
    );
}

/* Stop auto refresh */

function stopLive() {

    if (refreshTimer !== null) {

        clearInterval(refreshTimer);

        refreshTimer = null;
    }
}

/* Search cloud records */

async function searchData(event) {

    event.preventDefault();

    if (!loggedIn)
        return;

    const from = $("fromDate").value;
    const to = $("toDate").value;

    const sensor = Number($("sensor").value);
    const device = $("device").value.trim();

    if (!from || !to || from > to || !device) {

        $("queryStatus").textContent =
            "Invalid date range or device";

        return;
    }

    stopLive();

    liveMode = false;

    const version = ++requestVersion;

    $("queryStatus").textContent =
        "Querying cloud database...";

    try {

        const start = new Date(
            from + "T00:00:00Z"
        );

        const end = new Date(
            to + "T00:00:00Z"
        );

        end.setUTCDate(end.getUTCDate() + 1);

        let query = baseQuery(device)
            .gte("timestamp", start.toISOString())
            .lt("timestamp", end.toISOString());

        if (sensor === 1) {

            query = query.not(
                "lux", "is", null
            );

        } else if (sensor === 2) {

            query = query.not(
                "pressure", "is", null
            );
        }

        const { data, error, count } =
            await query
                .limit(MAX_RECORDS);

        if (!loggedIn ||
            version !== requestVersion)
            return;

        if (error)
            throw error;

        renderData(data, sensor);

        setCloudStatus(
            "Cloud connected | History mode",
            true
        );

        $("queryStatus").textContent =
            `Showing ${data.length} matching records ` +
            `(maximum ${MAX_RECORDS}). ` +
            "Statistics use displayed records.";

    } catch (error) {

        if (version === requestVersion) {

            $("queryStatus").textContent =
                "Query failed: " + error.message;

            setCloudStatus("Cloud query failed", false);
        }
    }
}

/* Escape CSV values */

function csvCell(value) {

    let text = String(value ?? "");

    if (/^[=+\-@\t\r\n]/.test(text))
        text = "'" + text;

    return '"' + text.replaceAll('"', '""') + '"';
}

/* Export displayed records */

function exportCSV() {

    if (!currentRecords.length) {

        alert("No data to export");

        return;
    }

    const sensor = liveMode
        ? 3
        : renderedSensor;

    const header = [
        "timestamp",
        "device_id",
        "sequence",
        "lux",
        "pressure_hpa",
        "sample_ms",
        "ble_ms",
        "filter_mode",
        "sensor_mask"
    ];

    const lines = [header.join(",")];

    for (const record of currentRecords) {

        const values = [
            record.timestamp,
            record.device_id,
            record.sequence,
            sensor === 2 ? null : record.lux,
            sensor === 1 ? null : record.pressure,
            record.sample_ms,
            record.ble_ms,
            record.filter_mode,
            record.sensor_mask
        ];

        lines.push(
            values.map(csvCell).join(",")
        );
    }

    const blob = new Blob(
        ["\uFEFF", lines.join("\r\n")],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    link.download =
        "IoT_Measurements_" +
        new Date().toISOString().slice(0, 10) +
        ".csv";

    document.body.appendChild(link);

    link.click();

    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* Track displayed sensor */

let renderedSensor = 3;

/* Initialize application */

async function init() {

    $("loginForm").addEventListener(
        "submit", login
    );

    $("logoutButton").addEventListener(
        "click", logout
    );

    $("filterForm").addEventListener(
        "submit", searchData
    );

    $("liveButton").addEventListener(
        "click", startLive
    );

    $("exportButton").addEventListener(
        "click", exportCSV
    );

    db.auth.onAuthStateChange((event) => {

        if (event === "SIGNED_OUT")
            showLogin();
    });

    const { data, error } =
        await db.auth.getSession();

    if (!error && data.session) {

        showDashboard(data.session.user);

    } else {

        showLogin();
    }
}

init();