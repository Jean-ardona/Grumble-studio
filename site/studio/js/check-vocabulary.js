// The Check vocabulary: validates the hooks and Acceptance checks the Product Manager
// writes, and turns each check into one plain line for the visitor and the Test report.
// See design.md "Check vocabulary". Plain data in, plain data out: no DOM, so Node tests
// and the browser share it.

/**
 * Validates Acceptance checks and describes them in plain language.
 *
 * validate() never throws for bad input. It returns {ok: true, hooks, checks, lines}, with
 * copies that hold only the known fields, or {ok: false, reason, field}, where field is
 * the path of the first problem, such as "checks[2].steps[0].target".
 */
export class CheckVocabulary {
  static MIN_CHECKS = 3;
  static MAX_CHECKS = 8;
  static MAX_STEPS = 12;
  static MIN_EXPECT = 1;
  static MAX_EXPECT = 6;
  static MAX_HOOKS = 30;
  static MAX_TITLE = 140;
  static MAX_TYPE_TEXT = 200;
  static MAX_TEXT = 200;
  static MAX_TARGET_TEXT = 100;
  static MAX_WAIT_MS = 1000;
  static MAX_COUNT = 1000;

  /** Hook names and check ids: lower case letters, digits and dashes, starting with a letter or digit. */
  static NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

  static ROLES = ["button", "link", "checkbox", "textbox"];
  static KEYS = ["Enter", "Escape", "Tab", "Space"];
  static TARGET_KINDS = ["testid", "role", "label", "text"];

  /** Fields each step type needs, besides "do". Every step type has exactly these. */
  static STEPS = {
    type: ["target", "text"],
    click: ["target"],
    press: ["target", "key"],
    select: ["target", "value"],
    setChecked: ["target", "checked"],
    wait: ["ms"],
    reload: [],
  };

  /** Fields each expectation type needs, besides "is". count takes one of equals or atLeast. */
  static EXPECTS = {
    exists: ["target"],
    absent: ["target"],
    visible: ["target"],
    textContains: ["target", "text"],
    textEquals: ["target", "text"],
    valueEquals: ["target", "value"],
    count: ["target"],
    countChange: ["target", "by"],
    checked: ["target", "checked"],
  };

  /**
   * Validate the hooks and checks together, since a testid target must name a hook.
   *
   * :param hooks: List of hook names the Developer must put on elements as data-testid.
   * :param checks: List of Acceptance checks.
   * :return: {ok: true, hooks, checks, lines} or {ok: false, reason, field}.
   */
  static validate(hooks, checks) {
    try {
      const cleanHooks = CheckVocabulary.validateHooks(hooks);
      const cleanChecks = CheckVocabulary.validateChecks(checks, new Set(cleanHooks));
      return {
        ok: true,
        hooks: cleanHooks,
        checks: cleanChecks,
        lines: cleanChecks.map(CheckVocabulary.describe),
      };
    } catch (error) {
      if (error instanceof Refusal) {
        return { ok: false, reason: error.message, field: error.field };
      }
      throw error;
    }
  }

  static validateHooks(hooks) {
    if (!Array.isArray(hooks)) {
      throw new Refusal("hooks", "hooks must be a list of names, such as [\"task-input\", \"task-item\"].");
    }
    if (hooks.length > CheckVocabulary.MAX_HOOKS) {
      throw new Refusal("hooks", `Use at most ${CheckVocabulary.MAX_HOOKS} hooks; got ${hooks.length}.`);
    }
    const seen = new Set();
    hooks.forEach((hook, i) => {
      const field = `hooks[${i}]`;
      if (typeof hook !== "string" || !CheckVocabulary.NAME.test(hook)) {
        throw new Refusal(field, "A hook name uses lower case letters, digits and dashes, up to 40 characters, such as \"task-item\".");
      }
      if (seen.has(hook)) {
        throw new Refusal(field, `The hook "${hook}" is listed twice.`);
      }
      seen.add(hook);
    });
    return [...hooks];
  }

