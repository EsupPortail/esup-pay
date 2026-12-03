"use strict";

const paymentHeaders = ["Date transaction", "payEvt", "payEvtMontant", "mail",
    "field1", "field2", "montant", "ID transaction"];

function parseCsv(csv, separator) {
    const rows = [];
    let row = [];
    let value = "";
    let quoted = false;
    let closedQuote = false;
    const input = csv.replace(/^\uFEFF/, "");

    for (let i = 0; i < input.length; i++) {
        const character = input[i];
        if (quoted) {
            if (character !== '"') {
                value += character;
            } else if (input[i + 1] === '"') {
                value += '"';
                i++;
            } else {
                quoted = false;
                closedQuote = true;
            }
        } else if (character === separator || character === "\n" || character === "\r") {
            row.push(value);
            value = "";
            closedQuote = false;
            if (character !== separator) {
                rows.push(row);
                row = [];
                if (character === "\r" && input[i + 1] === "\n") i++;
            }
        } else if (character === '"' && !value && !closedQuote) {
            quoted = true;
        } else {
            if (closedQuote || character === '"') throw new Error("Le CSV contient un champ mal délimité.");
            value += character;
        }
    }
    if (quoted) throw new Error("Le CSV se termine au milieu d’un champ.");
    if (row.length || value || closedQuote) rows.push([...row, value]);

    return rows;
}

function readPayments(csv) {
    const rows = parseCsv(csv, ";");
    const header = rows.shift();
    if (!header || header.length !== paymentHeaders.length
        || !paymentHeaders.every((column, index) => column === header[index])) {
        throw new Error("Les colonnes reçues ne correspondent pas à l’export esup-pay.");
    }
    if (rows.length > 1048575) throw new Error("L’export dépasse la capacité d’une feuille XLSX.");

    const ids = new Set();
    for (const payment of rows) {
        const id = payment[7];
        if (payment.length !== header.length || !id || ids.has(id)) {
            throw new Error("Le CSV contient une ligne incomplète ou un ID de transaction en double.");
        }
        ids.add(id);
        const amount = payment[6];
        if (amount && !/^\d+$/.test(amount)) throw new Error("Le CSV contient un montant invalide.");
        payment[6] = amount ? Number(amount) : "";
        if (amount && !Number.isSafeInteger(payment[6])) throw new Error("Un montant dépasse la précision du classeur.");

        for (const index of [0, 1, 2, 3, 4, 5, 7]) {
            const value = payment[index];
            if (/^[\s\x00-\x1f]*[=+@-]/u.test(value)) {
                throw new Error("Le CSV contient une valeur de texte non protégée.");
            }
        }
    }
    return rows;
}

function csvHeaders(rows) {
    const headers = rows[0];
    if (!headers?.length || headers.some(name => !name.trim() || /^[\s\x00-\x1f]*[=+@-]/u.test(name)) || new Set(headers).size !== headers.length) {
        throw new Error("Les en-têtes doivent être renseignés, uniques et ne pas commencer par un signe de formule.");
    }
    return headers;
}

function readCsvRows(rows, config) {
    const headers = csvHeaders(rows);
    const positions = config.columns.map(({ name }) => headers.indexOf(name));
    if (positions.includes(-1)) throw new Error("Une colonne configurée est absente du CSV.");
    if (rows.length > 1048576) throw new Error("L’export dépasse la capacité de la feuille.");
    const keys = new Set();
    const keyIndex = headers.indexOf(config.key);
    return rows.slice(1).map(row => {
        const key = row[keyIndex];
        if (row.length !== headers.length || !key?.trim() || keys.has(key)) {
            throw new Error("Le CSV contient une ligne incomplète ou une clé vide ou en double.");
        }
        keys.add(key);
        return positions.map((position, index) => {
            const value = row[position];
            if (value && config.columns[index].type === "number") {
                if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value)) {
                    throw new Error("Valeur numérique invalide dans « " + headers[position] + " ».");
                }
                const number = Number(value.replace(",", "."));
                if (!Number.isFinite(number) || Math.abs(number) > Number.MAX_SAFE_INTEGER) {
                    throw new Error("Une valeur dépasse la précision du classeur.");
                }
                return number;
            }
            if (/^[\s\x00-\x1f]*[=+@-]/u.test(value)) {
                throw new Error("Le CSV contient une valeur de texte non protégée.");
            }
            return value;
        });
    });
}

