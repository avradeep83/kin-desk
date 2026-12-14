// Checks for Kin Desk's own logic. No browser and no model: these are the rules the page
// runs on the record it reads, plus the boundary around the case's private fields.
import test from "node:test";
import assert from "node:assert/strict";
import { runChecks, buildWeekPlan, buildQuestions, receiptHash, addDays, daysBetween, human } from "../checks.js";

const RECORD = {
  as_of: "2026-12-14",
  case_ref: "KD-7F3A",
  dispensed: [
    { name: "Dolo 650", molecule: "paracetamol", strength: "650 mg", prescriber: "Dr A. Banerjee", last_filled: "2026-12-06", days_supply: 15, next_refill: "2026-12-21", in_stock: true },
    { name: "Crocin Advance", molecule: "paracetamol", strength: "500 mg", prescriber: "Dr S. Gupta (walk-in)", last_filled: "2026-12-09", days_supply: 10, next_refill: "2026-12-19", in_stock: true },
    { name: "Telma 40", molecule: "telmisartan", strength: "40 mg", prescriber: "Dr A. Banerjee", last_filled: "2026-11-30", days_supply: 30, next_refill: "2027-01-04", in_stock: true },
    { name: "Shelcal 500", molecule: "calcium carbonate", strength: "500 mg", prescriber: "Dr A. Banerjee", last_filled: "2026-12-01", days_supply: 30, next_refill: "2026-12-31", in_stock: false },
  ],
  labs: [{ test: "HbA1c", last_done: "2026-09-14", repeat_days: 90, lab: "Salt Lake Diagnostics" }],
};

test("date helpers cross a month and a year", () => {
  assert.equal(addDays("2026-12-21", 11), "2027-01-01");
  assert.equal(addDays("2026-11-30", 30), "2026-12-30");
  assert.equal(daysBetween("2026-12-30", "2027-01-04"), 5);
  assert.equal(human("2027-01-04"), "4 Jan 2027");
});

test("two products with the same molecule are one finding, asking the doctor", () => {
  const findings = runChecks(RECORD, RECORD.as_of);
  const duplicates = findings.filter((f) => f.kind === "duplicate_molecule");
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].severity, "ask");
  assert.match(duplicates[0].title, /paracetamol/);
  assert.match(duplicates[0].question, /Dolo 650 and Crocin Advance/);
});

test("a medicine that runs out before its refill is an act-now finding", () => {
  const findings = runChecks(RECORD, RECORD.as_of);
  const gap = findings.find((f) => f.kind === "supply_gap");
  assert.ok(gap, "expected a supply gap for Telma 40");
  assert.equal(gap.severity, "act");
  assert.match(gap.title, /Telma 40 runs out 5 days/);
  assert.match(gap.detail, /30 Nov 2026 ends on 30 Dec 2026/);
});

test("an overdue test is found from its own repeat interval", () => {
  const findings = runChecks(RECORD, RECORD.as_of);
  const lab = findings.find((f) => f.kind === "lab_overdue");
  assert.ok(lab, "expected HbA1c to be overdue");
  assert.match(lab.title, /HbA1c was due on 13 Dec 2026/);
});

test("act-now findings come before questions, and questions before notes", () => {
  const findings = runChecks(RECORD, RECORD.as_of);
  const order = { act: 0, ask: 1, note: 2 };
  const ranks = findings.map((f) => order[f.severity]);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
});

test("every finding names the record it came from", () => {
  for (const finding of runChecks(RECORD, RECORD.as_of)) {
    assert.match(finding.source, /^Pharmacy record/);
  }
});

test("a record with no problems produces no findings", () => {
  const clean = {
    dispensed: [{ name: "Metformin SR", molecule: "metformin", strength: "500 mg", last_filled: "2026-12-02", days_supply: 30, next_refill: "2027-01-01", in_stock: true }],
    labs: [{ test: "HbA1c", last_done: "2026-12-01", repeat_days: 90 }],
  };
  assert.deepEqual(runChecks(clean, "2026-12-14"), []);
});

test("the week plan is dated and in order", () => {
  const findings = runChecks(RECORD, RECORD.as_of);
  const plan = buildWeekPlan(findings, RECORD, RECORD.as_of);
  assert.ok(plan.length >= 3);
  const dates = plan.map((item) => item.date);
  assert.deepEqual(dates, [...dates].sort());
  assert.ok(plan.some((item) => item.title === "Telma 40 runs out" && item.date === "2026-12-30"));
});

test("the clinic questions are the findings that need a decision", () => {
  const questions = buildQuestions(runChecks(RECORD, RECORD.as_of));
  assert.equal(questions.length, 4);
  assert.ok(questions.every((q) => q.endsWith("?")));
});

test("the receipt chain verifies, and a changed receipt breaks it", async () => {
  const entries = [
    { n: 1, at: "2026-12-14T11:00:00Z", kind: "read", detail: "Read the record", origin: "http://localhost:8081" },
    { n: 2, at: "2026-12-14T11:00:01Z", kind: "plan", detail: "Added an item", origin: "this tab" },
  ];
  let previous = "";
  const chain = [];
  for (const entry of entries) {
    const hash = await receiptHash(previous, entry);
    chain.push({ ...entry, previous, hash });
    previous = hash;
  }
  let check = "";
  for (const receipt of chain) {
    const { previous: stored, hash, ...entry } = receipt;
    assert.equal(stored, check);
    assert.equal(await receiptHash(check, entry), hash);
    check = hash;
  }
  const tampered = { ...chain[1], detail: "Added two items" };
  const { previous: stored, hash, ...entry } = tampered;
  assert.notEqual(await receiptHash(stored, entry), hash);
});

test("the case's private fields never leave the page", async () => {
  globalThis.document = { querySelector: () => null, querySelectorAll: () => [] };
  const { Desk } = await import("../app.js");
  const state = Desk.page.getState();
  const text = JSON.stringify(state);
  for (const secret of ["Meera", "98300", "Kolkata", "diabetes", "71"]) {
    assert.ok(!text.includes(secret), `getState must not carry ${secret}`);
  }
  assert.ok(state.held_back_in_this_tab.includes("name"));
  assert.equal(state.case_ref, "KD-7F3A");
});

test("a plan item needs a real date", async () => {
  globalThis.document = { querySelector: () => null, querySelectorAll: () => [] };
  const { Desk } = await import("../app.js");
  assert.equal(Desk.page.addToWeekPlan({ title: "Collect the report", date: "17 Dec" }).ok, false);
  assert.equal(Desk.page.addToWeekPlan({ title: "", date: "2026-12-17" }).ok, false);
  const added = Desk.page.addToWeekPlan({ title: "Collect the report", date: "2026-12-16" });
  assert.equal(added.ok, true);
  assert.ok(added.plan.some((item) => item.title === "Collect the report"));
});