  static validateChecks(checks, hooks) {
    if (!Array.isArray(checks)) {
      throw new Refusal("checks", "checks must be a list of Acceptance checks.");
    }
    if (checks.length < CheckVocabulary.MIN_CHECKS) {
      throw new Refusal("checks", `Write at least ${CheckVocabulary.MIN_CHECKS} checks; got ${checks.length}.`);
    }
    if (checks.length > CheckVocabulary.MAX_CHECKS) {
      throw new Refusal("checks", `Write at most ${CheckVocabulary.MAX_CHECKS} checks; got ${checks.length}. Keep the ones that matter most.`);
    }
    const ids = new Set();
    return checks.map((check, i) => {
      const clean = CheckVocabulary.validateCheck(check, `checks[${i}]`, hooks);
      if (ids.has(clean.id)) {
        throw new Refusal(`checks[${i}].id`, `The id "${clean.id}" is used by another check. Give each check its own id.`);
      }
      ids.add(clean.id);
      return clean;
    });
  }

  static validateCheck(check, path, hooks) {
    CheckVocabulary.requireObject(check, path, "A check is an object with id, title, steps and expect.");
    CheckVocabulary.onlyFields(check, ["id", "title", "steps", "expect"], path, "a check");
    if (typeof check.id !== "string" || !CheckVocabulary.NAME.test(check.id)) {
      throw new Refusal(`${path}.id`, "id uses lower case letters, digits and dashes, up to 40 characters, such as \"add-task\".");
    }
    CheckVocabulary.requireText(check.title, `${path}.title`, CheckVocabulary.MAX_TITLE, "title");
    if (!Array.isArray(check.steps)) {
      throw new Refusal(`${path}.steps`, "steps must be a list; use [] when the check only looks at the page as it loads.");
    }
    if (check.steps.length > CheckVocabulary.MAX_STEPS) {
      throw new Refusal(`${path}.steps`, `Use at most ${CheckVocabulary.MAX_STEPS} steps in a check; got ${check.steps.length}.`);
    }
    if (!Array.isArray(check.expect)) {
      throw new Refusal(`${path}.expect`, "expect must be a list of expectations.");
    }
    if (check.expect.length < CheckVocabulary.MIN_EXPECT || check.expect.length > CheckVocabulary.MAX_EXPECT) {
      throw new Refusal(`${path}.expect`, `A check needs ${CheckVocabulary.MIN_EXPECT} to ${CheckVocabulary.MAX_EXPECT} expectations; got ${check.expect.length}.`);
    }
    return {
      id: check.id,
      title: check.title.trim(),
      steps: check.steps.map((step, i) => CheckVocabulary.validateStep(step, `${path}.steps[${i}]`, hooks)),
      expect: check.expect.map((exp, i) => CheckVocabulary.validateExpectation(exp, `${path}.expect[${i}]`, hooks)),
    };
  }

  static validateStep(step, path, hooks) {
    CheckVocabulary.requireObject(step, path, "A step is an object with \"do\" and its fields.");
    const kinds = Object.keys(CheckVocabulary.STEPS);
    if (!Object.hasOwn(CheckVocabulary.STEPS, step.do)) {
      throw new Refusal(`${path}.do`, `Unknown step ${JSON.stringify(step.do)}. Use one of: ${kinds.join(", ")}.`);
    }
    const fields = CheckVocabulary.STEPS[step.do];
    CheckVocabulary.onlyFields(step, ["do", ...fields], path, `a "${step.do}" step`);
    CheckVocabulary.requireFields(step, fields, path, `a "${step.do}" step`);
    const clean = { do: step.do };
    if (fields.includes("target")) {
      clean.target = CheckVocabulary.validateTarget(step.target, `${path}.target`, hooks);
    }
    if (step.do === "type") {
      clean.text = CheckVocabulary.requireString(step.text, `${path}.text`, CheckVocabulary.MAX_TYPE_TEXT, "text");
    } else if (step.do === "press") {
      if (!CheckVocabulary.KEYS.includes(step.key)) {
        throw new Refusal(`${path}.key`, `key must be one of: ${CheckVocabulary.KEYS.join(", ")}.`);
      }
      clean.key = step.key;
    } else if (step.do === "select") {
      clean.value = CheckVocabulary.requireString(step.value, `${path}.value`, CheckVocabulary.MAX_TEXT, "value");
    } else if (step.do === "setChecked") {
      clean.checked = CheckVocabulary.requireBoolean(step.checked, `${path}.checked`);
    } else if (step.do === "wait") {
      if (!Number.isInteger(step.ms) || step.ms < 0 || step.ms > CheckVocabulary.MAX_WAIT_MS) {
        throw new Refusal(`${path}.ms`, `ms must be a whole number from 0 to ${CheckVocabulary.MAX_WAIT_MS}.`);
      }
      clean.ms = step.ms;
    }
    return clean;
  }

