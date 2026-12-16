// Kin Desk: one page for the person who runs an ageing parent's care.
// The page holds the case in this tab only. It reads a provider's published record
// through that provider's own action bridge, after the visitor allows the contact, and
// runs its checks in code. The assistant is an extra, not a requirement.
import { ActionBridgeClient } from "./runtime/action-transport.js";
import { runChecks, buildWeekPlan, buildQuestions, receiptHash, human } from "./checks.js";

// The pharmacy this desk asks. Change this one line, and the peer origin in the network
// file and the manifest, before hosting.
export const PHARMACY = {
  label: "Ballygunge Pharmacy counter",
  origin: "https://avradeep-labs.github.io/pharmacy-counter",
  recordAction: "get_prescription_status",
};

const DEMO_CASE = {
  ref: "KD-7F3A",
  name: "Meera Roy",
  age: 71,
  city: "Kolkata",
  phone: "+91 98300 00021",
  conditions: "Type 2 diabetes, hypertension, osteoarthritis (both knees)",
  clinicVisit: "2026-12-17",
};

export class Desk {
  static page = {
    state: {
      case: { ...DEMO_CASE },
      record: null,
      asOf: null,
      findings: [],
      plan: [],
      questions: [],
      contacts: [],
      receipts: [],
      version: 0,
      error: null,
      message: "Read the pharmacy's record to start. Nothing is sent until you allow it.",
      busy: false,
    },

    // Read the pharmacy's record through its bridge, after the visitor allows it.
    async readPharmacy() {
      const state = Desk.page.state;
      if (state.busy) return { ok: false, reason: "A read is already running." };
      const allowed = await Desk.askConsent({
        label: PHARMACY.label,
        origin: PHARMACY.origin,
        purpose: "Read this counter's published prescription record for one case.",
        fields: `Case reference ${state.case.ref}. Nothing else: no name, no phone number, no conditions.`,
      });
      if (!allowed) {
        await Desk.page.addReceipt("declined", `Visitor declined the read from ${PHARMACY.origin}`, PHARMACY.origin);
        Desk.say("Nothing was sent. The checks below stay empty until you allow the read.");
        Desk.render();
        return { ok: false, reason: "The visitor declined the read." };
      }
      state.busy = true;
      Desk.render();
      const client = new ActionBridgeClient(`${PHARMACY.origin}/bridge/action-bridge.html`, PHARMACY.label);
      try {
        await client.connect();
        const catalog = await client.request("catalog");
        if (!Array.isArray(catalog) || !catalog.some((entry) => entry.name === PHARMACY.recordAction)) {
          throw new Error("The counter's bridge does not share its prescription record with this site.");
        }
        const requestId = `kin-${Date.now()}`;
        const result = await client.request("execute", {
          name: PHARMACY.recordAction,
          args: { case_ref: state.case.ref },
          requestId,
          slyData: {},
        });
        if (!result || result.ok === false) {
          throw new Error(result?.reason || "The counter refused the read.");
        }
        Desk.page.applyRecord(result, requestId);
        await Desk.page.addContact({
          origin: PHARMACY.origin,
          what: `Action bridge read: ${PHARMACY.recordAction}`,
          fields: `case_ref ${state.case.ref}`,
          purpose: "Read the published prescription record",
        });
        await Desk.page.addReceipt("read", `Read ${result.dispensed.length} medicines and ${result.labs.length} lab tests from ${PHARMACY.origin}`, PHARMACY.origin);
        Desk.say(`Read the record as of ${human(result.as_of)}. Checks ran in this page, with no model.`);
        return { ok: true };
      } catch (error) {
        const raw = String(error.message || error);
        state.error = /Action bridge unavailable/i.test(raw)
          ? "The pharmacy's site did not answer, so nothing here is checked. Nothing was changed."
          : raw;
        await Desk.page.addReceipt("failed", `Read from ${PHARMACY.origin} failed: ${raw}`, PHARMACY.origin);
        Desk.say(`The read did not complete. ${state.error}`);
        return { ok: false, reason: state.error };
      } finally {
        client.dispose();
        state.busy = false;
        Desk.render();
      }
    },

    // Put the record through the checks and build the week from it.
    applyRecord(result, requestId) {
      const state = Desk.page.state;
      state.record = result;
      state.asOf = result.as_of;
      state.findings = runChecks(result, result.as_of);
      state.plan = buildWeekPlan(state.findings, result, result.as_of);
      state.questions = buildQuestions(state.findings);
      state.version += 1;
      state.error = null;
      Desk.lastRequestId = requestId;
      Desk.render();
    },

    // Add one item to the week plan. Undoable: the item carries a remove button.
    addToWeekPlan(args = {}) {
      const state = Desk.page.state;
      const title = String(args.title || "").trim();
      const date = String(args.date || "").trim();
      if (!title) return { ok: false, reason: "An item needs a title." };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, reason: "An item needs a date as YYYY-MM-DD." };
      state.plan = [...state.plan, { date, title, detail: String(args.detail || ""), source: "Added by hand", from: "manual" }]
        .sort((a, b) => (a.date < b.date ? -1 : 1));
      state.version += 1;
      void Desk.page.addReceipt("plan", `Added to the week plan: ${title} on ${date}`, "this tab");
      Desk.render();
      return { ok: true, version: state.version, plan: state.plan };
    },

