import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { fields, newCase } from "../model.ts";
import { makeWorkbook } from "../services/transfer.ts";

test("Excel opens with one clinician-facing row per CXR and keeps technical observations", async () => {
  const record = newCase();
  record.id = "TEST01";
  const visit = record.visits[0];
  visit.quality = true;
  visit.standing = true;
  visit.reviewed = true;
  visit.observations = Object.fromEntries(
    fields.map((field) => [field.id, { value: 0, status: "absent" }]),
  );
  visit.observations["cavities.RS"] = { value: 2, status: "present" };

  const buffer = await makeWorkbook([record]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), [
    "Summary",
    "Observations",
    "Instructions",
  ]);
  const summary = workbook.getWorksheet("Summary")!;
  assert.equal(summary.rowCount, 2);
  assert.equal(summary.getRow(2).getCell(1).value, "TEST01");
  assert.equal(summary.getRow(2).getCell(4).value, 2);
  assert.match(String(summary.getRow(2).getCell(5).value), /Cavities: Right upper lung zone/);
  assert.equal(summary.getRow(2).getCell(6).value, 0);
  assert.equal(
    workbook.getWorksheet("Observations")!.rowCount,
    fields.length + 1,
  );

  const template = new ExcelJS.Workbook();
  await template.xlsx.load(await makeWorkbook([record], true));
  assert.ok(template.getWorksheet("Field rules"));
});
