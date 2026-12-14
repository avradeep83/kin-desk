// The checks Kin Desk runs in code, with no model involved.
// Every finding names the record it came from. Nothing here decides anything medical:
// each finding becomes a question for the doctor or the counter.

export function day(value) {
  const [y, m, d] = String(value).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDays(value, count) {
  return new Date(day(value) + count * 86400000).toISOString().slice(0, 10);
}

export function daysBetween(from, to) {
  return Math.round((day(to) - day(from)) / 86400000);
}

export function human(value) {
  const [y, m, d] = String(value).split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d} ${months[m - 1]} ${y}`;
}

export function runChecks(record, asOf) {
  const findings = [];
  const dispensed = Array.isArray(record?.dispensed) ? record.dispensed : [];

  const byMolecule = new Map();
  for (const item of dispensed) {
    const key = String(item.molecule || "").trim().toLowerCase();
    if (!key) continue;
    byMolecule.set(key, [...(byMolecule.get(key) || []), item]);
  }
  for (const [molecule, items] of byMolecule) {
    if (items.length < 2) continue;
    const names = items.map((i) => `${i.name} ${i.strength} (${i.prescriber})`).join(" and ");
    findings.push({
      kind: "duplicate_molecule",
      severity: "ask",
      title: `Two ${molecule} products are on the list`,
      detail: `${names} are the same medicine. They came from different prescribers, and neither record mentions the other.`,
      question: `Of ${items.map((i) => i.name).join(" and ")}, which one should she take, and how often?`,
      source: "Pharmacy record, dispensed list",
    });
  }

  for (const item of dispensed) {
    if (!item.last_filled || !item.days_supply || !item.next_refill) continue;
    const runsOut = addDays(item.last_filled, Number(item.days_supply));
    const gap = daysBetween(runsOut, item.next_refill);
    if (gap > 0) {
      findings.push({
        kind: "supply_gap",
        severity: "act",
        title: `${item.name} runs out ${gap} day${gap === 1 ? "" : "s"} before its refill`,
        detail: `${Number(item.days_supply)} days from ${human(item.last_filled)} ends on ${human(runsOut)}, but the refill is dated ${human(item.next_refill)}.`,
        question: `Can the ${item.name} refill be moved to ${human(runsOut)} or earlier?`,
        source: "Pharmacy record, dispensed list",
      });
    } else if (daysBetween(asOf, item.next_refill) <= 7 && daysBetween(asOf, item.next_refill) >= 0) {
      findings.push({
        kind: "refill_soon",
        severity: "note",
        title: `${item.name} is due for refill on ${human(item.next_refill)}`,
        detail: `The last fill covered ${Number(item.days_supply)} days from ${human(item.last_filled)}.`,
        question: null,
        source: "Pharmacy record, dispensed list",
      });
    }
    if (item.in_stock === false) {
      findings.push({
        kind: "out_of_stock",
        severity: "note",
        title: `${item.name} is out of stock at this counter`,
        detail: "The counter's own note gives the date it expects stock.",
        question: `Should we collect ${item.name} from another counter, or wait?`,
        source: "Pharmacy record, stock flag",
      });
    }
  }

  for (const lab of Array.isArray(record?.labs) ? record.labs : []) {
    if (!lab.last_done || !lab.repeat_days) continue;
    const due = addDays(lab.last_done, Number(lab.repeat_days));
    const overdue = daysBetween(due, asOf);
    if (overdue > 0) {
      findings.push({
        kind: "lab_overdue",
        severity: "act",
        title: `${lab.test} was due on ${human(due)}`,
        detail: `Last done ${human(lab.last_done)} at ${lab.lab || "the lab"}, repeated every ${Number(lab.repeat_days)} days. That is ${overdue} day${overdue === 1 ? "" : "s"} ago.`,
        question: `Should the ${lab.test} be repeated before the clinic visit, or after it?`,
        source: "Pharmacy record, lab tests on file",
      });
    }
  }

  const order = { act: 0, ask: 1, note: 2 };
  return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}

export function buildWeekPlan(findings, record, asOf) {
  const items = [];
  for (const finding of findings) {
    if (finding.kind === "lab_overdue") {
      items.push({ date: asOf, title: finding.title, detail: "Book the test before the clinic visit.", source: finding.source, from: finding.kind });
    }
    if (finding.kind === "supply_gap") {
      const medicine = (record.dispensed || []).find((m) => finding.title.startsWith(m.name));
      if (medicine) {
        items.push({ date: addDays(medicine.last_filled, Number(medicine.days_supply)), title: `${medicine.name} runs out`, detail: "Ask for the refill on or before this date.", source: finding.source, from: finding.kind });
      }
    }
    if (finding.kind === "refill_soon") {
      const medicine = (record.dispensed || []).find((m) => finding.title.startsWith(m.name));
      if (medicine) {
        items.push({ date: medicine.next_refill, title: `Collect ${medicine.name}`, detail: "Refill due.", source: finding.source, from: finding.kind });
      }
    }
  }
  return items.sort((a, b) => day(a.date) - day(b.date));
}

export function buildQuestions(findings) {
  return findings.filter((f) => f.question).map((f) => f.question);
}

export async function receiptHash(previous, entry) {
  const bytes = new TextEncoder().encode(JSON.stringify({ previous, entry }));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
