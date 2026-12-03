"use strict";

const form = document.getElementById("export-form");
const refresh = document.getElementById("refresh");
const status = document.getElementById("status");
const urlField = document.getElementById("export-url");
const tokenField = document.getElementById("export-token");
const remember = document.getElementById("remember-token");
const forget = document.getElementById("forget-token");
const storagePrefix = "esup-pay:onlyoffice:bearer:";
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
let initialized = false;
let workbookId = "";
let binding;
let preview;
const profile = document.getElementById("profile");
const settingsPanel = document.getElementById("csv-settings");
const separatorField = document.getElementById("separator");
const columnsPanel = document.getElementById("csv-columns");

function updatePanel() {
    const generic = profile.value === "csv";
    settingsPanel.hidden = !generic || Boolean(binding);
    refresh.textContent = !generic ? "Actualiser les paiements"
        : binding ? "Actualiser le CSV" : preview ? "Enregistrer et importer" : "Analyser le CSV";
    document.getElementById("sheet-help").textContent = generic
        ? "Ajoutez vos annotations à droite des colonnes importées dans « Suivi CSV »."
        : "Dans « Paiements esup-pay », ajoutez vos colonnes personnelles à partir de I.";
}

function resetPreview() {
    preview = null;
    columnsPanel.replaceChildren();
    document.getElementById("csv-preview").textContent = "";
    updatePanel();
}

function validToken(token) {
    return profile.value === "csv" ? /^[A-Za-z0-9._~+/-]+=*$/.test(token) : tokenPattern.test(token);
}

function selectedSeparator() {
    return separatorField.value === "tab" ? "\t" : separatorField.value;
}

function analyzeCsv(csv) {
    const selected = selectedSeparator();
    const candidates = selected === "auto" ? [";", ",", "\t"] : [selected];
    const valid = [];
    for (const separator of candidates) {
        try {
            const rows = parseCsv(csv, separator);
            const headers = csvHeaders(rows);
            if (rows.every(row => row.length === headers.length)) valid.push({ separator, rows, headers });
        } catch (error) {
            if (selected !== "auto") throw error;
        }
    }
    const multiColumn = valid.filter(result => result.headers.length > 1);
    if (multiColumn.length === 1) return multiColumn[0];
    if (valid.length && (selected !== "auto" || !multiColumn.length &&
        valid.every(result => JSON.stringify(result.rows) === JSON.stringify(valid[0].rows)))) return valid[0];
    throw new Error("Impossible de déterminer le séparateur. Sélectionnez-le dans la liste.");
}

function showPreview(csv, source) {
    preview = { ...analyzeCsv(csv), source };
    columnsPanel.replaceChildren();
    const key = document.createElement("select");
    key.id = "csv-key";
    const label = document.createElement("label");
    label.htmlFor = key.id;
    label.textContent = "Colonne identifiant chaque ligne";
    columnsPanel.append(label, key);
    for (const [index, name] of preview.headers.entries()) {
        key.add(new Option(name, name));
        const type = document.createElement("select");
        type.add(new Option("Texte", "text"));
        type.add(new Option("Nombre", "number"));
        const typeLabel = document.createElement("label");
        type.id = "csv-column-type-" + index;
        typeLabel.htmlFor = type.id;
        typeLabel.textContent = name;
        columnsPanel.append(typeLabel, type);
    }
    const types = [...columnsPanel.querySelectorAll("select[id^=csv-column-type-]")];
    const updateTypes = () => types.forEach((type, index) => {
        type.disabled = index === key.selectedIndex;
        if (type.disabled) type.value = "text";
    });
    key.addEventListener("change", updateTypes);
    updateTypes();
    document.getElementById("csv-preview").textContent = preview.rows.slice(0, 5)
        .map(row => row.join(" | ")).join("\n");
    updatePanel();
}