    removeFromWeekPlan(index) {
      const state = Desk.page.state;
      const [gone] = state.plan.splice(Number(index), 1);
      state.version += 1;
      void Desk.page.addReceipt("plan", `Removed from the week plan: ${gone?.title || "item"}`, "this tab");
      Desk.render();
    },

    // Add one question for the clinic.
    addDoctorQuestion(args = {}) {
      const state = Desk.page.state;
      const text = String(args.question || "").trim();
      if (!text) return { ok: false, reason: "A question needs some words." };
      if (state.questions.includes(text)) return { ok: false, reason: "That question is already on the list." };
      state.questions = [...state.questions, text];
      state.version += 1;
      void Desk.page.addReceipt("question", `Added a question for the clinic: ${text}`, "this tab");
      Desk.render();
      return { ok: true, version: state.version, questions: state.questions };
    },

    removeQuestion(index) {
      const state = Desk.page.state;
      const [gone] = state.questions.splice(Number(index), 1);
      state.version += 1;
      void Desk.page.addReceipt("question", `Removed a question: ${gone || "item"}`, "this tab");
      Desk.render();
    },

    // What the assistant may see: no name, no phone, no age, no conditions.
    getState() {
      const state = Desk.page.state;
      return {
        version: state.version,
        case_ref: state.case.ref,
        record_read: Boolean(state.record),
        as_of: state.asOf,
        clinic_visit: state.case.clinicVisit,
        medicines: (state.record?.dispensed || []).map((m) => ({
          name: m.name,
          strength: m.strength,
          molecule: m.molecule,
          directions: m.directions,
          next_refill: m.next_refill,
          in_stock: m.in_stock,
        })),
        findings: state.findings.map((f) => ({ severity: f.severity, title: f.title, detail: f.detail, source: f.source })),
        week_plan: state.plan,
        questions: state.questions,
        pharmacy: { name: PHARMACY.label, site: `${PHARMACY.origin}/` },
        held_back_in_this_tab: ["name", "phone", "age", "city", "conditions"],
      };
    },

    async addContact(contact) {
      const state = Desk.page.state;
      state.contacts = [...state.contacts, { at: new Date().toISOString(), ...contact }];
      Desk.render();
    },

    async addReceipt(kind, detail, origin) {
      const state = Desk.page.state;
      const previous = state.receipts.at(-1)?.hash || "";
      const entry = { n: state.receipts.length + 1, at: new Date().toISOString(), kind, detail, origin };
      const hash = await receiptHash(previous, entry);
      state.receipts = [...state.receipts, { ...entry, previous, hash }];
      Desk.render();
    },

