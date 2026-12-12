/* Pure rules of the eval case modal: form <-> contract mapping, client-side
   validation and the mapping of server 400/409 details to field errors. */
// Runtime value: import the contract file directly. The barrel re-exports `./contracts/*.js`
// specifiers that Next/webpack cannot map to `.ts`; type-only barrel imports are erased.
import { EvalCaseSave } from "@devdigest/shared/contracts/eval";
import type { EvalCaseDraft, EvalCaseDto, EvalExpectationItem } from "@devdigest/shared";
import { ApiError } from "@/lib/api";

export type FieldKey = "name" | "owner" | "input_diff" | "input_meta" | "expected_output" | "notes" | "form";

/** Errors per field; every entry is display text. */
export type FieldErrors = Partial<Record<FieldKey, string[]>>;

/** Everything the user can edit, as the strings the inputs hold. */
export interface CaseFormState {
  name: string;
  ownerAgentId: string;
  inputDiff: string;
  metaTitle: string;
  metaBody: string;
  /** The expectation as a JSON array text. */
  expectation: string;
  notes: string;
  /** The user confirmed the must_not_flag item(s). */
  confirmed: boolean;
}

/** Texts the validation puts on screen (resolved through next-intl by the caller). */
export interface ValidationMessages {
  nameRequired: string;
  diffRequired: string;
  invalidJson: string;
  notArray: string;
}

export type BuildResult = { ok: true; body: EvalCaseSave } | { ok: false; errors: FieldErrors };

export function formatExpectation(items: readonly EvalExpectationItem[]): string {
  return JSON.stringify(items, null, 2);
}

export function draftToForm(draft: EvalCaseDraft): CaseFormState {
  return {
    name: draft.name,
    ownerAgentId: draft.owner_agent_id ?? "",
    inputDiff: draft.input_diff ?? "",
    metaTitle: draft.input_meta.title ?? "",
    metaBody: draft.input_meta.body ?? "",
    expectation: formatExpectation(draft.expected_output),
    notes: "",
    confirmed: false,
  };
}

export function caseToForm(c: EvalCaseDto): CaseFormState {
  return {
    name: c.name,
    ownerAgentId: c.owner_id,
    inputDiff: c.input_diff,
    metaTitle: c.input_meta.title ?? "",
    metaBody: c.input_meta.body ?? "",
    expectation: formatExpectation(c.expected_output),
    notes: c.notes ?? "",
    confirmed: false,
  };
}

/** The expectation text as items, or `null` when it is not a JSON array. */
export function parseExpectation(text: string): unknown[] | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** True when the expectation text has at least one `must_not_flag` item. */
export function hasMustNotFlag(text: string): boolean {
  const items = parseExpectation(text);
  return !!items && items.some((i) => typeof i === "object" && i !== null && (i as { kind?: unknown }).kind === "must_not_flag");
}

/** Maps a dotted contract path (`expected_output.0.file`) to the field that shows it. */
export function fieldOfPath(path: string): FieldKey {
  const head = path.split(".")[0] ?? "";
  switch (head) {
    case "name":
    case "input_diff":
    case "input_meta":
    case "expected_output":
    case "notes":
      return head;
    default:
      return "form";
  }
}

/** Server `details.fields` (`{ path: [message] }`) grouped by the field that shows them. */
export function groupFieldErrors(fields: Record<string, string[]>): FieldErrors {
  const out: FieldErrors = {};
  for (const [path, messages] of Object.entries(fields)) {
    const key = fieldOfPath(path);
    (out[key] ??= []).push(...messages);
  }
  return out;
}

function isStringArrayRecord(v: unknown): v is Record<string, string[]> {
  return (
    typeof v === "object" &&
    v !== null &&
    Object.values(v).every((m) => Array.isArray(m) && m.every((x) => typeof x === "string"))
  );
}

/**
 * Field errors carried by a failed save: a 400 with `details.fields` (AC-7) or a 409
 * `{ field: 'name' }` (AC-10). `null` for any other failure (the caller shows it as a form error).
 */
export function fieldErrorsFromApi(err: unknown): FieldErrors | null {
  if (!(err instanceof ApiError)) return null;
  const details = err.details;
  if (typeof details !== "object" || details === null) return null;
  if (err.status === 400 && "fields" in details && isStringArrayRecord(details.fields)) {
    const grouped = groupFieldErrors(details.fields);
    // Keep the server's headline when a path could not be mapped to a field.
    return Object.keys(grouped).length > 0 ? grouped : { form: [err.message] };
  }
  if (err.status === 409 && "field" in details && details.field === "name") {
    return { name: [err.message] };
  }
  return null;
}

/**
 * Validates the form and builds the request body. Field limits come from the contract
 * (`EvalCaseSave`); the server stays the authority (it also checks that every item is
 * citable in the diff, AC-7).
 */
export function buildSaveBody(
  form: CaseFormState,
  opts: { sourceFindingId: string | null },
  msgs: ValidationMessages,
): BuildResult {
  const errors: FieldErrors = {};
  const add = (key: FieldKey, message: string) => (errors[key] ??= []).push(message);

  if (form.name.trim() === "") add("name", msgs.nameRequired);
  if (form.inputDiff.trim() === "") add("input_diff", msgs.diffRequired);

  let items: unknown[] = [];
  let expectationOk = true;
  try {
    const parsed: unknown = JSON.parse(form.expectation);
    if (Array.isArray(parsed)) items = parsed;
    else {
      expectationOk = false;
      add("expected_output", msgs.notArray);
    }
  } catch {
    expectationOk = false;
    add("expected_output", msgs.invalidJson);
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const meta: { title?: string; body?: string } = {};
  if (form.metaTitle.trim() !== "") meta.title = form.metaTitle;
  if (form.metaBody.trim() !== "") meta.body = form.metaBody;

  const candidate = {
    name: form.name,
    input_diff: form.inputDiff,
    input_meta: meta,
    expected_output: expectationOk ? items : [],
    notes: form.notes.trim() === "" ? null : form.notes,
    ...(opts.sourceFindingId ? { source_finding_id: opts.sourceFindingId } : {}),
  };
  const parsed = EvalCaseSave.safeParse(candidate);
  if (parsed.success) return { ok: true, body: parsed.data };

  const fields: Record<string, string[]> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    (fields[key] ??= []).push(issue.message);
  }
  return { ok: false, errors: groupFieldErrors(fields) };
}

/** Save is allowed once the owner is known and, when needed, the must_not_flag item is confirmed. */
export function canSave(form: CaseFormState, opts: { needsConfirm: boolean; busy: boolean }): boolean {
  if (opts.busy) return false;
  if (form.ownerAgentId === "") return false;
  if (opts.needsConfirm && hasMustNotFlag(form.expectation) && !form.confirmed) return false;
  return true;
}