  static validateExpectation(exp, path, hooks) {
    CheckVocabulary.requireObject(exp, path, "An expectation is an object with \"is\" and its fields.");
    const kinds = Object.keys(CheckVocabulary.EXPECTS);
    if (!Object.hasOwn(CheckVocabulary.EXPECTS, exp.is)) {
      throw new Refusal(`${path}.is`, `Unknown expectation ${JSON.stringify(exp.is)}. Use one of: ${kinds.join(", ")}.`);
    }
    const fields = CheckVocabulary.EXPECTS[exp.is];
    const allowed = exp.is === "count" ? ["is", "target", "equals", "atLeast"] : ["is", ...fields];
    CheckVocabulary.onlyFields(exp, allowed, path, `a "${exp.is}" expectation`);
    CheckVocabulary.requireFields(exp, fields, path, `a "${exp.is}" expectation`);
    const clean = { is: exp.is, target: CheckVocabulary.validateTarget(exp.target, `${path}.target`, hooks) };
    if (exp.is === "textContains" || exp.is === "textEquals") {
      clean.text = CheckVocabulary.requireString(exp.text, `${path}.text`, CheckVocabulary.MAX_TEXT, "text");
    } else if (exp.is === "valueEquals") {
      clean.value = CheckVocabulary.requireString(exp.value, `${path}.value`, CheckVocabulary.MAX_TEXT, "value");
    } else if (exp.is === "checked") {
      clean.checked = CheckVocabulary.requireBoolean(exp.checked, `${path}.checked`);
    } else if (exp.is === "count") {
      const has = ["equals", "atLeast"].filter((k) => CheckVocabulary.present(exp, k));
      if (has.length !== 1) {
        throw new Refusal(path, "A \"count\" expectation needs exactly one of equals or atLeast.");
      }
      const key = has[0];
      if (!Number.isInteger(exp[key]) || exp[key] < 0 || exp[key] > CheckVocabulary.MAX_COUNT) {
        throw new Refusal(`${path}.${key}`, `${key} must be a whole number from 0 to ${CheckVocabulary.MAX_COUNT}.`);
      }
      clean[key] = exp[key];
    } else if (exp.is === "countChange") {
      if (!Number.isInteger(exp.by) || Math.abs(exp.by) > CheckVocabulary.MAX_COUNT) {
        throw new Refusal(`${path}.by`, "by must be a whole number, such as 1, -1 or 0.");
      }
      clean.by = exp.by;
    }
    return clean;
  }

  static validateTarget(target, path, hooks) {
    CheckVocabulary.requireObject(target, path, "A target is an object such as {\"testid\": \"task-item\"} or {\"role\": \"button\", \"name\": \"Add\"}.");
    const kinds = CheckVocabulary.TARGET_KINDS.filter((k) => CheckVocabulary.present(target, k));
    if (kinds.length !== 1) {
      throw new Refusal(path, `A target uses exactly one of testid, role (with name), label or text; this one uses ${kinds.length ? kinds.join(" and ") : "none"}.`);
    }
    const kind = kinds[0];
    CheckVocabulary.onlyFields(target, kind === "role" ? ["role", "name"] : [kind], path, `a "${kind}" target`);
    const max = CheckVocabulary.MAX_TARGET_TEXT;
    if (kind === "testid") {
      if (typeof target.testid !== "string" || !hooks.has(target.testid)) {
        throw new Refusal(`${path}.testid`, `${JSON.stringify(target.testid)} is not in hooks. Add it to hooks, or use a hook that is.`);
      }
      return { testid: target.testid };
    }
    if (kind === "role") {
      if (!CheckVocabulary.ROLES.includes(target.role)) {
        throw new Refusal(`${path}.role`, `role must be one of: ${CheckVocabulary.ROLES.join(", ")}.`);
      }
      if (!CheckVocabulary.present(target, "name")) {
        throw new Refusal(`${path}.name`, "A role target needs name: the element's visible name, such as \"Add\".");
      }
      return { role: target.role, name: CheckVocabulary.requireText(target.name, `${path}.name`, max, "name") };
    }
    return { [kind]: CheckVocabulary.requireText(target[kind], `${path}.${kind}`, max, kind) };
  }

