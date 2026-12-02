const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = fs.readFileSync(path.join(__dirname, "../../main/onlyoffice/payments.js"), "utf8");
const headers = "Date transaction;payEvt;payEvtMontant;mail;field1;field2;montant;ID transaction";
const csv = (...ids) => [headers, ...ids.map(id => '2026-11-20;Inscription;Tarif;a@example.org;"A; B";;1200;' + id)]
    .join("\r\n");

function worksheet() {
    const cells = new Map();
    return {
        SetColumnWidth() {},
        GetUsedRange() {
            return { GetRowsCount: () => Math.max(1, ...[...cells.keys()].map(key => Number(key.match(/\d+$/)[0]))) };
        },
        GetRange(address) {
            const [first, last = first] = address.split(":");
            const parse = cell => {
                const [, letters, row] = /^([A-Z]+)([0-9]+)$/.exec(cell);
                return [[...letters].reduce((col, letter) => col * 26 + letter.charCodeAt(0) - 64, 0), Number(row)];
            };
            const [column, firstRow] = parse(first);
            const [lastColumn, lastRow] = parse(last);
            const letters = col => col <= 26 ? String.fromCharCode(64 + col)
                : letters(Math.floor((col - 1) / 26)) + letters((col - 1) % 26 + 1);
            const keys = Array.from({ length: lastRow - firstRow + 1 }, (_, row) =>
                Array.from({ length: lastColumn - column + 1 }, (_, col) =>
                    letters(column + col) + (firstRow + row)));
            return {
                address,
                SetNumberFormat() {},
                GetValidation: () => ({ Add() {}, SetInCellDropdown() {} }),
                GetValue() {
                    const values = keys.map(row => row.map(key => {
                        const value = cells.get(key) ?? "";
                        return typeof value === "string" && value.startsWith("=") ? 12 : value;
                    }));
                    return first === last ? values[0][0] : values;
                },
                SetValue(data) {
                    keys.forEach((row, r) => row.forEach((key, c) => {
                        const value = Array.isArray(data) ? data[r][c] : data;
                        cells.set(key, value);
                    }));
                    return true;
                },
                GetFormula() {
                    return cells.get(first) ?? "";
                },
                Copy(destination) {
                    const offset = parse(destination.address)[1] - firstRow;
                    destination.SetValue(cells.get(first).replace(/G(\d+)/g,
                        (_, row) => "G" + (Number(row) + offset)));
                }
            };
        }
    };
}

test("refresh keeps checks by ID through reordering, removal and return", () => {
    const sheets = new Map();
    const Api = {
        GetSheet: name => sheets.get(name),
        GetAllPivotTables: () => [],
        AddSheet(name) {
            const sheet = worksheet();
            sheets.set(name, sheet);
            return sheet;
        }
    };
    const context = vm.createContext({ Api, Asc: { scope: {} } });
    const { readPayments, paymentHeaders } = vm.runInContext(script + "\n({readPayments, paymentHeaders})", context);
    const sync = (source, ...ids) => {
        context.Asc.scope.paymentExport = { source, headers: paymentHeaders, payments: readPayments(csv(...ids)) };
        return vm.runInContext("updateWorkbook()", context);
    };
    const source = "https://pay.example.org/api/payment-exports/1/payments.csv";
    assert.equal(sync(source).pivots, 0);
    const firstImport = sync(source, "0001", "1234567890123456789");
    assert.equal(firstImport.added, 2);
    assert.equal(firstImport.pivots, 0);
    assert.deepEqual([...sheets.keys()], ["Paiements esup-pay"]);
    const payments = sheets.get("Paiements esup-pay");
    assert.equal(payments.GetRange("I1").GetValue(), "");
    assert.equal(vm.runInContext("readWorkbookSource().source", context), source);
    payments.GetRange("I1").SetValue("Vérifié");
    payments.GetRange("I2").SetValue("☑");
    payments.GetRange("J1").SetValue("Catégorie");
    payments.GetRange("K1").SetValue("Commentaire");
    payments.GetRange("K2").SetValue("Pointé");
    payments.GetRange("L1").SetValue("Euros");
    payments.GetRange("L2").SetValue("=G2/100");
    payments.GetRange("L3").SetValue("=G3/100");

    const refreshes = [];
    let address = "$A$1:$H$3";
    let observedAmount;
    let customAddress = "$A$1:$L$3";
    let customRefreshes = 0;
    Api.GetAllPivotTables = () => [{
        GetSource: () => ({
            GetWorksheet: () => ({ GetName: () => "Paiements esup-pay" }),
            GetAddress: () => address
        }),
        SetSource: range => {
            address = range.address;
            refreshes.push(address);
            observedAmount = payments.GetRange("G4").GetValue();
        },
        RefreshTable: () => refreshes.push(address)
    }, {
        GetSource: () => ({
            GetWorksheet: () => ({ GetName: () => "Paiements esup-pay" }),
            GetAddress: () => customAddress
        }),
        SetSource: range => { customAddress = range.address; },
        RefreshTable: () => { customRefreshes++; }
    }, {
        GetSource: () => ({ GetWorksheet: () => ({ GetName: () => "Autre source" }) }),
        RefreshTable: () => assert.fail("Unrelated pivot must not be refreshed")
    }];
    const updated = sync(source, "1234567890123456789", "0003", "0001");
    assert.equal(updated.added, 1);
    assert.equal(updated.pivots, 2);
    assert.equal(customAddress, "A1:L4");
    assert.equal(payments.GetRange("I1").GetValue(), "Vérifié");
    assert.equal(payments.GetRange("I4").GetValue(), "");
    assert.equal(payments.GetRange("L4").GetFormula(), "=G4/100");
    assert.equal(updated.formulaErrors, 0);
    assert.equal(updated.pivotErrors, 0);
    assert.equal(observedAmount, 1200);
    assert.deepEqual(refreshes, ["A1:H4"]);
    payments.GetRange("J1").SetValue("");
    const incompletePivotSource = sync(source, "1234567890123456789", "0003", "0001");
    assert.equal(incompletePivotSource.pivots, 1);
    assert.equal(incompletePivotSource.pivotsWithoutHeaders, 1);
    assert.equal(customRefreshes, 0);
    payments.GetRange("J1").SetValue("Catégorie");
    assert.equal(sync(source, "1234567890123456789", "0003", "0001").pivots, 2);
    assert.equal(customRefreshes, 1);
    assert.deepEqual(refreshes, ["A1:H4", "A1:H4", "A1:H4"]);
    assert.equal(payments.GetRange("H2").GetValue(), "0001");
    assert.equal(payments.GetRange("K2").GetValue(), "Pointé");
    assert.equal(payments.GetRange("L2").GetFormula(), "=G2/100");
    assert.equal(payments.GetRange("I2").GetValue(), "☑");

    assert.equal(sync(source).imported, 0);
    assert.equal(refreshes.at(-1), "A1:H4");
    assert.equal(payments.GetRange("G2").GetValue(), "");
    assert.equal(payments.GetRange("H4").GetValue(), "0003");
    assert.equal(payments.GetRange("K2").GetValue(), "Pointé");
    assert.equal(sync(source, "0001").added, 0);
    assert.equal(payments.GetRange("G2").GetValue(), 1200);
    assert.equal(payments.GetRange("K2").GetValue(), "Pointé");
    assert.ok(sync(source.replace("/1/", "/2/"), "0001").error);
    payments.GetRange("L5").SetValue("saisie manuelle");
    assert.equal(sync(source, "0001", "0004", "0005").added, 2);
    assert.equal(payments.GetRange("L5").GetValue(), "saisie manuelle");
    assert.equal(payments.GetRange("L6").GetFormula(), "=G6/100");
    assert.equal(payments.GetRange("I2").GetValue(), "☑");
    assert.deepEqual([...sheets.keys()], ["Paiements esup-pay"]);
});

