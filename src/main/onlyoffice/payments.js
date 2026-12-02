"use strict";

const paymentHeaders = ["Date transaction", "payEvt", "payEvtMontant", "mail",
    "field1", "field2", "montant", "ID transaction"];

function readPayments(csv) {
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
        } else if (character === ";" || character === "\n" || character === "\r") {
            row.push(value);
            value = "";
            closedQuote = false;
            if (character !== ";") {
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

// ONLYOFFICE sérialise les commandes et les exécute dans le contexte du classeur.
function readWorkbookSource() {
    const paid = Api.GetSheet("Paiements esup-pay");
    if (paid?.GetRange("AD1").GetValue() !== "Connexion esup-pay") return null;
    return { source: paid.GetRange("AE2").GetValue(), id: paid.GetRange("AE3").GetValue() };
}

function updateWorkbook() {
    const { source, workbookId, headers, payments } = Asc.scope.paymentExport;
    let paid = Api.GetSheet("Paiements esup-pay");
    if (paid && (paid.GetRange("AD1").GetValue() !== "Connexion esup-pay"
        || paid.GetRange("AE2").GetValue() !== source)) {
        return { error: "La feuille Paiements esup-pay est déjà utilisée ou liée à une autre source." };
    }

    // Garder les annotations et les formules utilisateur à la même adresse que leur ID.
    const usedRows = paid ? paid.GetUsedRange().GetRowsCount() : 1;
    const existing = usedRows > 1 ? paid.GetRange("H2:H" + usedRows).GetValue() : [];
    const slots = (Array.isArray(existing) ? existing.flat() : [existing]).map(id => id ?? "");
    while (slots.length && slots[slots.length - 1] === "") slots.pop();
    const pending = new Map(payments.map(payment => [payment[7], payment]));
    const seen = new Set();
    const data = [];
    for (const id of slots) {
        if (id !== "" && (typeof id !== "string" || seen.has(id))) {
            return { error: "La feuille Paiements contient un ID en double ou enregistré comme nombre." };
        }
        seen.add(id);
        // Une ligne absente garde son ID et ses annotations, avec un montant vide.
        data.push(pending.get(id) || ["", "", "", "", "", "", "", id]);
        pending.delete(id);
    }
    const added = pending.size;
    for (const payment of pending.values()) data.push(payment);
    const lastRow = data.length + 1;
    if (lastRow > 1048576) return { error: "La feuille Paiements a atteint la capacité maximale du classeur." };

    const savedId = paid?.GetRange("AE3").GetValue();
    if (!paid) {
        paid = Api.AddSheet("Paiements esup-pay");
        if (paid.GetRange("AD1:AE3").SetValue([
            ["Connexion esup-pay", ""],
            ["URL d’export", source],
            ["Identifiant du classeur", workbookId || ""]
        ]) === false) {
            return { error: "ONLYOFFICE a refusé l’enregistrement de la connexion du classeur." };
        }
    } else if (workbookId && workbookId !== savedId && paid.GetRange("AE3").SetValue(workbookId) === false) {
        return { error: "ONLYOFFICE a refusé l’enregistrement de l’identifiant du classeur." };
    }
    paid.GetRange("A1:H1").SetValue([headers]);
    if (data.length) {
        paid.GetRange("A2:F" + lastRow).SetNumberFormat("@");
        paid.GetRange("G2:G" + lastRow).SetNumberFormat("0");
        paid.GetRange("H2:H" + lastRow).SetNumberFormat("@");
        if (paid.GetRange("A2:H" + lastRow).SetValue(data) === false) {
            return { error: "ONLYOFFICE a refusé l’écriture des paiements. Vérifiez les droits d’édition." };
        }
    }
    let formulaErrors = 0;
    if (added && slots.length) {
        const previousRow = slots.length + 1;
        const columns = [..."IJKLMNOPQRSTUVWXYZ", "AA", "AB", "AC"];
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
            if (!current || current.GetWorksheet().GetName() !== "Paiements esup-pay") continue;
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
            const data = /^A1:([H-Z]|[A-Z]{2,3})(\d+)$/i.exec(address);
            if (data && Number(data[2]) !== pivotLastRow) {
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