  /**
   * Write one check as a plain line, such as:
   * type "Hammer" in [New order] · click [Add] → [order-item] count +1
   *
   * :param check: A check that validate() accepted.
   * :return: The line.
   */
  static describe(check) {
    const steps = check.steps.length ? check.steps.map(CheckVocabulary.describeStep).join(" · ") : "on load";
    return `${steps} → ${check.expect.map(CheckVocabulary.describeExpectation).join(" · ")}`;
  }

  static describeStep(step) {
    const t = step.target ? CheckVocabulary.describeTarget(step.target) : "";
    switch (step.do) {
      case "type": return `type ${JSON.stringify(step.text)} in ${t}`;
      case "click": return `click ${t}`;
      case "press": return `press ${step.key} in ${t}`;
      case "select": return `choose ${JSON.stringify(step.value)} in ${t}`;
      case "setChecked": return `${step.checked ? "tick" : "untick"} ${t}`;
      case "wait": return `wait ${step.ms} ms`;
      case "reload": return "reload";
      default: return String(step.do);
    }
  }

  static describeExpectation(exp) {
    const t = CheckVocabulary.describeTarget(exp.target);
    switch (exp.is) {
      case "exists": return `${t} is there`;
      case "absent": return `no ${t}`;
      case "visible": return `${t} is visible`;
      case "textContains": return `${t} contains ${JSON.stringify(exp.text)}`;
      case "textEquals": return `${t} reads ${JSON.stringify(exp.text)}`;
      case "valueEquals": return `${t} value is ${JSON.stringify(exp.value)}`;
      case "count": return "equals" in exp ? `${t} count ${exp.equals}` : `${t} count at least ${exp.atLeast}`;
      case "countChange": return exp.by === 0 ? `${t} count unchanged` : `${t} count ${exp.by > 0 ? "+" : "−"}${Math.abs(exp.by)}`;
      case "checked": return `${t} ${exp.checked ? "ticked" : "not ticked"}`;
      default: return String(exp.is);
    }
  }

  static describeTarget(target) {
    if ("testid" in target) return `[${target.testid}]`;
    if ("role" in target) return `[${target.name}]`;
    if ("label" in target) return `[${target.label}]`;
    return `[${JSON.stringify(target.text)}]`;
  }

  // Helpers. A field set to undefined counts as absent; null is a value, and is refused.

  static present(obj, key) {
    return Object.hasOwn(obj, key) && obj[key] !== undefined;
  }

  static requireObject(value, path, reason) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new Refusal(path, reason);
    }
  }

  static onlyFields(obj, allowed, path, what) {
    for (const key of Object.keys(obj)) {
      if (!allowed.includes(key) && obj[key] !== undefined) {
        throw new Refusal(`${path}.${key}`, `${key} is not a field of ${what}. It takes: ${allowed.join(", ")}.`);
      }
    }
  }

  static requireFields(obj, fields, path, what) {
    for (const key of fields) {
      if (!CheckVocabulary.present(obj, key)) {
        throw new Refusal(`${path}.${key}`, `${what} needs ${key}.`);
      }
    }
  }

  /** A string up to max characters; may be empty (typing "" is a real test). */
  static requireString(value, path, max, name) {
    if (typeof value !== "string") {
      throw new Refusal(path, `${name} must be text.`);
    }
    if (value.length > max) {
      throw new Refusal(path, `${name} is ${value.length} characters; the limit is ${max}.`);
    }
    return value;
  }

  /** Non-empty text up to max characters, ignoring outer spaces. */
  static requireText(value, path, max, name) {
    CheckVocabulary.requireString(value, path, max, name);
    if (!value.trim()) {
      throw new Refusal(path, `${name} must not be empty.`);
    }
    return value.trim();
  }

  static requireBoolean(value, path) {
    if (typeof value !== "boolean") {
      throw new Refusal(path, "checked must be true or false.");
    }
    return value;
  }
}

/** A refusal with the path of the field it is about. Internal to this module. */
class Refusal extends Error {
  constructor(field, reason) {
    super(reason);
    this.field = field;
  }
}