test("CSV parser validates the format before the workbook is touched", () => {
    const readPayments = vm.runInNewContext(script + "\nreadPayments");
    const [payment] = readPayments("\uFEFF" + csv("0001").replace('"A; B"', '"Équipe; ""A""\nParis"'));
    assert.equal(payment[4], 'Équipe; "A"\nParis');
    assert.equal(payment[6], 1200);
    assert.equal(payment[7], "0001");
    assert.throws(() => readPayments(csv("1", "1")), /double/);
    assert.throws(() => readPayments(csv("1").replace('"A; B"', '=1+2')), /non protégée/);
    assert.throws(() => readPayments(csv("1").replace('"A; B"', '"incomplet')), /milieu/);
});

test("opening the plugin refreshes the global export linked to the workbook with its saved token", async () => {
    const plugin = fs.readFileSync(path.join(__dirname, "../../main/onlyoffice/plugin.js"), "utf8");
    const source = "https://pay.example.org/api/payment-exports/all/payments.csv";
    const token = "a".repeat(43);
    const id = "12345678-1234-1234-1234-123456789abc";
    const storage = new Map([["esup-pay:onlyoffice:bearer:" + id + ":" + source, token]]);
    const elements = new Map();
    const requests = [];
    let workbookUpdate;
    const Asc = { plugin: {
        callCommand(command, close, recalculate, callback) {
            if (command.name === "readWorkbookSource") {
                callback({ source, id });
            } else {
                workbookUpdate = Asc.scope.paymentExport;
                callback({ imported: 1, added: 0, pivots: 1, pivotErrors: 0 });
            }
        }
    } };
    vm.runInNewContext(script + "\n" + plugin, {
        Asc, URL, navigator: {},
        localStorage: { getItem: key => storage.get(key) },
        document: {
            getElementById(id) {
                if (!elements.has(id)) elements.set(id, { value: "", addEventListener() {} });
                return elements.get(id);
            }
        },
        async fetch(url, options) {
            requests.push([url, options.headers.Authorization]);
            return { ok: true, headers: { get: () => "text/csv" }, text: async () => csv("0001") };
        }
    });

    await Asc.plugin.init();
    await Asc.plugin.init();
    assert.deepEqual(requests, [[source, "Bearer " + token]]);
    assert.equal(workbookUpdate.source, source);
    assert.equal(workbookUpdate.payments[0][7], "0001");
    assert.ok(!JSON.stringify(workbookUpdate).includes(token));
    assert.equal(elements.get("export-token").value, "");
    assert.match(elements.get("status").textContent, /1 TCD actualisé/);
});