    // Recompute the chain from the receipts as they are now.
    async verifyChain() {
      let previous = "";
      for (const receipt of Desk.page.state.receipts) {
        const { previous: storedPrevious, hash, ...entry } = receipt;
        const expected = await receiptHash(previous, entry);
        if (storedPrevious !== previous || expected !== hash) {
          return { ok: false, at: receipt.n, reason: `Receipt ${receipt.n} does not match the chain.` };
        }
        previous = hash;
      }
      return { ok: true, count: Desk.page.state.receipts.length };
    },
  };

  // The page's consent card. Resolves true when the visitor allows this one contact.
  static askConsent({ label, origin, purpose, fields }) {
    const dialog = document.querySelector("#consent");
    if (!dialog) return Promise.resolve(false);
    document.querySelector("#consent-origin").textContent = origin;
    document.querySelector("#consent-label").textContent = label;
    document.querySelector("#consent-purpose").textContent = purpose;
    document.querySelector("#consent-fields").textContent = fields;
    dialog.showModal();
    return new Promise((resolve) => {
      const done = (value) => {
        dialog.close();
        resolve(value);
      };
      document.querySelector("#consent-allow").onclick = () => done(true);
      document.querySelector("#consent-skip").onclick = () => done(false);
      dialog.oncancel = (event) => {
        event.preventDefault();
        done(false);
      };
    });
  }

  static say(text) {
    Desk.page.state.message = text;
    const line = document.querySelector("#status");
    if (line) line.textContent = text;
  }

  static start() {
    const intake = document.querySelector("#intake");
    intake?.addEventListener("submit", (event) => {
      event.preventDefault();
      const state = Desk.page.state;
      state.case = {
        ...state.case,
        name: document.querySelector("#in-name").value.trim() || state.case.name,
        age: Number(document.querySelector("#in-age").value) || state.case.age,
        city: document.querySelector("#in-city").value.trim() || state.case.city,
        phone: document.querySelector("#in-phone").value.trim() || state.case.phone,
        conditions: document.querySelector("#in-conditions").value.trim() || state.case.conditions,
        clinicVisit: document.querySelector("#in-visit").value || state.case.clinicVisit,
      };
      state.version += 1;
      void Desk.page.addReceipt("intake", "Case details updated in this tab. Nothing was sent.", "this tab");
      Desk.say("Saved in this tab. These details are never sent anywhere.");
      Desk.render();
    });

    document.querySelector("#read-pharmacy")?.addEventListener("click", () => void Desk.page.readPharmacy());

    document.querySelector("#plan-add")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const title = document.querySelector("#plan-title");
      const date = document.querySelector("#plan-date");
      const result = Desk.page.addToWeekPlan({ title: title.value, date: date.value });
      if (!result.ok) Desk.say(result.reason);
      else {
        title.value = "";
        Desk.say("Added to the week plan.");
      }
    });

    document.querySelector("#question-add")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const input = document.querySelector("#question-text");
      const result = Desk.page.addDoctorQuestion({ question: input.value });
      if (!result.ok) Desk.say(result.reason);
      else {
        input.value = "";
        Desk.say("Added to the clinic questions.");
      }
    });

    document.querySelector("#verify-chain")?.addEventListener("click", async () => {
      const result = await Desk.page.verifyChain();
      document.querySelector("#chain-status").textContent = result.ok
        ? `Chain verified: ${result.count} receipts, each hashed with the one before it.`
        : `Chain broken: ${result.reason}`;
    });

    Desk.render();
  }

  static render() {
    const state = Desk.page.state;
    const set = (id, text) => {
      const node = document.querySelector(id);
      if (node) node.textContent = text;
    };

    set("#case-name", state.case.name);
    set("#case-line", `${state.case.age} · ${state.case.city}`);
    set("#case-phone", state.case.phone);
    set("#case-conditions", state.case.conditions);
    set("#case-ref", state.case.ref);
    set("#case-visit", human(state.case.clinicVisit));
    set("#asof", state.asOf ? human(state.asOf) : "not read yet");
    set("#pharmacy-state", state.record ? `Record read · as of ${human(state.asOf)}` : "Not read yet");

    const pharmacyLink = document.querySelector("#pharmacy-link");
    if (pharmacyLink) pharmacyLink.href = `${PHARMACY.origin}/`;

    const readButton = document.querySelector("#read-pharmacy");
    if (readButton) {
      readButton.disabled = state.busy;
      readButton.textContent = state.record ? "Read the record again" : "Read the pharmacy's record";
    }

    const checks = document.querySelector("#checks");
    if (checks) {
      checks.innerHTML = state.record
        ? state.findings.length
          ? state.findings.map((f) => findingHtml(f)).join("")
          : '<p class="empty">No findings. Every medicine has supply past its refill date and no test is overdue.</p>'
        : '<p class="empty">No record read yet. Allow the read above and the checks run here, in this page, with no model.</p>';
    }

    const plan = document.querySelector("#plan");
    if (plan) {
      plan.innerHTML = state.plan.length
        ? state.plan
            .map(
              (item, index) => `<li>
          <span class="when">${human(item.date)}</span>
          <span class="what"><strong>${escapeHtml(item.title)}</strong>${item.detail ? `<span class="sub">${escapeHtml(item.detail)}</span>` : ""}</span>
          <button class="link" data-plan-remove="${index}" aria-label="Remove ${escapeHtml(item.title)}">Remove</button>
        </li>`,
            )
            .join("")
        : '<li class="empty">Nothing yet. The plan is built from the record, not from a model.</li>';
      for (const button of plan.querySelectorAll("[data-plan-remove]")) {
        button.onclick = () => Desk.page.removeFromWeekPlan(button.dataset.planRemove);
      }
    }

    const questions = document.querySelector("#questions");
    if (questions) {
      questions.innerHTML = state.questions.length
        ? state.questions
            .map(
              (q, index) => `<li><span class="qtext">${escapeHtml(q)}</span><button class="link" data-question-remove="${index}" aria-label="Remove this question">Remove</button></li>`,
            )
            .join("")
        : '<li class="empty">No questions yet. Each finding that needs a decision adds one.</li>';
      for (const button of questions.querySelectorAll("[data-question-remove]")) {
        button.onclick = () => Desk.page.removeQuestion(button.dataset.questionRemove);
      }
    }

    const contacts = document.querySelector("#contacts");
    if (contacts) {
      contacts.innerHTML = state.contacts.length
        ? state.contacts
            .map(
              (c) => `<tr>
          <td>${new Date(c.at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</td>
          <td><strong>${escapeHtml(c.origin)}</strong><span class="sub">${escapeHtml(c.what)}</span></td>
          <td>${escapeHtml(c.fields)}<span class="sub">${escapeHtml(c.purpose)}</span></td>
        </tr>`,
            )
            .join("")
        : '<tr><td colspan="3" class="empty">Nothing has left this tab. No provider site has been contacted.</td></tr>';
    }

    const receipts = document.querySelector("#receipts");
    if (receipts) {
      receipts.innerHTML = state.receipts.length
        ? state.receipts
            .map(
              (r) => `<li>
          <span class="n">${r.n}</span>
          <span class="what"><strong>${escapeHtml(r.detail)}</strong><span class="sub">${escapeHtml(r.origin)} · ${r.hash.slice(0, 12)}…</span></span>
        </li>`,
            )
            .join("")
        : '<li class="empty">No receipts yet.</li>';
    }

    set("#status", state.error ? `Last problem: ${state.error}` : state.message);
  }
}

function findingHtml(f) {
  return `<article class="finding ${f.severity}">
    <p class="tag">${f.severity === "act" ? "Act now" : f.severity === "ask" ? "Ask the doctor" : "Worth knowing"}</p>
    <h3>${escapeHtml(f.title)}</h3>
    <p>${escapeHtml(f.detail)}</p>
    <p class="source">${escapeHtml(f.source)}</p>
  </article>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

if (typeof document !== "undefined") void Desk.start();