// ONLYOFFICE sérialise les commandes et les exécute dans le contexte du classeur.
function readWorkbookSource() {
    const settings = Api.GetSheet("Configuration suivi CSV");
    if (settings?.GetRange("A1").GetValue() === "Configuration suivi CSV v1") {
        return JSON.parse(settings.GetRange("A2").GetValue());
    }
    const paid = Api.GetSheet("Paiements esup-pay");
    if (paid?.GetRange("AD1").GetValue() !== "Connexion esup-pay") return null;
    return { source: paid.GetRange("AE2").GetValue(), id: paid.GetRange("AE3").GetValue() };
}

function updateWorkbook() {
    const { source, workbookId, headers, payments, config } = Asc.scope.paymentExport;
    function columnName(number) {
        return number <= 26 ? String.fromCharCode(64 + number)
            : columnName(Math.floor((number - 1) / 26)) + columnName((number - 1) % 26 + 1);
    }
    const sheetName = config ? "Suivi CSV" : "Paiements esup-pay";
    const settingsName = "Configuration suivi CSV";
    const settings = config && Api.GetSheet(settingsName);
    const keyIndex = config ? headers.indexOf(config.key) : 7;
    const keyColumn = columnName(keyIndex + 1);
    const lastColumn = columnName(headers.length);
    let paid = Api.GetSheet(sheetName);
    const serialized = config && JSON.stringify(config);
    if (config ? (settings ? settings.GetRange("A1").GetValue() !== "Configuration suivi CSV v1"
        || settings.GetRange("A2").GetValue() !== serialized : Boolean(paid))
        : paid && (paid.GetRange("AD1").GetValue() !== "Connexion esup-pay"
        || paid.GetRange("AE2").GetValue() !== source)) {
        return { error: "La feuille de suivi est déjà utilisée ou sa configuration a changé." };
    }

    const usedRows = paid ? paid.GetUsedRange().GetRowsCount() : 1;
    const existing = usedRows > 1 ? paid.GetRange(keyColumn + "2:" + keyColumn + usedRows).GetValue() : [];
    const slots = (Array.isArray(existing) ? existing.flat() : [existing]).map(id => id ?? "");
    while (slots.length && slots[slots.length - 1] === "") slots.pop();
    const pending = new Map(payments.map(payment => [payment[keyIndex], payment]));
    const previousData = config?.keepMissing && slots.length
        ? paid.GetRange("A2:" + lastColumn + (slots.length + 1)).GetValue()
        : null;
    const seen = new Set();
    const data = [];
    for (const id of slots) {
        if (id !== "" && (typeof id !== "string" || seen.has(id))) {
            return { error: "La feuille Paiements contient un ID en double ou enregistré comme nombre." };
        }
        seen.add(id);
        // Les lignes absentes gardent leur clé et leurs annotations.
        const previousRow = Array.isArray(previousData) ? previousData[data.length] : previousData;
        data.push(pending.get(id) || (previousData !== null
            ? [previousRow].flat()
            : headers.map((_, index) => index === keyIndex ? id : "")));
        pending.delete(id);
    }
    const added = pending.size;
    for (const payment of pending.values()) data.push(payment);
    const lastRow = data.length + 1;
    if (lastRow > 1048576) return { error: "La feuille Paiements a atteint la capacité maximale du classeur." };

    const savedId = paid?.GetRange("AE3").GetValue();
    if (!paid) {
        paid = Api.AddSheet(sheetName);
        if (!config && paid.GetRange("AD1:AE3").SetValue([
            ["Connexion esup-pay", ""],
            ["URL d’export", source],
            ["Identifiant du classeur", workbookId || ""]
        ]) === false) {
            return { error: "ONLYOFFICE a refusé l’enregistrement de la connexion du classeur." };
        }
    } else if (!config && workbookId && workbookId !== savedId && paid.GetRange("AE3").SetValue(workbookId) === false) {
        return { error: "ONLYOFFICE a refusé l’enregistrement de l’identifiant du classeur." };
    }
    if (config && !settings) {
        const sheet = Api.AddSheet(settingsName);
        if (sheet.GetRange("A1:A2").SetValue([["Configuration suivi CSV v1"], [serialized]]) === false) {
            return { error: "Impossible d’enregistrer la configuration du classeur." };
        }
    }
    const headerRange = paid.GetRange("A1:" + lastColumn + "1");
    headerRange.SetNumberFormat("@");
    headerRange.SetValue([headers]);
    if (data.length) {
        for (let index = 0; index < headers.length; index++) {
            const column = columnName(index + 1);
            const format = config ? (config.columns[index].type === "number" ? "General" : "@")
                : (index === 6 ? "0" : "@");
            paid.GetRange(column + "2:" + column + lastRow).SetNumberFormat(format);
        }
        if (paid.GetRange("A2:" + lastColumn + lastRow).SetValue(data) === false) {
            return { error: "ONLYOFFICE a refusé l’écriture. Vérifiez les droits d’édition." };
        }
    }
    let formulaErrors = 0;
    if (added && slots.length) {
        const previousRow = slots.length + 1;
        const columnCount = config ? paid.GetUsedRange().GetColumnsCount() : 29;
        const columns = Array.from({ length: Math.max(0, columnCount - headers.length) },
            (_, index) => columnName(headers.length + index + 1));
        for (const column of columns) {
            if (!paid.GetRange(column + "1").GetValue()) continue;
            const template = paid.GetRange(column + previousRow);
            const formula = template.GetFormula();
            if (typeof formula !== "string" || !formula.startsWith("=") || formula === template.GetValue()) continue;
            try {
                for (let row = previousRow + 1; row <= lastRow; row++) {
                    const destination = paid.GetRange(column + row);
                    if (destination.GetValue() === "" && !destination.GetFormula()) template.Copy(destination);
                }
            } catch {
                formulaErrors++;
            }
        }
    }
    let pivots = 0;
    let pivotErrors = 0;
    let pivotsWithoutHeaders = 0;
    // Une plage avec au moins une ligne sous les en-têtes garde les champs du TCD sur un export vide.
    const pivotLastRow = Math.max(2, lastRow);
    for (const pivot of Api.GetAllPivotTables()) {
        try {
            const current = pivot.GetSource();
            if (!current || current.GetWorksheet().GetName() !== sheetName) continue;
            const address = current.GetAddress(true, true, "xlA1", false).replace(/\$/g, "");
            const bounds = /^([A-Z]+)(\d+):([A-Z]+)\d+$/i.exec(address);
            if (bounds) {
                const [, firstColumn, headerRow, lastColumn] = bounds;
                const labels = paid.GetRange(firstColumn + headerRow + ":" + lastColumn + headerRow).GetValue();
                if ([labels].flat(2).some(label => label == null || String(label).trim() === "")) {
                    pivotsWithoutHeaders++;
                    continue;
                }
            }
            const data = /^A1:([A-Z]+)(\d+)$/i.exec(address);
            const includesImportedColumns = data && (data[1].length > lastColumn.length
                || (data[1].length === lastColumn.length && data[1] >= lastColumn));
            if (includesImportedColumns && Number(data[2]) !== pivotLastRow) {
                // Le changement de source actualise déjà le cache du TCD.
                pivot.SetSource(paid.GetRange("A1:" + data[1] + pivotLastRow));
            } else {
                pivot.RefreshTable();
            }
            pivots++;
        } catch {
            pivotErrors++;
        }
    }
    return { imported: payments.length, added, pivots, pivotErrors, pivotsWithoutHeaders, formulaErrors };
}
