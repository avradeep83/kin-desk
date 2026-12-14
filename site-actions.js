// Kin Desk's own actions, offered to the page's assistant as website_<name>.
// They wrap the same functions the page's buttons use, so the rules live in one place.
// The assistant never gets the patient's name, phone, age, city or conditions: get_case
// leaves them out, because the page never hands them over.
import { Desk } from "./app.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.readCaseAction());
    actions.register(SiteActions.addToWeekPlanAction());
    actions.register(SiteActions.addQuestionAction());
  }

  static readCaseAction() {
    return {
      name: "get_case",
      description:
        "Read this page's case: the case reference, whether the pharmacy's record has been read and as of when, the medicines with their strengths and next refill dates, the findings the page's own code produced, the week plan and the clinic questions. Call it before answering anything about the medicines, the refills or the week, and again in each turn that needs it, because the visitor can change the page too. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => Desk.page.getState(),
    };
  }

  static addToWeekPlanAction() {
    return {
      name: "add_to_week_plan",
      description:
        "Call it only when the visitor asks to add something to the week plan. Add one item with a date and a short title. The visitor can remove it on the page. Returns the plan, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["title", "date"],
        properties: {
          title: { type: "string", minLength: 1, maxLength: 80, description: "What to do, in a few words." },
          date: { type: "string", description: "The day it is due, as YYYY-MM-DD." },
          detail: { type: "string", maxLength: 200, description: "Optional one-line detail." },
        },
      },
      execute: (args) => Desk.page.addToWeekPlan(args),
    };
  }

  static addQuestionAction() {
    return {
      name: "add_doctor_question",
      description:
        "Call it only when the visitor asks to add a question for the clinic, or agrees to one you suggest. Adds one question to the list the page prints for the visit. The visitor can remove it. Returns the questions, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["question"],
        properties: {
          question: { type: "string", minLength: 1, maxLength: 160, description: "The question, in the visitor's words." },
        },
      },
      execute: (args) => Desk.page.addDoctorQuestion(args),
    };
  }
}

export const registerActions = SiteActions.registerActions;