function genericConfig(source) {
    return {
        version: 1, source, id: workbookId || crypto.randomUUID(),
        separator: preview.separator, key: document.getElementById("csv-key").value,
        columns: [...columnsPanel.querySelectorAll("select[id^=csv-column-type-]")].map((type, index) => ({
            name: preview.headers[index], type: type.value
        })),
        keepMissing: document.getElementById("keep-missing").checked
    };
}

function checkConfig(config) {
    if (config.version !== 1 || ![";", ",", "\t"].includes(config.separator)
        || !Array.isArray(config.columns) || !config.columns.length || config.columns.length > 16384
        || !config.columns.every(column => typeof column?.name === "string" && column.name.trim()
            && ["text", "number"].includes(column.type))
        || new Set(config.columns.map(column => column.name)).size !== config.columns.length
        || !config.columns.some(column => column.name === config.key && column.type === "text")
        || typeof config.keepMissing !== "boolean"
        || JSON.stringify(config).length > 32767) {
        throw new Error("La configuration CSV du classeur est invalide.");
    }
}

function runCommand(command, recalculate = false) {
    return new Promise(resolve => Asc.plugin.callCommand(command, false, recalculate, resolve));
}

function exportUrl(value) {
    let url;
    try {
        url = new URL(value.trim());
    } catch {
        throw new Error("Saisissez une URL d’export HTTPS sans paramètres ni identifiants.");
    }
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash
        || (profile.value !== "csv" && !/\/api\/payment-exports\/(?:\d+|all)\/payments\.csv$/.test(url.pathname))) {
        throw new Error("Saisissez une URL d’export HTTPS sans paramètres ni identifiants.");
    }
    return url.href;
}

function storageKey(source) {
    return storagePrefix + workbookId + ":" + source;
}

function savedToken(source) {
    if (!workbookId) return "";
    try {
        const token = localStorage.getItem(storageKey(source));
        return validToken(token || "") ? token : "";
    } catch {
        return "";
    }
}

Asc.plugin.init = async function () {
    if (initialized) return;
    initialized = true;
    Asc.scope = Asc.scope || {};
    try {
        binding = await runCommand(readWorkbookSource);
        if (!binding?.source) return;
        profile.value = binding.version ? "csv" : "esup-pay";
        if (binding.version) checkConfig(binding);
        profile.disabled = true;
        const source = exportUrl(binding.source);
        workbookId = typeof binding.id === "string" && /^[a-f0-9-]{36}$/.test(binding.id) ? binding.id : "";
        urlField.value = source;
        urlField.readOnly = true;
        const token = savedToken(source);
        if (token) {
            remember.checked = true;
            forget.hidden = false;
            await refreshPayments(source, token);
        } else {
            status.textContent = "Saisissez le jeton pour actualiser ce classeur.";
        }
    } catch (error) {
        status.textContent = error.message;
    } finally {
        updatePanel();
        refresh.disabled = false;
    }
};

Asc.plugin.button = function () {
    Asc.plugin.executeCommand("close", "");
};

forget.addEventListener("click", () => {
    try {
        localStorage.removeItem(storageKey(exportUrl(urlField.value)));
        remember.checked = false;
        forget.hidden = true;
        status.textContent = "Le jeton a été effacé de ce navigateur.";
    } catch {
        status.textContent = "Impossible d’effacer le jeton de ce navigateur.";
    }
});

profile.addEventListener("change", resetPreview);
separatorField.addEventListener("change", resetPreview);
urlField.addEventListener("input", resetPreview);

