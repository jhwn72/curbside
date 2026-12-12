import assert from "node:assert/strict";
import { test } from "node:test";
import { NOT_LEGAL_ADVICE } from "@curbside/shared";
import type * as PublicEntry from "../index.js";
import { findProblems, placeholderInput, renderAlertEmail } from "./index";

// Fails the typecheck if index.d.ts stops matching the real code.
({ findProblems, placeholderInput, renderAlertEmail }) satisfies typeof PublicEntry;

for (const kind of ["first", "instant", "weekly"] as const) {
  test(`${kind}: HTML and plain text both carry the required parts`, async () => {
    const input = placeholderInput(kind);
    assert.deepEqual(findProblems(input), []);
    const email = await renderAlertEmail(input);
    const required = [
      NOT_LEGAL_ADVICE, input.unsubscribe_url, input.delete_url, input.items[0].record.sources[0].url,
      input.items[0].applicability.why_it_matters, input.items[0].applicability.checks[0].text,
    ];
    for (const part of required) {
      assert.ok(email.html.includes(part), `HTML is missing ${part}`);
      assert.ok(email.text.replace(/\s+/g, " ").includes(part), `text is missing ${part}`);
    }
  });
}

test("proposed rules are labeled, and can't trigger an instant alert", async () => {
  const weekly = placeholderInput("weekly");
  assert.match((await renderAlertEmail(weekly)).html, /Proposed, not law yet/);
  assert.match(findProblems({ ...weekly, kind: "instant" }).join(), /proposed rules/);
});

test("links that aren't web links are rejected", () => {
  const input = placeholderInput("first");
  input.items[0].record.sources[0].url = "javascript:alert(1)";
  assert.match(findProblems(input).join(), /not a web link/);
});