form.addEventListener("submit", async event => {
    event.preventDefault();
    if (refresh.disabled) return;
    refresh.disabled = true;

    try {
        const source = exportUrl(urlField.value);
        const token = tokenField.value.trim().replace(/^Bearer +/i, "") || savedToken(source);
        if (!validToken(token)) throw new Error("Saisissez un jeton Bearer valide.");

        if (!binding && profile.value === "csv" && !preview) {
            const csv = await downloadCsv(source, token);
            if (profile.value !== "csv" || source !== exportUrl(urlField.value)) return;
            showPreview(csv, source);
            status.textContent = "Vérifiez les colonnes et choisissez la clé de rapprochement.";
            return;
        }
        const config = profile.value === "csv" ? binding || genericConfig(source) : undefined;
        if (config) {
            checkConfig(config);
            if (config.source !== source || (preview && preview.source !== source)) {
                throw new Error("L’URL de la source a changé. Ouvrez à nouveau le plugin.");
            }
            workbookId = config.id;
        }
        if (remember.checked && !workbookId) workbookId = crypto.randomUUID();
        await refreshPayments(source, token, config);
        binding = config || { source };
        profile.disabled = true;
        updatePanel();
        urlField.value = source;
        urlField.readOnly = true;
        tokenField.value = "";

        try {
            if (remember.checked) localStorage.setItem(storageKey(source), token);
            else if (workbookId) localStorage.removeItem(storageKey(source));
            forget.hidden = !remember.checked;
        } catch {
            status.textContent += " Le navigateur a refusé la modification du jeton enregistré.";
        }
    } catch (error) {
        status.textContent = error.message;
    } finally {
        refresh.disabled = false;
    }
});

async function downloadCsv(source, token) {
    status.textContent = "Chargement du CSV…";
    let response;
    try {
        response = await fetch(source, {
            headers: { Authorization: "Bearer " + token },
            credentials: "omit",
            cache: "no-store",
            redirect: "error"
        });
    } catch {
        throw new Error("Export inaccessible. Vérifiez l’URL, le proxy et l’origine CORS du plugin.");
    }
    if (response.status === 401) throw new Error("Jeton refusé. Saisissez un jeton actif pour cette source.");
    if (!response.ok) throw new Error("L’export a renvoyé une erreur HTTP " + response.status + ".");
    if (!/^text\/csv(?:;|$)/i.test(response.headers.get("content-type") || "")) {
        throw new Error("La réponse n’est pas un CSV.");
    }
    return response.text();
}

function refreshPayments(source, token, config = binding?.version ? binding : undefined) {
    const synchronize = async () => {
        const csv = await downloadCsv(source, token);
        const headers = config ? config.columns.map(column => column.name) : paymentHeaders;
        const rows = config ? parseCsv(csv, config.separator) : null;
        const payments = config ? readCsvRows(rows, config) : readPayments(csv);
        status.textContent = "Mise à jour du classeur…";
        Asc.scope.paymentExport = { source, workbookId, headers, payments, config };
        let result;
        try {
            result = await runCommand(updateWorkbook, true);
        } finally {
            delete Asc.scope.paymentExport;
        }
        if (!result || result.error) throw new Error(result?.error || "ONLYOFFICE n’a pas confirmé la mise à jour.");
        status.textContent = result.imported + (config ? " ligne(s) actualisée(s), " : " paiement(s) actualisé(s), ") + result.added
            + " nouveau(x) et " + result.pivots + " TCD actualisé(s).";
        if (config && rows[0].some(name => !headers.includes(name))) {
            status.textContent += " Le CSV contient de nouvelles colonnes ignorées pour préserver la disposition de la feuille.";
        }
        if (result.formulaErrors) {
            status.textContent += " Certaines formules n’ont pas pu être prolongées.";
        }
        if (result.pivotErrors) {
            status.textContent += " " + result.pivotErrors + " TCD en erreur. Vérifiez leur plage et leurs droits d’édition.";
        }
        if (result.pivotsWithoutHeaders) {
            status.textContent += " " + result.pivotsWithoutHeaders
                + " TCD ignoré(s). Renseignez les en-têtes vides dans leur plage source.";
        }
    };

    // Le verrou est partagé entre les onglets du même navigateur et de la même origine.
    return navigator.locks
        ? navigator.locks.request(storagePrefix + source, synchronize)
        : synchronize();
}
